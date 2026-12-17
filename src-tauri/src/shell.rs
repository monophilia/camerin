use tauri::menu::{IsMenuItem, Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::tray::TrayIconBuilder;
use tauri::{App, AppHandle, Emitter, Manager, WindowEvent, Wry};

const MAIN_WINDOW: &str = "main";
const TRAY_ID: &str = "main";
const MENU_TRAY_OPEN: &str = "tray-open";
const MENU_TRAY_CLOSE: &str = "tray-close";
const MENU_TRAY_QUIT: &str = "tray-quit";
const MENU_APP_QUIT: &str = "app-quit";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Predefined {
    Hide,
    HideOthers,
    ShowAll,
    Undo,
    Redo,
    Cut,
    Copy,
    Paste,
    SelectAll,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Entry {
    Item {
        id: &'static str,
        label: &'static str,
        accelerator: Option<&'static str>,
    },
    Predefined(Predefined),
    Separator,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct SubmenuSpec {
    label: &'static str,
    entries: &'static [Entry],
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct TraySpec {
    title: &'static str,
    tooltip: Option<&'static str>,
    has_icon: bool,
    icon_as_template: bool,
}

const TRAY_SPEC: TraySpec = TraySpec {
    title: "",
    tooltip: Some("Camerin"),
    has_icon: true,
    icon_as_template: false,
};

const TRAY_ENTRIES: &[Entry] = &[
    Entry::Item {
        id: MENU_TRAY_OPEN,
        label: "お部屋を開く",
        accelerator: None,
    },
    Entry::Item {
        id: MENU_TRAY_CLOSE,
        label: "お部屋を閉じる",
        accelerator: None,
    },
    Entry::Separator,
    Entry::Item {
        id: MENU_TRAY_QUIT,
        label: "終了",
        accelerator: None,
    },
];

const APP_MENU: &[SubmenuSpec] = &[
    SubmenuSpec {
        label: "Camerin",
        entries: &[
            Entry::Predefined(Predefined::Hide),
            Entry::Predefined(Predefined::HideOthers),
            Entry::Predefined(Predefined::ShowAll),
            Entry::Separator,
            Entry::Item {
                id: MENU_APP_QUIT,
                label: "閉じる",
                accelerator: Some("CmdOrCtrl+Q"),
            },
        ],
    },
    SubmenuSpec {
        label: "編集",
        entries: &[
            Entry::Predefined(Predefined::Undo),
            Entry::Predefined(Predefined::Redo),
            Entry::Separator,
            Entry::Predefined(Predefined::Cut),
            Entry::Predefined(Predefined::Copy),
            Entry::Predefined(Predefined::Paste),
            Entry::Predefined(Predefined::SelectAll),
        ],
    },
];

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

fn build_entry(handle: &AppHandle, entry: &Entry) -> tauri::Result<Box<dyn IsMenuItem<Wry>>> {
    Ok(match *entry {
        Entry::Item {
            id,
            label,
            accelerator,
        } => Box::new(MenuItem::with_id(handle, id, label, true, accelerator)?),
        Entry::Separator => Box::new(PredefinedMenuItem::separator(handle)?),
        Entry::Predefined(kind) => Box::new(match kind {
            Predefined::Hide => PredefinedMenuItem::hide(handle, None)?,
            Predefined::HideOthers => PredefinedMenuItem::hide_others(handle, None)?,
            Predefined::ShowAll => PredefinedMenuItem::show_all(handle, None)?,
            Predefined::Undo => PredefinedMenuItem::undo(handle, None)?,
            Predefined::Redo => PredefinedMenuItem::redo(handle, None)?,
            Predefined::Cut => PredefinedMenuItem::cut(handle, None)?,
            Predefined::Copy => PredefinedMenuItem::copy(handle, None)?,
            Predefined::Paste => PredefinedMenuItem::paste(handle, None)?,
            Predefined::SelectAll => PredefinedMenuItem::select_all(handle, None)?,
        }),
    })
}

fn build_entries(
    handle: &AppHandle,
    entries: &[Entry],
) -> tauri::Result<Vec<Box<dyn IsMenuItem<Wry>>>> {
    entries
        .iter()
        .map(|entry| build_entry(handle, entry))
        .collect()
}

pub fn setup_desktop_shell(app: &mut App) -> tauri::Result<()> {
    let handle = app.handle();

    let tray_items = build_entries(handle, TRAY_ENTRIES)?;
    let tray_refs: Vec<&dyn IsMenuItem<Wry>> = tray_items.iter().map(AsRef::as_ref).collect();
    let tray_menu = Menu::with_items(handle, &tray_refs)?;
    let tray = TrayIconBuilder::with_id(TRAY_ID)
        .title(TRAY_SPEC.title)
        .menu(&tray_menu);
    let tray = match TRAY_SPEC.tooltip {
        Some(tooltip) => tray.tooltip(tooltip),
        None => tray,
    };
    let tray = match handle.default_window_icon() {
        Some(icon) if TRAY_SPEC.has_icon => {
            if TRAY_SPEC.icon_as_template {
                tray.icon_templated(icon.clone())
            } else {
                tray.icon(icon.clone())
            }
        }
        _ => tray,
    };
    tray.build(handle)?;

    let submenus = APP_MENU
        .iter()
        .map(|spec| {
            let items = build_entries(handle, spec.entries)?;
            let refs: Vec<&dyn IsMenuItem<Wry>> = items.iter().map(AsRef::as_ref).collect();
            Submenu::with_items(handle, spec.label, true, &refs)
        })
        .collect::<tauri::Result<Vec<_>>>()?;
    let submenu_refs: Vec<&dyn IsMenuItem<Wry>> = submenus
        .iter()
        .map(|submenu| submenu as &dyn IsMenuItem<Wry>)
        .collect();
    let app_menu = Menu::with_items(handle, &submenu_refs)?;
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

#[cfg(test)]
mod tests {
    use super::*;

    fn labels(entries: &[Entry]) -> Vec<&'static str> {
        entries
            .iter()
            .filter_map(|entry| match entry {
                Entry::Item { label, .. } => Some(*label),
                _ => None,
            })
            .collect()
    }

    #[test]
    fn app_menu_first_submenu_has_hide_items_and_close_label() {
        assert_eq!(
            APP_MENU[0].entries,
            &[
                Entry::Predefined(Predefined::Hide),
                Entry::Predefined(Predefined::HideOthers),
                Entry::Predefined(Predefined::ShowAll),
                Entry::Separator,
                Entry::Item {
                    id: MENU_APP_QUIT,
                    label: "閉じる",
                    accelerator: Some("CmdOrCtrl+Q"),
                },
            ]
        );
    }

    #[test]
    fn edit_submenu_keeps_order() {
        assert_eq!(APP_MENU[1].label, "編集");
        assert_eq!(
            APP_MENU[1].entries,
            &[
                Entry::Predefined(Predefined::Undo),
                Entry::Predefined(Predefined::Redo),
                Entry::Separator,
                Entry::Predefined(Predefined::Cut),
                Entry::Predefined(Predefined::Copy),
                Entry::Predefined(Predefined::Paste),
                Entry::Predefined(Predefined::SelectAll),
            ]
        );
    }

    #[test]
    fn tray_uses_app_icon_without_template_and_empty_initial_title() {
        assert_eq!(
            TRAY_SPEC,
            TraySpec {
                title: "",
                tooltip: Some("Camerin"),
                has_icon: true,
                icon_as_template: false,
            }
        );
    }

    #[test]
    fn tray_menu_keeps_entries() {
        assert_eq!(
            labels(TRAY_ENTRIES),
            ["お部屋を開く", "お部屋を閉じる", "終了"]
        );
    }
}
