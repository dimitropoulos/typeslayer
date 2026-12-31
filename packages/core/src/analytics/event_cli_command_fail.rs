use crate::{
    analytics::{
        TypeSlayerEvent,
        event_mcp_tool_call_fail::summarize,
        metadata::{EventMetadata, create_event_metadata},
    },
    app_data::AppData,
};
use serde::Serialize;
use ts_rs::TS;

#[derive(Debug, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct EventCliCommandFailData {
    /// Like `find-projects`, without its arguments
    pub command: String,
    #[ts(type = "number")]
    pub duration: u64,
    /// Which CI it runs in, like `GitHub Actions`
    pub ci: Option<String>,
    /// Without names, paths and numbers of the project
    pub reason: String,
}

#[derive(Debug, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct EventCliCommandFail {
    #[ts(type = "\"cli_command_fail\"")]
    pub name: &'static str,
    #[serde(flatten)]
    pub metadata: EventMetadata,
    pub data: EventCliCommandFailData,
}

pub struct EventCliCommandFailArgs {
    pub command: String,
    pub duration: u64,
    pub ci: Option<String>,
    /// What was printed
    pub message: String,
}

impl TypeSlayerEvent for EventCliCommandFail {
    fn event_id() -> &'static str {
        "cli_command_fail"
    }

    fn description() -> &'static str {
        "a command of typeslayer-cli didn't work, also in CI"
    }

    fn example() -> Self {
        Self {
            name: EventCliCommandFail::event_id(),
            metadata: EventMetadata::ci_example(),
            data: EventCliCommandFailData {
                command: "check".to_string(),
                duration: 200,
                ci: Some("GitHub Actions".to_string()),
                reason: "TypeScript isn't installed in this project.".to_string(),
            },
        }
    }

    type Args = EventCliCommandFailArgs;
    async fn create(app_data: &AppData, args: Self::Args) -> Self {
        EventCliCommandFail {
            name: EventCliCommandFail::event_id(),
            metadata: create_event_metadata(app_data).await,
            data: EventCliCommandFailData {
                command: args.command,
                duration: args.duration,
                ci: args.ci,
                reason: summarize(&args.message),
            },
        }
    }
}
