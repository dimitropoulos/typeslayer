use crate::{
    analytics::{
        TypeSlayerEvent,
        metadata::{EventMetadata, create_event_metadata},
        public_packages::{PackageTypes, packages_with_most_types, public_duplicates},
    },
    analyze_trace::{DepthLimitKind, FileStatistics},
    app_data::AppData,
};
use indexmap::IndexMap;
use serde::Serialize;
use std::collections::BTreeMap;
use ts_rs::TS;

const MAX_PACKAGES: usize = 10;

#[derive(Debug, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct EventAnalyzeTraceSuccessData {
    #[ts(type = "number")]
    pub duration: u64,
    pub total_duplicate_packages: usize,
    pub most_duplicated_package_instances: usize,
    pub total_hotspots: usize,
    pub depth_limit_counts: IndexMap<DepthLimitKind, usize>,
    pub file_statistics: FileStatistics,

    /// Like `7.1`
    pub typescript_version: Option<String>,
    pub type_count: usize,
    /// How many copies there are of each package that's there more than once. Only has the well-known ones, see
    /// `public_packages.rs`
    #[ts(type = "Record<string, number>")]
    pub duplicate_packages: BTreeMap<String, usize>,
    /// Only has the well-known ones too
    pub packages_with_most_types: Vec<PackageTypes>,
}

#[derive(Debug, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct EventAnalyzeTraceSuccess {
    #[ts(type = "\"analyze_trace_success\"")]
    pub name: &'static str,
    #[serde(flatten)]
    pub metadata: EventMetadata,
    pub data: EventAnalyzeTraceSuccessData,
}

pub struct EventAnalyzeTraceSuccessArgs {
    pub duration: u64,
}

impl TypeSlayerEvent for EventAnalyzeTraceSuccess {
    type Args = EventAnalyzeTraceSuccessArgs;

    fn event_id() -> &'static str {
        "analyze_trace_success"
    }

    fn description() -> &'static str {
        "analyze-trace completed successfully"
    }

    fn example() -> Self {
        Self {
            name: EventAnalyzeTraceSuccess::event_id(),
            metadata: EventMetadata::example(),
            data: EventAnalyzeTraceSuccessData {
                duration: 3000,

                total_duplicate_packages: 15,
                most_duplicated_package_instances: 8,

                total_hotspots: 20,

                depth_limit_counts: DepthLimitKind::new_counts_map(),

                file_statistics: FileStatistics::default(),

                typescript_version: Some("7.1".to_string()),
                type_count: 70_000,
                duplicate_packages: BTreeMap::from([("zod".to_string(), 2)]),
                packages_with_most_types: vec![PackageTypes {
                    name: "@types/react".to_string(),
                    types: 4_000,
                }],
            },
        }
    }

    async fn create(app_data: &AppData, args: Self::Args) -> Self {
        // panic if there's no app_data.analyze_trace
        let analyze_trace = app_data
            .analyze_trace
            .as_ref()
            .expect("analyze_trace must be Some to create EventAnalyzeTraceSuccess");

        EventAnalyzeTraceSuccess {
            name: EventAnalyzeTraceSuccess::event_id(),
            metadata: create_event_metadata(app_data).await,
            data: EventAnalyzeTraceSuccessData {
                duration: args.duration,

                total_duplicate_packages: analyze_trace.total_duplicate_packages(),
                most_duplicated_package_instances: analyze_trace.most_duplicated_package(),

                total_hotspots: analyze_trace.total_hotspots(),

                depth_limit_counts: analyze_trace.depth_limit_counts(),

                file_statistics: analyze_trace.file_statistics.clone(),

                typescript_version: app_data.typescript_version(),
                type_count: app_data.types_json.len(),
                duplicate_packages: public_duplicates(
                    analyze_trace
                        .duplicate_packages
                        .iter()
                        .map(|package| (package.name.as_str(), package.instances.len())),
                ),
                packages_with_most_types: packages_with_most_types(
                    &app_data.types_json,
                    MAX_PACKAGES,
                ),
            },
        }
    }
}
