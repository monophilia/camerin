use serde::Serialize;
use std::process::Command;
use std::time::Duration;
use tauri::{AppHandle, Emitter};

const POLL_INTERVAL: Duration = Duration::from_millis(2000);
const NANOS_PER_SECOND: f64 = 1e9;

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct PresenceSample {
    idle_seconds: f64,
    locked: bool,
    on_battery: bool,
}

pub fn parse_hid_idle_seconds(ioreg: &str) -> Option<f64> {
    let line = ioreg
        .lines()
        .find(|line| line.contains("\"HIDIdleTime\""))?;
    let (_, value) = line.split_once('=')?;
    let nanos = value.trim().parse::<f64>().ok()?;
    Some(nanos / NANOS_PER_SECOND)
}

pub fn parse_screen_locked(ioreg: &str) -> bool {
    ioreg.contains("\"CGSSessionScreenIsLocked\"=Yes")
}

pub fn parse_on_battery(pmset: &str) -> bool {
    pmset.contains("Battery Power")
}

fn run(program: &str, args: &[&str]) -> Option<String> {
    let output = Command::new(program).args(args).output().ok()?;
    output
        .status
        .success()
        .then(|| String::from_utf8_lossy(&output.stdout).into_owned())
}

fn sample() -> Option<PresenceSample> {
    let hid = run("/usr/sbin/ioreg", &["-c", "IOHIDSystem", "-d", "4"])?;
    let root = run("/usr/sbin/ioreg", &["-n", "Root", "-d", "1"])?;
    let batt = run("/usr/bin/pmset", &["-g", "batt"])?;
    Some(PresenceSample {
        idle_seconds: parse_hid_idle_seconds(&hid)?,
        locked: parse_screen_locked(&root),
        on_battery: parse_on_battery(&batt),
    })
}

pub fn start_sampler(app: AppHandle) {
    let spawned = std::thread::Builder::new()
        .name("presence-sampler".into())
        .spawn(move || loop {
            if let Some(sample) = sample() {
                if let Err(error) = app.emit("presence-sample", sample) {
                    eprintln!("camerin: presence-sample: {error}");
                }
            }
            std::thread::sleep(POLL_INTERVAL);
        });
    if let Err(error) = spawned {
        eprintln!("camerin: presence sampler: {error}");
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const FIXTURE: &str = include_str!("../tests/fixtures/ioreg-hid.txt");

    #[test]
    fn idle_seconds_from_hid_idle_time() {
        assert_eq!(parse_hid_idle_seconds(FIXTURE), Some(301.0));
    }

    #[test]
    fn idle_seconds_none_without_line() {
        assert_eq!(
            parse_hid_idle_seconds("\"HIDServiceSupport\" = Yes\n"),
            None
        );
    }

    #[test]
    fn locked_when_session_screen_is_locked_yes() {
        let locked =
            "\"IOConsoleUsers\" = ({\"CGSSessionScreenIsLocked\"=Yes,\"kCGSSessionOnConsoleKey\"=Yes})";
        let unlocked = "\"IOConsoleUsers\" = ({\"kCGSSessionOnConsoleKey\"=Yes})";
        assert!(parse_screen_locked(locked));
        assert!(!parse_screen_locked(unlocked));
    }

    #[test]
    fn on_battery_from_pmset() {
        assert!(parse_on_battery("Now drawing from 'Battery Power'\n"));
        assert!(!parse_on_battery("Now drawing from 'AC Power'\n"));
    }
}
