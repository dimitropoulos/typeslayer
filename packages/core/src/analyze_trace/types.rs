use crate::analyze_trace::file_statistics::FileStatistics;
use crate::{
    analyze_trace::depth_limits::DepthLimitKind,
    validate::{trace_json::TraceEvent, types_json::ResolvedType},
};
use indexmap::IndexMap;
use serde::{Deserialize, Serialize};
use std::path::PathBuf;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AnalyzeTraceOptions {
    /// Always show what takes at least this long
    pub force_millis: f64,
    /// Never show what takes less than this
    pub skip_millis: f64,
    /// Include the types that are in the hot spots, along with what they're made of
    pub expand_types: bool,
    /// What's in between is shown if it's at least this part of what it's in, from 0 to 1
    pub min_span_parent_percentage: f64,
    /// Show a module if a declaration file imports it at least this many times
    pub import_expression_threshold: usize,
}

impl Default for AnalyzeTraceOptions {
    fn default() -> Self {
        Self {
            force_millis: 500.0,
            skip_millis: 100.0,
            expand_types: true,
            min_span_parent_percentage: 0.6,
            import_expression_threshold: 10,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EventSpan {
    pub event: EventSpanEvent,
    pub start: f64,
    pub end: f64,
    pub duration: f64,
    pub children: Vec<EventSpan>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(untagged)]
pub enum EventSpanEvent {
    Root { name: String, cat: String },
    TraceEvent(TraceEvent),
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ParseResult {
    pub first_span_start: f64,
    pub last_span_end: f64,
    pub spans: Vec<EventSpan>,
    pub unclosed_stack: Vec<TraceEvent>,
    pub unmatched_end_events: Vec<TraceEvent>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct EmittedImport {
    pub name: String,
    pub count: usize,
}

/// A type of a hot spot, or one that such a type is made of
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RelatedType {
    /// Every checker has types of its own, so an id only means something along with this
    pub checker_id: u64,
    #[serde(flatten)]
    pub resolved_type: ResolvedType,
}

/// The compiler gave up on something
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DepthLimitHit {
    #[serde(flatten)]
    pub event: TraceEvent,
    /// The file that was being checked
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub path: Option<String>,
    /// Where the smallest piece of code starts that the trace has around it. Quick ones aren't in there.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub start_line: Option<usize>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub start_char: Option<usize>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HotSpot {
    pub description: String,
    pub start: f64,
    pub end: f64,
    pub duration: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub path: Option<PathBuf>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub types: Option<Vec<i64>>,
    /// The checker that the ids of the types are from
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub checker_id: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub start_line: Option<usize>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub start_char: Option<usize>,
    /// Only there if the file can't be read, because then there's no telling what the line is
    #[serde(skip_serializing_if = "Option::is_none")]
    pub start_offset: Option<usize>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub end_line: Option<usize>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub end_char: Option<usize>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub end_offset: Option<usize>,
    /// What to import at the top of the source file instead, if this is about a declaration file
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub emitted_imports: Vec<EmittedImport>,
    pub children: Vec<HotSpot>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DuplicatedPackageInstance {
    pub path: String,
    pub version: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DuplicatedPackage {
    pub name: String,
    pub instances: Vec<DuplicatedPackageInstance>,
}

pub type NodeModulePaths = IndexMap<String, Vec<String>>;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AnalyzeTraceResult {
    pub depth_limits: IndexMap<DepthLimitKind, Vec<DepthLimitHit>>,
    pub file_statistics: FileStatistics,
    /// From the first to the last event, in microseconds. The compiler works on several files at once, so that's much less than
    /// what the files add up to. Results of older versions don't have it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub elapsed: Option<f64>,
    pub duplicate_packages: Vec<DuplicatedPackage>,
    pub hot_spots: Vec<HotSpot>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub types: Vec<RelatedType>,
    pub unterminated_events: Vec<TraceEvent>,
    #[serde(default)]
    pub unmatched_end_events: Vec<TraceEvent>,
    /// Why this may not be the whole story
    #[serde(default)]
    pub warnings: Vec<String>,
    pub node_module_paths: NodeModulePaths,
}

impl AnalyzeTraceResult {
    pub fn total_duplicate_packages(&self) -> usize {
        self.duplicate_packages.len()
    }

    pub fn most_duplicated_package(&self) -> usize {
        self.duplicate_packages
            .iter()
            .map(|pkg| pkg.instances.len())
            .max()
            .unwrap_or(0)
    }

    pub fn total_hotspots(&self) -> usize {
        self.hot_spots.len()
    }

    pub fn depth_limit_counts(&self) -> IndexMap<DepthLimitKind, usize> {
        let mut counts = DepthLimitKind::new_counts_map();
        for (kind, events) in &self.depth_limits {
            counts.insert(*kind, events.len());
        }
        counts
    }
}
