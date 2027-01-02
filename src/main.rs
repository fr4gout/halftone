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

use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use tauri::{Emitter, Manager, WebviewWindow, WindowEvent};
use windows::Win32::{
    Foundation::HWND,
    Graphics::Dwm::{DwmSetWindowAttribute, DWMWA_TRANSITIONS_FORCEDISABLED},
    UI::WindowsAndMessaging::{
        GetWindowLongPtrW, SetWindowLongPtrW, GWL_EXSTYLE, WS_EX_APPWINDOW, WS_EX_TOOLWINDOW,
    },
};

/// Whether minimizing brings up the desktop widget.
static WIDGET: AtomicBool = AtomicBool::new(true);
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
fn settle_widget(app: &tauri::AppHandle) {
    let (Some(main), Some(mini)) = (app.get_webview_window("main"), app.get_webview_window("mini")) else {
        return;
    };
    let down = main.is_minimized().unwrap_or(false);
    widget(mini, down && WIDGET.load(Ordering::Relaxed) && !desk::on());
}

#[tauri::command]
fn window(app: tauri::AppHandle, action: &str) -> tauri::Result<()> {
    let Some(main) = app.get_webview_window("main") else {
        return Ok(());
    };
    if let Some(place) = action.strip_prefix("widget-") {
        WIDGET.store(place != "off", Ordering::Relaxed);
        let Some(mini) = app.get_webview_window("mini") else {
            return Ok(());
        };
        settle_widget(&app); // Halftone may have started minimized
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
        "restore" => bring_back(&main),
        "close" => {
            update::quit(&app);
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
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            if let Some(main) = app.get_webview_window("main") {
                let _ = bring_back(&main);
            }
        }))
        .manage(media::Cover::default())
        .manage(discord::Discord::default())
        .manage(update::Ready::default())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .invoke_handler(tauri::generate_handler![
            window,
            widget_at,
            desk::wallpaper,
            desk::wall_keys,
            desk::paper,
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
            if let Some(mini) = app.get_webview_window("mini") {
                dock(&mini)?;
            }
            if let Some(main) = app.get_webview_window("main") {
                if std::env::args().any(|a| a == startup::QUIET) {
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
                        let _ = win.emit_to("main", "away", down);
                    }
                    settle_widget(win.app_handle());
                }
                // The hidden widget would otherwise keep the process alive.
                WindowEvent::CloseRequested { .. } => update::quit(win.app_handle()),
                _ => {}
            }
        })
        .run(tauri::generate_context!())
        .expect("could not start Halftone");
}
