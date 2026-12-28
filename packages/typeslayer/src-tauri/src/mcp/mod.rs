//! `typeslayer mcp`: lets an agent find out why type checking is slow, and prove that a change made it better.
//!
//! It doesn't need the app. The agent only has to be told "use typeslayer to find out why this is slow and fix it", so
//! everything that it needs to know to do that is in the instructions, the descriptions of the tools, and the reports.

mod app;
mod bench;
mod insights;
mod projects;
mod report;

use crate::app_data::{AppData, init::generate_session_id};
use bench::{Benchmark, Run};
use projects::Project;
use report::{Paths, Summary};
use rmcp::{
    ServerHandler, ServiceExt,
    handler::server::{
        router::{prompt::PromptRouter, tool::ToolRouter},
        wrapper::Parameters,
    },
    model::{
        Implementation, ProgressNotificationParam, PromptMessage, Role, ServerCapabilities,
        ServerConfig,
    },
    prompt, prompt_handler, prompt_router,
    service::RequestContext,
    tool, tool_handler, tool_router,
    transport::stdio,
};
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use std::{
    collections::HashMap,
    fmt::Write,
    io::{self, IsTerminal},
    path::{Path, PathBuf},
    sync::{Arc, Mutex as StdMutex},
    time::{Duration, Instant, SystemTime},
};
use tokio::{
    sync::{Mutex, watch},
    task::AbortHandle,
};
use tracing::{info, warn};
use tracing_subscriber::EnvFilter;

const INSTRUCTIONS: &str = "\
TypeSlayer finds out why TypeScript type checking is slow (in `tsc`, CI, or the editor), and measures whether a change made it better. Use it whenever someone wants to benchmark, profile, diagnose or fix slow types or a slow type check.

How to fix a slow project:
1. Call `benchmark`. It runs the project's own TypeScript, so nothing has to be prepared. The first one is the baseline. The report says where the time goes and what the likely causes are.
2. Read the code that it points to. The code that's slow is often not the code that has to change: look at how the types that it uses are declared. `inspect_type` and `inspect_file` give more detail.
3. Make one change at a time, and call `benchmark` again. It compares with the baseline: time, the number of types and instantiations, and new type errors. Undo what doesn't help.
4. Stop when it's fast enough or when what's left is evenly spread out. Tell the user what was slow and why, what you changed, and the numbers from before and after. If nothing is wrong with the project, say so.

Don't trade correctness for speed: no `any`, `@ts-ignore`, `skipLibCheck`, or leaving out files, unless the user agrees to it.";

/// Some clients give up on a tool after a minute. A benchmark that takes longer goes on in the background, and the next
/// call waits for it again.
const MAX_WAIT: Duration = Duration::from_secs(45);
const PROGRESS_INTERVAL: Duration = Duration::from_secs(3);

/// How long the directories of servers that didn't stop properly are kept
const MAX_AGE: Duration = Duration::from_secs(2 * 24 * 60 * 60);

type Outcome = Result<String, String>;

struct Job {
    tsconfig: PathBuf,
    started: Instant,
    stage: Arc<StdMutex<String>>,
    outcome: watch::Receiver<Option<Outcome>>,
    task: AbortHandle,
}

#[derive(Default)]
struct History {
    baseline: Option<Summary>,
    previous: Option<Summary>,
}

#[derive(Default)]
struct State {
    job: Option<Job>,
    benchmarks: usize,
    /// by tsconfig
    history: HashMap<PathBuf, History>,
    latest: Option<Arc<Run>>,
    opened_app: bool,
}

struct Shared {
    base: AppData,
    /// what relative paths are relative to
    working_directory: PathBuf,
    /// for the outputs of this server, and nothing else
    directory: PathBuf,
    max_wait: Duration,
    state: Mutex<State>,
}

#[derive(Clone)]
pub struct TypeSlayerMcpServer {
    shared: Arc<Shared>,
    tool_router: ToolRouter<Self>,
    prompt_router: PromptRouter<Self>,
}

#[derive(Debug, Default, Deserialize, Serialize, JsonSchema)]
struct BenchmarkParameters {
    /// The project to check: the path of its directory or of a specific tsconfig. Preferably absolute. Defaults to the directory that the server runs in.
    project: Option<String>,
    /// Compare with this benchmark from now on, instead of with the first one. Use it when the project changed for another reason than performance, for example after switching branches.
    new_baseline: Option<bool>,
}

#[derive(Debug, Default, Deserialize, Serialize, JsonSchema)]
struct FindProjectsParameters {
    /// Where to look. Preferably absolute. Defaults to the directory that the server runs in.
    directory: Option<String>,
    /// Type check each of them and sort them by how long that takes. It stops after 45 seconds.
    measure: Option<bool>,
}

#[derive(Debug, Deserialize, Serialize, JsonSchema)]
struct InspectFileParameters {
    /// The path of a file in the project. Preferably absolute.
    file: String,
}

#[derive(Debug, Deserialize, Serialize, JsonSchema)]
struct InspectTypeParameters {
    /// The name of a type as it's declared (without type arguments), or an id from the last benchmark
    r#type: String,
}

#[derive(Debug, Default, Deserialize, Serialize, JsonSchema)]
struct SlayParameters {
    /// The project to fix: a directory or a tsconfig
    project: Option<String>,
}

#[tool_router]
impl TypeSlayerMcpServer {
    fn new(shared: Shared) -> Self {
        Self {
            shared: Arc::new(shared),
            tool_router: Self::tool_router(),
            prompt_router: Self::prompt_router(),
        }
    }

    #[tool(
        title = "Benchmark a project",
        description = "Type checks a TypeScript project with its own compiler, and reports how long that takes, which files, lines and comparisons are slow, and which type declarations are the likely cause, with their locations. Start here. Call it again after every change: it then compares with the first benchmark, including new type errors. Works with type errors in the project. Doesn't change any files in it. If it takes longer than 45 seconds it returns early, and calling it again with the same `project` waits for the rest.",
        annotations(read_only_hint = true, open_world_hint = false)
    )]
    async fn benchmark(
        &self,
        Parameters(BenchmarkParameters {
            project,
            new_baseline,
        }): Parameters<BenchmarkParameters>,
        context: RequestContext<rmcp::RoleServer>,
    ) -> Outcome {
        let project = projects::resolve(project.as_deref(), &self.shared.working_directory)?;
        let tsconfig = project.tsconfig.clone();

        let (mut outcome, stage, started, task, is_new) = {
            let mut state = self.shared.state.lock().await;
            let is_new = match &state.job {
                None => true,
                Some(job) if job.tsconfig == tsconfig => false,
                // no one came back for the result of this one
                Some(job) if job.outcome.borrow().is_some() => true,
                Some(job) => {
                    return Err(format!(
                        "There's another benchmark going on, of {} ({:.0} seconds so far). Two at the same time would make each other slower. Call `benchmark` for that project to wait for it.",
                        job.tsconfig.display(),
                        job.started.elapsed().as_secs_f64()
                    ));
                }
            };
            if is_new {
                state.job = Some(self.start(&mut state, project, new_baseline == Some(true)));
            }
            let job = state.job.as_ref().expect("a job to have been started");
            (
                job.outcome.clone(),
                job.stage.clone(),
                job.started,
                job.task.clone(),
                is_new,
            )
        };

        let progress_token = context.meta.get_progress_token();
        let deadline = Instant::now() + self.shared.max_wait;
        let mut interval = tokio::time::interval(PROGRESS_INTERVAL);
        loop {
            tokio::select! {
                changed = finished(&mut outcome) => {
                    let outcome = changed;
                    self.forget_job(&tsconfig).await;
                    return match outcome {
                        Ok(report) if !is_new => Ok(format!(
                            "This is the benchmark that you were waiting for. It was started {:.0} seconds ago, so it doesn't include any changes from after that.\n\n{report}",
                            started.elapsed().as_secs_f64()
                        )),
                        outcome => outcome,
                    };
                }
                () = context.ct.cancelled() => {
                    task.abort();
                    self.forget_job(&tsconfig).await;
                    return Err("The benchmark was canceled.".to_string());
                }
                () = tokio::time::sleep_until(deadline.into()) => {
                    let stage = stage.lock().map(|stage| stage.clone()).unwrap_or_default();
                    return Ok(format!(
                        "The benchmark isn't done yet. It has been going for {:.0} seconds, and right now it's {stage}. It continues in the background: call `benchmark` with the same `project` to wait for the result. Don't change the project until then.",
                        started.elapsed().as_secs_f64()
                    ));
                }
                _ = interval.tick() => {
                    let Some(token) = progress_token.clone() else { continue };
                    let elapsed = started.elapsed().as_secs_f64();
                    let stage = stage.lock().map(|stage| stage.clone()).unwrap_or_default();
                    let progress = ProgressNotificationParam::new(token, elapsed)
                        .with_message(format!("{stage} ({elapsed:.0}s)"));
                    let _ = context.peer.notify_progress(progress).await;
                }
            }
        }
    }

    #[tool(
        title = "Find projects",
        description = "Lists the TypeScript projects (every tsconfig) in a directory. For monorepos: with `measure: true` it shows which of them are slow, to know which one to benchmark.",
        annotations(read_only_hint = true, open_world_hint = false)
    )]
    async fn find_projects(
        &self,
        Parameters(FindProjectsParameters { directory, measure }): Parameters<
            FindProjectsParameters,
        >,
    ) -> Outcome {
        let shared = &self.shared;
        let directory = shared.working_directory.join(directory.unwrap_or_default());
        if !directory.is_dir() {
            return Err(format!("{} isn't a directory.", directory.display()));
        }
        let tsconfigs = {
            let directory = directory.clone();
            tokio::task::spawn_blocking(move || projects::find_tsconfigs(&directory))
                .await
                .map_err(|e| e.to_string())?
        };
        if tsconfigs.is_empty() {
            return Err(format!("There's no tsconfig in {}.", directory.display()));
        }
        let paths = Paths(shared.working_directory.clone());
        let show = |tsconfig: &Path| paths.show(&tsconfig.to_string_lossy());

        if measure != Some(true) {
            let mut out = format!(
                "{} project{}:\n",
                tsconfigs.len(),
                if tsconfigs.len() == 1 { "" } else { "s" }
            );
            for tsconfig in &tsconfigs {
                let _ = writeln!(out, "- {}", show(tsconfig));
            }
            return Ok(out);
        }

        let is_busy = shared
            .state
            .lock()
            .await
            .job
            .as_ref()
            .is_some_and(|job| job.outcome.borrow().is_none());
        if is_busy {
            return Err("There's a benchmark going on, and measuring would make it slower. Call `benchmark` first to wait for it.".to_string());
        }
        let deadline = Instant::now() + shared.max_wait;
        let mut measured = Vec::new();
        let mut empty = Vec::new();
        let mut failed = Vec::new();
        let mut skipped = Vec::new();
        for tsconfig in tsconfigs {
            let Some(root) = tsconfig.parent().map(Path::to_path_buf) else {
                continue;
            };
            let project = Project { root, tsconfig };
            let result =
                tokio::time::timeout_at(deadline.into(), bench::measure(&shared.base, &project))
                    .await;
            match result {
                Ok(Ok((metrics, _))) if metrics.files == 0 => empty.push(project.tsconfig),
                Ok(Ok((metrics, errors))) => measured.push((project.tsconfig, metrics, errors)),
                Ok(Err(reason)) => failed.push((project.tsconfig, reason)),
                Err(_) => skipped.push(project.tsconfig),
            }
        }
        measured.sort_by(|a, b| b.1.check.total_cmp(&a.1.check));

        let mut out = String::new();
        if !measured.is_empty() {
            out += "| project | check time | total time | types | instantiations | files | type errors |\n|---|---|---|---|---|---|---|\n";
        }
        for (tsconfig, metrics, errors) in &measured {
            let _ = writeln!(
                out,
                "| {} | {:.2}s | {:.2}s | {} | {} | {} | {errors} |",
                show(tsconfig),
                metrics.check,
                metrics.total,
                report::count(metrics.types),
                report::count(metrics.instantiations),
                report::count(metrics.files),
            );
        }
        for (title, tsconfigs) in [
            (
                "No files of their own (these only refer to other projects, or are meant to be extended)",
                empty,
            ),
            (
                "Not finished in time (the first one was being checked, so it may be the slow one)",
                skipped,
            ),
        ] {
            if !tsconfigs.is_empty() {
                let _ = writeln!(out, "\n{title}:");
                for tsconfig in tsconfigs {
                    let _ = writeln!(out, "- {}", show(&tsconfig));
                }
            }
        }
        if !failed.is_empty() {
            let _ = writeln!(out, "\nCouldn't be checked:");
            for (tsconfig, reason) in failed {
                let _ = writeln!(
                    out,
                    "- {}: {}",
                    show(&tsconfig),
                    reason.lines().next().unwrap_or_default()
                );
            }
        }
        out += "\nCall `benchmark` with the slowest one as `project` to find out why.";
        Ok(out)
    }

    #[tool(
        title = "Inspect a file",
        description = "Everything that the last benchmark knows about one file: how long it took, which lines in it are slow and which types they compare, and how many types its declarations made.",
        annotations(read_only_hint = true, open_world_hint = false)
    )]
    async fn inspect_file(
        &self,
        Parameters(InspectFileParameters { file }): Parameters<InspectFileParameters>,
    ) -> Outcome {
        let run = self.latest().await?;
        // the compiler may have looked at it from another directory
        let candidates = [
            self.shared.working_directory.join(&file),
            run.project.root.join(&file),
        ];
        let path = candidates
            .iter()
            .find(|path| path.is_file())
            .ok_or_else(|| format!("{} doesn't exist.", candidates[0].display()))?
            .components()
            .collect::<PathBuf>();
        let paths = Paths(self.shared.working_directory.clone());
        blocking(move || report::inspect_file(&run, &path, &paths)).await
    }

    #[tool(
        title = "Inspect a type",
        description = "What a type from the last benchmark is made of, how many versions of it there are and with which type arguments, which other types use it, and which slow comparisons it's in.",
        annotations(read_only_hint = true, open_world_hint = false)
    )]
    async fn inspect_type(
        &self,
        Parameters(InspectTypeParameters { r#type: query }): Parameters<InspectTypeParameters>,
    ) -> Outcome {
        let run = self.latest().await?;
        let paths = Paths(self.shared.working_directory.clone());
        blocking(move || report::inspect_type(&run, &query, &paths)).await
    }

    #[tool(
        title = "Open in the TypeSlayer app",
        description = "Opens the last benchmark in the TypeSlayer app on the user's screen, with a treemap, flame graph and type graph. Only use it when the user wants to look at it themselves.",
        annotations(
            read_only_hint = false,
            destructive_hint = false,
            open_world_hint = false
        )
    )]
    async fn open_in_app(&self) -> Outcome {
        let run = self.latest().await?;
        let number = run.number;
        app::open(&self.shared.base, run, &self.shared.directory.join("app")).await?;
        self.shared.state.lock().await.opened_app = true;
        Ok(format!(
            "Benchmark {number} is open in the TypeSlayer app. The Treemap, Award Winners and Type Graph in the menu on the left show it."
        ))
    }

    async fn latest(&self) -> Result<Arc<Run>, String> {
        self.shared
            .state
            .lock()
            .await
            .latest
            .clone()
            .ok_or_else(|| "There's nothing to look at yet. Call `benchmark` first.".to_string())
    }

    async fn forget_job(&self, tsconfig: &Path) {
        let mut state = self.shared.state.lock().await;
        if state
            .job
            .as_ref()
            .is_some_and(|job| job.tsconfig == tsconfig)
        {
            state.job = None;
        }
    }

    fn start(&self, state: &mut State, project: Project, new_baseline: bool) -> Job {
        state.benchmarks += 1;
        let number = state.benchmarks;
        let stage = Arc::new(StdMutex::new("starting".to_string()));
        let (sender, outcome) = watch::channel(None);
        let tsconfig = project.tsconfig.clone();

        let shared = self.shared.clone();
        let stage_of_task = stage.clone();
        let task = tokio::spawn(async move {
            let result = shared
                .benchmark(project, number, new_baseline, &stage_of_task)
                .await;
            let _ = sender.send(Some(result));
        });
        Job {
            tsconfig,
            started: Instant::now(),
            stage,
            outcome,
            task: task.abort_handle(),
        }
    }
}

/// Waits until there's a result. A copy of it, because a reference would keep the benchmark from writing it.
async fn finished(outcome: &mut watch::Receiver<Option<Outcome>>) -> Outcome {
    match outcome.wait_for(Option::is_some).await {
        Ok(outcome) => outcome.clone().expect("to have waited for it"),
        Err(_) => Err("The benchmark was stopped.".to_string()),
    }
}

async fn blocking(f: impl FnOnce() -> Outcome + Send + 'static) -> Outcome {
    tokio::task::spawn_blocking(f)
        .await
        .map_err(|e| e.to_string())?
}

impl Shared {
    fn new(base: AppData, working_directory: PathBuf) -> Self {
        let directory = base.data_dir.join("mcp").join(generate_session_id());
        Self {
            base,
            working_directory,
            directory,
            max_wait: MAX_WAIT,
            state: Mutex::default(),
        }
    }

    async fn benchmark(
        &self,
        project: Project,
        number: usize,
        new_baseline: bool,
        stage: &StdMutex<String>,
    ) -> Outcome {
        let requested = project.tsconfig.clone();
        let run = Benchmark {
            base: &self.base,
            project,
            number,
            outputs_dir: self.directory.join(number.to_string()),
            on_stage: &|text| {
                if let Ok(mut stage) = stage.lock() {
                    *stage = text.to_string();
                }
            },
        }
        .run()
        .await?;

        let mut state = self.state.lock().await;
        let history = state.history.entry(requested).or_default();
        if new_baseline {
            *history = History::default();
        }
        let report = report::report(
            &run,
            history.baseline.as_ref(),
            history.previous.as_ref(),
            &Paths(self.working_directory.clone()),
        );
        let summary = Summary::from(&run);
        if history.baseline.is_none() {
            history.baseline = Some(summary.clone());
        }
        history.previous = Some(summary);

        // these files can be huge, so only the last ones are kept
        if let Some(old) = state.latest.replace(Arc::new(run)) {
            let _ = tokio::fs::remove_dir_all(&old.outputs_dir).await;
        }
        Ok(report)
    }

    async fn clean_up(&self) {
        let mut state = self.state.lock().await;
        if let Some(job) = state.job.take() {
            job.task.abort();
        }
        if !state.opened_app {
            let _ = tokio::fs::remove_dir_all(&self.directory).await;
        }
    }
}

fn remove_old_directories(directory: &Path) {
    let Ok(entries) = std::fs::read_dir(directory) else {
        return;
    };
    for entry in entries.flatten() {
        let is_old = entry
            .metadata()
            .and_then(|metadata| metadata.modified())
            .is_ok_and(|modified| {
                SystemTime::now()
                    .duration_since(modified)
                    .is_ok_and(|age| age > MAX_AGE)
            });
        if is_old && let Err(e) = std::fs::remove_dir_all(entry.path()) {
            warn!("could not remove {:?}: {e}", entry.path());
        }
    }
}

#[prompt_router]
impl TypeSlayerMcpServer {
    #[prompt(
        name = "slay",
        title = "Slay slow types",
        description = "Benchmark the type checking of a project, find out why it's slow, and fix it"
    )]
    async fn slay(
        &self,
        Parameters(SlayParameters { project }): Parameters<SlayParameters>,
    ) -> Vec<PromptMessage> {
        let project = match project.filter(|project| !project.trim().is_empty()) {
            Some(project) => format!("the TypeScript project at `{project}`"),
            None => "this TypeScript project".to_string(),
        };
        vec![PromptMessage::new_text(
            Role::User,
            format!(
                "Use TypeSlayer to benchmark {project}, find out what makes the type checking slow, and fix it. Make one change at a time and benchmark again after each of them. Keep the changes that help and undo the ones that don't. Don't make the types less safe. When you're done, tell me what was slow and why, what you changed, and the numbers from before and after."
            ),
        )]
    }
}

#[tool_handler(router = self.tool_router)]
#[prompt_handler(router = self.prompt_router)]
impl ServerHandler for TypeSlayerMcpServer {
    fn get_info(&self) -> ServerConfig {
        ServerConfig::new(
            ServerCapabilities::builder()
                .enable_tools()
                .enable_prompts()
                .build(),
        )
        .with_server_info(
            Implementation::new("typeslayer", env!("CARGO_PKG_VERSION"))
                .with_title("TypeSlayer")
                .with_website_url("https://github.com/dimitropoulos/typeslayer"),
        )
        .with_instructions(INSTRUCTIONS)
    }
}

/// What the app shows about the tools. It comes from the server itself, so it can't say something else.
pub fn tool_definitions() -> Vec<serde_json::Value> {
    TypeSlayerMcpServer::tool_router()
        .list_all()
        .into_iter()
        .filter_map(|tool| serde_json::to_value(tool).ok())
        .collect()
}

/// Resolves when something wants the server to stop
async fn stop_signal() {
    let interrupt = tokio::signal::ctrl_c();
    #[cfg(unix)]
    {
        use tokio::signal::unix::{SignalKind, signal};
        if let Ok(mut terminate) = signal(SignalKind::terminate()) {
            tokio::select! {
                _ = interrupt => {}
                _ = terminate.recv() => {}
            }
            return;
        }
    }
    let _ = interrupt.await;
}

/// Serves MCP over stdin and stdout, so nothing else may be written there.
pub async fn run_mcp_server(app_data: AppData) -> io::Result<()> {
    let default_level = if app_data.verbose { "info" } else { "warn" };
    tracing_subscriber::fmt()
        .with_env_filter(
            EnvFilter::try_from_default_env().unwrap_or_else(|_| EnvFilter::new(default_level)),
        )
        .with_writer(io::stderr)
        .with_ansi(false)
        .init();

    if io::stdin().is_terminal() {
        eprintln!(
            "This is TypeSlayer's MCP server. It's meant to be started by your agent, not by you.\n\nTo add it to Claude Code:\n\n    claude mcp add typeslayer -- npx -y typeslayer mcp\n\nTo add it to something else, use `npx` as the command and `-y typeslayer mcp` as the arguments.\nThen ask your agent to \"use typeslayer to find out why type checking is slow and fix it\"."
        );
    }

    // the project from the settings is the last one that was open in the app, and that says nothing about this one
    let is_explicit =
        app_data.cake.has_env("PROJECT_ROOT") || app_data.cake.has_flag("--project-root");
    let working_directory = if is_explicit {
        std::path::absolute(&app_data.project_root)?
    } else {
        std::env::current_dir()?
    };
    info!("serving MCP over stdio, in {}", working_directory.display());

    let mcp_directory = app_data.data_dir.join("mcp");
    tokio::task::spawn_blocking(move || remove_old_directories(&mcp_directory));

    let server = TypeSlayerMcpServer::new(Shared::new(app_data, working_directory));
    let shared = server.shared.clone();
    let result = tokio::select! {
        result = async {
            server
                .serve(stdio())
                .await
                .map_err(|e| io::Error::other(format!("could not start: {e}")))?
                .waiting()
                .await
                .map_err(io::Error::other)
        } => result.map(|reason| info!("stopped: {reason:?}")),
        () = stop_signal() => Ok(()),
    };
    shared.clean_up().await;
    result
}

/// These talk to the server like an agent does, and run a real compiler: the one that this repository uses itself.
#[cfg(test)]
mod tests {
    use super::*;
    use crate::{
        commands::generate::tests::{app_data, project},
        utils::tests::TempDir,
    };
    use rmcp::{
        RoleClient,
        model::{CallToolRequestParams, CallToolResult, GetPromptRequestParams},
        service::RunningService,
    };
    use serde_json::{Value, json};

    struct Agent {
        client: RunningService<RoleClient, ()>,
        shared: Arc<Shared>,
        _data_dir: TempDir,
    }

    impl Agent {
        async fn new(working_directory: &Path, max_wait: Duration) -> Self {
            let data_dir = TempDir::new();
            let base = app_data(working_directory, data_dir.path());
            let mut shared = Shared::new(base, working_directory.to_path_buf());
            // tests don't send analytics
            shared.base.settings.analytics_consent.clear();
            shared.max_wait = max_wait;
            let server = TypeSlayerMcpServer::new(shared);
            let shared = server.shared.clone();
            let (server_side, client_side) = tokio::io::duplex(4096);
            tokio::spawn(async move {
                let _ = server.serve(server_side).await.unwrap().waiting().await;
            });
            Self {
                client: ().serve(client_side).await.unwrap(),
                shared,
                _data_dir: data_dir,
            }
        }

        /// The text of the result, as an error if that's what it is
        async fn call(&self, name: &'static str, arguments: Value) -> Result<String, String> {
            let arguments = arguments.as_object().unwrap().clone();
            let result: CallToolResult = self
                .client
                .call_tool(CallToolRequestParams::new(name).with_arguments(arguments))
                .await
                .unwrap();
            let text = result.content[0].as_text().unwrap().text.clone();
            match result.is_error {
                Some(true) => Err(text),
                _ => Ok(text),
            }
        }
    }

    fn write(project: &TempDir, name: &str, contents: &str) {
        std::fs::write(project.path().join(name), contents).unwrap();
    }

    /// It makes 4 × 1,000 types, and compares two unions of 1,000 members
    const SLOW: &str = "type Digit = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;\ntype Digits = `${Digit}${Digit}${Digit}`;\nexport type Boxes<T extends string> = { [K in T]: { box: K; nested: { [N in K]: N } } }[T];\nexport declare const boxes: Boxes<Digits>;\nexport const copy: Boxes<Digits> | undefined = boxes;\n";

    #[tokio::test]
    async fn finds_a_problem_and_sees_that_it_was_fixed() {
        let Some(project) = project() else { return };
        write(&project, "slow.ts", SLOW);
        let agent = Agent::new(project.path(), MAX_WAIT).await;

        // everything else needs this first
        for (tool, arguments) in [
            ("inspect_file", json!({ "file": "slow.ts" })),
            ("inspect_type", json!({ "type": "Boxes" })),
            ("open_in_app", json!({})),
        ] {
            let error = agent.call(tool, arguments).await.unwrap_err();
            assert!(error.contains("Call `benchmark` first"), "{error}");
        }

        let report = agent.call("benchmark", json!({})).await.unwrap();
        assert!(
            report.starts_with("# Benchmark 1 (the baseline): tsconfig.json"),
            "{report}"
        );
        assert!(report.contains("No type errors."), "{report}");
        assert!(
            report.contains("`Boxes` slow.ts:3  `export type Boxes<T"),
            "{report}"
        );
        assert!(report.contains("1,000 members"), "{report}");

        let file = agent
            .call("inspect_file", json!({ "file": "slow.ts" }))
            .await
            .unwrap();
        assert!(file.contains("`Boxes` line 3"), "{file}");
        let boxes = agent
            .call("inspect_type", json!({ "type": "Boxes" }))
            .await
            .unwrap();
        assert!(boxes.contains("Declared at slow.ts:3"), "{boxes}");
        let error = agent
            .call("inspect_type", json!({ "type": "boxe" }))
            .await
            .unwrap_err();
        assert!(error.contains("Did you mean: Boxes"), "{error}");

        // faster, but wrong
        write(
            &project,
            "slow.ts",
            "export const copy: number = \"fast\";\n",
        );
        let report = agent.call("benchmark", json!({})).await.unwrap();
        assert!(
            report.contains("Compared with the baseline (benchmark 1)"),
            "{report}"
        );
        assert!(
            report.contains("1 new type error since the baseline"),
            "{report}"
        );
        assert!(report.contains("slow.ts(1,14): error TS2322"), "{report}");

        write(&project, "slow.ts", "export const copy = \"fast\";\n");
        let report = agent
            .call("benchmark", json!({ "project": "tsconfig.json" }))
            .await
            .unwrap();
        assert!(
            report.contains("| | baseline | benchmark 2 | now |"),
            "{report}"
        );
        assert!(!report.contains("new type error"), "{report}");
        assert!(!report.contains("Boxes"), "{report}");

        let report = agent
            .call("benchmark", json!({ "new_baseline": true }))
            .await
            .unwrap();
        assert!(
            report.starts_with("# Benchmark 4 (the baseline)"),
            "{report}"
        );

        // only the outputs of the last one are still there
        let outputs: Vec<_> = std::fs::read_dir(&agent.shared.directory)
            .unwrap()
            .collect();
        assert_eq!(outputs.len(), 1);
        agent.shared.clean_up().await;
        assert!(!agent.shared.directory.exists());
    }

    #[tokio::test]
    async fn continues_in_the_background_when_it_takes_long() {
        let Some(project) = project() else { return };
        let agent = Agent::new(project.path(), Duration::from_millis(1)).await;
        let text = agent.call("benchmark", json!({})).await.unwrap();
        assert!(text.contains("isn't done yet"), "{text}");

        std::fs::create_dir(project.path().join("other")).unwrap();
        write(&project, "other/tsconfig.json", "{}");
        let error = agent
            .call("benchmark", json!({ "project": "other" }))
            .await
            .unwrap_err();
        assert!(error.contains("another benchmark going on"), "{error}");

        let report = tokio::time::timeout(Duration::from_secs(60), async {
            loop {
                let text = agent.call("benchmark", json!({})).await.unwrap();
                if !text.contains("isn't done yet") {
                    break text;
                }
                tokio::time::sleep(Duration::from_millis(100)).await;
            }
        })
        .await
        .unwrap();
        assert!(
            report.starts_with("This is the benchmark that you were waiting for."),
            "{report}"
        );
        assert!(report.contains("# Benchmark 1 (the baseline)"), "{report}");
    }

    #[tokio::test]
    async fn follows_references_to_other_projects() {
        let Some(project) = project() else { return };
        write(
            &project,
            "tsconfig.app.json",
            r#"{ "compilerOptions": { "composite": true, "types": [] }, "include": ["*.ts"] }"#,
        );
        write(
            &project,
            "tsconfig.node.json",
            r#"{ "compilerOptions": { "types": [] }, "files": ["one.ts"] }"#,
        );
        write(
            &project,
            "tsconfig.json",
            "{\n  // like Vite does it\n  \"files\": [],\n  \"references\": [{ \"path\": \"./tsconfig.node.json\" }, { \"path\": \"./tsconfig.app.json\" }]\n}",
        );
        let agent = Agent::new(project.path(), MAX_WAIT).await;

        let report = agent.call("benchmark", json!({})).await.unwrap();
        assert!(
            report.starts_with("# Benchmark 1 (the baseline): "),
            "{report}"
        );
        assert!(
            report
                .lines()
                .next()
                .unwrap()
                .ends_with("tsconfig.app.json"),
            "{report}"
        );
        assert!(report.contains("only refers to other projects"), "{report}");

        let list = agent.call("find_projects", json!({})).await.unwrap();
        assert!(
            list.contains("3 projects") && list.contains("- tsconfig.node.json"),
            "{list}"
        );
        let measured = agent
            .call("find_projects", json!({ "measure": true }))
            .await
            .unwrap();
        assert!(measured.contains("| tsconfig.app.json | "), "{measured}");
        assert!(measured.contains("No files of their own"), "{measured}");
    }

    #[tokio::test]
    async fn explains_what_it_does() {
        let project = TempDir::new();
        let agent = Agent::new(project.path(), MAX_WAIT).await;
        let info = agent.client.peer_info().unwrap();
        assert!(info.instructions.as_ref().unwrap().contains("`benchmark`"));

        let tools = agent.client.list_all_tools().await.unwrap();
        for tool in &tools {
            assert!(
                tool.description
                    .as_ref()
                    .is_some_and(|text| !text.is_empty())
            );
            assert!(tool.title.is_some());
        }
        // whatever the instructions mention has to be there
        for name in [
            "benchmark",
            "find_projects",
            "inspect_file",
            "inspect_type",
            "open_in_app",
        ] {
            assert!(tools.iter().any(|tool| tool.name == name), "{name}");
        }
        assert_eq!(tool_definitions().len(), tools.len());

        let arguments = json!({ "project": "packages/app" })
            .as_object()
            .unwrap()
            .clone();
        let prompt = agent
            .client
            .get_prompt(GetPromptRequestParams::new("slay").with_arguments(arguments))
            .await
            .unwrap();
        assert!(
            serde_json::to_string(&prompt)
                .unwrap()
                .contains("packages/app")
        );

        let error = agent.call("benchmark", json!({})).await.unwrap_err();
        assert!(error.contains("There's no tsconfig.json"), "{error}");
    }
}
