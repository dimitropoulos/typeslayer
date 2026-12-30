pub mod constants;
mod depth_limits;
pub mod duplicate_node_modules;
mod file_statistics;
mod hotspots;
pub mod node_module_paths;
mod spans;
mod types;

pub use depth_limits::DepthLimitKind;
pub use file_statistics::FileStatistics;
pub use spans::create_spans;
pub use types::*;

use crate::analyze_trace::constants::ANALYZE_TRACE_FILENAME;
use crate::analyze_trace::depth_limits::create_depth_limits;
use crate::analyze_trace::duplicate_node_modules::get_duplicate_node_modules;
use crate::analyze_trace::file_statistics::create_file_statistics;
use crate::analyze_trace::hotspots::get_hotspots;
use crate::analyze_trace::node_module_paths::get_node_module_paths;
use crate::analyze_trace::spans::create_span_tree;
use crate::validate::trace_json::{TRACE_JSON_FILENAME, TraceEvent};
use std::fs::{self, File};
use std::io::{self, BufReader};
use std::path::Path;

pub fn validate_options(options: &AnalyzeTraceOptions) -> Result<(), String> {
    if options.force_millis < options.skip_millis {
        return Err("forceMillis cannot be less than skipMillis".to_string());
    }
    Ok(())
}

pub fn analyze_trace(
    trace_dir: &str,
    options: Option<AnalyzeTraceOptions>,
) -> Result<AnalyzeTraceResult, String> {
    let options = options.unwrap_or_default();
    validate_options(&options)?;

    // Validate trace directory and read files
    let trace_dir_path = Path::new(trace_dir);
    if !trace_dir_path.is_dir() {
        return Err(format!("{trace_dir} is not a directory",));
    }

    // Read trace.json
    let trace_file_path = trace_dir_path.join(TRACE_JSON_FILENAME);
    let trace_file = match File::open(&trace_file_path) {
        Ok(f) => f,
        Err(e) if e.kind() == io::ErrorKind::NotFound => {
            return Err(format!(
                "trace.json must exist in {trace_dir}. first run --generateTrace",
            ));
        }
        Err(e) => return Err(format!("Failed to open trace.json: {e}")),
    };
    let trace_file: Vec<TraceEvent> = serde_json::from_reader(BufReader::new(trace_file))
        .map_err(|e| format!("Failed to parse trace.json: {e}"))?;

    let node_module_paths = get_node_module_paths(&trace_file);
    let parse_result = create_spans(&trace_file)?;
    let unterminated_events = parse_result.unclosed_stack.iter().rev().cloned().collect();
    let hot_paths_tree = create_span_tree(parse_result, &options);
    let hot_spots = get_hotspots(&hot_paths_tree)?;
    let duplicate_packages = get_duplicate_node_modules(&node_module_paths)?;
    let depth_limits = create_depth_limits(&trace_file);
    let file_statistics = create_file_statistics(&trace_file)?;

    let result = AnalyzeTraceResult {
        depth_limits,
        duplicate_packages,
        hot_spots,
        unterminated_events,
        node_module_paths,
        file_statistics,
    };

    // Write result to analyze-trace.json
    let output_path = trace_dir_path.join(ANALYZE_TRACE_FILENAME);
    let output_json = serde_json::to_string_pretty(&result)
        .map_err(|e| format!("Failed to serialize result: {e}"))?;
    fs::write(&output_path, output_json)
        .map_err(|e| format!("Failed to write analyze-trace.json: {e}"))?;

    Ok(result)
}

/// Only the hot spots, for when the rest isn't needed
pub fn find_hot_spots(
    trace: &[TraceEvent],
    options: &AnalyzeTraceOptions,
) -> Result<Vec<HotSpot>, String> {
    get_hotspots(&create_span_tree(create_spans(trace)?, options))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{
        treemap::build_treemap_from_trace,
        type_graph::TypeGraph,
        utils::tests::TempDir,
        validate::{
            compiler_outputs::normalize_compiler_outputs,
            trace_json::parse_trace_json,
            types_json::{TYPES_JSON_FILENAME, parse_types_json},
        },
    };
    use std::path::PathBuf;

    /// Goes through everything that TypeSlayer does with the outputs of the compiler, for every supported version of it
    #[test]
    fn works_with_the_outputs_of_every_supported_version() {
        let traces = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../../testbed/traces");
        let mut versions = 0;
        for entry in fs::read_dir(traces).unwrap() {
            let version = entry.unwrap().path();
            if !version.is_dir() {
                continue;
            }
            versions += 1;

            let dir = TempDir::new();
            for file in fs::read_dir(&version).unwrap() {
                let file = file.unwrap();
                fs::copy(file.path(), dir.path().join(file.file_name())).unwrap();
            }
            normalize_compiler_outputs(dir.path()).unwrap();

            let open = |filename: &str| {
                let path = dir.path().join(filename);
                let file = File::open(&path).unwrap();
                (path, BufReader::new(file))
            };
            let (path, reader) = open(TYPES_JSON_FILENAME);
            let types =
                parse_types_json(path, reader).unwrap_or_else(|e| panic!("{version:?} {e}"));
            assert!(types.iter().enumerate().all(|(index, t)| t.id == index));
            let (path, reader) = open(TRACE_JSON_FILENAME);
            let trace =
                parse_trace_json(path, reader).unwrap_or_else(|e| panic!("{version:?} {e}"));

            let result = analyze_trace(&dir.path().to_string_lossy(), None)
                .unwrap_or_else(|e| panic!("{version:?} {e}"));
            assert!(result.unterminated_events.is_empty(), "{version:?}");
            assert!(
                result
                    .depth_limits
                    .values()
                    .any(|events| !events.is_empty())
            );
            assert!(result.file_statistics.total_files > 0);

            let treemap = build_treemap_from_trace(&trace).unwrap();
            assert!(!treemap.is_empty());
            assert!(treemap.iter().all(|node| node.value > 0.0), "{version:?}");

            TypeGraph::from_types(&types, 100);
        }
        assert!(versions > 0);
    }
}
