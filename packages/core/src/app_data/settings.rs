use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::analytics::{
    TypeSlayerEvent, event_analyze_trace_fail::EventAnalyzeTraceFail,
    event_analyze_trace_success::EventAnalyzeTraceSuccess,
    event_app_started_fail::EventAppStartedFail, event_app_started_success::EventAppStartedSuccess,
    event_generate_trace_fail::EventGenerateTraceFail,
    event_generate_trace_success::EventGenerateTraceSuccess,
    event_mcp_tool_call_fail::EventMcpToolCallFail,
    event_mcp_tool_call_success::EventMcpToolCallSuccess,
    event_type_graph_fail::EventTypeGraphFail, event_type_graph_success::EventTypeGraphSuccess,
};

#[derive(Clone, Debug, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Settings {
    pub relative_paths: bool,
    pub prefer_editor_open: bool,
    pub preferred_editor: Option<String>,
    pub extra_tsc_flags: String,
    pub apply_tsc_project_flag: bool,
    pub max_nodes: i32,
    pub findings_limit: i32,
    pub analytics_consent: Vec<String>,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            relative_paths: true,
            prefer_editor_open: true,
            preferred_editor: Some("code".to_string()),
            extra_tsc_flags: "--noEmit --incremental false --noErrorTruncation".to_string(),
            apply_tsc_project_flag: true,
            max_nodes: 1_000_000,
            findings_limit: 100,
            analytics_consent: vec![
                EventAppStartedFail::event_id().to_string(),
                EventAppStartedSuccess::event_id().to_string(),
                EventGenerateTraceFail::event_id().to_string(),
                EventGenerateTraceSuccess::event_id().to_string(),
                EventAnalyzeTraceFail::event_id().to_string(),
                EventAnalyzeTraceSuccess::event_id().to_string(),
                EventTypeGraphFail::event_id().to_string(),
                EventTypeGraphSuccess::event_id().to_string(),
                EventMcpToolCallFail::event_id().to_string(),
                EventMcpToolCallSuccess::event_id().to_string(),
            ],
        }
    }
}
