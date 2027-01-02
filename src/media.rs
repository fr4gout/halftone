//! Follows whatever Windows says is playing: Spotify, YouTube Music, any browser tab.

use serde::Serialize;
use std::{sync::Mutex, thread, time::Duration, time::Instant, time::SystemTime};
use tauri::{ipc::Response, AppHandle, Emitter, Manager, State};
use windows::{
    core::{Error, Result, HRESULT},
    Media::MediaPlaybackAutoRepeatMode as Repeat,
    Media::Control::{
        GlobalSystemMediaTransportControlsSession as Session,
        GlobalSystemMediaTransportControlsSessionManager as Sessions,
        GlobalSystemMediaTransportControlsSessionPlaybackStatus as Status,
    },
    Storage::Streams::DataReader,
};

/// How long a player gets to answer. One that hangs must not stop Halftone from following the others.
const PATIENCE: Duration = Duration::from_millis(800);

/// Waits for Windows to finish something, but not forever.
macro_rules! soon {
    ($op:expr) => {{
        let (op, until) = ($op, Instant::now() + PATIENCE);
        while op.Status()?.0 == 0 {
            if Instant::now() > until {
                let _ = op.Cancel();
                return Err(Error::new(HRESULT(0x8007_05B4_u32 as i32), "The player did not answer."));
            }
            thread::sleep(Duration::from_millis(3));
        }
        op.get()
    }};
}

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

/// Every player Windows knows: the ones making sound first, and among those the one it considers current.
fn ranked(sessions: &Sessions) -> Result<Vec<Session>> {
    let all = sessions.GetSessions()?;
    let mut list: Vec<Session> = sessions.GetCurrentSession().into_iter().chain(all).collect();
    list.sort_by_key(|s| !is_playing(s));
    Ok(list)
}

/// The first player that can name its song. Some tabs report sound without a title, and some apps do not
/// answer at all. Players go blank between two songs, so a paused one only steps in once it is `quiet`.
fn choose(sessions: &Sessions, quiet: bool) -> Result<Option<(Session, Now)>> {
    for (i, s) in ranked(sessions)?.into_iter().enumerate() {
        if i > 0 && !quiet && !is_playing(&s) {
            break;
        }
        if let Ok(now) = read(&s) {
            if !now.title.trim().is_empty() {
                return Ok(Some((s, now)));
            }
        }
    }
    Ok(None)
}

/// The app whose song is on screen, so the buttons reach that one.
static FOLLOWED: Mutex<String> = Mutex::new(String::new());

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
    let props = soon!(s.TryGetMediaPropertiesAsync()?)?;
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
    let props = soon!(s.TryGetMediaPropertiesAsync()?)?;
    let stream = soon!(props.Thumbnail()?.OpenReadAsync()?)?;
    let size = stream.Size()? as u32;
    let reader = DataReader::CreateDataReader(&stream)?;
    let got = soon!(reader.LoadAsync(size)?)?;
    let mut bytes = vec![0; got as usize];
    reader.ReadBytes(&mut bytes)?;
    Ok(bytes)
}

pub fn follow(app: AppHandle) {
    let connect = || -> Result<Sessions> { soon!(Sessions::RequestAsync()?) };
    let (mut sessions, mut quiet, mut last) = (None, 0u32, String::new());
    for tick in 0u32.. {
        // Windows' media service can restart, which leaves the old connection dead for good. So ask for a
        // new one whenever it fails, and every ten seconds while nothing is found.
        if sessions.is_none() || quiet % 40 == 39 {
            sessions = connect().ok();
        }
        let found = match sessions.as_ref().map(|s| choose(s, quiet > 8)) {
            Some(Ok(found)) => found,
            _ => {
                sessions = None;
                None
            }
        };
        quiet = if found.is_some() { 0 } else { quiet + 1 };
        let (session, mut now) = found.map_or((None, Now::default()), |(s, n)| (Some(s), n));
        if session.is_some() {
            FOLLOWED.lock().unwrap().clone_from(&now.app);
        }
        let fresh = last != now.title;
        last.clone_from(&now.title);

        correct(&mut now, OWN.lock().unwrap().as_ref());

        let state = app.state::<Cover>();
        // Artwork often lands a moment after the title, so keep re-reading it once a second.
        if fresh || tick % 4 == 0 {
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
        let list = ranked(&soon!(Sessions::RequestAsync()?)?)?;
        let app = FOLLOWED.lock().unwrap().clone();
        let shown = list.iter().find(|s| s.SourceAppUserModelId().is_ok_and(|id| id.to_string() == app));
        let Some(s) = shown.or(list.first()) else {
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

    /// What Windows reports on this PC right now: cargo test live -- --ignored --nocapture
    #[test]
    #[ignore = "needs a player that is open"]
    fn live() {
        let sessions = Sessions::RequestAsync().unwrap().get().unwrap();
        for s in ranked(&sessions).unwrap() {
            let (start, now) = (Instant::now(), read(&s).unwrap_or_default());
            let art = artwork(&s).map_or(0, |a| a.len());
            println!("{} | {} | {} | playing {} | {:.0}/{:.0}s | art {art} bytes | {:?}", now.app, now.title, now.artist, now.playing, now.pos, now.dur, start.elapsed());
        }
        let chosen = choose(&sessions, true).unwrap().map(|(_, n)| n.title);
        println!("follows: {chosen:?}");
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
