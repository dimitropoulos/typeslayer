pub mod analytics;
pub mod analyze_trace;
pub mod app_data;
pub mod bug_report;
pub mod build_info;
pub mod checkers;
#[cfg(target_os = "linux")]
pub mod desktop_entry;
pub mod dominators;
pub mod feedback;
pub mod file_reasons;
pub mod generate;

pub mod launch;
pub mod layercake;
pub mod load_bearing;
pub mod log;
pub mod mcp;
pub mod preview;
pub mod process_controller;
pub mod source_file_stats;
pub mod source_files;
pub mod text_files;
pub mod treemap;
pub mod type_graph;
pub mod utils;
pub mod validate;

#[cfg(test)]
mod export_types;
