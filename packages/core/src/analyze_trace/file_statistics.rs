use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use ts_rs::TS;

/// How long it took to parse, bind and check the files, in microseconds
#[derive(Debug, Clone, Serialize, Deserialize, Default, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct FileStatistics {
    pub total_files: usize,
    pub total_duration: f64,
    pub mean_duration: f64,
    pub max_duration: f64,
    pub min_duration: f64,
}

impl FileStatistics {
    pub fn new(durations: &HashMap<String, f64>) -> Self {
        if durations.is_empty() {
            return Self::default();
        }
        let round = |duration: f64| (duration * 100.0).round() / 100.0;
        let durations = || durations.values().copied();
        let total: f64 = durations().sum();
        let total_files = durations().count();
        Self {
            total_files,
            total_duration: round(total),
            mean_duration: round(total / total_files as f64),
            max_duration: round(durations().fold(f64::NEG_INFINITY, f64::max)),
            min_duration: round(durations().fold(f64::INFINITY, f64::min)),
        }
    }
}
