use crate::{
    app_data::AppData,
    commands::tasks::{TaskId, start_task},
    process_controller::ProcessController,
};
use serde_json::Value;
use tauri::{AppHandle, State};
use tokio::sync::Mutex;
use typeslayer_core::checkers::{CHECKERS_FILENAME, measure};

/// Two at the same time would only make each other slower
static MEASURING: Mutex<()> = Mutex::const_new(());

/// Checks the project with one checker and with several. The state isn't locked in the meantime, so that everything else
/// in the app still works.
#[tauri::command]
pub async fn measure_checkers(
    app: AppHandle,
    state: State<'_, &Mutex<AppData>>,
    process_controller: State<'_, ProcessController>,
) -> Result<(), String> {
    let Ok(_measuring) = MEASURING.try_lock() else {
        return Err("The checkers are being measured already.".to_string());
    };
    let _guard = start_task(app, TaskId::MeasureCheckers)?;

    let project = {
        let app_data = state.lock().await;
        let mut project = app_data.clone();
        project.types_json = Vec::new();
        project.trace_json = Vec::new();
        project
    };
    let directory = project.data_dir.join("checkers");
    let selected = (
        project.project_root.clone(),
        project.selected_tsconfig.clone(),
    );
    let measured = measure(project, &directory, &process_controller, &|_| {}).await?;
    let json = serde_json::to_vec(&measured).map_err(|e| e.to_string())?;

    let app_data = state.lock().await;
    if (&app_data.project_root, &app_data.selected_tsconfig) != (&selected.0, &selected.1) {
        return Err("Another project was opened in the meantime.".to_string());
    }
    tokio::fs::write(app_data.outputs_dir().join(CHECKERS_FILENAME), json)
        .await
        .map_err(|e| format!("Failed to write {CHECKERS_FILENAME}: {e}"))
}

/// The last measurement of this project, if there is one
#[tauri::command]
pub async fn get_checkers(state: State<'_, &Mutex<AppData>>) -> Result<Option<Value>, String> {
    let path = state.lock().await.outputs_dir().join(CHECKERS_FILENAME);
    Ok(tokio::fs::read(path)
        .await
        .ok()
        .and_then(|json| serde_json::from_slice(&json).ok()))
}
