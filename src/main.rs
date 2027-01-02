#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod account;
mod audio;
mod desk;
mod discord;
mod media;
mod share;
mod startup;
mod update;
mod volume;

use std::sync::{
    atomic::{AtomicBool, AtomicU32, Ordering},
    Mutex,
};
use tauri::{AppHandle, Emitter, Manager, PhysicalPosition, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent};
use webview2_com::Microsoft::Web::WebView2::Win32::{ICoreWebView2_19, COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL};
use windows_core::Interface;
use windows::Win32::{
    Foundation::HWND,
    Graphics::Dwm::{DwmSetWindowAttribute, DWMWA_TRANSITIONS_FORCEDISABLED},
    UI::WindowsAndMessaging::{
        GetWindowLongPtrW, SetWindowLongPtrW, GWL_EXSTYLE, WS_EX_APPWINDOW, WS_EX_TOOLWINDOW,
    },
};

/// Whether minimizing brings up the desktop widget. The main page says so once it has read its settings.
static WIDGET: AtomicBool = AtomicBool::new(false);
/// Whether the widget stays over every app instead of on the desktop.
static OVER: AtomicBool = AtomicBool::new(false);
/// Where the widget stood when it was last taken down.
static SPOT: Mutex<Option<PhysicalPosition<i32>>> = Mutex::new(None);
/// Held while the widget is being made, so there is never a second one.
static MAKING: Mutex<()> = Mutex::new(());
/// Whether the main window is minimized, so its page hears of each change once.
static DOWN: AtomicBool = AtomicBool::new(false);
/// Counts the widget's comings and goings; odd while it is out. A late hide checks that nothing changed meanwhile.
static TURN: AtomicU32 = AtomicU32::new(0);

/// The widget's page fades itself. Windows' own fade leaves half of a see-through window frozen on
/// screen, so it is switched off, and the window only goes once the page has nothing left to show.
fn widget(mini: WebviewWindow, out: bool) {
    let turn = TURN.load(Ordering::Relaxed);
    if out == (turn % 2 == 1) {
        return; // a plain resize
    }
    TURN.store(turn + 1, Ordering::Relaxed);
    if out {
        doze(&mini, false);
        plain(&mini);
        let _ = mini.show();
        plain(&mini); // showing it writes the window's styles afresh
        let _ = mini.emit("widget", true);
        return;
    }
    let _ = mini.emit("widget", false);
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_millis(500));
        if TURN.load(Ordering::Relaxed) == turn + 1 {
            let _ = mini.hide();
            doze(&mini, true);
            settle_widget(mini.app_handle()); // and away with it, if it was turned off
        }
    });
}

/// Whether the widget has a use at all. A page costs memory also while it is hidden.
fn wanted() -> bool {
    WIDGET.load(Ordering::Relaxed) && !desk::on()
}

/// Makes the widget, hidden. Never from the main thread: making a window there locks up on Windows.
fn make_widget(app: &AppHandle) -> tauri::Result<()> {
    let _one = MAKING.lock().unwrap();
    if !wanted() || app.get_webview_window("mini").is_some() {
        return Ok(());
    }
    let over = OVER.load(Ordering::Relaxed);
    let mini = WebviewWindowBuilder::new(app, "mini", WebviewUrl::App("mini.html".into()))
        .title("Halftone widget")
        .inner_size(440.0, 120.0)
        .visible(false)
        .focused(false)
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .always_on_top(over)
        .always_on_bottom(!over)
        .skip_taskbar(true)
        .resizable(false)
        .maximizable(false)
        .build()?;
    doze(&mini, true);
    let spot = *SPOT.lock().unwrap();
    match spot {
        Some(at) => mini.set_position(at),
        None => dock(&mini),
    }
}

/// Whether this window has a use for the sound right now. The main one always has: it draws the song's print, also while minimized.
pub fn hears(label: &str) -> bool {
    match label {
        "mini" => TURN.load(Ordering::Relaxed) % 2 == 1,
        "wall" | "keys" => desk::seen(),
        _ => true,
    }
}

/// Tells the browser inside the window that nobody sees it, which it does not find out by itself: it stops drawing
/// and gives memory back. Music and everything else that is not a picture goes on.
fn doze(win: &WebviewWindow, away: bool) {
    let _ = win.with_webview(move |view| {
        let controller = view.controller();
        // SAFETY: the controller is alive for this call, which runs on the thread it belongs to.
        unsafe {
            let _ = controller.SetIsVisible(!away);
            // Older WebView2 versions do not know levels, and simply keep their memory.
            if let Ok(page) = controller.CoreWebView2().and_then(|p| p.cast::<ICoreWebView2_19>()) {
                let _ = page.SetMemoryUsageTargetLevel(COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL(i32::from(away)));
            }
        }
    });
}

/// No Windows animation, no taskbar preview and no place in Alt+Tab.
fn plain(mini: &WebviewWindow) {
    let Ok(hwnd) = mini.hwnd() else { return };
    let hwnd = HWND(hwnd.0); // Tauri's own copy of the windows crate is a different version
    let off = 1i32; // a Win32 BOOL
    // SAFETY: hwnd is our own live window, and `off` outlives the call that reads its four bytes.
    unsafe {
        let _ = DwmSetWindowAttribute(hwnd, DWMWA_TRANSITIONS_FORCEDISABLED, (&raw const off).cast(), 4);
        let style = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
        SetWindowLongPtrW(hwnd, GWL_EXSTYLE, (style | WS_EX_TOOLWINDOW.0 as isize) & !(WS_EX_APPWINDOW.0 as isize));
    }
}

/// The widget is out while Halftone is minimized, unless it is turned off or the wallpaper has its place.
/// It only exists while one of those could bring it up.
fn settle_widget(app: &AppHandle) {
    let Some(main) = app.get_webview_window("main") else { return };
    let Some(mini) = app.get_webview_window("mini") else {
        if wanted() {
            let app = app.clone();
            std::thread::spawn(move || {
                if make_widget(&app).is_ok() && app.get_webview_window("mini").is_some() {
                    settle_widget(&app);
                }
            });
        }
        return;
    };
    if !wanted() && TURN.load(Ordering::Relaxed) % 2 == 0 {
        *SPOT.lock().unwrap() = mini.outer_position().ok();
        let _ = mini.destroy();
        return;
    }
    widget(mini, wanted() && main.is_minimized().unwrap_or(false));
}

/// Whether the widget is out, for its page to ask when it has just been made.
#[tauri::command]
fn widget_out() -> bool {
    TURN.load(Ordering::Relaxed) % 2 == 1
}

#[tauri::command]
fn window(app: tauri::AppHandle, action: &str) -> tauri::Result<()> {
    if action == "restore" {
        open(&app);
    }
    let Some(main) = app.get_webview_window("main") else {
        return Ok(());
    };
    if let Some(place) = action.strip_prefix("widget-") {
        WIDGET.store(place != "off", Ordering::Relaxed);
        OVER.store(place == "top", Ordering::Relaxed);
        settle_widget(&app); // Halftone may have started minimized
        let Some(mini) = app.get_webview_window("mini").filter(|_| wanted()) else {
            return Ok(()); // none yet, and a new one is made at the right level
        };
        // Leave one level before taking the other: Windows keeps a window on only one of them.
        if place == "top" {
            mini.set_always_on_bottom(false)?;
            return mini.set_always_on_top(true);
        }
        mini.set_always_on_top(false)?;
        return mini.set_always_on_bottom(true);
    }
    match action {
        "minimize" => main.minimize(),
        "maximize" if main.is_maximized()? => main.unmaximize(),
        "maximize" => main.maximize(),
        "fullscreen" => main.set_fullscreen(!main.is_fullscreen()?),
        "focus-on" => main.set_fullscreen(true),
        "focus-off" => main.set_fullscreen(false),
        "close" => {
            leave(&app);
            Ok(())
        }
        _ => Ok(()),
    }
}

fn bring_back(main: &WebviewWindow) -> tauri::Result<()> {
    main.show()?;
    main.unminimize()?;
    main.set_focus()
}

/// Halftone itself, as tauri.conf.json describes it. Hidden at first.
fn make_main(app: &AppHandle) -> tauri::Result<WebviewWindow> {
    DOWN.store(false, Ordering::Relaxed);
    WebviewWindowBuilder::from_config(app, &app.config().app.windows[0])?.build()
}

/// Brings Halftone forward, or back to life when only its wallpaper was running.
fn open(app: &AppHandle) {
    let app = app.clone();
    // Not from the main thread: making a window there locks up on Windows.
    std::thread::spawn(move || {
        let _one = MAKING.lock().unwrap();
        let main = app.get_webview_window("main").map_or_else(|| make_main(&app), Ok);
        if let Ok(main) = main {
            let _ = bring_back(&main);
        }
    });
}

/// Closing Halftone: the wallpaper stays when it is on, everything else ends. A waiting update goes in first.
fn leave(app: &AppHandle) {
    let main = app.get_webview_window("main").filter(|_| desk::on() && !update::waiting(app));
    let Some(main) = main else { return update::quit(app) };
    media::own(String::new(), 0.0, 0.0, false); // its player goes with the page
    *app.state::<discord::Discord>().0.lock().unwrap() = None; // and so does the status on Discord
    let _ = main.destroy();
}

/// Where the widget waits, measured from the main window's top-left corner in page pixels.
#[tauri::command]
fn widget_at(app: tauri::AppHandle) -> Option<(f64, f64)> {
    let (main, mini) = (app.get_webview_window("main")?, app.get_webview_window("mini")?);
    let (from, to, scale) = (main.inner_position().ok()?, mini.outer_position().ok()?, main.scale_factor().ok()?);
    Some((f64::from(to.x - from.x) / scale, f64::from(to.y - from.y) / scale))
}

/// Bottom-right corner of the primary screen, clear of the taskbar.
fn dock(mini: &WebviewWindow) -> tauri::Result<()> {
    if let Some(m) = mini.primary_monitor()? {
        let (screen, origin, size) = (m.size(), m.position(), mini.outer_size()?);
        // ponytail: assumes a normal bottom taskbar (48px); the widget is draggable if yours differs
        let gap = |px: f64| (px * m.scale_factor()) as i32;
        mini.set_position(tauri::PhysicalPosition::new(
            origin.x + screen.width as i32 - size.width as i32 - gap(16.0),
            origin.y + screen.height as i32 - size.height as i32 - gap(64.0),
        ))?;
    }
    Ok(())
}

fn main() {
    tauri::Builder::default()
        // First of all: opening Halftone while it runs brings the running one forward.
        .plugin(tauri_plugin_single_instance::init(|app, args, _| {
            if !args.iter().any(|a| a == startup::QUIET || a == startup::WALL) {
                open(app);
            }
        }))
        .manage(media::Cover::default())
        .manage(discord::Discord::default())
        .manage(update::Ready::default())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .invoke_handler(tauri::generate_handler![
            window,
            widget_at,
            widget_out,
            desk::wallpaper,
            desk::wall_keys,
            desk::paper,
            desk::wall_screens,
            share::save_card,
            share::show_cards,
            startup::startup,
            media::cover,
            media::control,
            media::own,
            account::open,
            account::sign_in,
            account::sign_cancel,
            account::copied_id,
            account::token,
            account::spotify_dbrts,
            discord::presence,
            update::update_find,
            update::update_now,
            volume::volume
        ])
        .setup(|app| {
            let started = |flag| std::env::args().any(|a| a == flag);
            if started(startup::WALL) {
                let app = app.handle().clone();
                tauri::async_runtime::spawn(async move {
                    if desk::wallpaper(app.clone(), true).await.is_err() && app.get_webview_window("main").is_none() {
                        app.exit(1); // nothing to show, so nothing to stay for
                    }
                });
            } else {
                let main = make_main(app.handle())?;
                if started(startup::QUIET) {
                    main.minimize()?;
                } else {
                    main.show()?;
                }
            }
            let (a, b) = (app.handle().clone(), app.handle().clone());
            std::thread::spawn(move || media::follow(a));
            std::thread::spawn(move || audio::listen(b));
            Ok(())
        })
        .on_window_event(|win, event| {
            if win.label() != "main" {
                return;
            }
            match event {
                // Windows reports minimize and restore as resizes.
                WindowEvent::Resized(_) => {
                    let down = win.is_minimized().unwrap_or(false);
                    if DOWN.swap(down, Ordering::Relaxed) != down {
                        if let Some(main) = win.app_handle().get_webview_window("main") {
                            doze(&main, down);
                        }
                        let _ = win.emit_to("main", "away", down);
                    }
                    settle_widget(win.app_handle());
                }
                // The hidden widget would otherwise keep the process alive.
                WindowEvent::CloseRequested { api, .. } => {
                    api.prevent_close();
                    leave(win.app_handle());
                }
                _ => {}
            }
        })
        .build(tauri::generate_context!())
        .expect("could not start Halftone")
        .run(|_, event| {
            // The wallpaper's windows come and go with Explorer. Halftone only ever ends itself, in `update::quit`.
            if let tauri::RunEvent::ExitRequested { code: None, api, .. } = event {
                api.prevent_exit();
            }
        });
}
