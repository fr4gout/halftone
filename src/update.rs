//! Updates from GitHub releases: fetched while Halftone runs, installed when it closes.

use std::sync::Mutex;
use tauri::{AppHandle, Manager, State};
use tauri_plugin_updater::{Update, UpdaterExt};

/// A checked, signed installer waiting for its moment.
#[derive(Default)]
pub struct Ready(Mutex<Option<(Update, Vec<u8>)>>);

/// Looks for a newer release and downloads it. Answers its version, or nothing when this is the latest.
#[tauri::command]
pub async fn update_find(app: AppHandle, ready: State<'_, Ready>) -> Result<Option<String>, String> {
    if let Some((update, _)) = ready.0.lock().unwrap().as_ref() {
        return Ok(Some(update.version.clone()));
    }
    // A copy that was never installed would stay old while the installer updated another one.
    if !crate::startup::installed() {
        return Err("This copy was not installed, so it can’t update itself. Get the installer from GitHub.".into());
    }
    let offline = |e: tauri_plugin_updater::Error| format!("Could not get updates from GitHub. ({e})");
    let Some(update) = app.updater().map_err(offline)?.check().await.map_err(offline)? else {
        return Ok(None);
    };
    let bytes = update.download(|_, _| {}, || {}).await.map_err(offline)?;
    let version = update.version.clone();
    *ready.0.lock().unwrap() = Some((update, bytes));
    Ok(Some(version))
}

/// Whether an update is only waiting for Halftone to close.
pub fn waiting(app: &AppHandle) -> bool {
    app.state::<Ready>().0.lock().unwrap().is_some()
}

/// Installs what is waiting, if anything. On success Halftone closes and this never returns.
pub fn install(app: &AppHandle, reopen: bool) -> Result<(), String> {
    let waiting = app.state::<Ready>().0.lock().unwrap().take();
    let Some((update, bytes)) = waiting else { return Ok(()) };
    update.restart_after_install(reopen).install(bytes).map_err(|e| format!("The update could not be installed. ({e})"))
}

#[tauri::command(async)]
pub fn update_now(app: AppHandle) -> Result<(), String> {
    install(&app, true)
}

/// Closing Halftone is when an update goes in: nothing is playing that it could interrupt.
pub fn quit(app: &AppHandle) {
    let _ = install(app, false);
    app.exit(0);
}
