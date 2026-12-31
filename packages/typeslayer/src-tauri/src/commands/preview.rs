use crate::analyze_trace::constants::ANALYZE_TRACE_FILENAME;
use crate::app_data::AppData;
use crate::validate::utils::CPU_PROFILE_FILENAME;
use crate::validate::{trace_json::TRACE_JSON_FILENAME, types_json::TYPES_JSON_FILENAME};
use std::path::Path;
use tauri::State;
use tokio::sync::Mutex;
use tracing::debug;
use typeslayer_core::preview::read_preview;

async fn get_output_file_preview(path: &Path) -> Result<String, String> {
    let preview = read_preview(path)
        .await
        .map_err(|e| format!("Failed to read {}: {e}", path.display()))?;
    debug!(
        "[get_output_file_preview]: read {} bytes from {}",
        preview.len(),
        path.display()
    );
    Ok(preview)
}

#[tauri::command]
pub async fn get_types_json_preview(state: State<'_, &Mutex<AppData>>) -> Result<String, String> {
    let app_data = state.lock().await;
    let filepath = app_data.outputs_dir().join(TYPES_JSON_FILENAME);
    get_output_file_preview(&filepath).await
}

#[tauri::command]
pub async fn get_trace_json_preview(state: State<'_, &Mutex<AppData>>) -> Result<String, String> {
    let app_data = state.lock().await;
    let filepath = app_data.outputs_dir().join(TRACE_JSON_FILENAME);
    get_output_file_preview(&filepath).await
}

#[tauri::command]
pub async fn get_analyze_trace_preview(
    state: State<'_, &Mutex<AppData>>,
) -> Result<String, String> {
    let app_data = state.lock().await;
    let filepath = app_data.outputs_dir().join(ANALYZE_TRACE_FILENAME);
    get_output_file_preview(&filepath).await
}

#[tauri::command]
pub async fn get_cpu_profile_preview(state: State<'_, &Mutex<AppData>>) -> Result<String, String> {
    let app_data = state.lock().await;
    let filepath = app_data.outputs_dir().join(CPU_PROFILE_FILENAME);
    get_output_file_preview(&filepath).await
}

#[tauri::command]
pub async fn get_type_graph_preview(state: State<'_, &Mutex<AppData>>) -> Result<String, String> {
    let app_data = state.lock().await;
    let filepath = app_data
        .outputs_dir()
        .join(crate::type_graph::TYPE_GRAPH_FILENAME);
    get_output_file_preview(&filepath).await
}
