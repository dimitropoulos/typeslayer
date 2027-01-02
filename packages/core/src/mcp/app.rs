//! Opens a benchmark in the TypeSlayer app

use super::{bench::Run, feedback::prepare};
use crate::app_data::AppData;
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use std::{
    path::{Path, PathBuf},
    process::Stdio,
    sync::Arc,
    time::Duration,
};
use tokio::process::{Child, Command};

/// The app serves its outputs here, so there can only be one of them
const APP_ADDRESS: &str = "127.0.0.1:4765";

/// The page that the app opens with, like `type-graph/123`. Without it that's the start.
pub const START_PAGE: &str = "TYPESLAYER_START_PAGE";

/// It can't lead out of the app
pub fn is_page(page: &str) -> bool {
    !page.starts_with('/')
        && page
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '/')
}

#[derive(Clone, Copy, Debug, Deserialize, Serialize, JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum Page {
    /// All types and how they refer to each other, moving around until they settle
    TypeGraph,
    /// How long every file took
    Treemap,
    Findings,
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
            Self::Findings => "findings",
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

/// How to start the app. It's a program of its own, because it needs a lot that isn't there on a server.
pub fn program() -> Result<Command, String> {
    const NAMES: &[&str] = if cfg!(windows) {
        &["typeslayer.exe", "typeslayer.cmd"]
    } else {
        &["typeslayer"]
    };
    // the app can be the MCP server too
    let itself = std::env::current_exe()
        .ok()
        .filter(|path| path.file_stem().is_some_and(|name| name == "typeslayer"));
    let program = itself
        .or_else(|| std::env::var_os("TYPESLAYER_APP").map(PathBuf::from))
        .or_else(|| {
            std::env::split_paths(&std::env::var_os("PATH")?)
                .flat_map(|directory| NAMES.iter().map(move |name| directory.join(name)))
                .find(|path| path.is_file())
        });
    program.map(Command::new).ok_or_else(|| {
        "This needs the TypeSlayer app too. To get both, run `npx -p typeslayer -p @typeslayer/cli typeslayer-cli open`, or say where the app is with the environment variable TYPESLAYER_APP.".to_string()
    })
}

/// Where in the app that is
pub fn page_of(
    run: &Run,
    page: Option<Page>,
    type_id: Option<usize>,
) -> Result<Option<String>, String> {
    if let Some(id) = type_id
        && !(1..run.types.len()).contains(&id)
    {
        return Err(format!(
            "There's no such type. Benchmark {} has ids from 1 to {}, and they're different in every benchmark.",
            run.number,
            run.types.len().saturating_sub(1)
        ));
    }
    // the graph is the one that shows where a type is
    let page = page.or(type_id.map(|_| Page::TypeGraph));
    page.map(|page| page.path(type_id)).transpose()
}

/// The app gets a data directory of its own, so the user's own outputs stay what they are.
///
/// `program` is the app itself. `previous` is the app that was opened like this before. It's replaced, because there can only be one.
pub async fn open(
    mut program: Command,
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

    prepare(base, Some(run.clone()), data_dir).await?;

    if let Some(page) = page {
        program.env(START_PAGE, page);
    }
    let mut child = program
        .current_dir(&run.project.root)
        .env("TYPESLAYER_DATA_DIR", data_dir)
        .env("TYPESLAYER_PROJECT_ROOT", &run.project.root)
        .env("TYPESLAYER_TSCONFIG", &run.project.tsconfig)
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
        let routes = concat!(env!("CARGO_MANIFEST_DIR"), "/../typeslayer/src/routes.tsx");
        // Git gives it other line endings on Windows
        let routes = std::fs::read_to_string(routes)
            .unwrap()
            .replace("\r\n", "\n");
        for page in [
            Page::TypeGraph,
            Page::Treemap,
            Page::Findings,
            Page::Search,
            Page::Speedscope,
            Page::Perfetto,
        ] {
            let path = page.path(None).unwrap();
            assert!(routes.contains(&format!("path: \"/{path}\"")), "{path}");
            if let Ok(path) = page.path(Some(12)) {
                assert!(is_page(&path), "{path}");
                let path = path.replace("12", "$typeId");
                let is_child = matches!(page, Page::Search)
                    && routes
                        .contains("getParentRoute: () => searchTypesRoute,\n  path: \"$typeId\"");
                assert!(
                    is_child || routes.contains(&format!("path: \"/{path}\"")),
                    "{path}"
                );
            }
        }
        assert!(!is_page("//example.com"));
        assert!(!is_page("https://example.com"));
    }
}
