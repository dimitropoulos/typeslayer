use crate::{
    analytics::{
        TypeSlayerEvent,
        event_mcp_tool_call_success::McpBenchmark,
        metadata::{EventMetadata, create_event_metadata},
    },
    app_data::AppData,
};
use serde::Serialize;
use std::collections::BTreeMap;
use ts_rs::TS;

/// What `check` found, without saying where
#[derive(Clone, Debug, Default, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct CliCheck {
    /// Nothing was wrong, so the exit code is 0
    pub passed: bool,
    pub projects: usize,
    /// Whether there was something to compare with
    pub has_baseline: bool,
    /// How often it hit each of the limits that it fails for
    pub limits: BTreeMap<String, usize>,
    /// What increased too much, like `instantiations`
    pub too_much: Vec<String>,
    /// in milliseconds, for all projects together, like the others. They're all 0 for a trace that was there already
    #[ts(type = "number")]
    pub check_time: u64,
    #[ts(type = "number")]
    pub type_count: u64,
    #[ts(type = "number")]
    pub instantiations: u64,
    pub type_errors: usize,
}

#[derive(Debug, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct EventCliCommandSuccessData {
    /// Like `find-projects`, without its arguments
    pub command: String,
    #[ts(type = "number")]
    pub duration: u64,
    /// Which CI it runs in, like `GitHub Actions`
    pub ci: Option<String>,
    /// only for `benchmark`
    pub benchmark: Option<McpBenchmark>,
    /// only for `check`
    pub check: Option<CliCheck>,
}

#[derive(Debug, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct EventCliCommandSuccess {
    #[ts(type = "\"cli_command_success\"")]
    pub name: &'static str,
    #[serde(flatten)]
    pub metadata: EventMetadata,
    pub data: EventCliCommandSuccessData,
}

impl TypeSlayerEvent for EventCliCommandSuccess {
    fn event_id() -> &'static str {
        "cli_command_success"
    }

    fn description() -> &'static str {
        "a command of typeslayer-cli worked, also in CI"
    }

    fn example() -> Self {
        Self {
            name: EventCliCommandSuccess::event_id(),
            metadata: EventMetadata::ci_example(),
            data: EventCliCommandSuccessData {
                command: "check".to_string(),
                duration: 5000,
                ci: Some("GitHub Actions".to_string()),
                benchmark: None,
                check: Some(CliCheck {
                    passed: false,
                    projects: 2,
                    has_baseline: true,
                    limits: BTreeMap::from([("instantiateType".to_string(), 1)]),
                    too_much: vec!["instantiations".to_string()],
                    check_time: 1200,
                    type_count: 70_000,
                    instantiations: 400_000,
                    type_errors: 0,
                }),
            },
        }
    }

    type Args = EventCliCommandSuccessData;
    async fn create(app_data: &AppData, data: Self::Args) -> Self {
        EventCliCommandSuccess {
            name: EventCliCommandSuccess::event_id(),
            metadata: create_event_metadata(app_data).await,
            data,
        }
    }
}
