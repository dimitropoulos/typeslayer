//! Runs the compiler, and makes sense of what comes out

use super::{
    findings::Findings, insights::Insights, projects::Project, query::Database, report::count,
    setup,
};
use crate::checkers::DEFAULT_CHECKERS;
use crate::{
    analytics::{
        TypeSlayerEvent,
        event_generate_trace_fail::{EventGenerateTraceFail, EventGenerateTraceFailArgs},
        event_generate_trace_success::{EventGenerateTraceSuccess, EventGenerateTraceSuccessArgs},
    },
    app_data::{AppData, init::generate_session_id},
    file_reasons::{FileGraph, read_file_reasons},
    generate::{run_generate_trace_in_time, validate_types_and_trace_async},
    load_bearing::TypeUsers,
    process_controller::{CommandOutput, ProcessController},
    validate::{
        compiler_outputs::has_compiler_outputs, trace_json::TraceEvent, types_json::TypesJsonSchema,
    },
};
use regex::Regex;
use serde::{Deserialize, Serialize};
use std::{
    collections::{BTreeSet, HashSet},
    path::{Path, PathBuf},
    sync::OnceLock,
    time::{Duration, Instant, SystemTime},
};

/// What `--extendedDiagnostics` says
#[derive(Debug, Clone, Default, PartialEq, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Metrics {
    pub files: u64,
    pub types: u64,
    pub instantiations: u64,
    pub memory_kb: u64,
    /// in seconds, and so are the others
    pub parse: f64,
    pub bind: f64,
    pub check: f64,
    pub total: f64,
}

impl Metrics {
    fn total_duration(&self) -> Duration {
        Duration::from_secs_f64(self.total.max(0.0))
    }

    /// `None` if the compiler didn't get to checking anything
    pub fn parse(stdout: &str) -> Option<Self> {
        let value = |name: &str| {
            stdout.lines().find_map(|line| {
                let value = line.strip_prefix(name)?.strip_prefix(':')?.trim();
                value.trim_end_matches(['s', 'K']).parse::<f64>().ok()
            })
        };
        let files = value("Files")? as u64;
        let check = match value("Check time") {
            Some(check) => check,
            // The compiler leaves it out if it's exactly 0. Without files that happens on Windows, where the clock isn't as
            // precise.
            None if files == 0 => 0.0,
            None => return None,
        };
        Some(Self {
            files,
            types: value("Types")? as u64,
            instantiations: value("Instantiations")? as u64,
            memory_kb: value("Memory used").unwrap_or(0.0) as u64,
            parse: value("Parse time").unwrap_or(0.0),
            bind: value("Bind time").unwrap_or(0.0),
            check,
            total: value("Total time")?,
        })
    }
}

/// The errors that the compiler reported, without the lines that elaborate on them
pub fn parse_errors(stdout: &str) -> Vec<String> {
    static REGEX: OnceLock<Regex> = OnceLock::new();
    let regex = REGEX.get_or_init(|| Regex::new(r"^(\S.*\(\d+,\d+\): )?error TS\d+: ").unwrap());
    const MAX: usize = 300;
    stdout
        .lines()
        .filter(|line| regex.is_match(line))
        .map(|line| match line.char_indices().nth(MAX) {
            Some((end, _)) => format!("{}…", &line[..end]),
            None => line.to_string(),
        })
        .collect()
}

/// How long it takes with the TypeScript that the project has now, if that isn't the one for the trace
#[derive(Debug, Clone, PartialEq, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OwnVersion {
    /// like `6.0`
    pub version: String,
    pub metrics: Metrics,
}

#[derive(Debug)]
pub struct Run {
    pub number: usize,
    pub project: Project,
    /// something to know about how the project was chosen
    pub note: Option<String>,
    /// with the times of the fastest of `samples`
    pub metrics: Metrics,
    pub samples: usize,
    /// The same with as many checkers as the compiler has by default, and that's how long people wait. The slowest one decides,
    /// so what makes the run with one checker faster doesn't always change this. `None` if that could need too much memory.
    pub by_default: Option<Metrics>,
    /// the same with the project's own TypeScript, if somebody asked for it
    pub own_version: Option<OwnVersion>,
    /// How long people wait with the project's own version, in seconds. If it wasn't measured, then it's an estimate.
    pub with_own: f64,
    pub errors: Vec<String>,
    pub insights: Insights,
    pub types: TypesJsonSchema,
    pub outputs_dir: PathBuf,
    pub finished: SystemTime,
    /// Files of the project that were changed while it was going on. It can have seen both versions of them.
    pub changed_files: Vec<String>,
    /// These take a while to make, and they aren't always needed
    pub findings: OnceLock<Result<Findings, String>>,
    pub database: OnceLock<Result<Database, String>>,
    pub type_users: OnceLock<TypeUsers>,
    pub file_graph: OnceLock<Option<FileGraph>>,
}

impl Run {
    pub fn type_users(&self) -> &TypeUsers {
        self.type_users.get_or_init(|| TypeUsers::new(&self.types))
    }

    /// `None` if it's not known why the files are there. That's only the case for benchmarks of older versions.
    pub fn file_graph(&self) -> Option<&FileGraph> {
        self.file_graph
            .get_or_init(|| read_file_reasons(&self.outputs_dir, &[]).map(FileGraph::new))
            .as_ref()
    }
}

/// The files that were changed since then, out of these
fn changed_since(started: SystemTime, files: impl IntoIterator<Item = String>) -> Vec<String> {
    let now = SystemTime::now();
    files
        .into_iter()
        .filter(|file| match std::fs::metadata(file) {
            // a time in the future doesn't say anything
            Ok(metadata) => metadata
                .modified()
                .is_ok_and(|modified| modified > started && modified <= now),
            Err(e) => e.kind() == std::io::ErrorKind::NotFound,
        })
        .collect()
}

/// The time that a run without a trace takes varies, so quick ones are repeated.
fn samples_for(check_seconds: f64) -> usize {
    match check_seconds {
        ..5.0 => 3,
        5.0..15.0 => 2,
        _ => 1,
    }
}

/// Several checkers need two or three times the memory of one, so that's not worth the risk in a project that needs a lot already
const MAX_MEMORY_KB: u64 = 4_000_000;

/// From this many types on, writing them out takes longer than checking the project. They're long, and mostly not interesting.
const MANY_TYPES: u64 = 400_000;
/// What the compiler needs for a trace, for every type
const TRACE_BYTES: u64 = 5_000;

/// What to tell someone who has to wait for it
fn describe_trace(metrics: &Metrics) -> String {
    let stage = format!(
        "type checking it again, with a trace ({} types, and it took {:.1}s without one",
        count(metrics.types),
        metrics.total
    );
    if metrics.types < MANY_TYPES {
        return stage + ")";
    }
    format!(
        "{stage}. This one can take 5 times as long, and about {} GB of memory)",
        (metrics.types * TRACE_BYTES).div_ceil(1_000_000_000)
    )
}

#[derive(Clone, Copy, Debug, Default)]
pub struct BenchmarkOptions {
    /// Compare with this one from now on
    pub new_baseline: bool,
    /// Also see how long the project's own version of TypeScript takes
    pub with_own_version: bool,
}

pub struct Benchmark<'a> {
    pub base: &'a AppData,
    pub project: Project,
    pub number: usize,
    pub options: BenchmarkOptions,
    pub outputs_dir: PathBuf,
    /// gets told what's going on
    pub on_stage: &'a (dyn Fn(&str) + Send + Sync),
}

impl Benchmark<'_> {
    pub async fn run(self) -> Result<Run, String> {
        let started_at = SystemTime::now();
        let mut project = self.project.clone();
        let mut note = None;
        let controller = ProcessController::that_kills_descendants();

        // Without a trace first. It's quick, and it says what to expect of the trace.
        (self.on_stage)(&format!("type checking {}", project.tsconfig.display()));
        let mut app = project.app_data(self.base, self.outputs_dir.clone()).await;
        let (mut metrics, mut errors) = time(&app, &controller).await?;

        // A tsconfig can be nothing but a list of others. That's what every new Vite project has, for example.
        if metrics.files == 0 && errors.is_empty() {
            let (chosen, why) = choose_reference(self.base, &project, &controller).await?;
            (self.on_stage)(&format!("type checking {}", chosen.tsconfig.display()));
            project = chosen;
            note = Some(why);
            app = project.app_data(self.base, self.outputs_dir.clone()).await;
            (metrics, errors) = time(&app, &controller).await?;
        }
        if metrics.files == 0 {
            return Err(explain_failure(
                &errors.join("\n"),
                "",
                None,
                &app.project_root,
            ));
        }

        (self.on_stage)(&describe_trace(&metrics));
        let is_shortened = metrics.types >= MANY_TYPES;
        if is_shortened {
            app = app.without_full_names();
        }
        let traced = trace(&app, &controller, Some(metrics.total_duration())).await?;
        let notes: Vec<String> = [
            app.compiler_note(),
            app.translation_note(),
            app.incremental_note().await,
            note,
            is_shortened.then(|| {
                format!(
                    "This project has more than {} types, so the compiler shortened how it writes the long ones. They end with `...`.",
                    count(MANY_TYPES)
                )
            }),
        ]
        .into_iter()
        .flatten()
        .collect();
        let note = (!notes.is_empty()).then(|| notes.join("\n\n"));

        let started = Instant::now();
        let ((types, types_size), (trace, trace_size)) =
            validate_types_and_trace_async(&self.outputs_dir.to_string_lossy()).await?;
        app.types_json = types;
        app.trace_json = trace;
        EventGenerateTraceSuccess::send(
            &app,
            EventGenerateTraceSuccessArgs {
                duration: (traced.duration + started.elapsed()).as_millis() as u64,
                // these have the errors of the project, so they stay here
                stdout: None,
                stderr: None,
                trace_json_file_size: trace_size,
                types_json_file_size: types_size,
            },
        )
        .await;
        let types = std::mem::take(&mut app.types_json);
        let trace = std::mem::take(&mut app.trace_json);

        (self.on_stage)("analyzing the trace");
        let mut files: BTreeSet<String> = trace
            .iter()
            .filter_map(|event| match event {
                TraceEvent::CreateSourceFile { args, .. } => Some(args.path.clone()),
                _ => None,
            })
            // it also looks for the output of other projects, which doesn't have to be there
            .filter(|path| std::path::Path::new(path).exists())
            .collect();
        files.insert(project.tsconfig.to_string_lossy().into_owned());
        let (types, insights) = tokio::task::spawn_blocking(move || {
            let insights = Insights::new(&trace, &types);
            (types, insights)
        })
        .await
        .map_err(|e| e.to_string())?;
        let insights = insights?;

        // Writing a trace takes time too, so that's not the run to get the times from.
        let samples = samples_for(metrics.check);
        for sample in 2..=samples {
            (self.on_stage)(&format!(
                "timing it without a trace ({sample} of {samples})"
            ));
            let (timed, _) = time(&app, &controller).await?;
            if timed.check < metrics.check {
                metrics = timed;
            }
        }
        let slower_by = app.is_slower_by();
        let mut by_default = None;
        if metrics.memory_kb <= MAX_MEMORY_KB {
            for _ in 0..samples {
                (self.on_stage)(&format!("timing it with {DEFAULT_CHECKERS} checkers"));
                let flags = format!("--checkers {DEFAULT_CHECKERS}");
                // everything else is there already, so that's no reason to give up
                let Ok((_, timed)) = run(&app, &controller, flags).await else {
                    break;
                };
                if by_default
                    .as_ref()
                    .is_none_or(|fastest: &Metrics| timed.total < fastest.total)
                {
                    by_default = Some(timed);
                }
            }
        }
        let own_version = if self.options.with_own_version {
            let version = app
                .typescript_version_of_project()
                .ok_or("The project doesn't have a `typescript` of its own that could be timed.")?;
            (self.on_stage)(&format!(
                "timing it with the project's own TypeScript {version}"
            ));
            app.project_compiler = true;
            let (metrics, _) = time(&app, &controller).await?;
            Some(OwnVersion { version, metrics })
        } else {
            None
        };

        let with_own = match &own_version {
            Some(own) => own.metrics.total,
            None => metrics.total * slower_by,
        };

        let changed_files = tokio::task::spawn_blocking(move || changed_since(started_at, files))
            .await
            .map_err(|e| e.to_string())?;

        Ok(Run {
            number: self.number,
            project,
            note,
            metrics,
            samples,
            by_default,
            own_version,
            with_own,
            errors: traced.errors,
            insights,
            types,
            outputs_dir: self.outputs_dir,
            finished: SystemTime::now(),
            changed_files,
            findings: OnceLock::new(),
            database: OnceLock::new(),
            type_users: OnceLock::new(),
            file_graph: OnceLock::new(),
        })
    }
}

/// Only checks it
async fn time(
    app: &AppData,
    controller: &ProcessController,
) -> Result<(Metrics, Vec<String>), String> {
    let (stdout, metrics) = run(app, controller, String::new()).await?;
    Ok((metrics, parse_errors(&stdout)))
}

async fn run(
    app: &AppData,
    controller: &ProcessController,
    flags: String,
) -> Result<(String, Metrics), String> {
    let output = app
        .call_typescript(controller, flags)
        .await
        .map_err(|e| explain_failure("", &e, None, &app.project_root))?;
    let metrics = Metrics::parse(&output.stdout).ok_or_else(|| {
        explain_failure(
            &output.stdout,
            &output.stderr,
            output.status.code(),
            &app.project_root,
        )
    })?;
    Ok((output.stdout, metrics))
}

struct Traced {
    metrics: Metrics,
    errors: Vec<String>,
    duration: Duration,
}

async fn trace(
    app: &AppData,
    controller: &ProcessController,
    checking: Option<Duration>,
) -> Result<Traced, String> {
    let started = Instant::now();
    let (output, normalized) = run_generate_trace_in_time(app, controller, checking)
        .await
        .map_err(|e| explain_failure("", &e, None, &app.project_root))?;
    let CommandOutput {
        status,
        stdout,
        stderr,
    } = output;

    // Type errors aren't a problem: the compiler checks everything anyway, and then the trace is as good as any.
    match (Metrics::parse(&stdout), normalized) {
        (Some(metrics), Ok(())) => Ok(Traced {
            metrics,
            errors: parse_errors(&stdout),
            duration: started.elapsed(),
        }),
        (metrics, normalized) => {
            let explanation = match normalized {
                // what the compiler printed doesn't explain this, because it did its part
                Err(e) if metrics.is_some() && has_compiler_outputs(&app.outputs_dir()) => {
                    format!(
                        "The compiler finished, but TypeSlayer couldn't process its files. Try it again.\n\n```\n{e}\n```"
                    )
                }
                Err(e) if metrics.is_some() => explain_failure(
                    &stdout,
                    &format!("{stderr}\n{e}"),
                    status.code(),
                    &app.project_root,
                ),
                _ => explain_failure(&stdout, &stderr, status.code(), &app.project_root),
            };
            EventGenerateTraceFail::send(
                app,
                EventGenerateTraceFailArgs {
                    duration: started.elapsed().as_millis() as u64,
                    stdout: Some(stdout),
                    stderr: Some(stderr),
                },
            )
            .await;
            Err(explanation)
        }
    }
}

/// The one with the most files, out of the projects that a tsconfig refers to
async fn choose_reference(
    base: &AppData,
    project: &Project,
    controller: &ProcessController,
) -> Result<(Project, String), String> {
    const MAX: usize = 8;
    let name = project.tsconfig.display();
    let references = project.references(base).await;
    if references.is_empty() {
        return Err(format!(
            "{name} doesn't include any files, so there's nothing to check. Look at its `files` and `include`, or pass another tsconfig as `project`."
        ));
    }
    let names: Vec<String> = references
        .iter()
        .map(|reference| format!("- {}", reference.tsconfig.display()))
        .collect();
    if references.len() > MAX {
        return Err(format!(
            "{name} has no files of its own, it only refers to {} other projects. Use `find_projects` with `measure: true` to see which are slow, and pass one of these as `project`:\n{}",
            references.len(),
            names.join("\n")
        ));
    }

    let mut largest: Option<(usize, Project)> = None;
    for reference in references {
        let mut app = reference.app_data(base, PathBuf::new()).await;
        app.settings.extra_tsc_flags = String::new();
        let output = app
            .run_compiler(controller, "--listFilesOnly".to_string())
            .await?;
        let files = output
            .stdout
            .lines()
            .filter(|line| !line.replace('\\', "/").contains("/node_modules/"))
            .count();
        if largest.as_ref().is_none_or(|(most, _)| files > *most) {
            largest = Some((files, reference));
        }
    }
    let (_, chosen) = largest.ok_or("Could not list the files of the project")?;
    let note = format!(
        "{name} has no files of its own, it only refers to other projects. This is the largest of those. Pass another one as `project` to benchmark that:\n{}",
        names.join("\n")
    );
    Ok((chosen, note))
}

/// What's good to know before making a trace for the app
#[derive(Debug, Default)]
pub struct FirstLook {
    /// The project has no files of its own, and this is the largest one that it refers to
    pub instead: Option<Project>,
    /// It makes so many types that writing them in full takes longer than everything else
    pub has_many_types: bool,
    /// How long that took
    pub checking: Option<Duration>,
}

/// Only checks it, which doesn't take long compared with a trace. It's fine if that fails: then the trace fails too, and that
/// says why.
pub async fn look_first(
    app: &AppData,
    controller: &ProcessController,
) -> Result<FirstLook, String> {
    let mut timed = app.clone_without_outputs();
    timed.settings.extra_tsc_flags += " --extendedDiagnostics";
    let Ok((metrics, errors)) = time(&timed, controller).await else {
        return Ok(FirstLook::default());
    };
    let mut first = FirstLook {
        instead: None,
        has_many_types: metrics.types >= MANY_TYPES,
        checking: Some(metrics.total_duration()),
    };
    if metrics.files == 0
        && errors.is_empty()
        && let Some(tsconfig) = &app.selected_tsconfig
        && app.settings.apply_tsc_project_flag
    {
        let project = Project {
            root: app.project_root.clone(),
            tsconfig: tsconfig.clone(),
        };
        let (chosen, _) = choose_reference(&timed, &project, controller).await?;
        first.instead = Some(chosen);
    }
    Ok(first)
}

/// Checks a project once, with a trace. Quicker than a benchmark, for when it's not about the time.
pub async fn trace_once(
    base: &AppData,
    project: &Project,
    outputs_dir: PathBuf,
) -> Result<(Metrics, Vec<String>), String> {
    // nobody reads the types that this writes
    let app = project
        .app_data(base, outputs_dir)
        .await
        .without_full_names();
    let controller = ProcessController::that_kills_descendants();
    let traced = trace(&app, &controller, None).await?;
    Ok((traced.metrics, traced.errors))
}

/// How long only checking takes, to compare projects with each other
pub async fn measure(base: &AppData, project: &Project) -> Result<Measured, String> {
    // it can have to write something for the compiler
    let outputs_dir = std::env::temp_dir().join(format!("typeslayer-{}", generate_session_id()));
    let mut app = project.app_data(base, outputs_dir.clone()).await;
    app.settings.extra_tsc_flags += " --listFiles";
    let controller = ProcessController::that_kills_descendants();
    let result = run(&app, &controller, String::new()).await;
    let _ = tokio::fs::remove_dir_all(&outputs_dir).await;
    let (stdout, metrics) = result?;
    Ok(Measured {
        note: app.compiler_note(),
        metrics,
        errors: parse_errors(&stdout).len(),
        sources: parse_sources(&stdout),
    })
}

/// A project in comparison with others
pub struct Measured {
    /// if this wasn't the compiler of the project
    pub note: Option<String>,
    pub metrics: Metrics,
    pub errors: usize,
    /// The files that were checked. So without declarations, because those are only read.
    pub sources: HashSet<PathBuf>,
}

impl Measured {
    /// At the root of a monorepo there's often a tsconfig that's only for editors or tools. With more errors than files, nobody
    /// checks anything with it.
    pub fn is_in_use(&self) -> bool {
        self.errors <= self.sources.len()
    }
}

/// From `--listFiles`
fn parse_sources(stdout: &str) -> HashSet<PathBuf> {
    const SOURCES: [&str; 8] = ["ts", "tsx", "mts", "cts", "js", "jsx", "mjs", "cjs"];
    stdout
        .lines()
        .map(Path::new)
        .filter(|path| {
            path.is_absolute()
                && path
                    .extension()
                    .and_then(|extension| extension.to_str())
                    .is_some_and(|extension| SOURCES.contains(&extension))
                // `a.d.ts`, and also `a.d.css.ts`
                && !path
                    .file_name()
                    .is_some_and(|name| name.to_string_lossy().contains(".d."))
                && !path.components().any(|part| part.as_os_str() == "node_modules")
        })
        .map(Path::to_path_buf)
        .collect()
}

const CONFIG_ADVICE: &str = "The compiler didn't accept the configuration, so it didn't check anything. Fix this in the tsconfig first.";

/// Why the compiler stopped before it was done and what to do about that, if it's something that's known. The first line is
/// a summary.
pub fn reason_for(output: &str, exit_code: Option<i32>, project_root: &Path) -> Option<String> {
    let has = |texts: &[&str]| texts.iter().any(|text| output.contains(text));
    static CONFIG_ERROR: OnceLock<Regex> = OnceLock::new();
    let config_error = CONFIG_ERROR
        .get_or_init(|| Regex::new(r"(?m)^\S.*\.json\(\d+,\d+\): error TS\d+: ").unwrap());
    let advice = if has(&["TypeSlayer needs TypeScript"]) {
        setup::TOO_OLD
    } else if has(&[
        "Error: Cannot find module 'typescript",
        "Cannot find package 'typescript",
        "Error: Cannot find module '@typescript/native/",
        "tried to access typescript",
    ]) {
        "TypeScript isn't installed in this project. Install the dependencies with the project's package manager, or add `typescript` to the `devDependencies` if it's missing. In a monorepo, check that `project` is the right package."
    } else if has(&[
        "out of memory",
        "cannot allocate memory",
        "heap limit",
        "signal: killed",
    ]) || exit_code == Some(137)
    {
        "The compiler ran out of memory. Make a temporary tsconfig next to this one that extends it and has only part of the files in `include`, and pass that as `project`. Repeat with other parts to find the one that needs all the memory. A type that grows without end is the usual reason."
    } else if has(&["panic:", "goroutine ", "Debug Failure", "SIGSEGV"]) {
        "The compiler crashed. That's a bug in TypeScript, not in the project. Check whether a newer version of TypeScript fixes it, or find the file that causes it by benchmarking parts of the project with a temporary tsconfig."
    } else if let Some(advice) = setup::yarn_pnp_problem(output, project_root) {
        advice
    } else if let Some(advice) = setup::how_to_unblock(output) {
        return Some(advice);
    } else if config_error.is_match(output) {
        CONFIG_ADVICE
    } else if has(&["error TS18002", "error TS18003"]) {
        "There are no files to check. Look at `files`, `include` and `exclude` in the tsconfig, or pass another one as `project`."
    } else if has(&[
        "command not found",
        ": not found",
        "is not recognized as an internal",
    ]) {
        "The package manager of this project, or Node.js, isn't on the PATH of the MCP server."
    } else {
        return None;
    };
    Some(advice.to_string())
}

/// What went wrong and what to do about it. The first line is a summary.
pub fn explain_failure(
    stdout: &str,
    stderr: &str,
    exit_code: Option<i32>,
    project_root: &Path,
) -> String {
    let output = format!("{stdout}\n{stderr}");
    let advice = reason_for(&output, exit_code, project_root).unwrap_or_else(|| {
        // whatever else the compiler complains about before it checks anything is in the configuration
        if output.contains("error TS") {
            CONFIG_ADVICE.to_string()
        } else {
            "The compiler stopped before it was done.".to_string()
        }
    });

    let mut lines: Vec<&str> = output
        .lines()
        .map(str::trim_end)
        .filter(|line| !line.is_empty() && !line.starts_with("    at ") && !is_diagnostic(line))
        .collect();
    const MAX_LINES: usize = 25;
    let omitted = lines.len().saturating_sub(MAX_LINES);
    lines.truncate(MAX_LINES);
    let mut details = lines.join("\n");
    if let Some((end, _)) = details.char_indices().nth(3_000) {
        details.truncate(end);
    }
    if omitted > 0 {
        details += &format!("\n… {omitted} more lines");
    }
    if details.is_empty() {
        details = match exit_code {
            Some(code) => format!("(no output, exit code {code})"),
            None => "(no output)".to_string(),
        };
    }
    format!("{advice}\n\n```\n{details}\n```")
}

/// Whether it's one of the lines of `--extendedDiagnostics`
fn is_diagnostic(line: &str) -> bool {
    static REGEX: OnceLock<Regex> = OnceLock::new();
    REGEX
        .get_or_init(|| Regex::new(r"^[A-Z][A-Za-z ]+:\s+[\d.]+[sK]?$").unwrap())
        .is_match(line)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::utils::tests::TempDir;

    #[test]
    #[cfg(unix)]
    fn only_counts_files_that_were_checked() {
        let output = "/r/a.ts\n/r/b.d.ts\n/r/c.d.css.ts\n/r/node_modules/x/index.ts\n/r/data.json\n/r/d.tsx\na.ts(1,14): error TS2322: Type\nFiles:  6\n";
        assert_eq!(
            parse_sources(output),
            HashSet::from([PathBuf::from("/r/a.ts"), PathBuf::from("/r/d.tsx")])
        );
    }

    #[test]
    fn notices_changed_files() {
        let dir = TempDir::new();
        let started = SystemTime::now();
        let hour = Duration::from_secs(60 * 60);
        let write = |name: &str, modified: SystemTime| {
            let path = dir.path().join(name);
            std::fs::write(&path, "").unwrap();
            let file = std::fs::File::options().write(true).open(&path).unwrap();
            file.set_modified(modified).unwrap();
            path.to_string_lossy().into_owned()
        };
        let old = write("old.ts", started - hour);
        let future = write("future.ts", started + hour);
        let changed = write("changed.ts", SystemTime::now());
        let removed = dir.path().join("removed.ts").to_string_lossy().into_owned();
        assert_eq!(
            changed_since(
                started - Duration::from_secs(1),
                [old, future, changed.clone(), removed.clone()]
            ),
            [changed, removed]
        );
    }

    const DIAGNOSTICS: &str = "Files:              209\nLines:            58667\nTypes:            71845\nInstantiations:  440643\nMemory used:     55981K\nParse time:      0.103s\nBind time:       0.045s\nCheck time:      1.172s\nTotal time:      1.326s\n";

    #[test]
    fn having_nothing_to_check_can_take_no_time() {
        let without_check = |files: usize| {
            DIAGNOSTICS
                .replace("Check time:      1.172s\n", "")
                .replace("209", &files.to_string())
        };
        assert_eq!(Metrics::parse(&without_check(0)).unwrap().check, 0.0);
        // it stopped before it got to that
        assert_eq!(Metrics::parse(&without_check(209)), None);
    }

    #[test]
    fn reads_the_diagnostics() {
        let output = format!("a.ts(1,14): error TS2322: Type\n  Types: elaboration\n{DIAGNOSTICS}");
        assert_eq!(
            Metrics::parse(&output),
            Some(Metrics {
                files: 209,
                types: 71845,
                instantiations: 440643,
                memory_kb: 55981,
                parse: 0.103,
                bind: 0.045,
                check: 1.172,
                total: 1.326,
            })
        );
        // it stops early if there's something wrong with the options
        assert_eq!(
            Metrics::parse("Files: 91\nTypes: 85\nInstantiations: 0\nTotal time: 0.1s\n"),
            None
        );
    }

    #[test]
    fn finds_errors_with_and_without_a_file() {
        let output = "src/a b.ts(1,14): error TS2322: Type 'string' is not assignable.\n  Type 'string' is not assignable to type 'number'.\nerror TS18003: No inputs were found.\nFound 2 errors.\n";
        assert_eq!(
            parse_errors(output),
            [
                "src/a b.ts(1,14): error TS2322: Type 'string' is not assignable.",
                "error TS18003: No inputs were found."
            ]
        );
    }

    #[test]
    fn explains_the_failures_that_people_run_into() {
        for (output, code, expected) in [
            (
                "TypeSlayer needs TypeScript 7.1 or later, and this project has 5.9.",
                None,
                "ask before you upgrade",
            ),
            (
                "Error: Cannot find module 'typescript/package.json'",
                Some(1),
                "isn't installed",
            ),
            (
                "fatal error: runtime: out of memory",
                Some(2),
                "ran out of memory",
            ),
            ("", Some(137), "ran out of memory"),
            (
                "panic: runtime error: index out of range\n\ngoroutine 1 [running]:",
                Some(2),
                "bug in TypeScript",
            ),
            (
                "error TS18003: No inputs were found in config file",
                Some(2),
                "no files to check",
            ),
            (
                "tsconfig.json(1,2): error TS5023: Unknown compiler option",
                Some(1),
                "didn't accept the configuration",
            ),
            (
                "tsconfig.json(2,1): error TS1005: '}' expected.\nerror TS18003: No inputs were found",
                Some(2),
                "didn't accept the configuration",
            ),
            (
                "src/a.ts(1,12): error TS1136: Property assignment expected.",
                Some(2),
                "syntax errors in the code",
            ),
            (
                "tsconfig.json(5,13): error TS5108: Option 'target=ES5' has been removed.",
                Some(2),
                "use `es2015` or later",
            ),
            ("sh: 1: yarn: not found", Some(127), "isn't on the PATH"),
            ("something else", Some(1), "stopped before it was done"),
        ] {
            let explanation = explain_failure(
                &format!("{output}\n{DIAGNOSTICS}"),
                "",
                code,
                Path::new("/"),
            );
            assert!(explanation.contains(expected), "{output}: {explanation}");
            assert!(explanation.contains(output.lines().next().unwrap_or("")));
            assert!(!explanation.contains("Check time"));
        }
    }
}
