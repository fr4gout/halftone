//! The live wallpaper: a window of our own placed inside Explorer's desktop, under the icons.
//! Windows has no official way to do this. Everyone asks Progman, the desktop's window, for its
//! wallpaper layer with an undocumented message and moves in. Since Windows 11 24H2 the icons and the
//! wallpaper are both children of Progman; before that the wallpaper layer was a window of its own.

use std::{
    path::PathBuf,
    sync::atomic::{AtomicU32, Ordering},
    time::{Duration, SystemTime},
};
use tauri::{AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, WebviewUrl, WebviewWindow, WebviewWindowBuilder};
use windows::{
    core::{w, Result, PCWSTR},
    Win32::{
        Foundation::{COLORREF, E_FAIL, HWND, LPARAM, POINT, RECT, WPARAM},
        Graphics::Gdi::{
            GetMonitorInfoW, MapWindowPoints, MonitorFromPoint, MonitorFromWindow, MONITORINFO, MONITOR_DEFAULTTONULL,
            MONITOR_DEFAULTTOPRIMARY,
        },
        UI::{
            WindowsAndMessaging::{
                FindWindowExW, FindWindowW, GetClassNameW, GetForegroundWindow, GetWindowLongPtrW, GetWindowRect,
                IsIconic, IsWindow, IsZoomed,
                SendMessageTimeoutW, SetLayeredWindowAttributes, SetParent, SetWindowLongPtrW, SetWindowPos,
                SystemParametersInfoW, GWLP_HWNDPARENT, GWL_EXSTYLE, GWL_STYLE, HWND_BOTTOM, LWA_ALPHA, SMTO_NORMAL,
                SPI_GETDESKWALLPAPER, SWP_FRAMECHANGED, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE, SWP_SHOWWINDOW,
                WS_CHILD, WS_EX_APPWINDOW, WS_EX_LAYERED, WS_EX_NOACTIVATE, WS_EX_NOREDIRECTIONBITMAP,
                WS_EX_TOOLWINDOW, WS_POPUP,
            },
        },
    },
};

const ICONS: PCWSTR = w!("SHELLDLL_DefView");
const LAYER: PCWSTR = w!("WorkerW");
/// The picture under the icons, and the buttons above them: Windows gives clicks to the icons, never to the wallpaper.
const WALL: &str = "wall";
const KEYS: &str = "keys";
/// Counts the times it was turned on and off; odd while it is on.
static TURN: AtomicU32 = AtomicU32::new(0);

fn child(of: Option<HWND>, after: Option<HWND>, class: PCWSTR) -> Option<HWND> {
    // SAFETY: a plain lookup; windows that are gone give an error.
    unsafe { FindWindowExW(of, after, class, None) }.ok()
}

/// Puts `win` under the desktop icons, covering the given part of the screen. Answers which layout it found.
fn settle(win: HWND, (x, y, wide, high): (i32, i32, i32, i32)) -> Result<&'static str> {
    // SAFETY: every handle was just looked up, or is our own live window, and nothing here keeps a pointer.
    unsafe {
        let progman = FindWindowW(w!("Progman"), None)?;
        // Ask for the wallpaper layer, the newer way and the older one. Asking twice does no harm.
        for (a, b) in [(0xD, 1), (0, 0)] {
            SendMessageTimeoutW(progman, 0x052C, WPARAM(a), LPARAM(b), SMTO_NORMAL, 1000, None);
        }
        let raised = GetWindowLongPtrW(progman, GWL_EXSTYLE) & WS_EX_NOREDIRECTIONBITMAP.0 as isize != 0;
        let icons = child(Some(progman), None, ICONS);
        let (home, found) = if icons.is_some() {
            (progman, if raised { "new desktop" } else { "single desktop" })
        } else {
            // The icons sit in one top-level WorkerW and the wallpaper layer is the next.
            let mut at = child(None, None, LAYER);
            while at.is_some_and(|w| child(Some(w), None, ICONS).is_none()) {
                at = child(None, at, LAYER);
            }
            let layer = at.and_then(|w| child(None, Some(w), LAYER));
            (layer.ok_or(E_FAIL)?, "classic desktop")
        };

        let style = GetWindowLongPtrW(win, GWL_STYLE);
        SetWindowLongPtrW(win, GWL_STYLE, (style & !(WS_POPUP.0 as isize)) | WS_CHILD.0 as isize);
        if raised {
            // This desktop only shows children that Windows blends itself.
            let ex = GetWindowLongPtrW(win, GWL_EXSTYLE);
            SetWindowLongPtrW(win, GWL_EXSTYLE, ex | WS_EX_LAYERED.0 as isize);
            SetLayeredWindowAttributes(win, COLORREF(0), 255, LWA_ALPHA)?;
        }
        SetParent(win, Some(home))?;
        let mut corner = [POINT { x, y }];
        MapWindowPoints(None, Some(home), &mut corner);
        let keep = SWP_NOACTIVATE | SWP_FRAMECHANGED | SWP_SHOWWINDOW;
        // Right behind the icons, in front of the still picture.
        SetWindowPos(win, icons, corner[0].x, corner[0].y, wide, high, keep)?;
        if let Some(still) = icons.and_then(|_| child(Some(home), None, LAYER)) {
            SetWindowPos(still, Some(HWND_BOTTOM), 0, 0, 0, 0, SWP_NOACTIVATE | SWP_NOMOVE | SWP_NOSIZE)?;
        }
        Ok(found)
    }
}

/// The buttons stay on the desktop, clickable, without ever taking the keyboard or covering an app.
/// Owned by the desktop, they also stay when the user presses Win+D.
fn perch(win: HWND) -> Result<()> {
    // SAFETY: as in `settle`.
    unsafe {
        let ex = GetWindowLongPtrW(win, GWL_EXSTYLE);
        let ex = (ex | (WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE).0 as isize) & !(WS_EX_APPWINDOW.0 as isize);
        SetWindowLongPtrW(win, GWL_EXSTYLE, ex);
        SetWindowLongPtrW(win, GWLP_HWNDPARENT, FindWindowW(w!("Progman"), None)?.0 as isize);
    }
    Ok(())
}

/// Whether the window in front hides the wallpaper completely: maximized, or a full-screen app or game.
/// The desktop fills the screen too and is in front once everything is minimized, so it never counts.
/// (Windows' own answer, SHQueryUserNotificationState, takes a desktop without a taskbar for a full-screen app.)
fn covered() -> bool {
    // SAFETY: plain questions to Windows; a window that is gone answers no, and the buffers outlive their calls.
    unsafe {
        let front = GetForegroundWindow();
        let mut name = [0u16; 32];
        let long = GetClassNameW(front, &mut name) as usize;
        let name = String::from_utf16_lossy(&name[..long]);
        if front.is_invalid() || matches!(name.as_str(), "Progman" | "WorkerW") || IsIconic(front).as_bool() {
            return false;
        }
        let main = MonitorFromPoint(POINT::default(), MONITOR_DEFAULTTOPRIMARY);
        let mut screen = MONITORINFO { cbSize: size_of::<MONITORINFO>() as u32, ..Default::default() };
        let mut at = RECT::default();
        if MonitorFromWindow(front, MONITOR_DEFAULTTONULL) != main
            || !GetMonitorInfoW(main, &mut screen).as_bool()
            || GetWindowRect(front, &mut at).is_err()
        {
            return false;
        }
        let all = screen.rcMonitor;
        IsZoomed(front).as_bool()
            || (at.left <= all.left && at.top <= all.top && at.right >= all.right && at.bottom >= all.bottom)
    }
}

/// The user's wallpaper: the file they picked, or Windows' own JPEG or PNG copy of it.
fn picture(copy: bool) -> Option<PathBuf> {
    if copy {
        return Some(PathBuf::from(std::env::var_os("APPDATA")?).join(r"Microsoft\Windows\Themes\TranscodedWallpaper"));
    }
    let mut path = [0u16; 260];
    // SAFETY: the buffer is as long as we say and outlives the call.
    unsafe {
        let to = Some(path.as_mut_ptr().cast());
        SystemParametersInfoW(SPI_GETDESKWALLPAPER, path.len() as u32, to, Default::default()).ok()?;
    }
    let end = path.iter().position(|c| *c == 0)?;
    (end > 0).then(|| PathBuf::from(String::from_utf16_lossy(&path[..end])))
}

/// Changes whenever the wallpaper does, also when a new picture takes the old one's name.
fn stamp() -> Option<(PathBuf, Option<SystemTime>)> {
    let path = picture(false)?;
    let when = std::fs::metadata(&path).and_then(|m| m.modified()).ok();
    Some((path, when))
}

/// The wallpaper's bytes for the page to draw; empty when the desktop is a plain colour.
#[tauri::command]
pub async fn paper(copy: bool) -> tauri::ipc::Response {
    tauri::ipc::Response::new(picture(copy).and_then(|p| std::fs::read(p).ok()).unwrap_or_default())
}

type Rect = (i32, i32, i32, i32);

// ponytail: the main screen only; one window per screen when someone asks
fn screen(app: &AppHandle) -> Option<Rect> {
    let m = app.primary_monitor().ok()??;
    let (at, size) = (m.position(), m.size());
    Some((at.x, at.y, size.width as i32, size.height as i32))
}

// Tauri's own copy of the windows crate is a different version, hence the new HWND.
fn handle(win: &WebviewWindow) -> std::result::Result<HWND, String> {
    win.hwnd().map(|h| HWND(h.0)).map_err(|e| e.to_string())
}

fn clear(app: &AppHandle) {
    for label in [WALL, KEYS] {
        if let Some(win) = app.get_webview_window(label) {
            let _ = win.destroy();
        }
    }
}

fn build(app: &AppHandle, at: Rect) -> std::result::Result<&'static str, String> {
    let make = |label, page: &str| {
        WebviewWindowBuilder::new(app, label, WebviewUrl::App(page.into()))
            .title("Halftone wallpaper")
            .decorations(false)
            .shadow(false)
            .resizable(false)
            .skip_taskbar(true)
            .focused(false)
            .visible(false)
    };
    let work = || {
        let wall = make(WALL, "wall.html").build().map_err(|e| e.to_string())?;
        let found = settle(handle(&wall)?, at).map_err(|e| format!("Windows would not let Halftone behind the icons ({e})"))?;
        // Stays hidden until the wallpaper's page says where it goes.
        make(KEYS, "mini.html?keys").transparent(true).always_on_bottom(true).build().map_err(|e| e.to_string())?;
        Ok(found)
    };
    work().inspect_err(|_: &String| clear(app))
}

/// Whether both windows still live. Explorer takes them along when it restarts.
fn alive(app: &AppHandle) -> bool {
    [WALL, KEYS].iter().all(|label| {
        let hwnd = app.get_webview_window(label).and_then(|w| handle(&w).ok());
        // SAFETY: a plain question about a handle, valid or not.
        hwnd.is_some_and(|h| unsafe { IsWindow(Some(h)) }.as_bool())
    })
}

/// Looks after the wallpaper until it is turned off.
fn watch(app: AppHandle, turn: u32, mut at: Rect) {
    let (mut paper, mut rest) = (stamp(), false);
    loop {
        std::thread::sleep(Duration::from_secs(1));
        if TURN.load(Ordering::Relaxed) != turn {
            return;
        }
        let Some(now) = screen(&app) else { continue };
        if now != at || !alive(&app) {
            // The screen changed or Explorer restarted; a desktop that is not back yet gets another try.
            clear(&app);
            if build(&app, now).is_ok() {
                (at, rest) = (now, false);
            }
            continue;
        }
        if covered() != rest {
            rest = !rest;
            let _ = app.emit("wall-rest", rest);
        }
        let fresh = stamp();
        if fresh != paper {
            paper = fresh;
            let _ = app.emit("wall-paper", ());
        }
    }
}

/// Whether the wallpaper is on; the widget stays away meanwhile.
pub fn on() -> bool {
    TURN.load(Ordering::Relaxed) % 2 == 1
}

/// Turns the wallpaper on or off. Async, because making a window from a plain command locks up on Windows.
#[tauri::command]
pub async fn wallpaper(app: AppHandle, on: bool) -> std::result::Result<String, String> {
    if on == self::on() {
        return Ok(if on { "already on" } else { "" }.into());
    }
    let mut found = "";
    if on {
        let at = screen(&app).ok_or("no screen found")?;
        found = build(&app, at)?;
        let turn = TURN.fetch_add(1, Ordering::Relaxed) + 1;
        let app = app.clone();
        std::thread::spawn(move || watch(app, turn, at));
    } else {
        TURN.fetch_add(1, Ordering::Relaxed);
        clear(&app);
    }
    crate::settle_widget(&app);
    Ok(found.into())
}

/// Puts the buttons where the wallpaper's page has left room for them, in screen pixels from its corner.
#[tauri::command]
pub async fn wall_keys(app: AppHandle, x: i32, y: i32, wide: u32, high: u32) -> std::result::Result<(), String> {
    let (Some(keys), Some(at)) = (app.get_webview_window(KEYS), screen(&app)) else { return Ok(()) };
    let words = |e: tauri::Error| e.to_string();
    if keys.is_visible().map_err(words)? {
        let _ = app.emit("wall-keys", false);
        std::thread::sleep(Duration::from_millis(260)); // the page fades out before it moves
    }
    keys.set_size(PhysicalSize::new(wide, high)).map_err(words)?;
    keys.set_position(PhysicalPosition::new(at.0 + x, at.1 + y)).map_err(words)?;
    let hwnd = handle(&keys)?;
    perch(hwnd).map_err(|e| e.to_string())?;
    keys.show().map_err(words)?;
    perch(hwnd).map_err(|e| e.to_string())?; // showing it writes the window's styles afresh
    let _ = app.emit("wall-keys", true);
    Ok(())
}
