//! Follows whatever Windows says is playing: Spotify, YouTube Music, any browser tab.

use serde::Serialize;
use std::{sync::Mutex, thread, time::Duration, time::Instant, time::SystemTime};
use tauri::{ipc::Response, AppHandle, Emitter, Manager, State};
use windows::{
    core::Result,
    Media::MediaPlaybackAutoRepeatMode as Repeat,
    Media::Control::{
        GlobalSystemMediaTransportControlsSession as Session,
        GlobalSystemMediaTransportControlsSessionManager as Sessions,
        GlobalSystemMediaTransportControlsSessionPlaybackStatus as Status,
    },
    Storage::Streams::DataReader,
};

const TICKS: f64 = 10_000_000.0; // WinRT time is in 100ns units
const UNIX_EPOCH_TICKS: i64 = 116_444_736_000_000_000; // 1601 -> 1970

#[derive(Clone, Default, Serialize)]
struct Now {
    app: String,
    title: String,
    artist: String,
    album: String,
    playing: bool,
    pos: f64,
    dur: f64,
    seekable: bool,
    /// None when the player does not offer it.
    shuffle: Option<bool>,
    /// 0 off, 1 this song, 2 the whole list.
    repeat: Option<i32>,
    /// Changes whenever new artwork is ready to fetch.
    cover: u32,
}

/// Artwork version and its encoded image bytes.
#[derive(Default)]
pub struct Cover(Mutex<(u32, Vec<u8>)>);

/// What Halftone's own Spotify player says it is playing. Windows gets that player's times in
/// milliseconds labelled as seconds, so for this one song the player itself is believed instead.
struct Own {
    title: String,
    pos: f64,
    dur: f64,
    playing: bool,
    at: Instant,
}
static OWN: Mutex<Option<Own>> = Mutex::new(None);

/// An empty title means the player has nothing loaded, or the music moved to another device.
#[tauri::command]
pub fn own(title: String, pos: f64, dur: f64, playing: bool) {
    *OWN.lock().unwrap() = (!title.is_empty()).then(|| Own { title, pos, dur, playing, at: Instant::now() });
}

fn correct(now: &mut Now, own: Option<&Own>) {
    if let Some(o) = own.filter(|o| o.title == now.title) {
        let gone = if o.playing { o.at.elapsed().as_secs_f64() } else { 0.0 };
        (now.pos, now.dur, now.seekable) = ((o.pos + gone).min(o.dur), o.dur, true);
    }
}

/// Nothing real lasts over a day, but a song counted in milliseconds does.
fn unit(end: i64) -> i64 {
    if end as f64 / TICKS > 86_400.0 { 1000 } else { 1 }
}

fn is_playing(s: &Session) -> bool {
    s.GetPlaybackInfo()
        .and_then(|i| i.PlaybackStatus())
        .is_ok_and(|p| p == Status::Playing)
}

/// The session making sound wins; otherwise the one Windows considers current.
fn pick(sessions: &Sessions) -> Option<Session> {
    let current = sessions.GetCurrentSession().ok();
    if current.as_ref().is_some_and(is_playing) {
        return current;
    }
    let all = sessions.GetSessions().ok()?;
    all.into_iter().find(is_playing).or(current)
}

fn now_ticks() -> i64 {
    let unix = SystemTime::now()
        .duration_since(SystemTime::UNIX_EPOCH)
        .unwrap_or_default();
    (unix.as_nanos() / 100) as i64 + UNIX_EPOCH_TICKS
}

/// Players report a position only now and then, so project it forward to this instant.
fn project(pos: i64, updated: i64, now: i64, end: i64, rate: f64, playing: bool) -> f64 {
    let elapsed = if playing && updated > UNIX_EPOCH_TICKS {
        (now - updated).max(0) as f64 * rate
    } else {
        0.0
    };
    let p = pos as f64 + elapsed;
    (if end > 0 { p.min(end as f64) } else { p }).max(0.0) / TICKS
}

fn read(s: &Session) -> Result<Now> {
    let props = s.TryGetMediaPropertiesAsync()?.get()?;
    let info = s.GetPlaybackInfo()?;
    let time = s.GetTimelineProperties()?;
    let playing = info.PlaybackStatus()? == Status::Playing;
    let controls = info.Controls()?;
    let rate = info.PlaybackRate().and_then(|r| r.Value()).unwrap_or(1.0);
    let end = time.EndTime()?.Duration;
    let unit = unit(end);
    let end = end / unit;
    Ok(Now {
        app: s.SourceAppUserModelId()?.to_string(),
        title: props.Title()?.to_string(),
        artist: props.Artist()?.to_string(),
        album: props.AlbumTitle()?.to_string(),
        playing,
        pos: project(
            time.Position()?.Duration / unit,
            time.LastUpdatedTime()?.UniversalTime,
            now_ticks(),
            end,
            rate,
            playing,
        ),
        dur: end as f64 / TICKS,
        seekable: controls.IsPlaybackPositionEnabled().unwrap_or(false),
        shuffle: controls
            .IsShuffleEnabled()
            .unwrap_or(false)
            .then(|| info.IsShuffleActive().and_then(|r| r.Value()).unwrap_or(false)),
        repeat: controls
            .IsRepeatEnabled()
            .unwrap_or(false)
            .then(|| info.AutoRepeatMode().and_then(|r| r.Value()).map_or(0, |m| m.0)),
        cover: 0,
    })
}

fn artwork(s: &Session) -> Result<Vec<u8>> {
    let stream = s
        .TryGetMediaPropertiesAsync()?
        .get()?
        .Thumbnail()?
        .OpenReadAsync()?
        .get()?;
    let size = stream.Size()? as u32;
    let reader = DataReader::CreateDataReader(&stream)?;
    let got = reader.LoadAsync(size)?.get()?;
    let mut bytes = vec![0; got as usize];
    reader.ReadBytes(&mut bytes)?;
    Ok(bytes)
}

pub fn follow(app: AppHandle) {
    let mut sessions = None;
    for tick in 0u32.. {
        if sessions.is_none() {
            sessions = Sessions::RequestAsync().and_then(|r| r.get()).ok();
        }
        let session = sessions.as_ref().and_then(pick);
        let mut now = session
            .as_ref()
            .and_then(|s| read(s).ok())
            .unwrap_or_default();

        correct(&mut now, OWN.lock().unwrap().as_ref());

        let state = app.state::<Cover>();
        // Artwork often lands a moment after the title, so keep re-reading it once a second.
        if tick % 4 == 0 {
            let art = session.as_ref().and_then(|s| artwork(s).ok()).unwrap_or_default();
            let mut cover = state.0.lock().unwrap();
            if cover.1 != art {
                *cover = (cover.0 + 1, art);
            }
        }
        now.cover = state.0.lock().unwrap().0;
        let _ = app.emit("now", &now);
        thread::sleep(Duration::from_millis(250));
    }
}

#[tauri::command]
pub fn cover(state: State<'_, Cover>) -> Response {
    Response::new(state.0.lock().unwrap().1.clone())
}

// async: runs off the UI thread, where blocking on WinRT would freeze the window
#[tauri::command(async)]
pub fn control(action: String, pos: Option<f64>) -> std::result::Result<bool, String> {
    let run = || -> Result<bool> {
        let sessions = Sessions::RequestAsync()?.get()?;
        let Some(s) = pick(&sessions) else {
            return Ok(false);
        };
        match action.as_str() {
            "toggle" => s.TryTogglePlayPauseAsync()?.get(),
            "next" => s.TrySkipNextAsync()?.get(),
            "prev" => s.TrySkipPreviousAsync()?.get(),
            "seek" => {
                let ticks = (pos.unwrap_or(0.0).max(0.0) * TICKS) as i64;
                s.TryChangePlaybackPositionAsync(ticks)?.get()
            }
            "shuffle" => s.TryChangeShuffleActiveAsync(pos == Some(1.0))?.get(),
            "repeat" => s
                .TryChangeAutoRepeatModeAsync(Repeat(pos.unwrap_or(0.0).clamp(0.0, 2.0) as i32))?
                .get(),
            _ => Ok(false),
        }
    };
    run().map_err(|e| e.message())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn times_from_our_own_player() {
        let s = TICKS as i64;
        assert_eq!((unit(192_006 * s), unit(36_000 * s)), (1000, 1)); // a song in ms, a ten hour video
        let own = Own { title: "A".into(), pos: 30.0, dur: 192.0, playing: false, at: Instant::now() };
        let mut now = Now { title: "A".into(), pos: 30_228.0, dur: 192_006.0, ..Default::default() };
        correct(&mut now, Some(&own));
        assert_eq!((now.pos, now.dur, now.seekable), (30.0, 192.0, true));
        let mut other = Now { title: "B".into(), pos: 5.0, ..Default::default() };
        correct(&mut other, Some(&own));
        assert_eq!(other.pos, 5.0);
    }

    #[test]
    fn projects_position() {
        let (s, t0) = (TICKS as i64, UNIX_EPOCH_TICKS + 1);
        assert_eq!(project(10 * s, t0, t0 + 3 * s, 60 * s, 1.0, true), 13.0);
        assert_eq!(project(10 * s, t0, t0 + 3 * s, 60 * s, 1.0, false), 10.0); // paused
        assert_eq!(project(10 * s, t0, t0 + 99 * s, 60 * s, 1.0, true), 60.0); // stale: clamp
        assert_eq!(project(10 * s, 0, t0, 60 * s, 1.0, true), 10.0); // player never set a timestamp
    }
}
