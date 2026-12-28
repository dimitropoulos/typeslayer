//! Opens a benchmark in the TypeSlayer app

use super::bench::Run;
use crate::{
    analytics::event_app_started_success::OPENED_BY_MCP,
    analyze_trace::analyze_trace,
    app_data::AppData,
    type_graph::{TYPE_GRAPH_FILENAME, TypeGraph},
    utils::OUTPUTS_DIRECTORY,
    validate::{trace_json::TRACE_JSON_FILENAME, types_json::TYPES_JSON_FILENAME},
};
use std::{path::Path, process::Stdio, sync::Arc, time::Duration};

/// The app serves its outputs here, so there can only be one of them
const APP_ADDRESS: &str = "127.0.0.1:4765";

/// The app gets a data directory of its own, so the user's own outputs stay what they are.
pub async fn open(base: &AppData, run: Arc<Run>, data_dir: &Path) -> Result<(), String> {
    if tokio::net::TcpStream::connect(APP_ADDRESS).await.is_ok() {
        return Err(
            "TypeSlayer is open already. Ask the user to close it, and then try again.".to_string(),
        );
    }

    let outputs_dir = data_dir.join(OUTPUTS_DIRECTORY);
    let mut app = base.clone();
    app.project_root = run.project.root.clone();
    app.data_dir = data_dir.to_path_buf();
    app.outputs_dir = outputs_dir.clone();

    let award_limit = app.settings.award_limit;
    let from = run.clone();
    tokio::task::spawn_blocking(move || {
        let fail = |e: std::io::Error| format!("Could not prepare the files for the app: {e}");
        std::fs::create_dir_all(&outputs_dir).map_err(fail)?;
        for filename in [TYPES_JSON_FILENAME, TRACE_JSON_FILENAME] {
            std::fs::copy(from.outputs_dir.join(filename), outputs_dir.join(filename))
                .map_err(fail)?;
        }
        analyze_trace(&outputs_dir.to_string_lossy(), None)?;
        let graph = TypeGraph::from_types(&from.types, award_limit);
        let graph = serde_json::to_vec(&graph).map_err(|e| e.to_string())?;
        std::fs::write(outputs_dir.join(TYPE_GRAPH_FILENAME), graph).map_err(fail)
    })
    .await
    .map_err(|e| e.to_string())??;
    // this has the version in it too, and without that the app would clear the outputs
    app.update_typeslayer_config_toml().await;

    let executable = std::env::current_exe().map_err(|e| e.to_string())?;
    let mut child = tokio::process::Command::new(executable)
        .current_dir(&run.project.root)
        .env("TYPESLAYER_DATA_DIR", data_dir)
        .env("TYPESLAYER_PROJECT_ROOT", &run.project.root)
        .env("TYPESLAYER_TSCONFIG", &run.project.tsconfig)
        .env(OPENED_BY_MCP, "true")
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|e| format!("Could not start the app: {e}"))?;

    // it would have stopped by now if there's no screen, for example
    match tokio::time::timeout(Duration::from_secs(2), child.wait()).await {
        Ok(status) => Err(format!(
            "The app stopped right away ({}). It needs a desktop to show its window on.",
            status.map_or_else(|e| e.to_string(), |status| status.to_string())
        )),
        Err(_) => Ok(()),
    }
}
