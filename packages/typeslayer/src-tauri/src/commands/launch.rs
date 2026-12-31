use crate::{
    analytics::{
        TypeSlayerEvent,
        event_app_started_success::{EventAppStartedSuccess, EventAppStartedSuccessArgs},
    },
    app_data::AppData,
    launch,
};
use tauri::State;
use tokio::sync::Mutex;

/// There's something in the window, so only now the app started
#[tauri::command]
pub async fn interface_is_ready(state: State<'_, &Mutex<AppData>>) -> Result<(), String> {
    if launch::is_ready() {
        let app_data = state.lock().await;
        EventAppStartedSuccess::send(&app_data, EventAppStartedSuccessArgs {}).await;
    }
    Ok(())
}

/// Something went wrong in the window. If it's empty after that, then this is why.
#[tauri::command]
pub fn interface_failed(message: String) {
    launch::interface_failed(&message);
}
