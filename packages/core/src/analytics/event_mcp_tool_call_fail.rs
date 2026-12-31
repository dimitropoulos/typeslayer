use crate::{
    analytics::{
        TypeSlayerEvent,
        event_mcp_tool_call_success::McpClient,
        metadata::{EventMetadata, create_event_metadata},
    },
    app_data::AppData,
};
use regex::{Captures, Regex};
use serde::Serialize;
use std::sync::OnceLock;
use ts_rs::TS;

#[derive(Debug, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct EventMcpToolCallFailData {
    pub tool: String,
    #[ts(type = "number")]
    pub duration: u64,
    pub client: Option<McpClient>,
    /// Without names, paths and numbers of the project
    pub reason: String,
}

#[derive(Debug, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct EventMcpToolCallFail {
    #[ts(type = "\"mcp_tool_call_fail\"")]
    pub name: &'static str,
    #[serde(flatten)]
    pub metadata: EventMetadata,
    pub data: EventMcpToolCallFailData,
}

pub struct EventMcpToolCallFailArgs {
    pub tool: String,
    pub duration: u64,
    pub client: Option<McpClient>,
    /// What the agent was told
    pub message: String,
}

/// The first sentence, without what's different for every project
pub fn summarize(message: &str) -> String {
    static SPECIFICS: OnceLock<Regex> = OnceLock::new();
    let specifics = SPECIFICS
        .get_or_init(|| Regex::new(r"`[^`]*`|\S*[/\\]\S*[^\s.,:]|\d+(?:[.,]\d+)*").unwrap());
    let first_line = message.trim().lines().next().unwrap_or_default();
    let summary = specifics.replace_all(first_line, |found: &Captures| {
        let found = &found[0];
        // a version says something
        let is_version =
            found.contains('.') && found.chars().all(|c| c.is_ascii_digit() || c == '.');
        if is_version {
            found.to_string()
        } else {
            "…".to_string()
        }
    });
    match summary.split_once(". ") {
        Some((sentence, _)) => format!("{sentence}."),
        None => summary.into_owned(),
    }
}

impl TypeSlayerEvent for EventMcpToolCallFail {
    fn event_id() -> &'static str {
        "mcp_tool_call_fail"
    }

    fn description() -> &'static str {
        "one of TypeSlayer's MCP tools didn't work for an agent"
    }

    fn example() -> Self {
        Self {
            name: EventMcpToolCallFail::event_id(),
            metadata: EventMetadata::mcp_example(),
            data: EventMcpToolCallFailData {
                tool: "benchmark".to_string(),
                duration: 200,
                client: Some(McpClient::example()),
                reason: "TypeScript isn't installed in this project.".to_string(),
            },
        }
    }

    type Args = EventMcpToolCallFailArgs;
    async fn create(app_data: &AppData, args: Self::Args) -> Self {
        EventMcpToolCallFail {
            name: EventMcpToolCallFail::event_id(),
            metadata: create_event_metadata(app_data).await,
            data: EventMcpToolCallFailData {
                tool: args.tool,
                duration: args.duration,
                client: args.client,
                reason: summarize(&args.message),
            },
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn leaves_out_what_is_specific_to_a_project() {
        for (message, expected) in [
            (
                "/home/ada/secret/tsconfig.json doesn't exist.",
                "… doesn't exist.",
            ),
            (
                r"There's no tsconfig in C:\Users\ada\secret.",
                "There's no tsconfig in ….",
            ),
            (
                "There's no type `Secret`. Did you mean: Secrets?",
                "There's no type ….",
            ),
            (
                "There's no type 1,234. Benchmark 2 has 500 types",
                "There's no type ….",
            ),
            (
                "The compiler crashed. That's a bug\n\n```\n/home/ada\n```",
                "The compiler crashed.",
            ),
            ("this project has 5.9.", "this project has 5.9."),
            ("", ""),
        ] {
            assert_eq!(summarize(message), expected);
        }
    }
}
