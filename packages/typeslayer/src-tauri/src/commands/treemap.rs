use crate::{
    app_data::AppData,
    mcp::why::{Why, why},
    treemap::{TreemapNode, build_treemap_from_trace},
};
use tauri::State;
use tokio::sync::Mutex;

#[tauri::command]
pub async fn get_treemap_data(
    state: State<'_, &Mutex<AppData>>,
) -> Result<Vec<TreemapNode>, String> {
    let app_data = state.lock().await;
    let treemap_data = build_treemap_from_trace(&app_data.trace_json)?;
    Ok(treemap_data)
}

/// Where the types come from, and what they're all compared with
#[tauri::command]
pub async fn get_why(state: State<'_, &Mutex<AppData>>) -> Result<Why, String> {
    let app_data = state.lock().await;
    why(&app_data.trace_json, &app_data.types_json)
}
