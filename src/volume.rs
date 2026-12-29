//! Volume of the app that is playing, the same slider Windows shows in its volume mixer. Other apps keep theirs.

use std::sync::atomic::{AtomicU32, Ordering};
use windows::{
    core::{Interface, Result, PWSTR},
    Win32::{
        Foundation::CloseHandle,
        Media::Audio::{
            eRender, IAudioSessionControl2, IAudioSessionManager2, IMMDeviceEnumerator,
            ISimpleAudioVolume, MMDeviceEnumerator, DEVICE_STATE_ACTIVE,
        },
        System::{
            Com::{CoCreateInstance, CoInitializeEx, CLSCTX_ALL, COINIT_MULTITHREADED},
            Threading::{
                OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32,
                PROCESS_QUERY_LIMITED_INFORMATION,
            },
        },
    },
};

static LEVEL: AtomicU32 = AtomicU32::new(0x3f80_0000); // 1.0 as bits

/// Decibels to add to the picture of the sound, so turning the music down does not flatten it.
pub fn makeup() -> f32 {
    -20.0 * f32::from_bits(LEVEL.load(Ordering::Relaxed)).clamp(0.06, 1.0).log10()
}

fn plain(s: &str) -> String {
    s.chars().filter(|c| c.is_alphanumeric()).collect::<String>().to_lowercase()
}

/// Whether the program `exe` belongs to the media session `app` ("Spotify.exe", "SpotifyAB.SpotifyMusic_x!Spotify", "Chrome").
fn owns(app: &str, exe: &str) -> bool {
    let (app, exe) = (plain(app), plain(exe));
    exe.len() > 2 && (app.contains(&exe) || (exe == "firefox" && app == "308046b0af4a39cb"))
}

fn exe_name(pid: u32) -> Result<String> {
    let mut buf = [0u16; 1024];
    let mut len = buf.len() as u32;
    unsafe {
        let process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid)?;
        let got = QueryFullProcessImageNameW(process, PROCESS_NAME_WIN32, PWSTR(buf.as_mut_ptr()), &mut len);
        let _ = CloseHandle(process);
        got?;
    }
    let path = String::from_utf16_lossy(&buf[..len as usize]);
    let file = path.rsplit('\\').next().unwrap_or_default();
    Ok(file.strip_suffix(".exe").unwrap_or(file).to_string())
}

/// Every sound stream on every output, with the program it comes from.
fn streams() -> Result<Vec<(String, ISimpleAudioVolume)>> {
    let mut out = vec![];
    unsafe {
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED); // already done on this thread is fine
        let all: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)?;
        let devices = all.EnumAudioEndpoints(eRender, DEVICE_STATE_ACTIVE)?;
        for d in 0..devices.GetCount()? {
            let Ok(manager) = devices.Item(d)?.Activate::<IAudioSessionManager2>(CLSCTX_ALL, None) else {
                continue;
            };
            let list = manager.GetSessionEnumerator()?;
            for i in 0..list.GetCount()? {
                let control = list.GetSession(i)?;
                let pid = control.cast::<IAudioSessionControl2>()?.GetProcessId().unwrap_or(0);
                if let Ok(name) = exe_name(pid) {
                    out.push((name, control.cast()?));
                }
            }
        }
    }
    Ok(out)
}

/// Reads the player's volume (0 to 1), after changing it when `set` is given. None when it has no sound stream yet.
#[tauri::command(async)]
pub fn volume(app: String, set: Option<f32>) -> Option<f32> {
    let set = set.filter(|v| v.is_finite()).map(|v| v.clamp(0.0, 1.0));
    let mut level = None;
    for (_, stream) in streams().unwrap_or_default().iter().filter(|(exe, _)| owns(&app, exe)) {
        unsafe {
            if let Some(v) = set {
                let _ = stream.SetMasterVolume(v, std::ptr::null());
            }
            level = level.or(stream.GetMasterVolume().ok());
        }
    }
    if let Some(v) = level.or(set) {
        LEVEL.store(v.to_bits(), Ordering::Relaxed);
    }
    level
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_the_player() {
        assert!(owns("Spotify.exe", "Spotify"));
        assert!(owns("SpotifyAB.SpotifyMusic_zpdnekdrzrea0!Spotify", "Spotify"));
        assert!(owns("com.github.th-ch.youtube-music", "YouTube Music"));
        assert!(owns("308046B0AF4A39CB", "firefox"));
        assert!(!owns("Spotify.exe", "Discord"));
        assert!(!owns("", "Spotify"));
    }

    #[test]
    fn windows_answers() {
        streams().expect("listing sound streams"); // reads only, changes nothing
    }
}
