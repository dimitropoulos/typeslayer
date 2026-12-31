use crate::app_data::AppData;
use tauri::State;
use tokio::sync::Mutex;
use typeslayer_core::{
    file_reasons::{FileGraph, read_file_reasons},
    source_file_stats::{
        SourceFileDetails, SourceFilesStats, WhyFiles, count_lines, source_file_details,
        source_file_stats, why_files,
    },
};

/// `None` if the trace is from somewhere else
fn file_graph(app_data: &AppData) -> Option<FileGraph> {
    read_file_reasons(&app_data.outputs_dir(), &app_data.trace_json).map(FileGraph::new)
}

#[tauri::command]
pub async fn get_source_files(
    state: State<'_, &Mutex<AppData>>,
) -> Result<SourceFilesStats, String> {
    let mut stats = {
        let app_data = state.lock().await;
        source_file_stats(
            &app_data.trace_json,
            &app_data.types_json,
            file_graph(&app_data).as_ref(),
        )?
    };
    tauri::async_runtime::spawn_blocking(move || {
        count_lines(&mut stats.files);
        stats
    })
    .await
    .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn get_source_file_details(
    state: State<'_, &Mutex<AppData>>,
    path: String,
) -> Result<SourceFileDetails, String> {
    let app_data = state.lock().await;
    Ok(source_file_details(
        &app_data.trace_json,
        &app_data.types_json,
        &path,
    ))
}

/// Why a file is there, or a few of them, like the ones of a package
#[tauri::command]
pub async fn get_why_files(
    state: State<'_, &Mutex<AppData>>,
    paths: Vec<String>,
) -> Result<Option<WhyFiles>, String> {
    let graph = file_graph(&*state.lock().await);
    tauri::async_runtime::spawn_blocking(move || why_files(&graph?, &paths))
        .await
        .map_err(|e| e.to_string())
}
