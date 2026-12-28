use crate::{
    analytics::{
        TypeSlayerEvent,
        metadata::{EventMetadata, create_event_metadata},
    },
    app_data::{AppData, command::PackageManager},
};
use serde::Serialize;
use std::path::PathBuf;
use ts_rs::TS;

#[derive(Debug, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct EventGenerateTraceFailData {
    #[ts(type = "number")]
    pub duration: u64,
    pub package_manager: PackageManager,
    pub stdout: Option<String>,
    pub stderr: Option<String>,
    pub tsc_extra_flags: String,
    pub apply_tsc_project_flag: bool,
    pub project_root: PathBuf,
}

#[derive(Debug, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct EventGenerateTraceFail {
    #[ts(type = "\"generate_trace_fail\"")]
    pub name: &'static str,
    #[serde(flatten)]
    pub metadata: EventMetadata,
    pub data: EventGenerateTraceFailData,
}

pub struct EventGenerateTraceFailArgs {
    pub duration: u64,
    pub stdout: Option<String>,
    pub stderr: Option<String>,
}

impl TypeSlayerEvent for EventGenerateTraceFail {
    fn event_id() -> &'static str {
        "generate_trace_fail"
    }

    fn description() -> &'static str {
        "trace generation failed"
    }

    fn example() -> Self {
        Self {
            name: EventGenerateTraceFail::event_id(),
            metadata: EventMetadata::example(),
            data: EventGenerateTraceFailData {
                duration: 5000,
                package_manager: PackageManager::NPM,
                stdout: None,
                stderr: None,
                tsc_extra_flags: String::new(),
                apply_tsc_project_flag: true,
                project_root: PathBuf::from("/path/to/project"),
            },
        }
    }

    type Args = EventGenerateTraceFailArgs;
    async fn create(app_data: &AppData, args: Self::Args) -> Self {
        EventGenerateTraceFail {
            name: EventGenerateTraceFail::event_id(),
            metadata: create_event_metadata(app_data).await,
            data: EventGenerateTraceFailData {
                duration: args.duration,
                package_manager: app_data.package_manager.clone(),
                stdout: args.stdout,
                stderr: args.stderr,
                tsc_extra_flags: app_data.settings.extra_tsc_flags.clone(),
                apply_tsc_project_flag: app_data.settings.apply_tsc_project_flag,
                project_root: app_data.project_root.clone(),
            },
        }
    }
}
