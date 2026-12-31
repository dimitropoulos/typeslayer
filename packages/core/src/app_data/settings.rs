use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::analytics::all_events;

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
            analytics_consent: all_events(),
        }
    }
}
