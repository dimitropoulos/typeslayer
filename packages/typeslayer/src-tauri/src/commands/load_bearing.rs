use crate::app_data::AppData;
use serde::Serialize;
use tauri::State;
use tokio::sync::Mutex;
use typeslayer_core::{
    load_bearing::{Branch, LoadBearing, TypeUsers},
    validate::utils::TypeId,
};

/// Nobody opens more levels than this, and it's not endless for a chain of thousands of types
const MAX_DEPTH: usize = 60;
const MAX_BRANCHES: usize = 1000;

#[derive(Serialize)]
pub struct LoadBearingTypes {
    pub types: Vec<LoadBearing>,
    /// How many there are, with the ones that aren't in the list
    pub count: usize,
}

/// The types that the most others are built with
#[tauri::command]
pub async fn get_load_bearing_types(
    state: State<'_, &Mutex<AppData>>,
) -> Result<LoadBearingTypes, String> {
    let app_data = state.lock().await;
    let (mut types, count) = TypeUsers::new(&app_data.types_json)
        .ranking(usize::try_from(app_data.settings.findings_limit).unwrap_or(0));
    TypeUsers::find_owners(&mut types, &app_data.types_json);
    Ok(LoadBearingTypes { types, count })
}

/// Everything that's built with a type, as a tree
#[tauri::command]
pub async fn get_what_hangs_on(
    state: State<'_, &Mutex<AppData>>,
    type_id: TypeId,
) -> Result<Option<Branch>, String> {
    let app_data = state.lock().await;
    Ok(TypeUsers::new(&app_data.types_json).tree(type_id, MAX_DEPTH, MAX_BRANCHES))
}
