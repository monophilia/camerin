use serde::Serialize;

#[derive(Serialize)]
pub struct PlatformInfo {
    kind: &'static str,
}

fn platform_kind() -> &'static str {
    if cfg!(desktop) {
        "desktop"
    } else {
        "mobile"
    }
}

#[tauri::command]
fn platform_info() -> PlatformInfo {
    PlatformInfo {
        kind: platform_kind(),
    }
}

fn build() -> tauri::Builder<tauri::Wry> {
    let builder = tauri::Builder::default();
    #[cfg(desktop)]
    let builder = builder
        .plugin(tauri_plugin_single_instance::init(|_app, _args, _cwd| {}))
        .plugin(tauri_plugin_shell::init());
    builder
        .plugin(tauri_plugin_http::init())
        .plugin(tauri_plugin_websocket::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![platform_info])
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    if let Err(error) = build().run(tauri::generate_context!()) {
        eprintln!("camerin: {error}");
        std::process::exit(1);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn platform_info_is_desktop_on_macos() {
        assert_eq!(platform_kind(), "desktop");
    }
}
