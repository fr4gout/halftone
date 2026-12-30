//! Keeps the cards made in the share window: Pictures\Halftone.

use std::{fs, path::PathBuf, process::Command};
use tauri::{ipc::{InvokeBody, Request}, AppHandle, Manager};

fn folder(app: &AppHandle) -> Result<PathBuf, String> {
    app.path().picture_dir().map(|p| p.join("Halftone")).map_err(|e| e.to_string())
}

/// A plain picture or video name: nothing that could lead out of the folder.
fn plain(name: &str) -> bool {
    name.len() < 120
        && (name.ends_with(".png") || name.ends_with(".mp4"))
        && !name.contains("..")
        && name.starts_with(|c: char| c.is_ascii_alphanumeric())
        && name.chars().all(|c| c.is_ascii_alphanumeric() || " -.".contains(c))
}

/// The file is the request's body and its name comes in the `name` header, so a video is not turned into text on the way.
#[tauri::command]
pub fn save_card(app: AppHandle, request: Request<'_>) -> Result<(), String> {
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("no picture in the request".into());
    };
    let name = request.headers().get("name").and_then(|n| n.to_str().ok()).filter(|n| plain(n)).ok_or("bad file name")?;
    let dir = folder(&app)?;
    fs::create_dir_all(&dir).and_then(|()| fs::write(dir.join(name), bytes)).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn show_cards(app: AppHandle) -> Result<(), String> {
    Command::new("explorer").arg(folder(&app)?).spawn().map(drop).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::plain;

    #[test]
    fn names_stay_in_the_folder() {
        assert!(plain("Low Tide print 2026-12-30 14.05.11.png"));
        for bad in ["..\\a.png", "a/b.png", "C:\\a.mp4", "a.exe", "a..png", ".png", " a.png"] {
            assert!(!plain(bad), "{bad}");
        }
    }
}
