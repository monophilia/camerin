use tauri::menu::{Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::tray::TrayIconBuilder;
use tauri::{App, AppHandle, Emitter, Manager, WindowEvent};

const MAIN_WINDOW: &str = "main";
const TRAY_ID: &str = "main";
const TRAY_SHORT_LABEL: &str = "部屋";
const MENU_TRAY_OPEN: &str = "tray-open";
const MENU_TRAY_CLOSE: &str = "tray-close";
const MENU_TRAY_QUIT: &str = "tray-quit";
const MENU_APP_QUIT: &str = "app-quit";

fn emit_event<S: serde::Serialize + Clone>(app: &AppHandle, name: &str, payload: S) {
    if let Err(error) = app.emit(name, payload) {
        eprintln!("camerin: emit {name}: {error}");
    }
}

pub fn emit_second_instance(app: &AppHandle) {
    emit_event(app, "second-instance", ());
}

fn quit(app: &AppHandle) {
    crate::sidecar::stop(app);
    app.exit(0);
}

fn on_menu_event(app: &AppHandle, id: &str) {
    match id {
        MENU_TRAY_OPEN => emit_event(app, "tray-command", "open"),
        MENU_TRAY_CLOSE => emit_event(app, "tray-command", "close"),
        MENU_TRAY_QUIT => quit(app),
        MENU_APP_QUIT => emit_event(app, "close-requested", ()),
        _ => {}
    }
}

pub fn setup_desktop_shell(app: &mut App) -> tauri::Result<()> {
    let handle = app.handle();

    let tray_menu = Menu::with_items(
        handle,
        &[
            &MenuItem::with_id(handle, MENU_TRAY_OPEN, "お部屋を開く", true, None::<&str>)?,
            &MenuItem::with_id(
                handle,
                MENU_TRAY_CLOSE,
                "お部屋を閉じる",
                true,
                None::<&str>,
            )?,
            &PredefinedMenuItem::separator(handle)?,
            &MenuItem::with_id(handle, MENU_TRAY_QUIT, "終了", true, None::<&str>)?,
        ],
    )?;
    let tray = TrayIconBuilder::with_id(TRAY_ID)
        .title(TRAY_SHORT_LABEL)
        .menu(&tray_menu);
    let tray = match handle.default_window_icon() {
        Some(icon) => tray.icon(icon.clone()),
        None => tray,
    };
    tray.build(handle)?;

    let app_menu = Menu::with_items(
        handle,
        &[
            &Submenu::with_items(
                handle,
                "Camerin",
                true,
                &[&MenuItem::with_id(
                    handle,
                    MENU_APP_QUIT,
                    "Camerin を終了",
                    true,
                    Some("CmdOrCtrl+Q"),
                )?],
            )?,
            &Submenu::with_items(
                handle,
                "編集",
                true,
                &[
                    &PredefinedMenuItem::undo(handle, None)?,
                    &PredefinedMenuItem::redo(handle, None)?,
                    &PredefinedMenuItem::separator(handle)?,
                    &PredefinedMenuItem::cut(handle, None)?,
                    &PredefinedMenuItem::copy(handle, None)?,
                    &PredefinedMenuItem::paste(handle, None)?,
                    &PredefinedMenuItem::select_all(handle, None)?,
                ],
            )?,
        ],
    )?;
    app.set_menu(app_menu)?;
    app.on_menu_event(|app, event| on_menu_event(app, event.id().as_ref()));

    let window = app
        .get_webview_window(MAIN_WINDOW)
        .ok_or(tauri::Error::WindowNotFound)?;
    let window_handle = handle.clone();
    window.on_window_event(move |event| {
        if let WindowEvent::CloseRequested { api, .. } = event {
            api.prevent_close();
            emit_event(&window_handle, "close-requested", ());
        }
    });
    Ok(())
}

fn main_window(app: &AppHandle) -> Result<tauri::WebviewWindow, String> {
    app.get_webview_window(MAIN_WINDOW)
        .ok_or_else(|| "window-missing".to_owned())
}

#[tauri::command]
pub fn set_tray_title(app: AppHandle, title: &str) -> Result<(), String> {
    let tray = app
        .tray_by_id(TRAY_ID)
        .ok_or_else(|| "tray-missing".to_owned())?;
    tray.set_title(Some(title))
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub fn show_window(app: AppHandle, focus: bool) -> Result<(), String> {
    let window = main_window(&app)?;
    window.show().map_err(|error| error.to_string())?;
    focus
        .then(|| window.set_focus())
        .transpose()
        .map(|_| ())
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub fn hide_window(app: AppHandle) -> Result<(), String> {
    main_window(&app)?.hide().map_err(|error| error.to_string())
}

#[tauri::command]
pub fn quit_app(app: AppHandle) {
    quit(&app);
}
