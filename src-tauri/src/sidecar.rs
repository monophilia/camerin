use crate::connection::{ConnectionFailure, RelayEndpoint};
use std::collections::{BTreeMap, HashMap};
use std::io::{Read, Write};
use std::net::{SocketAddr, TcpStream};
use std::path::Path;
use std::sync::{Mutex, MutexGuard, PoisonError};
use std::time::Duration;
use tauri::{AppHandle, Manager, State};
use tauri_plugin_shell::process::{CommandChild, CommandEvent};
use tauri_plugin_shell::ShellExt;

const SIDECAR_NAME: &str = "camerin-relay";
const DATA_FOLDER: &str = "character-room";
const CLIENT_TOKEN_FILE: &str = "client-token";
const DEFAULT_HOST: &str = "127.0.0.1";
const DEFAULT_PORT: u16 = 47821;
const HEALTH_PATH: &str = "/health";
const SHUTDOWN_GRACE: Duration = Duration::from_millis(5000);
const STOP_POLL: Duration = Duration::from_millis(50);
const HEALTH_POLL: Duration = Duration::from_millis(200);
const HEALTH_ATTEMPTS: u32 = 50;
const HEALTH_CONNECT_TIMEOUT: Duration = Duration::from_millis(500);
const ENV_DATA_DIR: &str = "CAMERIN_DATA_DIR";
const ENV_ASSET_ROOT: &str = "CAMERIN_ASSET_ROOT";
const ENV_HOST: &str = "CAMERIN_HOST";
const ENV_PORT: &str = "CAMERIN_PORT";
pub const RELAY_ENV_KEYS: [&str; 8] = [
    ENV_DATA_DIR,
    ENV_ASSET_ROOT,
    ENV_HOST,
    ENV_PORT,
    "CAMERIN_ALLOWED_HOSTS",
    "CAMERIN_PUBLIC_URL",
    "CAMERIN_ORCA_CLI",
    "CAMERIN_WEB_ROOT",
];

#[derive(Default)]
struct Inner {
    started: bool,
    child: Option<CommandChild>,
}

#[derive(Default)]
pub struct SidecarState(Mutex<Inner>);

impl SidecarState {
    fn lock(&self) -> MutexGuard<'_, Inner> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

pub fn sidecar_env(
    data_dir: &Path,
    asset_root: &Path,
    overrides: &HashMap<String, String>,
    debug: bool,
) -> Vec<(String, String)> {
    let fixed = [
        (
            ENV_DATA_DIR,
            data_dir.join(DATA_FOLDER).to_string_lossy().into_owned(),
        ),
        (ENV_ASSET_ROOT, asset_root.to_string_lossy().into_owned()),
        (ENV_HOST, DEFAULT_HOST.to_owned()),
        (ENV_PORT, DEFAULT_PORT.to_string()),
    ]
    .into_iter()
    .map(|(key, value)| (key.to_owned(), value));
    let applied = overrides
        .iter()
        .filter(|(key, _)| debug && RELAY_ENV_KEYS.contains(&key.as_str()))
        .map(|(key, value)| (key.clone(), value.clone()));
    fixed
        .chain(applied)
        .collect::<BTreeMap<_, _>>()
        .into_iter()
        .collect()
}

fn env_value<'a>(env: &'a [(String, String)], key: &str) -> Option<&'a str> {
    env.iter()
        .find(|(name, _)| name == key)
        .map(|(_, value)| value.as_str())
}

fn process_overrides() -> HashMap<String, String> {
    RELAY_ENV_KEYS
        .iter()
        .filter_map(|key| {
            std::env::var(key)
                .ok()
                .map(|value| ((*key).to_owned(), value))
        })
        .collect()
}

fn build_env(app: &AppHandle) -> Result<Vec<(String, String)>, ConnectionFailure> {
    let data_dir = app
        .path()
        .data_dir()
        .map_err(|_| ConnectionFailure::LocalRelayFailed)?;
    let asset_root = app
        .path()
        .resource_dir()
        .map_err(|_| ConnectionFailure::LocalRelayFailed)?
        .join("assets");
    Ok(sidecar_env(
        &data_dir,
        &asset_root,
        &process_overrides(),
        cfg!(debug_assertions),
    ))
}

fn still_started(started: bool, running: bool) -> bool {
    started && running
}

fn sidecar_state(app: &AppHandle) -> Result<State<'_, SidecarState>, ConnectionFailure> {
    app.try_state::<SidecarState>()
        .ok_or(ConnectionFailure::LocalRelayFailed)
}

fn forget_child(app: &AppHandle) {
    if let Ok(state) = sidecar_state(app) {
        state.lock().child = None;
    }
}

fn spawn_once(app: &AppHandle, env: &[(String, String)]) -> Result<(), ConnectionFailure> {
    let state = sidecar_state(app)?;
    let mut inner = state.lock();
    if inner.started {
        return Ok(());
    }
    let failed = |_| ConnectionFailure::LocalRelayFailed;
    let command = app
        .shell()
        .sidecar(SIDECAR_NAME)
        .map_err(failed)?
        .envs(env.iter().cloned());
    let (mut events, child) = command.spawn().map_err(failed)?;
    inner.started = true;
    inner.child = Some(child);
    let watcher = app.clone();
    tauri::async_runtime::spawn(async move {
        while let Some(event) = events.recv().await {
            if matches!(event, CommandEvent::Terminated(_) | CommandEvent::Error(_)) {
                forget_child(&watcher);
            }
        }
        forget_child(&watcher);
    });
    Ok(())
}

fn is_running(app: &AppHandle) -> bool {
    sidecar_state(app).is_ok_and(|state| state.lock().child.is_some())
}

fn health_ok(port: u16) -> bool {
    let address = SocketAddr::from(([127, 0, 0, 1], port));
    let Ok(mut stream) = TcpStream::connect_timeout(&address, HEALTH_CONNECT_TIMEOUT) else {
        return false;
    };
    let timeout = Some(HEALTH_CONNECT_TIMEOUT);
    let request = format!(
        "GET {HEALTH_PATH} HTTP/1.1\r\nHost: {DEFAULT_HOST}:{port}\r\nConnection: close\r\n\r\n"
    );
    let mut head = [0_u8; 12];
    stream.set_read_timeout(timeout).is_ok()
        && stream.set_write_timeout(timeout).is_ok()
        && stream.write_all(request.as_bytes()).is_ok()
        && stream.read_exact(&mut head).is_ok()
        && &head == b"HTTP/1.1 200"
}

fn wait_healthy(app: &AppHandle, port: u16) -> Result<(), ConnectionFailure> {
    for _ in 0..HEALTH_ATTEMPTS {
        if health_ok(port) {
            return Ok(());
        }
        if !is_running(app) {
            return Err(ConnectionFailure::LocalRelayFailed);
        }
        std::thread::sleep(HEALTH_POLL);
    }
    Err(ConnectionFailure::LocalRelayFailed)
}

pub fn ensure_started(app: &AppHandle) -> Result<RelayEndpoint, ConnectionFailure> {
    let env = build_env(app)?;
    let port = env_value(&env, ENV_PORT)
        .and_then(|value| value.parse().ok())
        .unwrap_or(DEFAULT_PORT);
    let data_dir = env_value(&env, ENV_DATA_DIR).ok_or(ConnectionFailure::LocalRelayFailed)?;
    spawn_once(app, &env)?;
    wait_healthy(app, port)?;
    let token = std::fs::read_to_string(Path::new(data_dir).join(CLIENT_TOKEN_FILE))
        .map_err(|_| ConnectionFailure::LocalRelayFailed)?;
    Ok(RelayEndpoint {
        base_url: format!("http://{DEFAULT_HOST}:{port}"),
        token: token.trim().to_owned(),
    })
}

pub fn rearm(app: &AppHandle) {
    let Ok(state) = sidecar_state(app) else {
        return;
    };
    let mut inner = state.lock();
    inner.started = still_started(inner.started, inner.child.is_some());
}

pub fn stop(app: &AppHandle) {
    let Ok(state) = sidecar_state(app) else {
        return;
    };
    let pid = state.lock().child.as_ref().map(CommandChild::pid);
    let Some(pid) = pid else {
        return;
    };
    let signalled = std::process::Command::new("/bin/kill")
        .args(["-TERM", &pid.to_string()])
        .status()
        .is_ok_and(|status| status.success());
    let polls = SHUTDOWN_GRACE.as_millis() / STOP_POLL.as_millis();
    let exited = signalled
        && (0..polls).any(|_| {
            std::thread::sleep(STOP_POLL);
            state.lock().child.is_none()
        });
    if exited {
        return;
    }
    let child = state.lock().child.take();
    if let Some(child) = child {
        if let Err(error) = child.kill() {
            eprintln!("camerin: sidecar kill: {error}");
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::BufRead;
    use std::net::TcpListener;

    fn answer_like_relay_host_guard(listener: &TcpListener, port: u16) -> std::io::Result<()> {
        let (stream, _) = listener.accept()?;
        let allowed = format!("host: {DEFAULT_HOST}:{port}");
        let host_allowed = std::io::BufReader::new(&stream)
            .lines()
            .map_while(Result::ok)
            .take_while(|line| !line.is_empty())
            .any(|line| line.eq_ignore_ascii_case(&allowed));
        let status = match host_allowed {
            true => "200 OK",
            false => "403 Forbidden",
        };
        (&stream).write_all(
            format!("HTTP/1.1 {status}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n")
                .as_bytes(),
        )
    }

    #[test]
    fn health_check_passes_relay_host_guard() -> std::io::Result<()> {
        let listener = TcpListener::bind((DEFAULT_HOST, 0))?;
        let port = listener.local_addr()?.port();
        let server = std::thread::spawn(move || answer_like_relay_host_guard(&listener, port));
        let healthy = health_ok(port);
        server
            .join()
            .map_err(|_| std::io::Error::other("relay stand-in thread"))??;
        assert!(healthy);
        Ok(())
    }

    #[test]
    fn rearm_lets_only_a_sidecar_that_is_not_running_start_again() {
        let cases = [
            ((true, false), false),
            ((true, true), true),
            ((false, false), false),
        ];
        for ((started, running), expected) in cases {
            assert_eq!(
                still_started(started, running),
                expected,
                "started={started} running={running}"
            );
        }
    }

    fn overrides(pairs: &[(&str, &str)]) -> HashMap<String, String> {
        pairs
            .iter()
            .map(|(key, value)| ((*key).to_owned(), (*value).to_owned()))
            .collect()
    }

    #[test]
    fn env_uses_data_folder_assets_host_and_port() {
        let env = sidecar_env(
            Path::new("/data"),
            Path::new("/res/assets"),
            &HashMap::new(),
            false,
        );
        assert_eq!(
            env_value(&env, "CAMERIN_DATA_DIR"),
            Some("/data/character-room")
        );
        assert_eq!(env_value(&env, "CAMERIN_ASSET_ROOT"), Some("/res/assets"));
        assert_eq!(env_value(&env, "CAMERIN_HOST"), Some("127.0.0.1"));
        assert_eq!(env_value(&env, "CAMERIN_PORT"), Some("47821"));
    }

    #[test]
    fn debug_build_applies_overrides() {
        let env = sidecar_env(
            Path::new("/data"),
            Path::new("/res/assets"),
            &overrides(&[("CAMERIN_PORT", "9999"), ("CAMERIN_WEB_ROOT", "/web")]),
            true,
        );
        assert_eq!(env_value(&env, "CAMERIN_PORT"), Some("9999"));
        assert_eq!(env_value(&env, "CAMERIN_WEB_ROOT"), Some("/web"));
        assert_eq!(env_value(&env, "CAMERIN_HOST"), Some("127.0.0.1"));
    }

    #[test]
    fn release_build_ignores_overrides() {
        let env = sidecar_env(
            Path::new("/data"),
            Path::new("/res/assets"),
            &overrides(&[("CAMERIN_PORT", "9999"), ("CAMERIN_WEB_ROOT", "/web")]),
            false,
        );
        assert_eq!(env_value(&env, "CAMERIN_PORT"), Some("47821"));
        assert_eq!(env_value(&env, "CAMERIN_WEB_ROOT"), None);
    }
}
