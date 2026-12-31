//! Whether the app got as far as showing something, and if not, why. At that time there may be no settings, no project and
//! no window yet, so this can't need any of them.
//!
//! What goes wrong before this program runs is up to `npm/typeslayer/bin/launch-failure.js`.

pub use crate::analytics::event_app_started_fail::LaunchStage;
use crate::{
    analytics::{
        self,
        event_app_started_fail::{EventAppStartedFail, EventAppStartedFailData},
        event_mcp_tool_call_fail::summarize,
        metadata::EventMetadata,
    },
    app_data::{
        AppMode,
        init::{config_in, generate_session_id, init_settings},
    },
    utils::get_platform,
};
use std::{
    panic::PanicHookInfo,
    path::PathBuf,
    sync::{
        Mutex, MutexGuard, OnceLock,
        atomic::{AtomicBool, Ordering},
    },
    time::{Duration, Instant},
};

/// Far longer than it takes, also on a slow computer
const PATIENCE: Duration = Duration::from_secs(30);

static LAUNCH: OnceLock<Launch> = OnceLock::new();

/// Has to be the first thing that happens. From now on, a panic is a launch that failed.
pub fn begin(data_dir: PathBuf, mode: AppMode) {
    if LAUNCH.set(Launch::new(data_dir, mode)).is_err() {
        return;
    }
    let print = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |panic| {
        print(panic);
        // the others end without taking the app with them
        if std::thread::current().name() == Some("main") {
            with(|launch| launch.fail(describe(panic)));
        }
    }));
}

fn with(action: impl FnOnce(&Launch)) {
    if let Some(launch) = LAUNCH.get() {
        action(launch);
    }
}

/// The other events of this launch have it too
pub fn belongs_to(session_id: &str) {
    with(|launch| *lock(&launch.session_id) = session_id.to_string());
}

pub fn reached(stage: LaunchStage) {
    with(|launch| *lock(&launch.stage) = stage);
}

/// Waits until it's sent, because this is the end of the program
pub fn failed(message: &str) {
    with(|launch| launch.fail(summarize(message)));
}

/// It may still work, so this only counts if nothing shows up
pub fn interface_failed(message: &str) {
    with(|launch| {
        lock(&launch.interface_error).get_or_insert_with(|| summarize(message));
    });
}

/// There's something to see. Returns whether that's new, because a page can load more than once.
pub fn is_ready() -> bool {
    LAUNCH.get().is_some_and(Launch::is_ready)
}

/// Somebody closed the window, or it closed by itself
pub fn closed() {
    with(|launch| launch.fail_empty("The window closed before it showed anything."));
}

/// A window that stays empty doesn't say so
pub fn watch() {
    std::thread::spawn(|| {
        std::thread::sleep(PATIENCE);
        with(|launch| launch.fail_empty("The window stayed empty."));
    });
}

fn lock<T>(value: &Mutex<T>) -> MutexGuard<'_, T> {
    // this also runs in a panic
    value.lock().unwrap_or_else(|error| error.into_inner())
}

struct Launch {
    data_dir: PathBuf,
    mode: AppMode,
    started: Instant,
    session_id: Mutex<String>,
    stage: Mutex<LaunchStage>,
    interface_error: Mutex<Option<String>>,
    is_ready: AtomicBool,
    /// It's ready or it failed
    is_over: AtomicBool,
}

impl Launch {
    fn new(data_dir: PathBuf, mode: AppMode) -> Self {
        Self {
            data_dir,
            mode,
            started: Instant::now(),
            session_id: Mutex::new(generate_session_id()),
            stage: Mutex::new(LaunchStage::Project),
            interface_error: Mutex::new(None),
            is_ready: AtomicBool::new(false),
            is_over: AtomicBool::new(false),
        }
    }

    fn is_ready(&self) -> bool {
        self.is_over.store(true, Ordering::SeqCst);
        !self.is_ready.swap(true, Ordering::SeqCst)
    }

    fn fail_empty(&self, reason: &str) {
        let error = lock(&self.interface_error).clone();
        self.fail(error.unwrap_or_else(|| reason.to_string()));
    }

    fn fail(&self, reason: String) {
        if self.is_over.swap(true, Ordering::SeqCst) {
            return;
        }
        let event = self.event(reason);
        analytics::write_down(&self.data_dir, &event);
        // that's what somebody is working on, not a launch
        if cfg!(debug_assertions) {
            return;
        }
        let data_dir = self.data_dir.clone();
        // a runtime can't wait in another one, and nobody knows if there is one
        let sending = std::thread::spawn(move || {
            let runtime = tokio::runtime::Builder::new_current_thread()
                .enable_all()
                .build();
            if let Ok(runtime) = runtime {
                runtime.block_on(async {
                    if is_allowed(data_dir).await {
                        analytics::post_and_wait(event).await;
                        eprintln!("{NOTICE}");
                    }
                });
            }
        });
        let _ = sending.join();
    }

    fn event(&self, reason: String) -> EventAppStartedFail {
        EventAppStartedFail::new(
            EventMetadata {
                session_id: lock(&self.session_id).clone(),
                timestamp: chrono::Utc::now().timestamp_millis() as u64,
                version: env!("CARGO_PKG_VERSION").to_string(),
                platform: get_platform(),
                mode: self.mode.clone(),
            },
            EventAppStartedFailData {
                stage: *lock(&self.stage),
                reason,
                duration: self.started.elapsed().as_millis() as u64,
                exit_code: None,
                signal: None,
                display: display(),
                libc: libc_version(),
                node: None,
            },
        )
    }
}

/// The same text is in `launch-failure.js`
const NOTICE: &str = "TypeSlayer couldn't start, and sent us why (without names and paths), so that we can fix it. To turn that off, set TYPESLAYER_DISABLE_ANALYTICS=true.";

async fn is_allowed(data_dir: PathBuf) -> bool {
    match config_in(&data_dir).await {
        Ok(mut config) => {
            use crate::analytics::TypeSlayerEvent;
            init_settings(&mut config)
                .analytics_consent
                .iter()
                .any(|event| event == EventAppStartedFail::event_id())
        }
        Err(_) => false,
    }
}

/// Where it happened is in our code, or in the one of a library
fn describe(panic: &PanicHookInfo) -> String {
    let payload = panic.payload();
    let message = payload
        .downcast_ref::<&str>()
        .copied()
        .or_else(|| payload.downcast_ref::<String>().map(String::as_str))
        .unwrap_or("It panicked without a message.");
    let reason = summarize(message);
    match panic.location() {
        Some(location) => {
            let file = location.file().rsplit(['/', '\\']).next();
            format!(
                "{reason} ({}:{})",
                file.unwrap_or_default(),
                location.line()
            )
        }
        None => reason,
    }
}

/// How it shows its window, where there's more than one way
fn display() -> Option<String> {
    if !cfg!(target_os = "linux") {
        return None;
    }
    let is_set = |name: &str| std::env::var_os(name).is_some_and(|value| !value.is_empty());
    let display = if is_set("WAYLAND_DISPLAY") {
        "wayland"
    } else if is_set("DISPLAY") {
        "x11"
    } else {
        "none"
    };
    Some(display.to_string())
}

#[cfg(all(target_os = "linux", target_env = "gnu"))]
fn libc_version() -> Option<String> {
    // SAFETY: it's a text that's always there
    let version = unsafe { std::ffi::CStr::from_ptr(libc::gnu_get_libc_version()) };
    Some(version.to_string_lossy().into_owned())
}

#[cfg(not(all(target_os = "linux", target_env = "gnu")))]
fn libc_version() -> Option<String> {
    None
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{analytics::ANALYTICS_EVENTS_FILENAME, utils::tests::TempDir};

    fn recorded(dir: &TempDir) -> Vec<serde_json::Value> {
        std::fs::read_to_string(dir.path().join(ANALYTICS_EVENTS_FILENAME))
            .unwrap_or_default()
            .lines()
            .map(|line| serde_json::from_str(line).unwrap())
            .collect()
    }

    fn launch(dir: &TempDir) -> Launch {
        Launch::new(dir.path().to_path_buf(), AppMode::GUI)
    }

    #[test]
    fn records_where_it_failed_and_only_once() {
        let dir = TempDir::new();
        let launch = launch(&dir);
        *lock(&launch.stage) = LaunchStage::Port;
        launch.fail(summarize("The port is taken."));
        launch.fail("something else".to_string());
        let events = recorded(&dir);
        assert_eq!(events.len(), 1);
        assert_eq!(events[0]["name"], "app_started_fail");
        assert_eq!(events[0]["mode"], "GUI");
        assert_eq!(events[0]["data"]["stage"], "port");
        assert_eq!(events[0]["data"]["reason"], "The port is taken.");
        assert!(events[0]["data"].get("projectRoot").is_none());
    }

    #[test]
    fn says_why_the_window_is_empty() {
        let dir = TempDir::new();
        launch(&dir).fail_empty("The window stayed empty.");
        let with_error = launch(&dir);
        *lock(&with_error.interface_error) = Some("AgentIcon is not found.".to_string());
        with_error.fail_empty("The window stayed empty.");
        let reasons: Vec<_> = recorded(&dir)
            .iter()
            .map(|event| event["data"]["reason"].clone())
            .collect();
        assert_eq!(
            reasons,
            ["The window stayed empty.", "AgentIcon is not found."]
        );
    }

    #[test]
    fn what_goes_wrong_later_is_not_about_the_launch() {
        let dir = TempDir::new();
        let launch = launch(&dir);
        assert!(launch.is_ready());
        assert!(!launch.is_ready());
        launch.fail_empty("The window closed before it showed anything.");
        assert!(recorded(&dir).is_empty());
    }

    #[test]
    fn it_can_still_work_after_a_long_time() {
        let dir = TempDir::new();
        let launch = launch(&dir);
        launch.fail_empty("The window stayed empty.");
        assert!(launch.is_ready());
    }
}
