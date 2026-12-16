use std::path::Path;
use tauri::{AppHandle, Manager};
use tauri_plugin_opener::OpenerExt;

const ORCA_APP_MISSING: &str = "orca-app-missing";
const MODEL_FOLDER_FAILED: &str = "model-folder-failed";

pub fn validate_orca_app_path(path: &Path) -> Result<(), &'static str> {
    let is_app = path.extension().is_some_and(|ext| ext == "app");
    (is_app && path.is_dir())
        .then_some(())
        .ok_or(ORCA_APP_MISSING)
}

#[tauri::command]
pub fn open_orca_app(app: AppHandle, path: &str) -> Result<(), String> {
    let path = Path::new(path);
    validate_orca_app_path(path).map_err(str::to_owned)?;
    app.opener()
        .open_path(path.to_string_lossy(), None::<&str>)
        .map_err(|_| ORCA_APP_MISSING.to_owned())
}

#[tauri::command]
pub fn open_models_folder(app: AppHandle) -> Result<(), String> {
    let dir = app
        .path()
        .data_dir()
        .map_err(|_| MODEL_FOLDER_FAILED.to_owned())?
        .join("character-room")
        .join("models");
    std::fs::create_dir_all(&dir).map_err(|_| MODEL_FOLDER_FAILED.to_owned())?;
    app.opener()
        .open_path(dir.to_string_lossy(), None::<&str>)
        .map_err(|_| MODEL_FOLDER_FAILED.to_owned())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::io;
    use std::path::PathBuf;

    fn temp_dir(name: &str) -> io::Result<PathBuf> {
        let dir = std::env::temp_dir().join(format!("camerin-open-{}-{name}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir)?;
        Ok(dir)
    }

    #[test]
    fn app_folder_passes() -> io::Result<()> {
        let dir = temp_dir("pass")?;
        let app = dir.join("X.app");
        fs::create_dir(&app)?;
        let result = validate_orca_app_path(&app);
        fs::remove_dir_all(&dir)?;
        assert_eq!(result, Ok(()));
        Ok(())
    }

    #[test]
    fn non_app_missing_and_file_named_app_are_rejected() -> io::Result<()> {
        let dir = temp_dir("reject")?;
        let txt = dir.join("X.txt");
        fs::write(&txt, "")?;
        let file_app = dir.join("F.app");
        fs::write(&file_app, "")?;
        let folder_txt = dir.join("D.txt");
        fs::create_dir(&folder_txt)?;
        let missing = dir.join("Missing.app");
        let results = [&txt, &file_app, &folder_txt, &missing].map(|p| validate_orca_app_path(p));
        fs::remove_dir_all(&dir)?;
        for result in results {
            assert_eq!(result, Err("orca-app-missing"));
        }
        Ok(())
    }
}
