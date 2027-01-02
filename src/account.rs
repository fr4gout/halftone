//! Opening other apps, the Spotify sign-in callback, and keeping the sign-in in Windows' credential vault.

use std::{
    io::{Read, Write},
    net::TcpListener,
    sync::atomic::{AtomicU32, Ordering},
    thread,
    time::{Duration, Instant},
};
use windows::{
    core::{Result, HSTRING},
    Foundation::Uri,
    Security::Credentials::{PasswordCredential, PasswordVault},
    System::Launcher,
    Win32::{
        Foundation::HGLOBAL,
        System::{
            DataExchange::{CloseClipboard, GetClipboardData, OpenClipboard},
            Memory::{GlobalLock, GlobalSize, GlobalUnlock},
        },
    },
};

/// The page can only send people to these places.
const ALLOWED: [&str; 6] = [
    "spotify:",
    "https://accounts.spotify.com/authorize?",
    "https://developer.spotify.com/dashboard",
    "https://discord.com/developers/applications",
    "https://music.youtube.com/",
    "https://open.spotify.com/",
];

fn launch(url: &str) -> std::result::Result<(), String> {
    if !ALLOWED.iter().any(|a| url.starts_with(a)) {
        return Err("That link is not allowed.".into());
    }
    let run = || Launcher::LaunchUriAsync(&Uri::CreateUri(&HSTRING::from(url))?)?.get();
    match run() {
        Ok(true) => Ok(()),
        Ok(false) => Err("Windows has no app for that link.".into()),
        Err(e) => Err(e.message()),
    }
}

#[tauri::command(async)]
pub fn open(url: String) -> std::result::Result<(), String> {
    launch(&url)
}

/// `GET /callback?code=..&state=.. HTTP/1.1` -> `code=..&state=..`
fn callback_query(request: &str) -> Option<&str> {
    request
        .strip_prefix("GET /callback?")?
        .split_whitespace()
        .next()
}

/// Goes up with every sign-in and every cancel, so an older one still waiting knows to let go of the port.
static TURN: AtomicU32 = AtomicU32::new(0);

#[tauri::command]
pub fn sign_cancel() {
    TURN.fetch_add(1, Ordering::SeqCst);
}

/// Takes the port, giving a sign-in that was just replaced a moment to leave it.
fn listen() -> std::io::Result<TcpListener> {
    let mut tries = 0;
    loop {
        match TcpListener::bind("127.0.0.1:8898") {
            Err(_) if tries < 30 => tries += 1,
            done => return done,
        }
        thread::sleep(Duration::from_millis(100));
    }
}

/// Opens the sign-in page and waits for Spotify to send the browser back to this PC.
#[tauri::command(async)]
pub fn sign_in(url: String) -> std::result::Result<String, String> {
    let mine = TURN.fetch_add(1, Ordering::SeqCst) + 1;
    let busy = |_| "Another program is using port 8898, which Spotify answers on. Close it, then try again.".to_string();
    let server = listen().map_err(busy)?;
    server.set_nonblocking(true).map_err(|e| e.to_string())?;
    launch(&url)?;
    let deadline = Instant::now() + Duration::from_secs(180);
    while Instant::now() < deadline {
        if TURN.load(Ordering::SeqCst) != mine {
            return Err("cancelled".into());
        }
        let Ok((mut conn, _)) = server.accept() else {
            thread::sleep(Duration::from_millis(150));
            continue;
        };
        let _ = conn.set_nonblocking(false);
        let _ = conn.set_read_timeout(Some(Duration::from_secs(2)));
        let mut buf = [0; 4096];
        let n = conn.read(&mut buf).unwrap_or(0);
        let request = String::from_utf8_lossy(&buf[..n]);
        let query = callback_query(&request);
        let (status, text) = match query {
            Some(q) if q.contains("error=") => ("200 OK", "Nothing was connected. You can close this tab and go back to Halftone."),
            Some(_) => ("200 OK", "You can close this tab and go back to Halftone."),
            None => ("404 Not Found", ""),
        };
        let page = format!("<body style='background:#050607;color:#ece9e2;font:18px monospace;padding:3em'>{text}");
        let _ = write!(
            conn,
            "HTTP/1.1 {status}\r\nContent-Type: text/html\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{page}",
            page.len()
        );
        if let Some(q) = query {
            return Ok(q.to_string());
        }
    }
    Err("The sign-in timed out. Try again.".into())
}

fn is_client_id(text: &str) -> bool {
    text.len() == 32 && text.bytes().all(|b| b.is_ascii_hexdigit())
}

/// The copied text, but only when it looks like a Spotify Client ID. Anything else never leaves this function.
#[tauri::command(async)]
pub fn copied_id() -> Option<String> {
    const TEXT: u32 = 13; // CF_UNICODETEXT
    // SAFETY: the clipboard stays open while its memory is read, and no more than that memory's size is read.
    unsafe {
        OpenClipboard(None).ok()?;
        let text = GetClipboardData(TEXT).ok().and_then(|h| {
            let h = HGLOBAL(h.0);
            let start = GlobalLock(h).cast::<u16>();
            if start.is_null() {
                return None;
            }
            let all = std::slice::from_raw_parts(start, (GlobalSize(h) / 2).min(80));
            let text = String::from_utf16_lossy(all.split(|c| *c == 0).next().unwrap_or_default());
            let _ = GlobalUnlock(h);
            Some(text)
        });
        let _ = CloseClipboard();
        text.map(|t| t.trim().to_string()).filter(|t| is_client_id(t))
    }
}

/// Windows keeps one vault for all copies, so a test build sets HALFTONE_VAULT to leave the installed copy's sign-in alone.
const VAULT: (&str, &str) = (match option_env!("HALFTONE_VAULT") { Some(own) => own, None => "Halftone" }, "spotify");

/// Reads the saved sign-in, or replaces it when `value` is given. An empty value signs out.
#[tauri::command(async)]
pub fn token(value: Option<String>) -> std::result::Result<Option<String>, String> {
    let (app, user) = (HSTRING::from(VAULT.0), HSTRING::from(VAULT.1));
    let run = || -> Result<Option<String>> {
        let vault = PasswordVault::new()?;
        let saved = vault.Retrieve(&app, &user).ok();
        let Some(value) = &value else {
            return saved.map(|c| Ok(c.Password()?.to_string())).transpose();
        };
        if let Some(old) = saved {
            vault.Remove(&old)?;
        }
        if !value.is_empty() {
            let new = PasswordCredential::CreatePasswordCredential(&app, &user, &HSTRING::from(value))?;
            vault.Add(&new)?;
        }
        Ok(None)
    };
    run().map_err(|e| e.message())
}

/// The Spotify desktop app's saved login, read from `%LOCALAPPDATA%\Spotify\dbrts`.
/// The web side turns this into an access token (DPoP) without the owner registering an app.
#[derive(serde::Serialize)]
pub struct Dbrts {
    refresh_token: String,
    key: String,
    nonce: String,
    username: String,
}

fn varint(buf: &[u8], pos: &mut usize) -> Option<u64> {
    let (mut v, mut shift) = (0u64, 0u32);
    loop {
        let c = *buf.get(*pos)?;
        *pos += 1;
        v |= u64::from(c & 0x7f) << shift;
        if c & 0x80 == 0 {
            return Some(v);
        }
        shift += 7;
        if shift > 63 {
            return None;
        }
    }
}

/// The length-delimited fields of a protobuf message as (field number, bytes). Other wire types are skipped over.
fn pb_fields(buf: &[u8]) -> Option<Vec<(u32, &[u8])>> {
    let (mut out, mut pos) = (Vec::new(), 0usize);
    while pos < buf.len() {
        let key = varint(buf, &mut pos)?;
        match key & 7 {
            0 => {
                varint(buf, &mut pos)?;
            }
            1 => pos = pos.checked_add(8).filter(|p| *p <= buf.len())?,
            5 => pos = pos.checked_add(4).filter(|p| *p <= buf.len())?,
            2 => {
                let len = varint(buf, &mut pos)? as usize;
                let end = pos.checked_add(len)?;
                out.push(((key >> 3) as u32, buf.get(pos..end)?));
                pos = end;
            }
            _ => return None,
        }
    }
    Some(out)
}

fn pb_get<'a>(f: &[(u32, &'a [u8])], num: u32) -> Option<&'a [u8]> {
    f.iter().find(|(n, _)| *n == num).map(|(_, b)| *b)
}
fn pb_str(f: &[(u32, &[u8])], num: u32) -> Option<String> {
    String::from_utf8(pb_get(f, num)?.to_vec()).ok()
}

fn parse_dbrts(bytes: &[u8]) -> Option<Dbrts> {
    let item = pb_fields(pb_get(&pb_fields(bytes)?, 1)?)?;
    let refresh_token = pb_str(&pb_fields(pb_get(&item, 1)?)?, 1)?;
    let dpop = pb_fields(pb_get(&item, 2)?)?;
    let key = pb_str(&pb_fields(pb_get(&dpop, 1)?)?, 1)?;
    Some(Dbrts {
        refresh_token,
        key,
        nonce: pb_str(&dpop, 2).unwrap_or_default(),
        username: pb_str(&item, 3).unwrap_or_default(),
    })
}

/// Reads the Spotify desktop app's saved login so the web side can refresh an access token from it.
/// Read-only: it never writes, changes or deletes the file. Returns nothing when Spotify is not installed or signed in.
#[tauri::command(async)]
pub fn spotify_dbrts() -> Option<Dbrts> {
    let path = std::path::PathBuf::from(std::env::var_os("LOCALAPPDATA")?)
        .join("Spotify")
        .join("dbrts");
    parse_dbrts(&std::fs::read(path).ok()?)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn lp(num: u8, data: &[u8]) -> Vec<u8> {
        let mut v = vec![num << 3 | 2, data.len() as u8];
        v.extend_from_slice(data);
        v
    }

    #[test]
    fn reads_a_dbrts_blob() {
        let mut dpop = lp(1, &lp(1, b"KEY"));
        dpop.extend(lp(2, b"NONCE"));
        let mut item = lp(1, &lp(1, b"RT"));
        item.extend(lp(2, &dpop));
        item.extend(lp(3, b"bob"));
        let d = parse_dbrts(&lp(1, &item)).unwrap();
        assert_eq!(
            (d.refresh_token.as_str(), d.key.as_str(), d.nonce.as_str(), d.username.as_str()),
            ("RT", "KEY", "NONCE", "bob")
        );
    }

    #[test]
    fn reads_only_the_callback() {
        assert_eq!(callback_query("GET /callback?code=a&state=b HTTP/1.1\r\n"), Some("code=a&state=b"));
        assert_eq!(callback_query("GET /favicon.ico HTTP/1.1\r\n"), None);
    }

    #[test]
    fn a_new_sign_in_takes_over() {
        let first = listen().unwrap();
        let late = thread::spawn(|| listen().is_ok());
        thread::sleep(Duration::from_millis(300));
        drop(first);
        assert!(late.join().unwrap());
    }

    #[test]
    fn only_client_ids_are_read() {
        assert!(is_client_id("0123456789abcdef0123456789ABCDEF"));
        assert!(!is_client_id("my password"));
        assert!(!is_client_id("0123456789abcdef0123456789abcdeg"));
    }

    #[test]
    fn refuses_other_links() {
        assert!(launch("file:///C:/Windows/notepad.exe").is_err());
        assert!(launch("https://example.com/https://music.youtube.com/search?").is_err());
    }
}
