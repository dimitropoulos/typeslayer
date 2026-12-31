//! What isn't in the outputs of the compiler, but helps to understand them

use crate::{
    analyze_trace::DepthLimitKind,
    app_data::AppData,
    build_info::{delete_build_info, find_build_info},
    mcp::{
        bench::reason_for,
        insights::{Names, describe},
        report::explain_limit,
    },
    source_files::{Excerpt, Place, SourceFiles},
    validate::utils::TypeId,
};
use serde::Serialize;
use std::{collections::HashMap, path::PathBuf};
use tauri::State;
use tokio::sync::Mutex;

const MAX_FOUND: usize = 50;

/// `null` if the file isn't there anymore, or if it's not one that the compiler reads as it is
#[tauri::command]
pub async fn get_source_excerpt(
    path: String,
    line: usize,
    around: usize,
) -> Result<Option<Excerpt>, String> {
    Ok(SourceFiles::default().excerpt(&Place { path, line }, around.min(50)))
}

/// What to call types that don't have a name of their own
#[tauri::command]
pub async fn describe_types(
    state: State<'_, &Mutex<AppData>>,
    type_ids: Vec<TypeId>,
) -> Result<HashMap<TypeId, String>, String> {
    let app_data = state.lock().await;
    let types = &app_data.types_json;
    let names = Names::new(types);
    Ok(type_ids
        .into_iter()
        .filter(|id| types.get(*id).is_some())
        .map(|id| (id, describe(types, &names, id)))
        .collect())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FoundType {
    pub id: TypeId,
    pub name: String,
    pub path: Option<String>,
}

/// Those with exactly this name are first, and then the ones that have it in their name
#[tauri::command]
pub async fn find_types(
    state: State<'_, &Mutex<AppData>>,
    name: String,
) -> Result<Vec<FoundType>, String> {
    let name = name.trim().to_lowercase();
    if name.is_empty() {
        return Ok(vec![]);
    }
    let app_data = state.lock().await;
    let mut found: Vec<_> = app_data
        .types_json
        .iter()
        .filter_map(|t| {
            let symbol = t.symbol_name.as_ref()?;
            let position = symbol.to_lowercase().find(&name)?;
            Some((symbol.len() != name.len(), position, symbol.len(), t.id, t))
        })
        .collect();
    found.sort_by_key(|(is_other, position, length, id, _)| (*is_other, *position, *length, *id));
    Ok(found
        .into_iter()
        .take(MAX_FOUND)
        .map(|(.., t)| FoundType {
            id: t.id,
            name: t.human_readable_name(),
            path: t
                .first_declaration
                .as_ref()
                .or(t.reference_location.as_ref())
                .map(|location| location.path.clone()),
        })
        .collect())
}

#[derive(Serialize)]
pub struct LimitExplanation {
    pub kind: DepthLimitKind,
    pub what: &'static str,
    pub fix: &'static str,
}

#[tauri::command]
pub async fn get_limit_explanations() -> Result<Vec<LimitExplanation>, String> {
    Ok(DepthLimitKind::all()
        .iter()
        .map(|kind| {
            let (what, fix) = explain_limit(*kind);
            LimitExplanation {
                kind: *kind,
                what,
                fix,
            }
        })
        .collect())
}

/// What to do about what stopped the compiler, one step per line. The advice is written for
/// agents, but it's the same for people.
#[tauri::command]
pub async fn explain_failure(
    state: State<'_, &Mutex<AppData>>,
    output: String,
) -> Result<Vec<String>, String> {
    let directory = project_directory(state).await?;
    Ok(reason_for(&output, None, &directory)
        .map(|advice| {
            advice
                .lines()
                .filter(|line| !line.contains("call `benchmark`"))
                .map(|line| {
                    line.replace("pass that as `project`", "select it here as the tsconfig")
                        .replace(" Fixing that is up to the user.", "")
                        .replace(" That's up to the user.", "")
                        .replace(
                            "check that `project` is the right package",
                            "check that you selected the right package",
                        )
                        .replace("pass another one as `project`", "select another one here")
                        .replace(" of the MCP server", "")
                })
                .collect()
        })
        .unwrap_or_default())
}

async fn project_directory(state: State<'_, &Mutex<AppData>>) -> Result<PathBuf, String> {
    let root = state.lock().await.project_root.clone();
    let directory = match root.parent() {
        Some(parent) if root.is_file() => parent.to_path_buf(),
        _ => root,
    };
    if directory.as_os_str().is_empty() {
        return Err("there's no project yet".to_string());
    }
    Ok(directory)
}

#[tauri::command]
pub async fn get_build_info_files(
    state: State<'_, &Mutex<AppData>>,
) -> Result<Vec<String>, String> {
    let directory = project_directory(state).await?;
    Ok(find_build_info(&directory)
        .iter()
        .map(|path| path.to_string_lossy().into_owned())
        .collect())
}

#[tauri::command]
pub async fn delete_build_info_files(state: State<'_, &Mutex<AppData>>) -> Result<usize, String> {
    let directory = project_directory(state).await?;
    delete_build_info(&directory).map_err(|e| format!("couldn't delete all of them: {e}"))
}
