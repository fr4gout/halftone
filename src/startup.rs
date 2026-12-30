//! "Start with Windows": one value under the user's own Run key. The uninstaller removes it by the same name.

use windows::{
    core::{w, HSTRING, PCWSTR},
    Win32::{
        Foundation::{ERROR_FILE_NOT_FOUND, ERROR_SUCCESS},
        System::Registry::{RegDeleteKeyValueW, RegGetValueW, RegSetKeyValueW, HKEY_CURRENT_USER, REG_SZ, RRF_RT_REG_SZ},
    },
};

/// Passed by Windows at sign-in: start minimized.
pub const QUIET: &str = "--quiet";
const RUN: PCWSTR = w!("Software\\Microsoft\\Windows\\CurrentVersion\\Run");
const NAME: PCWSTR = w!("Halftone");

/// Turns it on or off, or with nothing given just looks. Answers whether it is on.
#[tauri::command]
pub fn startup(set: Option<bool>) -> Result<bool, String> {
    let result = match set {
        Some(true) => {
            let exe = std::env::current_exe().map_err(|e| e.to_string())?;
            let line = HSTRING::from(format!("\"{}\" {QUIET}", exe.display()));
            let bytes = (line.len() as u32 + 1) * 2; // with its closing zero
            // SAFETY: `line` is a zero-terminated wide string of exactly `bytes` bytes and outlives the call.
            unsafe { RegSetKeyValueW(HKEY_CURRENT_USER, RUN, NAME, REG_SZ.0, Some(line.as_ptr().cast()), bytes) }
        }
        // SAFETY: constant, zero-terminated names.
        Some(false) => unsafe { RegDeleteKeyValueW(HKEY_CURRENT_USER, RUN, NAME) },
        None => ERROR_SUCCESS,
    };
    if result != ERROR_SUCCESS && result != ERROR_FILE_NOT_FOUND {
        return Err(result.to_hresult().message());
    }
    // SAFETY: constant names, and no buffer is asked to be filled.
    Ok(unsafe { RegGetValueW(HKEY_CURRENT_USER, RUN, NAME, RRF_RT_REG_SZ, None, None, None) } == ERROR_SUCCESS)
}
