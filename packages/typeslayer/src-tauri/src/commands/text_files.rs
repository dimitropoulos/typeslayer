use super::app_data::set_window_title;
use crate::{app_data::AppData, utils::compute_window_title};
use tauri::{AppHandle, State};
use tokio::sync::Mutex;
use typeslayer_core::text_files::{TextFile, TextFileContents, TextFileId};

#[tauri::command]
pub async fn get_text_files(state: State<'_, &Mutex<AppData>>) -> Result<Vec<TextFile>, String> {
    let app_data = state.lock().await;
    Ok(TextFileId::ALL
        .map(|id| TextFile::new(&app_data, id))
        .to_vec())
}

#[tauri::command]
pub async fn read_text_file(
    state: State<'_, &Mutex<AppData>>,
    id: TextFileId,
) -> Result<TextFileContents, String> {
    let file = TextFile::new(&*state.lock().await, id);
    file.read()
        .await
        .map_err(|e| format!("Could not read {}: {e}", file.name))
}

#[tauri::command]
pub async fn save_config(
    app: AppHandle,
    state: State<'_, &Mutex<AppData>>,
    text: String,
) -> Result<(), String> {
    let mut app_data = state.lock().await;
    app_data.edit_config(&text).await?;
    // the project can be another one now
    let title = compute_window_title(app_data.project_root.clone()).await;
    set_window_title(&app, title).await
}
