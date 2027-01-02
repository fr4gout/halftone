//! Listens to the PC's own output (WASAPI loopback) and emits a 48-band spectrum.

use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use rustfft::{num_complex::Complex, FftPlanner};
use std::{
    f32::consts::TAU,
    sync::{Arc, Mutex},
    thread,
    time::Duration,
};
use tauri::{AppHandle, Emitter, EventTarget};

const N: usize = 2048;
const BANDS: usize = 48;

/// Latest mono samples, plus whether any arrived since the last look.
type Ring = Arc<Mutex<(Vec<f32>, bool)>>;

fn open(dev: &cpal::Device, ring: Ring) -> Option<(cpal::Stream, f32)> {
    let config = dev.default_output_config().ok()?;
    let ch = config.channels().max(1) as usize;
    let rate = config.sample_rate().0 as f32;
    // An input stream on an output device is how cpal spells loopback.
    // Windows mixes shared-mode audio as f32, so that is the only format handled.
    let stream = dev
        .build_input_stream(
            &config.into(),
            move |data: &[f32], _: &cpal::InputCallbackInfo| {
                let mut r = ring.lock().unwrap();
                r.0.extend(data.chunks(ch).map(|f| f.iter().sum::<f32>() / ch as f32));
                let extra = r.0.len().saturating_sub(N);
                r.0.drain(..extra);
                r.1 = true;
            },
            |_| {},
            None,
        )
        .ok()?;
    stream.play().ok()?;
    Some((stream, rate))
}

/// Hann window, so a pure tone doesn't smear across the bands.
fn windowed(samples: &[f32]) -> Vec<Complex<f32>> {
    let hann = |i: usize| 0.5 - 0.5 * (TAU * i as f32 / N as f32).cos();
    samples.iter().enumerate().map(|(i, x)| Complex::new(x * hann(i), 0.0)).collect()
}

fn bands(spectrum: &[Complex<f32>], rate: f32, makeup: f32) -> Vec<f32> {
    let edge = |i: usize| 40.0 * (14_000.0f32 / 40.0).powf(i as f32 / BANDS as f32) * N as f32 / rate;
    (0..BANDS)
        .map(|i| {
            let lo = (edge(i) as usize).clamp(1, N / 2 - 1);
            let hi = (edge(i + 1) as usize).clamp(lo + 1, N / 2);
            let peak = spectrum[lo..hi].iter().map(|c| c.norm()).fold(0.0, f32::max);
            let db = 20.0 * (peak * 4.0 / N as f32).max(1e-6).log10();
            // Highs carry less energy; tilt them up so the whole range moves.
            ((db + makeup + 62.0 + i as f32 * 0.35) / 62.0).clamp(0.0, 1.0)
        })
        .collect()
}

pub fn listen(app: AppHandle) {
    let fft = FftPlanner::<f32>::new().plan_fft_forward(N);
    let host = cpal::default_host();
    let default_name = || host.default_output_device().and_then(|d| d.name().ok());
    loop {
        let ring = Ring::default();
        let name = default_name();
        let opened = host
            .default_output_device()
            .and_then(|d| open(&d, ring.clone()));
        if let Some((_stream, rate)) = opened {
            let mut quiet = 0u32;
            for frame in 1u32.. {
                thread::sleep(Duration::from_millis(20));
                // Headphones plugged in: reopen on the new device.
                if frame % 100 == 0 && default_name() != name {
                    break;
                }
                let samples = {
                    let mut r = ring.lock().unwrap();
                    let fresh = std::mem::take(&mut r.1);
                    (fresh && r.0.len() == N).then(|| r.0.clone())
                };
                // Loopback sends nothing at all during silence.
                quiet = if samples.is_some() { 0 } else { quiet.saturating_add(1) };
                let out = match samples {
                    Some(s) => {
                        let mut buf = windowed(&s);
                        fft.process(&mut buf);
                        bands(&buf, rate, crate::volume::makeup())
                    }
                    None if quiet == 7 => vec![0.0; BANDS],
                    None => continue,
                };
                // Only the windows that show it. Silence goes to all of them, so none is left with an old sound.
                let _ = app.emit_filter("fft", out, |to| {
                    matches!(to, EventTarget::AnyLabel { label } if quiet > 0 || crate::hears(label))
                });
            }
        }
        thread::sleep(Duration::from_secs(1));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_tone_lights_its_own_band() {
        let rate = 48_000.0;
        // Quiet enough that no band hits the 1.0 ceiling.
        let tone: Vec<f32> = (0..N).map(|i| 0.01 * (TAU * 1000.0 * i as f32 / rate).sin()).collect();
        let mut buf = windowed(&tone);
        FftPlanner::<f32>::new().plan_fft_forward(N).process(&mut buf);
        let b = bands(&buf, rate, 0.0);
        let loudest = (0..BANDS).max_by(|&x, &y| b[x].total_cmp(&b[y])).unwrap();
        let expected = ((1000.0f32 / 40.0).ln() / 350.0f32.ln() * BANDS as f32) as usize;
        assert!(loudest.abs_diff(expected) <= 1, "{loudest} vs {expected}");
    }
}
