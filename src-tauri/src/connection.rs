use serde::{Deserialize, Serialize};
use std::fs;
use std::io::Write;
use std::os::unix::fs::OpenOptionsExt;
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager};

const CONNECTION_FILE: &str = "connection.json";
const CONNECTION_FILE_MODE: u32 = 0o600;
const TOKEN_LENGTH: usize = 43;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ConnectionMode {
    Local,
    Remote,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ConnectionConfig {
    pub mode: ConnectionMode,
    pub url: String,
    pub token: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RelayEndpoint {
    pub base_url: String,
    pub token: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum ConnectionFailure {
    #[serde(rename = "connection-invalid-url")]
    InvalidUrl,
    #[serde(rename = "connection-invalid-token")]
    InvalidToken,
    #[serde(rename = "connection-local-unsupported")]
    LocalUnsupported,
    #[serde(rename = "connection-io")]
    Io,
    #[serde(rename = "local-relay-failed")]
    LocalRelayFailed,
}

impl ConnectionFailure {
    pub fn code(self) -> &'static str {
        match self {
            Self::InvalidUrl => "connection-invalid-url",
            Self::InvalidToken => "connection-invalid-token",
            Self::LocalUnsupported => "connection-local-unsupported",
            Self::Io => "connection-io",
            Self::LocalRelayFailed => "local-relay-failed",
        }
    }
}

fn default_config() -> ConnectionConfig {
    ConnectionConfig {
        mode: ConnectionMode::Local,
        url: String::new(),
        token: String::new(),
    }
}

fn normalize_url(raw: &str) -> Result<String, ConnectionFailure> {
    let url = tauri::Url::parse(raw).map_err(|_| ConnectionFailure::InvalidUrl)?;
    let plain = matches!(url.scheme(), "http" | "https")
        && url.has_host()
        && url.username().is_empty()
        && url.password().is_none()
        && url.query().is_none()
        && url.fragment().is_none()
        && matches!(url.path(), "" | "/");
    plain
        .then(|| url.as_str().trim_end_matches('/').to_owned())
        .ok_or(ConnectionFailure::InvalidUrl)
}

fn is_valid_token(token: &str) -> bool {
    token.len() == TOKEN_LENGTH
        && token
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

pub fn validate_connection(
    config: &ConnectionConfig,
    local_supported: bool,
) -> Result<ConnectionConfig, ConnectionFailure> {
    match config.mode {
        ConnectionMode::Local => local_supported
            .then(default_config)
            .ok_or(ConnectionFailure::LocalUnsupported),
        ConnectionMode::Remote => {
            let url = normalize_url(&config.url)?;
            is_valid_token(&config.token)
                .then(|| ConnectionConfig {
                    mode: ConnectionMode::Remote,
                    url,
                    token: config.token.clone(),
                })
                .ok_or(ConnectionFailure::InvalidToken)
        }
    }
}

fn local_supported() -> bool {
    cfg!(desktop)
}

fn read_connection(
    path: &Path,
    local_supported: bool,
) -> Result<Option<ConnectionConfig>, ConnectionFailure> {
    match fs::read_to_string(path) {
        Ok(text) => serde_json::from_str(&text)
            .map(Some)
            .map_err(|_| ConnectionFailure::Io),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
            Ok(local_supported.then(default_config))
        }
        Err(_) => Err(ConnectionFailure::Io),
    }
}

fn io_failure<E>(_: E) -> ConnectionFailure {
    ConnectionFailure::Io
}

fn remove_if_present(path: &Path) -> std::io::Result<()> {
    match fs::remove_file(path) {
        Err(error) if error.kind() != std::io::ErrorKind::NotFound => Err(error),
        _ => Ok(()),
    }
}

fn write_owner_only(temp: &Path, bytes: &[u8]) -> std::io::Result<()> {
    remove_if_present(temp)?;
    let mut file = fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .mode(CONNECTION_FILE_MODE)
        .open(temp)?;
    file.write_all(bytes)?;
    file.sync_all()
}

fn write_connection(path: &Path, config: &ConnectionConfig) -> Result<(), ConnectionFailure> {
    let json = serde_json::to_vec_pretty(config).map_err(io_failure)?;
    let dir = path.parent().ok_or(ConnectionFailure::Io)?;
    fs::create_dir_all(dir).map_err(io_failure)?;
    let temp = path.with_extension("json.tmp");
    write_owner_only(&temp, &json)
        .and_then(|()| fs::rename(&temp, path))
        .map_err(|error| {
            if let Err(cleanup) = remove_if_present(&temp) {
                eprintln!("camerin: connection temp cleanup: {cleanup}");
            }
            io_failure(error)
        })
}

fn connection_path(app: &AppHandle) -> Result<PathBuf, ConnectionFailure> {
    app.path()
        .app_config_dir()
        .map(|dir| dir.join(CONNECTION_FILE))
        .map_err(|_| ConnectionFailure::Io)
}

fn load(app: &AppHandle) -> Result<Option<ConnectionConfig>, ConnectionFailure> {
    read_connection(&connection_path(app)?, local_supported())
}

#[derive(Debug, PartialEq, Eq)]
enum EndpointPlan {
    Unset,
    Remote(RelayEndpoint),
    StartLocal,
}

fn plan_endpoint(
    config: Option<ConnectionConfig>,
    local_supported: bool,
) -> Result<EndpointPlan, ConnectionFailure> {
    match config {
        None => Ok(EndpointPlan::Unset),
        Some(ConnectionConfig {
            mode: ConnectionMode::Remote,
            url,
            token,
        }) => Ok(EndpointPlan::Remote(RelayEndpoint {
            base_url: url,
            token,
        })),
        Some(_) => local_supported
            .then_some(EndpointPlan::StartLocal)
            .ok_or(ConnectionFailure::LocalUnsupported),
    }
}

#[derive(Debug, PartialEq, Eq)]
enum SidecarFollow {
    Stop,
    Rearm,
}

fn sidecar_follow(mode: ConnectionMode) -> SidecarFollow {
    match mode {
        ConnectionMode::Remote => SidecarFollow::Stop,
        ConnectionMode::Local => SidecarFollow::Rearm,
    }
}

#[cfg(desktop)]
fn follow_sidecar(app: &AppHandle, follow: SidecarFollow) {
    match follow {
        SidecarFollow::Stop => crate::sidecar::stop(app),
        SidecarFollow::Rearm => crate::sidecar::rearm(app),
    }
}

#[cfg(not(desktop))]
fn follow_sidecar(_app: &AppHandle, _follow: SidecarFollow) {}

#[cfg(desktop)]
fn start_local(app: &AppHandle) -> Result<RelayEndpoint, ConnectionFailure> {
    crate::sidecar::ensure_started(app)
}

#[cfg(not(desktop))]
fn start_local(_app: &AppHandle) -> Result<RelayEndpoint, ConnectionFailure> {
    Err(ConnectionFailure::LocalUnsupported)
}

#[tauri::command]
pub fn load_connection(app: AppHandle) -> Result<Option<ConnectionConfig>, String> {
    load(&app).map_err(|failure| failure.code().to_owned())
}

#[tauri::command]
pub async fn save_connection(app: AppHandle, config: ConnectionConfig) -> Result<(), String> {
    let save = move || -> Result<(), ConnectionFailure> {
        let valid = validate_connection(&config, local_supported())?;
        write_connection(&connection_path(&app)?, &valid)?;
        follow_sidecar(&app, sidecar_follow(valid.mode));
        Ok(())
    };
    tauri::async_runtime::spawn_blocking(save)
        .await
        .map_err(io_failure)
        .and_then(|result| result)
        .map_err(|failure| failure.code().to_owned())
}

#[tauri::command]
pub async fn relay_endpoint(app: AppHandle) -> Result<Option<RelayEndpoint>, String> {
    let resolve = move || -> Result<Option<RelayEndpoint>, ConnectionFailure> {
        match plan_endpoint(load(&app)?, local_supported())? {
            EndpointPlan::Unset => Ok(None),
            EndpointPlan::Remote(endpoint) => Ok(Some(endpoint)),
            EndpointPlan::StartLocal => start_local(&app).map(Some),
        }
    };
    tauri::async_runtime::spawn_blocking(resolve)
        .await
        .map_err(|_| ConnectionFailure::LocalRelayFailed)
        .and_then(|result| result)
        .map_err(|failure| failure.code().to_owned())
}

#[cfg(test)]
mod tests {
    use super::*;

    const TOKEN_43: &str = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNO-_";

    fn remote(url: &str, token: &str) -> ConnectionConfig {
        ConnectionConfig {
            mode: ConnectionMode::Remote,
            url: url.to_owned(),
            token: token.to_owned(),
        }
    }

    fn with_token(len: usize) -> ConnectionConfig {
        remote(
            "http://h:1",
            &TOKEN_43.chars().cycle().take(len).collect::<String>(),
        )
    }

    fn with_url(url: &str) -> ConnectionConfig {
        remote(url, TOKEN_43)
    }

    #[test]
    fn token_fixture_is_43_chars() {
        assert_eq!(TOKEN_43.len(), 43);
    }

    #[test]
    fn url_trailing_slash_is_removed() {
        assert_eq!(
            validate_connection(&with_url("http://192.168.0.120:47821/"), true),
            Ok(with_url("http://192.168.0.120:47821"))
        );
    }

    #[test]
    fn url_https_without_slash_passes() {
        assert_eq!(
            validate_connection(&with_url("https://example.com"), true),
            Ok(with_url("https://example.com"))
        );
    }

    #[test]
    fn invalid_urls_are_rejected() {
        for url in [
            "http://h:1/x",
            "http://u@h:1",
            "http://u:p@h:1",
            "http://h:1?q",
            "http://h:1/#f",
            "ftp://h",
            "not a url",
            "",
        ] {
            assert_eq!(
                validate_connection(&with_url(url), true),
                Err(ConnectionFailure::InvalidUrl),
                "{url}"
            );
        }
    }

    #[test]
    fn token_of_43_base64url_chars_passes() {
        assert_eq!(
            validate_connection(&with_token(43), true),
            Ok(with_token(43))
        );
    }

    #[test]
    fn token_of_wrong_length_or_alphabet_is_rejected() {
        let plus = remote("http://h:1", &format!("{}+", &TOKEN_43[..42]));
        for config in [with_token(42), with_token(44), plus] {
            assert_eq!(
                validate_connection(&config, true),
                Err(ConnectionFailure::InvalidToken)
            );
        }
    }

    #[test]
    fn local_is_rejected_when_unsupported_and_passes_when_supported() {
        let local = ConnectionConfig {
            mode: ConnectionMode::Local,
            url: String::new(),
            token: String::new(),
        };
        assert_eq!(
            validate_connection(&local, false),
            Err(ConnectionFailure::LocalUnsupported)
        );
        assert_eq!(validate_connection(&local, true), Ok(local));
    }

    #[test]
    fn missing_file_is_local_default_on_desktop_and_none_on_mobile() {
        let path = std::env::temp_dir().join("camerin-connection-test-missing/connection.json");
        assert_eq!(read_connection(&path, true), Ok(Some(default_config())));
        assert_eq!(read_connection(&path, false), Ok(None));
    }

    #[test]
    fn plan_endpoint_follows_mode_and_platform() {
        assert_eq!(plan_endpoint(None, false), Ok(EndpointPlan::Unset));
        assert_eq!(
            plan_endpoint(Some(with_url("http://h:1")), false),
            Ok(EndpointPlan::Remote(RelayEndpoint {
                base_url: "http://h:1".to_owned(),
                token: TOKEN_43.to_owned(),
            }))
        );
        assert_eq!(
            plan_endpoint(Some(default_config()), true),
            Ok(EndpointPlan::StartLocal)
        );
        assert_eq!(
            plan_endpoint(Some(default_config()), false),
            Err(ConnectionFailure::LocalUnsupported)
        );
    }

    #[test]
    fn saving_remote_stops_sidecar_and_saving_local_rearms_it() {
        assert_eq!(sidecar_follow(ConnectionMode::Remote), SidecarFollow::Stop);
        assert_eq!(sidecar_follow(ConnectionMode::Local), SidecarFollow::Rearm);
    }

    fn mode_of(path: &Path) -> std::io::Result<u32> {
        use std::os::unix::fs::PermissionsExt;
        Ok(fs::metadata(path)?.permissions().mode() & 0o777)
    }

    #[test]
    fn connection_file_is_owner_only_even_over_a_stale_temp() -> std::io::Result<()> {
        use std::os::unix::fs::PermissionsExt;
        let dir =
            std::env::temp_dir().join(format!("camerin-connection-mode-{}", std::process::id()));
        let path = dir.join(CONNECTION_FILE);
        let fresh = write_connection(&path, &with_url("http://h:1")).map(|()| mode_of(&path));
        let stale_temp = path.with_extension("json.tmp");
        fs::write(&stale_temp, b"{}")?;
        fs::set_permissions(&stale_temp, fs::Permissions::from_mode(0o644))?;
        let over_stale = write_connection(&path, &with_url("http://h:2")).map(|()| mode_of(&path));
        fs::remove_dir_all(&dir)?;
        assert_eq!(fresh.map(|mode| mode.ok()), Ok(Some(0o600)));
        assert_eq!(over_stale.map(|mode| mode.ok()), Ok(Some(0o600)));
        Ok(())
    }

    #[test]
    fn failure_serializes_to_contract_string() {
        assert_eq!(
            serde_json::to_string(&ConnectionFailure::LocalRelayFailed)
                .ok()
                .as_deref(),
            Some("\"local-relay-failed\"")
        );
    }
}
