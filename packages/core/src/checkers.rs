//! What happens if the compiler checks with several checkers at once, like it does by default.
//!
//! Everything else in TypeSlayer comes from a run with only one of them: then every type is there once, and times don't
//! depend on what the others are doing. This is a measurement of its own, that doesn't change any of that.
//!
//! The compiler divides the files over the checkers before it starts. Every file is only checked by one of them, but a
//! checker makes all types that it needs by itself, also if another one has them already. So there are two reasons why more
//! of them don't help: one is still busy when the others are done, or all of them make the same types.

use crate::{
    app_data::AppData,
    mcp::{
        bench::{Metrics, explain_failure},
        report::{is_standard_library, package_of},
    },
    process_controller::ProcessController,
    utils::make_cli_arg,
    validate::{
        compiler_outputs::{checker_id_from_filename, remove_compiler_outputs},
        trace_json::TRACE_JSON_FILENAME,
    },
};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{
    collections::{BTreeMap, HashMap},
    path::Path,
};

/// Only the app keeps this
pub const CHECKERS_FILENAME: &str = "checkers.json";

/// How many the compiler has if nobody says otherwise
pub const DEFAULT_CHECKERS: usize = 4;

/// How often to time it without a trace, by how many seconds the first time took
fn samples_for(seconds: f64) -> usize {
    match seconds {
        ..5.0 => 3,
        5.0..15.0 => 2,
        _ => 1,
    }
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CheckedFile {
    pub path: String,
    /// In milliseconds since the first checker started
    pub start: f64,
    /// In milliseconds
    pub duration: f64,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Checker {
    pub id: u64,
    /// In the order in which it checked them
    pub files: Vec<CheckedFile>,
    /// When it was done, in milliseconds since the first one started
    pub end: f64,
    pub types: usize,
}

/// The types from a package that more than one checker had to make
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Repeated {
    /// `None` if it's not from a package
    pub package: Option<String>,
    /// How many there are in all of them together
    pub types: usize,
    /// How many of those wouldn't be there if only the checker with the most of them made any
    pub again: usize,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Lanes {
    pub checkers: Vec<Checker>,
    /// From the package with the most of them
    pub repeated: Vec<Repeated>,
}

/// All of them are with a trace, because it's not possible to see this without one. That makes everything slower, but the
/// shares stay about the same.
impl Lanes {
    /// When the last one was done
    pub fn end(&self) -> f64 {
        self.checkers
            .iter()
            .map(|checker| checker.end)
            .fold(0.0, f64::max)
    }

    /// How much of the time the checkers had nothing to do, because they were done before the last one. From 0 to 1.
    pub fn idle_share(&self) -> f64 {
        let end = self.end();
        let total = end * self.checkers.len() as f64;
        if total <= 0.0 {
            return 0.0;
        }
        let idle: f64 = self.checkers.iter().map(|checker| end - checker.end).sum();
        idle / total
    }

    /// The one that was still busy at the end
    pub fn last(&self) -> Option<&Checker> {
        self.checkers.iter().max_by(|a, b| a.end.total_cmp(&b.end))
    }
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Checkers {
    #[serde(flatten)]
    pub lanes: Lanes,
    /// Without a trace, the fastest of a few times
    pub single: Metrics,
    pub parallel: Metrics,
}

/// The parts of the files of the compiler that this needs
mod raw {
    use super::{Deserialize, Value};

    #[derive(Deserialize)]
    pub struct Event {
        pub name: String,
        pub ph: String,
        pub ts: f64,
        #[serde(default)]
        pub args: Value,
    }

    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    pub struct Type {
        pub first_declaration: Option<Declaration>,
    }

    #[derive(Deserialize)]
    pub struct Declaration {
        pub path: String,
    }
}

/// Which files each checker had, from the trace
fn read_lanes(events: &[raw::Event]) -> BTreeMap<u64, Vec<CheckedFile>> {
    let mut open: HashMap<u64, Vec<(&str, f64)>> = HashMap::new();
    let mut lanes: BTreeMap<u64, Vec<CheckedFile>> = BTreeMap::new();
    let mut first = f64::MAX;
    for event in events
        .iter()
        .filter(|event| event.name == "checkSourceFile")
    {
        let (Some(checker), Some(path)) = (
            event.args["checkerId"].as_u64(),
            event.args["path"].as_str(),
        ) else {
            continue;
        };
        let open = open.entry(checker).or_default();
        match event.ph.as_str() {
            "B" => {
                first = first.min(event.ts);
                open.push((path, event.ts));
            }
            "E" => {
                // one that's inside of another one is a part of that
                if let Some((path, start)) = open.pop()
                    && open.is_empty()
                {
                    lanes.entry(checker).or_default().push(CheckedFile {
                        path: path.to_string(),
                        start: (start - first) / 1000.0,
                        duration: (event.ts - start) / 1000.0,
                    });
                }
            }
            _ => {}
        }
    }
    lanes
}

/// Counts what's from the same package in several checkers
fn find_repeated(types: &BTreeMap<u64, Vec<raw::Type>>) -> Vec<Repeated> {
    let mut packages: HashMap<Option<&str>, BTreeMap<u64, usize>> = HashMap::new();
    for (checker, types) in types {
        for declaration in types.iter().filter_map(|t| t.first_declaration.as_ref()) {
            let package = if is_standard_library(&declaration.path) {
                Some("TypeScript itself")
            } else {
                package_of(&declaration.path)
            };
            *packages
                .entry(package)
                .or_default()
                .entry(*checker)
                .or_default() += 1;
        }
    }
    let mut repeated: Vec<Repeated> = packages
        .into_iter()
        .map(|(package, counts)| {
            let types: usize = counts.values().sum();
            Repeated {
                package: package.map(str::to_string),
                types,
                again: types - counts.values().max().unwrap_or(&0),
            }
        })
        .filter(|repeated| repeated.again > 0)
        .collect();
    repeated.sort_by(|a, b| (b.again, &a.package).cmp(&(a.again, &b.package)));
    repeated
}

/// Reads what the compiler wrote with `--generateTrace`, before anything is put together
pub fn read(directory: &Path) -> Result<Lanes, String> {
    let read =
        |path: &Path| std::fs::read(path).map_err(|e| format!("Failed to read {path:?}: {e}"));
    let trace = read(&directory.join(TRACE_JSON_FILENAME))?;
    let events: Vec<raw::Event> =
        serde_json::from_slice(&trace).map_err(|e| format!("Failed to parse the trace: {e}"))?;

    let mut types: BTreeMap<u64, Vec<raw::Type>> = BTreeMap::new();
    let entries = std::fs::read_dir(directory).map_err(|e| e.to_string())?;
    for entry in entries.filter_map(Result::ok) {
        if let Some(checker) = entry
            .file_name()
            .to_str()
            .and_then(checker_id_from_filename)
        {
            let json = read(&entry.path())?;
            let of_checker = serde_json::from_slice(&json)
                .map_err(|e| format!("Failed to parse {:?}: {e}", entry.path()))?;
            types.insert(checker, of_checker);
        }
    }

    let mut lanes = read_lanes(&events);
    // one that didn't get any files is there too
    for checker in types.keys() {
        lanes.entry(*checker).or_default();
    }
    let repeated = find_repeated(&types);
    let checkers = lanes
        .into_iter()
        .map(|(id, files)| Checker {
            id,
            end: files
                .iter()
                .map(|file| file.start + file.duration)
                .fold(0.0, f64::max),
            files,
            types: types.get(&id).map_or(0, Vec::len),
        })
        .collect();
    Ok(Lanes { checkers, repeated })
}

/// Checks the project a few times. Everything goes to a directory of its own, and that's removed again.
pub async fn measure(
    mut app: AppData,
    directory: &Path,
    controller: &ProcessController,
    on_stage: &(dyn Fn(&str) + Send + Sync),
) -> Result<Checkers, String> {
    app.types_json = Vec::new();
    app.trace_json = Vec::new();
    app.outputs_dir = directory.to_path_buf();
    let result = measure_in(&app, directory, controller, on_stage).await;
    let _ = tokio::fs::remove_dir_all(directory).await;
    result
}

async fn measure_in(
    app: &AppData,
    directory: &Path,
    controller: &ProcessController,
    on_stage: &(dyn Fn(&str) + Send + Sync),
) -> Result<Checkers, String> {
    on_stage(&format!(
        "checking with {DEFAULT_CHECKERS} checkers, with a trace"
    ));
    let run = async |checkers: usize, flags: &str| {
        let flags = format!("--extendedDiagnostics --checkers {checkers} {flags}");
        let output = app.call_typescript(controller, flags).await?;
        Metrics::parse(&output.stdout)
            .filter(|metrics| metrics.files > 0)
            .ok_or_else(|| {
                explain_failure(
                    &output.stdout,
                    &output.stderr,
                    output.status.code(),
                    &app.project_root,
                )
            })
    };
    remove_compiler_outputs(directory)?;
    let trace = make_cli_arg("--generateTrace", &directory.to_string_lossy());
    let traced = run(DEFAULT_CHECKERS, &trace).await?;
    let from = directory.to_path_buf();
    let lanes = tokio::task::spawn_blocking(move || read(&from))
        .await
        .map_err(|e| e.to_string())??;
    if lanes
        .checkers
        .iter()
        .all(|checker| checker.files.is_empty())
    {
        return Err("The compiler didn't check any files, so there's nothing to see.".to_string());
    }

    let samples = samples_for(traced.check);
    let mut fastest: [Option<Metrics>; 2] = [None, None];
    for sample in 1..=samples {
        for (best, checkers) in fastest.iter_mut().zip([1, DEFAULT_CHECKERS]) {
            let what = if checkers == 1 {
                "1 checker".to_string()
            } else {
                format!("{checkers} checkers")
            };
            on_stage(&format!("timing it with {what} ({sample} of {samples})"));
            let metrics = run(checkers, "").await?;
            if best.as_ref().is_none_or(|best| metrics.check < best.check) {
                *best = Some(metrics);
            }
        }
    }
    let [Some(single), Some(parallel)] = fastest else {
        return Err("It wasn't timed.".to_string());
    };
    Ok(Checkers {
        lanes,
        single,
        parallel,
    })
}

#[cfg(test)]
pub mod tests {
    use super::*;
    use crate::{
        generate::tests::{app_data, project},
        utils::tests::TempDir,
    };
    use serde_json::json;

    pub fn lanes() -> Lanes {
        let event = |ph: &str, checker: u64, path: &str, ms: f64| json!({ "name": "checkSourceFile", "ph": ph, "ts": 5000.0 + ms * 1000.0, "pid": 1, "tid": 2 + checker, "cat": "check", "args": { "path": path, "checkerId": checker } });
        let trace = json!([
            { "name": "process_name", "ph": "M", "ts": 1.0, "args": { "name": "tsc" } },
            event("B", 0, "/a.ts", 0.0),
            event("B", 1, "/b.ts", 10.0),
            event("E", 0, "/a.ts", 20.0),
            event("B", 1, "/inside.ts", 30.0),
            event("E", 1, "/inside.ts", 40.0),
            event("E", 1, "/b.ts", 90.0),
            event("B", 1, "/c.ts", 90.0),
            event("E", 1, "/c.ts", 100.0),
        ]);
        let of = |path: &str| json!({ "id": 1, "firstDeclaration": { "path": path } });
        let zod = "/node_modules/zod/index.d.ts";
        let dir = TempDir::new();
        for (name, json) in [
            ("trace.json", trace),
            (
                "types_0.json",
                json!([{ "id": 1 }, of(zod), of(zod), of("/a.ts")]),
            ),
            ("types_1.json", json!([of(zod), of("/b.ts"), of("/b.ts")])),
            ("types_2.json", json!([{ "id": 1 }])),
        ] {
            std::fs::write(dir.path().join(name), json.to_string()).unwrap();
        }
        read(dir.path()).unwrap()
    }

    #[test]
    fn sees_who_waits_and_what_is_made_again() {
        let lanes = lanes();
        let checkers: Vec<_> = lanes
            .checkers
            .iter()
            .map(|checker| (checker.id, checker.files.len(), checker.end, checker.types))
            .collect();
        assert_eq!(
            checkers,
            [(0, 1, 20.0, 4), (1, 2, 100.0, 3), (2, 0, 0.0, 1)]
        );
        assert_eq!(lanes.last().unwrap().id, 1);
        assert_eq!(lanes.checkers[1].files[0].duration, 80.0);
        assert!((lanes.idle_share() - 0.6).abs() < 1e-9);
        assert_eq!(
            lanes.repeated,
            [
                Repeated {
                    package: None,
                    types: 3,
                    again: 1
                },
                Repeated {
                    package: Some("zod".to_string()),
                    types: 3,
                    again: 1
                },
            ]
        );
    }

    #[tokio::test]
    async fn measures_a_project() {
        let Some(project) = project() else { return };
        let data = TempDir::new();
        let app = app_data(project.path(), data.path());
        let directory = data.path().join("checkers");
        let stages = std::sync::Mutex::new(Vec::new());
        let checkers = measure(app, &directory, &ProcessController::new(), &|stage| {
            stages.lock().unwrap().push(stage.to_string());
        })
        .await
        .unwrap();
        assert!(checkers.lanes.checkers.len() > 1);
        assert!(checkers.parallel.types > checkers.single.types);
        assert_eq!(checkers.parallel.files, checkers.single.files);
        assert!(!checkers.lanes.repeated.is_empty());
        assert_eq!(stages.into_inner().unwrap().len(), 7);
        assert!(!directory.exists());
    }
}
