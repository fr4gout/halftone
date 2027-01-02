//! Sends the status card to the Discord app on this PC. The page decides what it says.

use discord_rich_presence::{DiscordIpc, DiscordIpcClient};
use serde_json::{json, Value};
use std::sync::Mutex;
use tauri::State;

/// The open connection and the application id it was opened for.
#[derive(Default)]
pub struct Discord(pub Mutex<Option<(String, DiscordIpcClient)>>);

/// `activity: None` clears the status.
#[tauri::command(async)]
pub fn presence(state: State<'_, Discord>, id: String, activity: Option<Value>) -> Result<(), String> {
    let mut slot = state.0.lock().unwrap();
    if slot.as_ref().is_some_and(|(open, _)| *open != id) {
        *slot = None;
    }
    if slot.is_none() {
        let mut client = DiscordIpcClient::new(&id);
        client.connect().map_err(|e| e.to_string())?;
        *slot = Some((id, client));
    }
    let (_, client) = slot.as_mut().unwrap();
    let request = json!({
        "cmd": "SET_ACTIVITY",
        "args": { "pid": std::process::id(), "activity": activity },
        "nonce": "halftone",
    });
    let reply = client.send(request, 1).and_then(|_| client.recv());
    match reply {
        Ok((_, r)) if r["evt"] == "ERROR" => {
            Err(r["data"]["message"].as_str().unwrap_or("Discord refused the status.").into())
        }
        Ok(_) => Ok(()),
        Err(e) => {
            *slot = None; // Discord was closed; the next call reconnects
            Err(e.to_string())
        }
    }
}
