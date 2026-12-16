mod connection;
#[cfg(desktop)]
mod open;
#[cfg(desktop)]
mod presence;
#[cfg(desktop)]
mod shell;
#[cfg(desktop)]
mod sidecar;

use serde::Serialize;
#[cfg(desktop)]
use tauri::Manager;

#[derive(Serialize)]
pub struct PlatformInfo {
    kind: &'static str,
}

#[cfg(desktop)]
fn platform_kind() -> &'static str {
    "desktop"
}

#[cfg(not(desktop))]
fn platform_kind() -> &'static str {
    "mobile"
}

#[tauri::command]
fn platform_info() -> PlatformInfo {
    PlatformInfo {
        kind: platform_kind(),
    }
}

#[cfg(desktop)]
fn desktop_setup(app: &mut tauri::App) -> tauri::Result<()> {
    app.manage(sidecar::SidecarState::default());
    shell::setup_desktop_shell(app)?;
    presence::start_sampler(app.handle().clone());
    Ok(())
}

fn build() -> tauri::Builder<tauri::Wry> {
    let builder = tauri::Builder::default();
    #[cfg(desktop)]
    let builder = builder
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            shell::emit_second_instance(app);
        }))
        .plugin(tauri_plugin_shell::init())
        .setup(|app| Ok(desktop_setup(app)?));
    #[cfg(desktop)]
    let builder = builder.invoke_handler(tauri::generate_handler![
        platform_info,
        shell::set_tray_title,
        shell::show_window,
        shell::hide_window,
        shell::quit_app,
        open::open_orca_app,
        open::open_models_folder,
        connection::load_connection,
        connection::save_connection,
        connection::relay_endpoint
    ]);
    #[cfg(not(desktop))]
    let builder = builder.invoke_handler(tauri::generate_handler![
        platform_info,
        connection::load_connection,
        connection::save_connection,
        connection::relay_endpoint
    ]);
    builder
        .plugin(tauri_plugin_http::init())
        .plugin(tauri_plugin_websocket::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_opener::init())
}

fn handle_run_event(app: &tauri::AppHandle, event: &tauri::RunEvent) {
    #[cfg(desktop)]
    if let tauri::RunEvent::Exit = event {
        sidecar::stop(app);
    }
    #[cfg(target_os = "macos")]
    if let tauri::RunEvent::Reopen { .. } = event {
        shell::emit_second_instance(app);
    }
    #[cfg(not(target_os = "macos"))]
    let _ = (app, event);
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = match build().build(tauri::generate_context!()) {
        Ok(app) => app,
        Err(error) => {
            eprintln!("camerin: {error}");
            std::process::exit(1);
        }
    };
    app.run(|app, event| handle_run_event(app, &event));
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn platform_info_is_desktop_on_macos() {
        assert_eq!(platform_kind(), "desktop");
    }
}
