//! Opens a benchmark in the TypeSlayer app

use super::bench::Run;
use crate::{
    START_PAGE,
    analytics::event_app_started_success::OPENED_BY_MCP,
    analyze_trace::analyze_trace,
    app_data::AppData,
    type_graph::{TYPE_GRAPH_FILENAME, TypeGraph},
    utils::OUTPUTS_DIRECTORY,
    validate::{trace_json::TRACE_JSON_FILENAME, types_json::TYPES_JSON_FILENAME},
};
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use std::{path::Path, process::Stdio, sync::Arc, time::Duration};
use tokio::process::{Child, Command};

/// The app serves its outputs here, so there can only be one of them
const APP_ADDRESS: &str = "127.0.0.1:4765";

#[derive(Clone, Copy, Debug, Deserialize, Serialize, JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum Page {
    /// All types and how they refer to each other, moving around until they settle
    TypeGraph,
    /// How long every file took
    Treemap,
    AwardWinners,
    /// Everything about one type
    Search,
    /// The trace as a flame graph
    Speedscope,
    /// The trace in Perfetto
    Perfetto,
}

impl Page {
    /// Where it is in the app, see `routes.tsx`
    pub fn path(self, type_id: Option<usize>) -> Result<String, String> {
        let path = match self {
            Self::TypeGraph => "type-graph",
            Self::Treemap => "treemap",
            Self::AwardWinners => "award-winners",
            Self::Search => "search",
            Self::Speedscope => "speedscope",
            Self::Perfetto => "perfetto",
        };
        match (self, type_id) {
            (_, None) => Ok(path.to_string()),
            (Self::TypeGraph | Self::Search, Some(id)) => Ok(format!("{path}/{id}")),
            _ => Err("Only the pages `type_graph` and `search` can be about one type.".to_string()),
        }
    }
}

/// The app gets a data directory of its own, so the user's own outputs stay what they are.
///
/// `previous` is the app that was opened like this before. It's replaced, because there can only be one.
pub async fn open(
    base: &AppData,
    run: Arc<Run>,
    data_dir: &Path,
    page: Option<String>,
    previous: &mut Option<Child>,
) -> Result<(), String> {
    if let Some(app) = previous {
        // it fails if the user has closed it already
        let _ = app.kill().await;
    }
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
    let mut command = Command::new(executable);
    if let Some(page) = page {
        command.env(START_PAGE, page);
    }
    let mut child = command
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
        Err(_) => {
            *previous = Some(child);
            Ok(())
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn opens_pages_that_exist() {
        let routes = concat!(env!("CARGO_MANIFEST_DIR"), "/../src/routes.tsx");
        let routes = std::fs::read_to_string(routes).unwrap();
        for page in [
            Page::TypeGraph,
            Page::Treemap,
            Page::AwardWinners,
            Page::Search,
            Page::Speedscope,
            Page::Perfetto,
        ] {
            let path = page.path(None).unwrap();
            assert!(routes.contains(&format!("path: \"/{path}\"")), "{path}");
            if let Ok(path) = page.path(Some(12)) {
                assert!(crate::is_page(&path), "{path}");
                let path = path.replace("12", "$typeId");
                assert!(routes.contains(&format!("path: \"/{path}\"")), "{path}");
            }
        }
        assert!(!crate::is_page("//example.com"));
        assert!(!crate::is_page("https://example.com"));
    }
}
