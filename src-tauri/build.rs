const APP_COMMANDS: &[&str] = &[
    "platform_info",
    "set_tray_title",
    "show_window",
    "hide_window",
    "quit_app",
    "open_orca_app",
    "open_models_folder",
    "load_connection",
    "save_connection",
    "relay_endpoint",
];

fn main() {
    let attributes = tauri_build::Attributes::new()
        .app_manifest(tauri_build::AppManifest::new().commands(APP_COMMANDS));
    if let Err(error) = tauri_build::try_build(attributes) {
        eprintln!("camerin: {error}");
        std::process::exit(1);
    }
}
