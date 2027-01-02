//! "Start with Windows": one value under the user's own Run key. The uninstaller removes it by the same name.

use windows::{
    core::{w, HSTRING, PCWSTR},
    Win32::{
        Foundation::{ERROR_FILE_NOT_FOUND, ERROR_SUCCESS},
        System::Registry::{RegDeleteKeyValueW, RegGetValueW, RegSetKeyValueW, HKEY_CURRENT_USER, REG_SZ, RRF_RT_REG_SZ},
    },
};

/// Passed by Windows at sign-in: start minimized, or only the wallpaper without Halftone itself.
pub const QUIET: &str = "--quiet";
pub const WALL: &str = "--wallpaper";
const RUN: PCWSTR = w!("Software\\Microsoft\\Windows\\CurrentVersion\\Run");
const NAME: PCWSTR = w!("Halftone");

/// Whether this is the copy the installer put in place, and not a loose or test build.
pub fn installed() -> bool {
    std::env::current_exe().is_ok_and(|exe| exe.with_file_name("uninstall.exe").exists())
}

/// Whether Windows started this one, and not the user.
pub fn by_windows() -> bool {
    std::env::args().any(|a| a == QUIET || a == WALL)
}

/// What starts with Windows now: "quiet", "wall" or "".
fn listed() -> &'static str {
    let mut line = [0u16; 600];
    let mut size = size_of_val(&line) as u32;
    // SAFETY: constant names, and a buffer of the size we say that outlives the call.
    let read = unsafe {
        let to = Some(line.as_mut_ptr().cast());
        RegGetValueW(HKEY_CURRENT_USER, RUN, NAME, RRF_RT_REG_SZ, None, to, Some(&mut size))
    };
    match String::from_utf16_lossy(&line) {
        _ if read == ERROR_FILE_NOT_FOUND => "",
        line if line.contains(WALL) => "wall",
        _ => "quiet",
    }
}

/// Chooses what starts with Windows ("quiet", "wall" or ""), or with nothing given just looks. Answers what does.
/// There is one entry for all copies, so only the installed one may have it: a test build that took it
/// would start with Windows in its place, with settings of its own. Looking also takes the entry back.
#[tauri::command]
pub fn startup(set: Option<String>) -> Result<&'static str, String> {
    if !installed() {
        return Err("Only the installed Halftone can start with Windows.".into());
    }
    let result = match set.as_deref().unwrap_or(listed()) {
        // SAFETY: constant, zero-terminated names.
        "" => unsafe { RegDeleteKeyValueW(HKEY_CURRENT_USER, RUN, NAME) },
        what => {
            let exe = std::env::current_exe().map_err(|e| e.to_string())?;
            let line = HSTRING::from(format!("\"{}\" {}", exe.display(), if what == "wall" { WALL } else { QUIET }));
            let bytes = (line.len() as u32 + 1) * 2; // with its closing zero
            // SAFETY: `line` is a zero-terminated wide string of exactly `bytes` bytes and outlives the call.
            unsafe { RegSetKeyValueW(HKEY_CURRENT_USER, RUN, NAME, REG_SZ.0, Some(line.as_ptr().cast()), bytes) }
        }
    };
    if result != ERROR_SUCCESS && result != ERROR_FILE_NOT_FOUND {
        return Err(result.to_hresult().message());
    }
    Ok(listed())
}
