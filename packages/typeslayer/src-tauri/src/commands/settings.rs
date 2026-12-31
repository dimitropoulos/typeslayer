use crate::{
    analytics::{
        TypeSlayerEvent, event_analyze_trace_fail::EventAnalyzeTraceFail,
        event_analyze_trace_success::EventAnalyzeTraceSuccess,
        event_app_started_fail::EventAppStartedFail,
        event_app_started_success::EventAppStartedSuccess,
        event_cli_command_fail::EventCliCommandFail,
        event_cli_command_success::EventCliCommandSuccess,
        event_generate_trace_fail::EventGenerateTraceFail,
        event_generate_trace_success::EventGenerateTraceSuccess,
        event_mcp_tool_call_fail::EventMcpToolCallFail,
        event_mcp_tool_call_success::EventMcpToolCallSuccess,
        event_type_graph_fail::EventTypeGraphFail, event_type_graph_success::EventTypeGraphSuccess,
    },
    app_data::{AppData, compiler::fix_dashes},
    type_graph::{TYPE_GRAPH_FILENAME, TypeGraph},
    utils::{AVAILABLE_EDITORS, default_extra_tsc_flags},
};
use serde::Serialize;
use tauri::State;
use tokio::sync::Mutex;
use tracing::debug;

#[tauri::command]
pub async fn get_relative_paths(state: State<'_, &Mutex<AppData>>) -> Result<bool, String> {
    let app_data = state.lock().await;
    debug!(
        "[get_relative_paths] returning {}",
        app_data.settings.relative_paths
    );
    Ok(app_data.settings.relative_paths)
}

#[tauri::command]
pub async fn set_relative_paths(
    state: State<'_, &Mutex<AppData>>,
    value: bool,
) -> Result<(), String> {
    let mut app_data = state.lock().await;
    app_data.settings.relative_paths = value;
    debug!("[set_relative_paths] set to {}", value);
    app_data.update_typeslayer_config_toml().await;
    Ok(())
}

#[tauri::command]
pub async fn get_prefer_editor_open(state: State<'_, &Mutex<AppData>>) -> Result<bool, String> {
    let app_data = state.lock().await;
    Ok(app_data.settings.prefer_editor_open)
}

#[tauri::command]
pub async fn set_prefer_editor_open(
    state: State<'_, &Mutex<AppData>>,
    value: bool,
) -> Result<(), String> {
    let mut app_data = state.lock().await;
    app_data.settings.prefer_editor_open = value;
    app_data.update_typeslayer_config_toml().await;
    Ok(())
}

#[tauri::command]
pub async fn get_preferred_editor(
    state: State<'_, &Mutex<AppData>>,
) -> Result<Option<String>, String> {
    let app_data = state.lock().await;
    Ok(app_data.settings.preferred_editor.clone())
}

#[tauri::command]
pub async fn set_preferred_editor(
    state: State<'_, &Mutex<AppData>>,
    editor: String,
) -> Result<(), String> {
    let mut app_data = state.lock().await;

    // Validate that editor is in AVAILABLE_EDITORS
    let is_valid = AVAILABLE_EDITORS.iter().any(|(cmd, _)| *cmd == editor);

    if !is_valid {
        return Err(format!(
            "Editor '{editor}' is not in available editors list",
        ));
    }

    app_data.settings.preferred_editor = Some(editor);
    app_data.update_typeslayer_config_toml().await;
    Ok(())
}

#[tauri::command]
pub async fn get_extra_tsc_flags(state: State<'_, &Mutex<AppData>>) -> Result<String, String> {
    let app_data = state.lock().await;
    Ok(app_data.settings.extra_tsc_flags.clone())
}

#[tauri::command]
pub async fn get_default_extra_tsc_flags() -> Result<String, String> {
    Ok(default_extra_tsc_flags())
}

#[tauri::command]
pub async fn set_extra_tsc_flags(
    state: State<'_, &Mutex<AppData>>,
    flags: String,
) -> Result<(), String> {
    let mut app_data = state.lock().await;
    app_data.settings.extra_tsc_flags = fix_dashes(&flags);
    app_data.update_typeslayer_config_toml().await;
    Ok(())
}

#[tauri::command]
pub async fn get_apply_tsc_project_flag(state: State<'_, &Mutex<AppData>>) -> Result<bool, String> {
    let app_data = state.lock().await;
    Ok(app_data.settings.apply_tsc_project_flag)
}

#[tauri::command]
pub async fn set_apply_tsc_project_flag(
    state: State<'_, &Mutex<AppData>>,
    value: bool,
) -> Result<(), String> {
    let mut app_data = state.lock().await;
    app_data.settings.apply_tsc_project_flag = value;
    app_data.update_typeslayer_config_toml().await;
    Ok(())
}

#[tauri::command]
pub async fn get_max_nodes(state: State<'_, &Mutex<AppData>>) -> Result<i32, String> {
    let app_data = state.lock().await;
    Ok(app_data.settings.max_nodes)
}

#[tauri::command]
pub async fn set_max_nodes(
    state: State<'_, &Mutex<AppData>>,
    max_nodes: i32,
) -> Result<(), String> {
    if max_nodes > 10_000_000 {
        return Err("maxNodes must not exceed 10,000,000".to_string());
    }
    let mut app_data = state.lock().await;
    app_data.settings.max_nodes = max_nodes;
    app_data.update_typeslayer_config_toml().await;
    Ok(())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AnalyticsInfo {
    pub id: String,
    pub description: String,
    pub json_example: String,
    pub enabled: bool,
}

fn get_event_info<T: TypeSlayerEvent + serde::Serialize>(
    enabled_events: &[String],
) -> AnalyticsInfo {
    let event = T::example();
    let id = T::event_id().to_string();
    let description = T::description().to_string();
    let enabled = enabled_events.contains(&id);
    // if for whatever reason this fails I want it to blow up - it should never fail (it's static)
    let json_example = serde_json::to_string(&event).unwrap();
    AnalyticsInfo {
        id,
        description,
        json_example,
        enabled,
    }
}

#[tauri::command]
pub async fn get_analytics_consent(
    state: State<'_, &Mutex<AppData>>,
) -> Result<Vec<(String, AnalyticsInfo, AnalyticsInfo)>, String> {
    let app_data = state.lock().await;
    let enabled_events = &app_data.settings.analytics_consent;

    let things: Vec<(String, AnalyticsInfo, AnalyticsInfo)> = vec![
        (
            "App Started".to_string(),
            get_event_info::<EventAppStartedSuccess>(enabled_events),
            get_event_info::<EventAppStartedFail>(enabled_events),
        ),
        (
            "Generate Trace".to_string(),
            get_event_info::<EventGenerateTraceSuccess>(enabled_events),
            get_event_info::<EventGenerateTraceFail>(enabled_events),
        ),
        (
            "Analyze Trace".to_string(),
            get_event_info::<EventAnalyzeTraceSuccess>(enabled_events),
            get_event_info::<EventAnalyzeTraceFail>(enabled_events),
        ),
        (
            "Type Graph".to_string(),
            get_event_info::<EventTypeGraphSuccess>(enabled_events),
            get_event_info::<EventTypeGraphFail>(enabled_events),
        ),
        (
            "MCP Tool Call".to_string(),
            get_event_info::<EventMcpToolCallSuccess>(enabled_events),
            get_event_info::<EventMcpToolCallFail>(enabled_events),
        ),
        (
            "Command Line and CI".to_string(),
            get_event_info::<EventCliCommandSuccess>(enabled_events),
            get_event_info::<EventCliCommandFail>(enabled_events),
        ),
    ];

    Ok(things)
}

#[tauri::command]
pub async fn set_analytics_consent(
    state: State<'_, &Mutex<AppData>>,
    event: String,
    consent: bool,
) -> Result<(), String> {
    let mut app_data = state.lock().await;
    if consent {
        if !app_data.settings.analytics_consent.contains(&event) {
            app_data.settings.analytics_consent.push(event);
        }
    } else {
        app_data.settings.analytics_consent.retain(|e| e != &event);
    }
    app_data.update_typeslayer_config_toml().await;
    Ok(())
}

#[tauri::command]
pub async fn get_findings_limit(state: State<'_, &Mutex<AppData>>) -> Result<i32, String> {
    let app_data = state.lock().await;
    Ok(app_data.settings.findings_limit)
}

#[tauri::command]
pub async fn set_findings_limit(
    state: State<'_, &Mutex<AppData>>,
    findings_limit: i32,
) -> Result<(), String> {
    if findings_limit < 1 {
        return Err("findings_limit must be at least 1".to_string());
    }
    if findings_limit > 10_000 {
        return Err("findings_limit must not exceed 10,000".to_string());
    }
    let mut app_data = state.lock().await;
    app_data.settings.findings_limit = findings_limit;
    app_data.update_typeslayer_config_toml().await;

    // Regenerate the type graph with the new limit so node data is correctly truncated
    if !app_data.types_json.is_empty() {
        let graph = TypeGraph::from_types(&app_data.types_json, findings_limit);
        let outputs_dir = app_data.outputs_dir();
        let path = outputs_dir.join(TYPE_GRAPH_FILENAME);
        if let Ok(json) = serde_json::to_string_pretty(&graph) {
            let _ = std::fs::create_dir_all(&outputs_dir);
            let _ = std::fs::write(&path, json);
        }
        app_data.type_graph = Some(graph);
    }

    Ok(())
}

#[tauri::command]
pub async fn get_version(state: State<'_, &Mutex<AppData>>) -> Result<String, String> {
    let app_data = state.lock().await;
    Ok(app_data.version.clone())
}
