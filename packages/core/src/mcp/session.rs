//! What the command line tool has instead of a server: the last benchmark is saved, so that the next command can be about it.

use super::{
    History, MAX_AGE,
    app::{self, Page},
    bench::{Benchmark, BenchmarkOptions, Metrics, OwnVersion, Run},
    feedback::{BugReport, Draft, Evidence, Failure, describe_benchmark},
    insights::Insights,
    projects::Project,
    remove_old_directories,
    report::{self, Paths, Summary},
};
use crate::{
    app_data::{AppData, init::generate_session_id},
    checkers::{self, Checkers},
    feedback::Feedback,
    generate::validate_types_and_trace_async,
    process_controller::ProcessController,
};
use serde::{Deserialize, Serialize};
use std::{
    collections::{HashMap, hash_map::DefaultHasher},
    hash::{Hash, Hasher},
    path::{Path, PathBuf},
    sync::{Arc, OnceLock},
    time::SystemTime,
};
use tokio::process::Command;

const STATE_FILENAME: &str = "session.json";
const NOTHING_YET: &str = "There's nothing to look at yet. Call `benchmark` first.";

/// What's saved of a [`Run`]. The rest is in the files of the compiler.
#[derive(Clone, Deserialize, Serialize)]
struct SavedRun {
    number: usize,
    project: Project,
    note: Option<String>,
    metrics: Metrics,
    samples: usize,
    #[serde(default)]
    by_default: Option<Metrics>,
    own_version: Option<OwnVersion>,
    #[serde(default)]
    with_own: f64,
    errors: Vec<String>,
    finished: SystemTime,
    changed_files: Vec<String>,
}

#[derive(Default, Deserialize, Serialize)]
struct State {
    benchmarks: usize,
    /// by tsconfig
    history: HashMap<PathBuf, History>,
    latest: Option<SavedRun>,
    report: String,
    /// of the last benchmark, if it didn't work
    failure: Option<Failure>,
}

pub struct Session {
    pub base: AppData,
    /// what relative paths are relative to
    pub working_directory: PathBuf,
    directory: PathBuf,
    state: State,
}

pub struct BenchmarkResult {
    pub run: Run,
    pub report: String,
    pub baseline: Option<Summary>,
}

impl Session {
    /// The one of this repository, so it doesn't matter in which directory of it someone is.
    pub fn open(base: AppData, working_directory: PathBuf) -> Self {
        let repository = working_directory
            .ancestors()
            .find(|directory| directory.join(".git").exists())
            .unwrap_or(&working_directory);
        let mut hasher = DefaultHasher::new();
        repository.hash(&mut hasher);
        let sessions = base.data_dir.join("cli");
        remove_old_directories(&sessions, MAX_AGE * 15);
        let directory = sessions.join(format!("{:016x}", hasher.finish()));
        // one from another version may not make sense anymore, and that's fine
        let state = std::fs::read(directory.join(STATE_FILENAME))
            .ok()
            .and_then(|json| serde_json::from_slice(&json).ok())
            .unwrap_or_default();
        Self {
            base,
            working_directory,
            directory,
            state,
        }
    }

    pub fn paths(&self) -> Paths {
        Paths(self.working_directory.clone())
    }

    fn save(&self) -> Result<(), String> {
        let path = self.directory.join(STATE_FILENAME);
        let temporary = self
            .directory
            .join(format!("{STATE_FILENAME}.{}", std::process::id()));
        let json = serde_json::to_vec(&self.state).map_err(|e| e.to_string())?;
        std::fs::create_dir_all(&self.directory)
            .and_then(|()| std::fs::write(&temporary, json))
            // so that nobody ever reads half of it
            .and_then(|()| std::fs::rename(&temporary, &path))
            .map_err(|e| format!("Could not save the benchmark in {}: {e}", path.display()))
    }

    /// Two of them can run at the same time, so these are never shared.
    fn new_outputs_dir(&self) -> PathBuf {
        self.directory.join(generate_session_id())
    }

    fn outputs_dir_of(&self, number: usize) -> PathBuf {
        self.directory.join(number.to_string())
    }

    pub async fn benchmark(
        &mut self,
        project: Project,
        options: BenchmarkOptions,
        on_stage: &(dyn Fn(&str) + Send + Sync),
    ) -> Result<BenchmarkResult, String> {
        self.state.benchmarks += 1;
        let number = self.state.benchmarks;
        let requested = project.tsconfig.clone();
        let failure = |message: &String| Failure {
            root: project.root.clone(),
            tsconfig: project.tsconfig.clone(),
            message: message.clone(),
        };
        let outputs_dir = self.new_outputs_dir();
        let result = Benchmark {
            base: &self.base,
            project: project.clone(),
            number,
            options,
            outputs_dir: outputs_dir.clone(),
            on_stage,
        }
        .run()
        .await;
        self.state.failure = result.as_ref().err().map(failure);
        let mut run = match result {
            Ok(run) => run,
            Err(e) => {
                let _ = std::fs::remove_dir_all(&outputs_dir);
                self.save()?;
                return Err(e);
            }
        };

        // these files can be huge, so only the last ones are kept
        if let Some(old) = &self.state.latest {
            let _ = std::fs::remove_dir_all(self.outputs_dir_of(old.number));
        }
        run.outputs_dir = self.outputs_dir_of(number);
        let _ = std::fs::remove_dir_all(&run.outputs_dir);
        std::fs::rename(&outputs_dir, &run.outputs_dir)
            .map_err(|e| format!("Could not keep the files of the compiler: {e}"))?;

        let paths = self.paths();
        let history = self.state.history.entry(requested).or_default();
        if options.new_baseline {
            *history = History::default();
        }
        let baseline = history.baseline.clone();
        let report = report::report(&run, baseline.as_ref(), history.previous.as_ref(), &paths);
        let summary = Summary::from(&run);
        history.baseline.get_or_insert_with(|| summary.clone());
        history.previous = Some(summary);

        self.state.report.clone_from(&report);
        self.state.latest = Some(SavedRun {
            number,
            project: run.project.clone(),
            note: run.note.clone(),
            metrics: run.metrics.clone(),
            samples: run.samples,
            by_default: run.by_default.clone(),
            own_version: run.own_version.clone(),
            with_own: run.with_own,
            errors: run.errors.clone(),
            finished: run.finished,
            changed_files: run.changed_files.clone(),
        });
        self.save()?;
        Ok(BenchmarkResult {
            run,
            report,
            baseline,
        })
    }

    /// See `crate::checkers`
    pub async fn measure_checkers(
        &self,
        project: &Project,
        on_stage: &(dyn Fn(&str) + Send + Sync),
    ) -> Result<Checkers, String> {
        let directory = self.new_outputs_dir();
        let app = project.app_data(&self.base, directory.clone()).await;
        let controller = ProcessController::that_kills_descendants();
        checkers::measure(app, &directory, &controller, on_stage).await
    }

    pub fn has_benchmark(&self) -> bool {
        self.state.latest.is_some()
    }

    /// The last benchmark that worked
    pub async fn latest(&self) -> Result<Run, String> {
        let saved = self.state.latest.clone().ok_or(NOTHING_YET)?;
        let outputs_dir = self.outputs_dir_of(saved.number);
        if !outputs_dir.is_dir() {
            return Err(NOTHING_YET.to_string());
        }
        let ((types, _), (trace, _)) =
            validate_types_and_trace_async(&outputs_dir.to_string_lossy()).await?;
        tokio::task::spawn_blocking(move || {
            Ok(Run {
                number: saved.number,
                project: saved.project,
                note: saved.note,
                metrics: saved.metrics,
                samples: saved.samples,
                by_default: saved.by_default,
                own_version: saved.own_version,
                with_own: saved.with_own,
                errors: saved.errors,
                insights: Insights::new(&trace, &types)?,
                types,
                outputs_dir,
                finished: saved.finished,
                changed_files: saved.changed_files,
                findings: OnceLock::new(),
                database: OnceLock::new(),
                type_users: OnceLock::new(),
                file_graph: OnceLock::new(),
            })
        })
        .await
        .map_err(|e| e.to_string())?
    }

    /// Returns where in the app that is. There can only be one app, so it fails if it's open already.
    pub async fn open_in_app(
        &self,
        program: Command,
        page: Option<Page>,
        type_id: Option<usize>,
    ) -> Result<Option<String>, String> {
        let run = self.latest().await?;
        let path = app::page_of(&run, page, type_id)?;
        let directory = self.directory.join("app");
        let run = Arc::new(run);
        app::open(
            program,
            &self.base,
            run,
            &directory,
            path.clone(),
            &mut None,
        )
        .await?;
        Ok(path)
    }

    pub async fn bug_report(
        &self,
        description: String,
        path: PathBuf,
    ) -> Result<BugReport, String> {
        let evidence = Evidence {
            run: match &self.state.latest {
                Some(_) => Some(Arc::new(self.latest().await?)),
                None => None,
            },
            report: self.state.report.clone(),
            failure: self.state.failure.clone(),
        };
        if evidence.run.is_none() && evidence.failure.is_none() {
            return Err("A bug report is about a benchmark, and there hasn't been one yet. Call `benchmark` first.".to_string());
        }
        let workspace = self.new_outputs_dir();
        let report = BugReport::create(&self.base, evidence, description, &workspace, path).await;
        let _ = std::fs::remove_dir_all(&workspace);
        report
    }

    /// Doesn't send it, because the user has to see it first.
    pub async fn draft(
        &self,
        mut feedback: Feedback,
        with_bug_report: bool,
    ) -> Result<Draft, String> {
        feedback.version.clone_from(&self.base.version);
        feedback.platform.clone_from(&self.base.platform);
        feedback.client = "the command line".to_string();
        if let Some(latest) = &self.state.latest {
            feedback.benchmark = describe_benchmark(&latest.metrics, self.state.benchmarks);
        }
        let code = generate_session_id();
        let report = if with_bug_report {
            let path = self.directory.join(format!("feedback-{code}.zip"));
            let report = self.bug_report(feedback.to_string(), path).await?;
            report.check_size().await?;
            Some(report)
        } else {
            None
        };
        Ok(Draft {
            code,
            feedback,
            report,
        })
    }

    /// Somewhere to put the files of the compiler for now
    pub fn temporary_directory(&self) -> TemporaryDirectory {
        TemporaryDirectory(self.new_outputs_dir())
    }
}

/// Removed when it's dropped, also if someone presses Ctrl+C
pub struct TemporaryDirectory(PathBuf);

impl TemporaryDirectory {
    pub fn path(&self) -> &Path {
        &self.0
    }
}

impl Drop for TemporaryDirectory {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}
