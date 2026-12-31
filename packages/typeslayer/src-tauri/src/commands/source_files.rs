use crate::app_data::AppData;
use tauri::State;
use tokio::sync::Mutex;
use typeslayer_core::source_file_stats::{
    SourceFileDetails, SourceFilesStats, count_lines, source_file_details, source_file_stats,
};

#[tauri::command]
pub async fn get_source_files(
    state: State<'_, &Mutex<AppData>>,
) -> Result<SourceFilesStats, String> {
    let mut stats = {
        let app_data = state.lock().await;
        source_file_stats(&app_data.trace_json, &app_data.types_json)?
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
