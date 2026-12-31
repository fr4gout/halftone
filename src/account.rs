//! Opening other apps, the Spotify sign-in callback, and keeping the sign-in in Windows' credential vault.

use std::{
    io::{Read, Write},
    net::TcpListener,
    thread,
    time::{Duration, Instant},
};
use windows::{
    core::{Result, HSTRING},
    Foundation::Uri,
    Security::Credentials::{PasswordCredential, PasswordVault},
    System::Launcher,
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

/// Opens the sign-in page and waits for Spotify to send the browser back to this PC.
#[tauri::command(async)]
pub fn sign_in(url: String) -> std::result::Result<String, String> {
    let busy = |_| "Port 8898 is in use. Finish the other sign-in first, or wait a moment.".to_string();
    let server = TcpListener::bind("127.0.0.1:8898").map_err(busy)?;
    server.set_nonblocking(true).map_err(|e| e.to_string())?;
    launch(&url)?;
    let deadline = Instant::now() + Duration::from_secs(180);
    while Instant::now() < deadline {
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

const VAULT: (&str, &str) = ("Halftone", "spotify");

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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_only_the_callback() {
        assert_eq!(callback_query("GET /callback?code=a&state=b HTTP/1.1\r\n"), Some("code=a&state=b"));
        assert_eq!(callback_query("GET /favicon.ico HTTP/1.1\r\n"), None);
    }

    #[test]
    fn refuses_other_links() {
        assert!(launch("file:///C:/Windows/notepad.exe").is_err());
        assert!(launch("https://example.com/https://music.youtube.com/search?").is_err());
    }
}
