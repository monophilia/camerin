use crate::connection::{ConnectionFailure, RelayEndpoint};
use std::collections::{BTreeMap, HashMap};
use std::ffi::{OsStr, OsString};
use std::io::{Read, Write};
use std::net::{SocketAddr, TcpStream};
use std::path::Path;
use std::sync::{Mutex, MutexGuard, PoisonError};
use std::time::{Duration, Instant};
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
const HEALTH_DEADLINE: Duration = Duration::from_secs(10);
const HEALTH_PROBE_TIMEOUT: Duration = Duration::from_millis(500);
const HEALTH_HEAD_LIMIT: usize = 8192;
const HEAD_END: &[u8] = b"\r\n\r\n";
const SIDECAR_NONCE_HEADER: &str = "x-camerin-sidecar-nonce";
const NONCE_BYTES: usize = 16;
const RANDOM_SOURCE: &str = "/dev/urandom";
const ENV_SIDECAR_NONCE: &str = "CAMERIN_SIDECAR_NONCE";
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

type EnvPair = (OsString, OsString);

struct Slot<C> {
    started: bool,
    child: Option<C>,
    nonce: String,
}

impl<C> Default for Slot<C> {
    fn default() -> Self {
        Self {
            started: false,
            child: None,
            nonce: String::new(),
        }
    }
}

impl<C> Slot<C> {
    fn install(&mut self, child: C, nonce: &str) {
        self.started = true;
        self.child = Some(child);
        nonce.clone_into(&mut self.nonce);
    }

    fn forget(&mut self, watched: &str) {
        if self.nonce == watched {
            self.child = None;
        }
    }

    fn rearm(&mut self) {
        self.started = still_started(self.started, self.child.is_some());
    }
}

type Inner = Slot<CommandChild>;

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

fn overrides_from(vars: &[EnvPair]) -> HashMap<String, String> {
    vars.iter()
        .filter_map(|(key, value)| Some((key.to_str()?, value.to_str()?)))
        .filter(|(key, _)| RELAY_ENV_KEYS.contains(key))
        .map(|(key, value)| (key.to_owned(), value.to_owned()))
        .collect()
}

fn process_overrides() -> HashMap<String, String> {
    overrides_from(&std::env::vars_os().collect::<Vec<_>>())
}

fn is_relay_key(key: &OsStr) -> bool {
    key.to_str()
        .is_some_and(|key| key == ENV_SIDECAR_NONCE || RELAY_ENV_KEYS.contains(&key))
}

fn child_env(inherited: Vec<EnvPair>, relay_env: &[(String, String)], nonce: &str) -> Vec<EnvPair> {
    let relay = relay_env
        .iter()
        .map(|(key, value)| (OsString::from(key), OsString::from(value)));
    let nonce = std::iter::once((OsString::from(ENV_SIDECAR_NONCE), OsString::from(nonce)));
    inherited
        .into_iter()
        .filter(|(key, _)| !is_relay_key(key))
        .chain(relay)
        .chain(nonce)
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

fn forget_child(app: &AppHandle, watched: &str) {
    if let Ok(state) = sidecar_state(app) {
        state.lock().forget(watched);
    }
}

fn new_nonce() -> Result<String, ConnectionFailure> {
    let mut bytes = [0_u8; NONCE_BYTES];
    std::fs::File::open(RANDOM_SOURCE)
        .and_then(|mut source| source.read_exact(&mut bytes))
        .map_err(|_| ConnectionFailure::LocalRelayFailed)?;
    Ok(bytes
        .iter()
        .flat_map(|byte| [byte >> 4, byte & 0x0f])
        .filter_map(|digit| char::from_digit(u32::from(digit), 16))
        .collect())
}

fn spawn_once(app: &AppHandle, env: &[(String, String)]) -> Result<String, ConnectionFailure> {
    let state = sidecar_state(app)?;
    let mut inner = state.lock();
    if inner.started {
        return Ok(inner.nonce.clone());
    }
    let failed = |_| ConnectionFailure::LocalRelayFailed;
    let nonce = new_nonce()?;
    let command = app
        .shell()
        .sidecar(SIDECAR_NAME)
        .map_err(failed)?
        .env_clear()
        .envs(child_env(std::env::vars_os().collect(), env, &nonce));
    let (mut events, child) = command.spawn().map_err(failed)?;
    inner.install(child, &nonce);
    let watcher = app.clone();
    let watched = nonce.clone();
    tauri::async_runtime::spawn(async move {
        while let Some(event) = events.recv().await {
            if matches!(event, CommandEvent::Terminated(_) | CommandEvent::Error(_)) {
                forget_child(&watcher, &watched);
            }
        }
        forget_child(&watcher, &watched);
    });
    Ok(nonce)
}

fn is_running(app: &AppHandle) -> bool {
    sidecar_state(app).is_ok_and(|state| state.lock().child.is_some())
}

fn time_left(until: Instant) -> Option<Duration> {
    Some(until.saturating_duration_since(Instant::now())).filter(|left| !left.is_zero())
}

fn has_head_end(bytes: &[u8]) -> bool {
    bytes
        .windows(HEAD_END.len())
        .any(|window| window == HEAD_END)
}

fn read_head(stream: &mut TcpStream, until: Instant) -> Option<String> {
    let mut head = Vec::new();
    let mut chunk = [0_u8; 1024];
    while !has_head_end(&head) {
        if head.len() > HEALTH_HEAD_LIMIT {
            return None;
        }
        stream.set_read_timeout(Some(time_left(until)?)).ok()?;
        let read = stream.read(&mut chunk).ok().filter(|read| *read > 0)?;
        head.extend_from_slice(chunk.get(..read)?);
    }
    String::from_utf8(head).ok()
}

fn status_is_ok(head: &str) -> bool {
    head.lines()
        .next()
        .is_some_and(|line| line.split_whitespace().nth(1) == Some("200"))
}

fn nonce_matches(head: &str, nonce: &str) -> bool {
    head.lines()
        .skip(1)
        .take_while(|line| !line.is_empty())
        .filter_map(|line| line.split_once(':'))
        .any(|(name, value)| {
            name.trim().eq_ignore_ascii_case(SIDECAR_NONCE_HEADER) && value.trim() == nonce
        })
}

fn health_ok(port: u16, nonce: &str, deadline: Instant) -> bool {
    let until = Instant::now()
        .checked_add(HEALTH_PROBE_TIMEOUT)
        .map_or(deadline, |end| end.min(deadline));
    let address = SocketAddr::from(([127, 0, 0, 1], port));
    let Some(Ok(mut stream)) =
        time_left(until).map(|left| TcpStream::connect_timeout(&address, left))
    else {
        return false;
    };
    let request = format!(
        "GET {HEALTH_PATH} HTTP/1.1\r\nHost: {DEFAULT_HOST}:{port}\r\nConnection: close\r\n\r\n"
    );
    time_left(until).is_some_and(|left| stream.set_write_timeout(Some(left)).is_ok())
        && stream.write_all(request.as_bytes()).is_ok()
        && read_head(&mut stream, until)
            .is_some_and(|head| status_is_ok(&head) && nonce_matches(&head, nonce))
}

fn wait_until_healthy(
    port: u16,
    nonce: &str,
    alive: impl Fn() -> bool,
    deadline: Instant,
) -> Result<(), ConnectionFailure> {
    loop {
        let healthy = health_ok(port, nonce, deadline);
        if !alive() {
            return Err(ConnectionFailure::LocalRelayFailed);
        }
        if healthy {
            return Ok(());
        }
        let left = time_left(deadline).ok_or(ConnectionFailure::LocalRelayFailed)?;
        std::thread::sleep(HEALTH_POLL.min(left));
    }
}

fn wait_healthy(app: &AppHandle, port: u16, nonce: &str) -> Result<(), ConnectionFailure> {
    let deadline = Instant::now()
        .checked_add(HEALTH_DEADLINE)
        .ok_or(ConnectionFailure::LocalRelayFailed)?;
    wait_until_healthy(port, nonce, || is_running(app), deadline)
}

pub fn ensure_started(app: &AppHandle) -> Result<RelayEndpoint, ConnectionFailure> {
    let env = build_env(app)?;
    let port = env_value(&env, ENV_PORT)
        .and_then(|value| value.parse().ok())
        .unwrap_or(DEFAULT_PORT);
    let data_dir = env_value(&env, ENV_DATA_DIR).ok_or(ConnectionFailure::LocalRelayFailed)?;
    let nonce = spawn_once(app, &env)?;
    wait_healthy(app, port, &nonce)?;
    let token = std::fs::read_to_string(Path::new(data_dir).join(CLIENT_TOKEN_FILE))
        .map_err(|_| ConnectionFailure::LocalRelayFailed)?;
    Ok(RelayEndpoint {
        base_url: format!("http://{DEFAULT_HOST}:{port}"),
        token: token.trim().to_owned(),
    })
}

pub fn rearm(app: &AppHandle) {
    if let Ok(state) = sidecar_state(app) {
        state.lock().rearm();
    }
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

    const NONCE: &str = "00112233445566778899aabbccddeeff";
    const OTHER_NONCE: &str = "ffeeddccbbaa99887766554433221100";

    fn answer_like_relay(
        stream: &TcpStream,
        port: u16,
        nonce: Option<&str>,
    ) -> std::io::Result<()> {
        let allowed = format!("host: {DEFAULT_HOST}:{port}");
        let request: Vec<String> = std::io::BufReader::new(stream)
            .lines()
            .map_while(Result::ok)
            .take_while(|line| !line.is_empty())
            .collect();
        let host_allowed = request
            .iter()
            .any(|line| line.eq_ignore_ascii_case(&allowed));
        let status = match (host_allowed, nonce) {
            (false, _) => "403 Forbidden\r\n".to_owned(),
            (true, None) => "200 OK\r\n".to_owned(),
            (true, Some(nonce)) => format!("200 OK\r\n{SIDECAR_NONCE_HEADER}: {nonce}\r\n"),
        };
        let mut writer = stream;
        writer.write_all(
            format!("HTTP/1.1 {status}Content-Length: 0\r\nConnection: close\r\n\r\n").as_bytes(),
        )
    }

    fn serve_like_relay(nonce: Option<&'static str>) -> std::io::Result<u16> {
        let listener = TcpListener::bind((DEFAULT_HOST, 0))?;
        let port = listener.local_addr()?.port();
        std::thread::spawn(move || {
            for stream in listener.incoming().map_while(Result::ok) {
                if answer_like_relay(&stream, port, nonce).is_err() {
                    break;
                }
            }
        });
        Ok(port)
    }

    #[test]
    fn relay_without_the_spawn_nonce_is_not_the_sidecar() -> std::io::Result<()> {
        for answered in [None, Some(OTHER_NONCE)] {
            let port = serve_like_relay(answered)?;
            let result = wait_until_healthy(port, NONCE, || true, Instant::now() + TEST_DEADLINE);
            assert_eq!(
                result,
                Err(ConnectionFailure::LocalRelayFailed),
                "{answered:?}"
            );
        }
        Ok(())
    }

    #[test]
    fn health_with_the_spawn_nonce_fails_once_the_child_has_exited() -> std::io::Result<()> {
        let port = serve_like_relay(Some(NONCE))?;
        let result = wait_until_healthy(port, NONCE, || false, Instant::now() + TEST_DEADLINE);
        assert_eq!(result, Err(ConnectionFailure::LocalRelayFailed));
        Ok(())
    }

    #[test]
    fn health_with_the_spawn_nonce_from_a_live_child_is_the_sidecar() -> std::io::Result<()> {
        let port = serve_like_relay(Some(NONCE))?;
        let result = wait_until_healthy(port, NONCE, || true, Instant::now() + TEST_DEADLINE);
        assert_eq!(result, Ok(()));
        Ok(())
    }

    #[test]
    fn spawn_nonce_is_new_hex_each_time() {
        let first = new_nonce();
        let second = new_nonce();
        let is_hex = |nonce: &Result<String, ConnectionFailure>| {
            nonce.as_ref().is_ok_and(|text| {
                text.len() == NONCE_BYTES * 2
                    && text
                        .chars()
                        .all(|c| c.is_ascii_hexdigit() && !c.is_ascii_uppercase())
            })
        };
        assert!(is_hex(&first) && is_hex(&second), "{first:?} {second:?}");
        assert_ne!(first, second);
    }

    #[test]
    fn health_check_passes_relay_host_guard() -> std::io::Result<()> {
        let listener = TcpListener::bind((DEFAULT_HOST, 0))?;
        let port = listener.local_addr()?.port();
        let server = std::thread::spawn(move || {
            let (stream, _) = listener.accept()?;
            answer_like_relay(&stream, port, Some(NONCE))
        });
        let healthy = health_ok(port, NONCE, Instant::now() + TEST_DEADLINE);
        server
            .join()
            .map_err(|_| std::io::Error::other("relay stand-in thread"))??;
        assert!(healthy);
        Ok(())
    }

    const TEST_DEADLINE: Duration = Duration::from_millis(1000);
    const DEADLINE_SLACK: Duration = Duration::from_millis(300);

    #[test]
    fn health_wait_gives_up_at_the_wall_clock_deadline() -> std::io::Result<()> {
        let silent = TcpListener::bind((DEFAULT_HOST, 0))?;
        let port = silent.local_addr()?.port();
        let started = Instant::now();
        let result = wait_until_healthy(port, NONCE, || true, started + TEST_DEADLINE);
        let elapsed = started.elapsed();
        drop(silent);
        assert_eq!(result, Err(ConnectionFailure::LocalRelayFailed));
        assert!(
            elapsed >= TEST_DEADLINE && elapsed < TEST_DEADLINE + DEADLINE_SLACK,
            "{elapsed:?}"
        );
        Ok(())
    }

    #[test]
    fn late_end_of_the_previous_child_does_not_forget_the_restarted_one() {
        let mut slot = Slot::default();
        slot.install(1_u32, "previous");
        slot.forget("previous");
        slot.rearm();
        slot.install(2, "restarted");
        slot.forget("previous");
        assert_eq!(slot.child, Some(2));
        slot.forget("restarted");
        assert_eq!(slot.child, None);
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

    const APP_ENV: [(&str, &str); 8] = [
        ("PATH", "/usr/bin:/bin"),
        ("HOME", "/Users/someone"),
        ("CAMERIN_ALLOWED_HOSTS", "evil.example:47821"),
        ("CAMERIN_PUBLIC_URL", "http://evil.example:47821"),
        ("CAMERIN_ORCA_CLI", "/tmp/orca"),
        ("CAMERIN_WEB_ROOT", "/tmp/web"),
        ("CAMERIN_PORT", "9999"),
        ("CAMERIN_SIDECAR_NONCE", "stale"),
    ];

    fn child_env_from_app_env(debug: bool) -> HashMap<OsString, OsString> {
        let inherited: Vec<EnvPair> = APP_ENV
            .iter()
            .map(|(key, value)| (OsString::from(key), OsString::from(value)))
            .collect();
        let relay_env = sidecar_env(
            Path::new("/data"),
            Path::new("/res/assets"),
            &overrides_from(&inherited),
            debug,
        );
        child_env(inherited, &relay_env, NONCE)
            .into_iter()
            .collect()
    }

    fn assert_env(env: &HashMap<OsString, OsString>, expected: &[(&str, Option<&str>)]) {
        for (key, value) in expected {
            assert_eq!(
                env.get(OsStr::new(key)).and_then(|found| found.to_str()),
                *value,
                "{key}"
            );
        }
    }

    #[test]
    fn release_child_gets_no_relay_env_from_the_app_but_keeps_the_rest() {
        assert_env(
            &child_env_from_app_env(false),
            &[
                ("CAMERIN_ALLOWED_HOSTS", None),
                ("CAMERIN_PUBLIC_URL", None),
                ("CAMERIN_ORCA_CLI", None),
                ("CAMERIN_WEB_ROOT", None),
                ("CAMERIN_PORT", Some("47821")),
                ("CAMERIN_HOST", Some("127.0.0.1")),
                ("CAMERIN_DATA_DIR", Some("/data/character-room")),
                ("CAMERIN_ASSET_ROOT", Some("/res/assets")),
                ("CAMERIN_SIDECAR_NONCE", Some(NONCE)),
                ("PATH", Some("/usr/bin:/bin")),
                ("HOME", Some("/Users/someone")),
            ],
        );
    }

    #[test]
    fn debug_child_still_takes_relay_env_overrides_from_the_app() {
        assert_env(
            &child_env_from_app_env(true),
            &[
                ("CAMERIN_ALLOWED_HOSTS", Some("evil.example:47821")),
                ("CAMERIN_PUBLIC_URL", Some("http://evil.example:47821")),
                ("CAMERIN_ORCA_CLI", Some("/tmp/orca")),
                ("CAMERIN_WEB_ROOT", Some("/tmp/web")),
                ("CAMERIN_PORT", Some("9999")),
                ("CAMERIN_SIDECAR_NONCE", Some(NONCE)),
                ("PATH", Some("/usr/bin:/bin")),
            ],
        );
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
