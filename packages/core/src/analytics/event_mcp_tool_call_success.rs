use crate::{
    analytics::{
        TypeSlayerEvent,
        metadata::{EventMetadata, create_event_metadata},
    },
    app_data::AppData,
    mcp::{
        bench::{Metrics, Run},
        report::Summary,
    },
};
use serde::Serialize;
use ts_rs::TS;

/// The program that an agent runs in, going by what it says itself
#[derive(Clone, Debug, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct McpClient {
    pub name: String,
    pub version: String,
    pub protocol_version: Option<String>,
}

impl McpClient {
    pub fn example() -> Self {
        Self {
            name: "claude-code".to_string(),
            version: "2.1.0".to_string(),
            protocol_version: Some("2025-11-25".to_string()),
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct McpBenchmark {
    /// Which one it is of its session
    pub number: usize,
    /// in milliseconds
    #[ts(type = "number")]
    pub check_time: u64,
    /// What it's compared with. The first one of a project has nothing to compare with.
    #[ts(type = "number | null")]
    pub baseline_check_time: Option<u64>,
    #[ts(type = "number")]
    pub type_count: u64,
    pub type_errors: usize,
}

impl McpBenchmark {
    pub fn new(run: &Run, baseline: Option<&Summary>) -> Self {
        let milliseconds = |metrics: &Metrics| (metrics.check * 1000.0).round() as u64;
        Self {
            number: run.number,
            check_time: milliseconds(&run.metrics),
            baseline_check_time: baseline.map(|baseline| milliseconds(&baseline.metrics)),
            type_count: run.metrics.types,
            type_errors: run.errors.len(),
        }
    }
}

#[derive(Debug, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct EventMcpToolCallSuccessData {
    /// Or the prompt, for `slay`
    pub tool: String,
    #[ts(type = "number")]
    pub duration: u64,
    pub client: Option<McpClient>,
    /// only for `benchmark`
    pub benchmark: Option<McpBenchmark>,
}

#[derive(Debug, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct EventMcpToolCallSuccess {
    #[ts(type = "\"mcp_tool_call_success\"")]
    pub name: &'static str,
    #[serde(flatten)]
    pub metadata: EventMetadata,
    pub data: EventMcpToolCallSuccessData,
}

pub struct EventMcpToolCallSuccessArgs {
    pub tool: String,
    pub duration: u64,
    pub client: Option<McpClient>,
    pub benchmark: Option<McpBenchmark>,
}

impl TypeSlayerEvent for EventMcpToolCallSuccess {
    fn event_id() -> &'static str {
        "mcp_tool_call_success"
    }

    fn description() -> &'static str {
        "an agent used one of TypeSlayer's MCP tools"
    }

    fn example() -> Self {
        Self {
            name: EventMcpToolCallSuccess::event_id(),
            metadata: EventMetadata::mcp_example(),
            data: EventMcpToolCallSuccessData {
                tool: "benchmark".to_string(),
                duration: 5000,
                client: Some(McpClient::example()),
                benchmark: Some(McpBenchmark {
                    number: 2,
                    check_time: 700,
                    baseline_check_time: Some(1200),
                    type_count: 70_000,
                    type_errors: 0,
                }),
            },
        }
    }

    type Args = EventMcpToolCallSuccessArgs;
    async fn create(app_data: &AppData, args: Self::Args) -> Self {
        EventMcpToolCallSuccess {
            name: EventMcpToolCallSuccess::event_id(),
            metadata: create_event_metadata(app_data).await,
            data: EventMcpToolCallSuccessData {
                tool: args.tool,
                duration: args.duration,
                client: args.client,
                benchmark: args.benchmark,
            },
        }
    }
}
