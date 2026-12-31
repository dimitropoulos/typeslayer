use crate::{
    analytics::{EventMetadata, TypeSlayerEvent, metadata::create_event_metadata},
    app_data::AppData,
};
use serde::Serialize;
use ts_rs::TS;

/// How far a launch got, in this order
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum LaunchStage {
    /// npm didn't install the program, or there's none for this computer
    Install,
    /// It's there, but it doesn't run, or it crashed
    Program,
    /// Reading the settings and the project
    Project,
    /// The app serves its outputs on a port
    Port,
    /// Opening the window
    Window,
    /// The window is there, but nothing is in it
    Interface,
}

/// There's nothing about the project in it, because that's rarely why
#[derive(Debug, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct EventAppStartedFailData {
    pub stage: LaunchStage,
    /// Without names, paths and numbers of the project
    pub reason: String,
    /// After how many milliseconds
    #[ts(type = "number")]
    pub duration: u64,
    pub exit_code: Option<i32>,
    /// What ended it, like `SIGSEGV`
    pub signal: Option<String>,
    /// `wayland`, `x11` or `none`, only on Linux
    pub display: Option<String>,
    /// The version of glibc, only on Linux
    pub libc: Option<String>,
    /// The version of Node.js, if it was started with npm
    pub node: Option<String>,
}

#[derive(Debug, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct EventAppStartedFail {
    #[ts(type = "\"app_started_fail\"")]
    pub name: &'static str,
    #[serde(flatten)]
    pub metadata: EventMetadata,
    pub data: EventAppStartedFailData,
}

impl EventAppStartedFail {
    pub fn new(metadata: EventMetadata, data: EventAppStartedFailData) -> Self {
        Self {
            name: Self::event_id(),
            metadata,
            data,
        }
    }
}

impl TypeSlayerEvent for EventAppStartedFail {
    /// Most of the time there's no app yet, so `launch.rs` makes this event without it
    type Args = EventAppStartedFailData;

    fn event_id() -> &'static str {
        "app_started_fail"
    }

    fn description() -> &'static str {
        "the application failed to start"
    }

    fn example() -> Self {
        Self::new(
            EventMetadata::example(),
            EventAppStartedFailData {
                stage: LaunchStage::Program,
                reason: "missing library: libwebkit2gtk-4.1.so.0".to_string(),
                duration: 40,
                exit_code: Some(127),
                signal: None,
                display: Some("wayland".to_string()),
                libc: Some("2.39".to_string()),
                node: Some("24.12.0".to_string()),
            },
        )
    }

    async fn create(app_data: &AppData, data: Self::Args) -> Self {
        Self::new(create_event_metadata(app_data).await, data)
    }
}
