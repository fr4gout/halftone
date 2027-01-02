//! The live wallpaper: a window of our own placed inside Explorer's desktop, under the icons.
//! Windows has no official way to do this. Everyone asks Progman, the desktop's window, for its
//! wallpaper layer with an undocumented message and moves in. Since Windows 11 24H2 the icons and the
//! wallpaper are both children of Progman; before that the wallpaper layer was a window of its own.
//! One window covers all screens, and its page draws a picture for each: a window per screen would cost a browser process each.

use std::{
    path::PathBuf,
    sync::atomic::{AtomicBool, AtomicU32, Ordering},
    time::{Duration, SystemTime},
};
use tauri::{AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, WebviewUrl, WebviewWindow, WebviewWindowBuilder};
use windows::{
    core::{w, Result, BOOL, PCWSTR, PWSTR},
    Win32::{
        Foundation::{COLORREF, E_FAIL, HWND, LPARAM, POINT, RECT, WPARAM},
        Graphics::{
            Dwm::{DwmGetWindowAttribute, DWMWA_CLOAKED},
            Gdi::{GetMonitorInfoW, MapWindowPoints, MonitorFromWindow, MONITORINFO, MONITOR_DEFAULTTONULL},
        },
        System::Com::{CoCreateInstance, CoInitializeEx, CoTaskMemFree, CLSCTX_ALL, COINIT_MULTITHREADED},
        UI::{
            Shell::{DesktopWallpaper, IDesktopWallpaper, DWPOS_SPAN},
            WindowsAndMessaging::{
                EnumWindows, FindWindowExW, FindWindowW, GetClassNameW, GetForegroundWindow, GetWindowLongPtrW, GetWindowRect,
                IsIconic, IsWindow, IsWindowVisible, IsZoomed,
                SendMessageTimeoutW, SetLayeredWindowAttributes, SetParent, SetWindowLongPtrW, SetWindowPos,
                SystemParametersInfoW, GWLP_HWNDPARENT, GWL_EXSTYLE, GWL_STYLE, HWND_BOTTOM, LWA_ALPHA, SMTO_NORMAL,
                SPI_GETDESKWALLPAPER, SWP_FRAMECHANGED, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE, SWP_SHOWWINDOW,
                WS_CHILD, WS_EX_APPWINDOW, WS_EX_LAYERED, WS_EX_NOACTIVATE, WS_EX_NOREDIRECTIONBITMAP,
                WS_EX_TOOLWINDOW, WS_EX_TRANSPARENT, WS_POPUP,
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
/// Whether something covers it completely, on every screen.
static REST: AtomicBool = AtomicBool::new(false);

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

/// A place on the screen: left, top, width and height.
type Rect = (i32, i32, i32, i32);

/// The screen that `win` hides completely: it is maximized there, or a full-screen app or game.
/// (Windows' own answer, SHQueryUserNotificationState, takes a desktop without a taskbar for a full-screen app.)
fn hides(win: HWND) -> Option<Rect> {
    // SAFETY: plain questions to Windows; a window that is gone answers no, and the buffers outlive their calls.
    unsafe {
        if !IsWindowVisible(win).as_bool() || IsIconic(win).as_bool() {
            return None;
        }
        let mut screen = MONITORINFO { cbSize: size_of::<MONITORINFO>() as u32, ..Default::default() };
        let mut at = RECT::default();
        GetMonitorInfoW(MonitorFromWindow(win, MONITOR_DEFAULTTONULL), &mut screen).ok().ok()?;
        GetWindowRect(win, &mut at).ok()?;
        let all = screen.rcMonitor;
        let full = at.left <= all.left && at.top <= all.top && at.right >= all.right && at.bottom >= all.bottom;
        // Overlays of recorders and graphics cards fill the screen too, but are see-through.
        let glass = (WS_EX_TRANSPARENT | WS_EX_LAYERED | WS_EX_TOOLWINDOW | WS_EX_NOREDIRECTIONBITMAP).0 as isize;
        let full = full && (GetForegroundWindow() == win || GetWindowLongPtrW(win, GWL_EXSTYLE) & glass == 0);
        if !full && !IsZoomed(win).as_bool() {
            return None;
        }
        // The desktop fills the screen as well, and never counts.
        let mut name = [0u16; 32];
        let long = GetClassNameW(win, &mut name) as usize;
        if matches!(String::from_utf16_lossy(&name[..long]).as_str(), "Progman" | "WorkerW") {
            return None;
        }
        // Apps put to sleep, and windows on another virtual desktop, still say that they are visible.
        let mut cloaked = 0u32;
        let _ = DwmGetWindowAttribute(win, DWMWA_CLOAKED, (&raw mut cloaked).cast(), 4);
        (cloaked == 0).then_some((all.left, all.top, all.right - all.left, all.bottom - all.top))
    }
}

/// For each screen, whether a window hides it completely.
fn covered(screens: &[Rect]) -> Vec<bool> {
    unsafe extern "system" fn each(win: HWND, found: LPARAM) -> BOOL {
        // SAFETY: `found` is the list below, which outlives EnumWindows and is used by nobody else meanwhile.
        unsafe { &mut *(found.0 as *mut Vec<Rect>) }.extend(hides(win));
        true.into()
    }
    let mut found: Vec<Rect> = Vec::new();
    // SAFETY: as said above.
    let _ = unsafe { EnumWindows(Some(each), LPARAM(&raw mut found as isize)) };
    screens.iter().map(|s| found.contains(s)).collect()
}

fn themes(name: &str) -> Option<PathBuf> {
    Some(PathBuf::from(std::env::var_os("APPDATA")?).join(r"Microsoft\Windows\Themes").join(name))
}

/// Text that Windows allocated for us.
fn take(text: PWSTR) -> String {
    // SAFETY: called only with fresh, zero-terminated strings from COM, which are ours to free.
    unsafe {
        let out = text.to_string().unwrap_or_default();
        CoTaskMemFree(Some(text.0 as _));
        out
    }
}

/// What the user has on each screen, and whether one picture runs across all of them.
struct Papers {
    /// The screen, the file the user picked, and Windows' own JPEG or PNG copy of it.
    each: Vec<(Rect, PathBuf, Option<PathBuf>)>,
    span: bool,
}

fn papers() -> Result<Papers> {
    // SAFETY: COM calls on an object made right here, on a thread that has just joined COM (or already had).
    unsafe {
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
        let desktop: IDesktopWallpaper = CoCreateInstance(&DesktopWallpaper, None, CLSCTX_ALL)?;
        let mut each = Vec::new();
        for i in 0..desktop.GetMonitorDevicePathCount()? {
            let id = windows::core::HSTRING::from(take(desktop.GetMonitorDevicePathAt(i)?));
            // Screens that were unplugged are still listed, without a place.
            let Ok(r) = desktop.GetMonitorRECT(&id) else { continue };
            let path = desktop.GetWallpaper(&id).map(take).unwrap_or_default();
            each.push(((r.left, r.top, r.right - r.left, r.bottom - r.top), PathBuf::from(path), i));
        }
        // With a picture of its own for each screen, Windows numbers the copies; the first keeps the plain name.
        let several = each.iter().any(|e| e.1 != each[0].1);
        let copy = |i| {
            let own = themes(&format!("Transcoded_{i:03}")).filter(|p| several && p.exists());
            own.or_else(|| themes("TranscodedWallpaper"))
        };
        let each = each.into_iter().map(|(at, path, i)| (at, path, copy(i))).collect();
        Ok(Papers { each, span: desktop.GetPosition()? == DWPOS_SPAN })
    }
}

/// The same picture on every screen, for when Windows does not answer in detail.
fn picture() -> Option<PathBuf> {
    let mut path = [0u16; 260];
    // SAFETY: the buffer is as long as we say and outlives the call.
    unsafe {
        let to = Some(path.as_mut_ptr().cast());
        SystemParametersInfoW(SPI_GETDESKWALLPAPER, path.len() as u32, to, Default::default()).ok()?;
    }
    let end = path.iter().position(|c| *c == 0)?;
    (end > 0).then(|| PathBuf::from(String::from_utf16_lossy(&path[..end])))
}

fn file(at: Rect, copy: bool) -> Option<PathBuf> {
    let found = papers().ok().and_then(|p| p.each.into_iter().find(|e| e.0 == at));
    match (found, copy) {
        (Some((_, path, _)), false) => Some(path),
        (Some((_, _, path)), true) => path,
        (None, false) => picture(),
        (None, true) => themes("TranscodedWallpaper"),
    }
}

/// Changes whenever a wallpaper does, also when a new picture takes the old one's name.
fn stamp(screens: &[Rect]) -> Vec<(Option<PathBuf>, Option<SystemTime>)> {
    let when = |p: &PathBuf| std::fs::metadata(p).and_then(|m| m.modified()).ok();
    screens.iter().map(|at| file(*at, false)).map(|p| (p.clone(), p.as_ref().and_then(when))).collect()
}

/// The bytes of one screen's wallpaper for the page to draw; empty when the desktop is a plain colour.
#[tauri::command]
pub async fn paper(app: AppHandle, screen: usize, copy: bool) -> tauri::ipc::Response {
    let path = screens(&app).get(screen).and_then(|at| file(*at, copy));
    tauri::ipc::Response::new(path.and_then(|p| std::fs::read(p).ok()).unwrap_or_default())
}

/// All screens, the main one first and the others from left to right.
fn screens(app: &AppHandle) -> Vec<Rect> {
    let place = |m: &tauri::Monitor| (m.position().x, m.position().y, m.size().width as i32, m.size().height as i32);
    let main = app.primary_monitor().ok().flatten().map(|m| place(&m));
    let mut all: Vec<Rect> = app.available_monitors().unwrap_or_default().iter().map(place).collect();
    all.sort_by_key(|at| (Some(*at) != main, *at));
    all
}

/// The smallest place that holds them all.
fn whole(screens: &[Rect]) -> Option<Rect> {
    let (x, y) = (screens.iter().map(|s| s.0).min()?, screens.iter().map(|s| s.1).min()?);
    let (right, low) = (screens.iter().map(|s| s.0 + s.2).max()?, screens.iter().map(|s| s.1 + s.3).max()?);
    Some((x, y, right - x, low - y))
}

/// For the page: each screen's place in the window, and whether one picture runs across all of them.
#[tauri::command]
pub async fn wall_screens(app: AppHandle) -> (Vec<Rect>, bool) {
    let mut all = screens(&app);
    let from = whole(&all).unwrap_or_default();
    all.iter_mut().for_each(|s| (s.0, s.1) = (s.0 - from.0, s.1 - from.1));
    (all, papers().is_ok_and(|p| p.span))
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
fn watch(app: AppHandle, turn: u32, mut at: Vec<Rect>) {
    let (mut paper, mut rest) = (stamp(&at), vec![false; at.len()]);
    loop {
        std::thread::sleep(Duration::from_secs(1));
        if TURN.load(Ordering::Relaxed) != turn {
            return;
        }
        let now = screens(&app);
        let Some(all) = whole(&now) else { continue };
        if now != at || !alive(&app) {
            // The screens changed or Explorer restarted; a desktop that is not back yet gets another try.
            clear(&app);
            if build(&app, all).is_ok() {
                (rest, paper) = (vec![false; now.len()], stamp(&now));
                at = now;
                REST.store(false, Ordering::Relaxed);
            }
            continue;
        }
        let hidden = covered(&at);
        if hidden != rest {
            REST.store(hidden.iter().all(|h| *h), Ordering::Relaxed);
            let _ = app.emit("wall-rest", &hidden);
            rest = hidden;
        }
        let fresh = stamp(&at);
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

/// Whether it is on and can be seen.
pub fn seen() -> bool {
    on() && !REST.load(Ordering::Relaxed)
}

/// Turns the wallpaper on or off. Async, because making a window from a plain command locks up on Windows.
#[tauri::command]
pub async fn wallpaper(app: AppHandle, on: bool) -> std::result::Result<String, String> {
    if on == self::on() {
        return Ok(if on { "already on" } else { "" }.into());
    }
    let mut found = "";
    if on {
        // Right after signing in, the desktop may still be on its way.
        let mut tries = if crate::startup::by_windows() { 30 } else { 1 };
        let at = loop {
            tries -= 1;
            let at = screens(&app);
            match whole(&at).ok_or("no screen found".into()).and_then(|all| build(&app, all)) {
                Ok(way) => found = way,
                Err(e) if tries == 0 => return Err(e),
                Err(_) => {
                    std::thread::sleep(Duration::from_secs(2));
                    continue;
                }
            }
            break at;
        };
        REST.store(false, Ordering::Relaxed);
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
    let (Some(keys), Some(at)) = (app.get_webview_window(KEYS), whole(&screens(&app))) else { return Ok(()) };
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn one_place_holds_all_screens() {
        assert_eq!(whole(&[(0, 0, 1920, 1080), (-1280, 200, 1280, 1024)]), Some((-1280, 0, 3200, 1224)));
        assert_eq!(whole(&[]), None);
    }

    /// Every screen has a place, and its wallpaper's file is really there.
    #[test]
    fn windows_answers() {
        let found = papers().unwrap();
        assert!(!found.each.is_empty());
        for (at, path, copy) in &found.each {
            println!("{at:?} {} copy {copy:?}", path.display());
            assert!(at.2 > 0 && (path.as_os_str().is_empty() || path.exists()));
        }
    }
}
