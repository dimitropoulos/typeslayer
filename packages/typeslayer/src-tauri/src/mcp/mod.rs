//! `typeslayer mcp`: lets an agent find out why type checking is slow, and prove that a change made it better.
//!
//! It doesn't need the app. The agent only has to be told "use typeslayer to find out why this is slow and fix it", so
//! everything that it needs to know to do that is in the instructions, the descriptions of the tools, and the reports.

mod app;
mod awards;
mod bench;
mod insights;
mod projects;
mod query;
mod report;
mod setup;
mod slices;
mod treemap;
mod type_graph;

use crate::{
    analytics::{
        TypeSlayerEvent,
        event_mcp_tool_call_fail::{EventMcpToolCallFail, EventMcpToolCallFailArgs},
        event_mcp_tool_call_success::{
            EventMcpToolCallSuccess, EventMcpToolCallSuccessArgs, McpBenchmark, McpClient,
        },
    },
    app_data::{AppData, init::generate_session_id},
};
use app::Page;
use awards::Awards;
use base64::Engine;
use bench::{Benchmark, Run};
use projects::Project;
use query::Database;
use report::{Paths, Summary};
use rmcp::{
    ErrorData, RoleServer, ServerHandler, ServiceExt,
    handler::server::{
        router::{prompt::PromptRouter, tool::ToolRouter},
        tool::ToolCallContext,
        wrapper::Parameters,
    },
    model::{
        CallToolRequestParams, CallToolResponse, CallToolResult, CancelTaskParams, ContentBlock,
        CreateTaskResult, GetTaskParams, GetTaskResult, Implementation, ProgressNotificationParam,
        PromptMessage, Role, ServerCapabilities, ServerConfig, Task, UpdateTaskParams,
    },
    prompt, prompt_handler, prompt_router,
    service::RequestContext,
    task_manager::{TaskExit, TaskManager, TaskOptions},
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
    process::Child,
    sync::{Mutex, watch},
    task::AbortHandle,
};
use tracing::{info, warn};
use tracing_subscriber::EnvFilter;
use type_graph::Layout;

const INSTRUCTIONS: &str = "\
TypeSlayer finds out why TypeScript type checking is slow (in `tsc`, CI, or the editor), and measures whether a change made it better. Use it whenever someone wants to benchmark, profile, diagnose or fix slow types or a slow type check.

How to fix a slow project:
1. Call `benchmark`. It runs the project's own TypeScript (7.1 or later) and turns on tracing by itself. If something about the project is in the way, the result says what it is and how to fix it: do that, and call it again. The first one is the baseline. The report says where the time goes and what the likely causes are.
2. Read the code that it points to. The code that's slow is often not the code that has to change: look at how the types that it uses are declared. `inspect` gives more detail about a file, a line or a type. If the report doesn't explain it, then `awards` has the largest and most used types of every kind, `treemap` has the time of every directory and file, and `query` answers anything else about the trace and the types in SQL. `type_graph` draws an image of all the types. When the user wants to see something themselves, `open_in_app` opens the app at the right page, like the type graph.
3. Make one change at a time, and call `benchmark` again. It compares with the baseline: time, the number of types and instantiations, and new type errors. Undo what doesn't help. Never change files while a benchmark is going on, because that makes it useless.
4. Stop when it's fast enough or when what's left is evenly spread out. Tell the user what was slow and why, what you changed, and the numbers from before and after. If nothing is wrong with the project, say so.

Use the same tools when someone only wants to know what's in their types, or what's unusual about them: call `benchmark`, then `awards`. Tell the user about what stands out, also if it isn't slow.

Don't trade correctness for speed: no `any`, `@ts-ignore`, `skipLibCheck`, or leaving out files, unless the user agrees to it.";

/// Some clients give up on a tool after a minute. A benchmark that takes longer goes on in the background, and the next
/// call waits for it again.
const MAX_WAIT: Duration = Duration::from_secs(45);
/// With a client that supports tasks nothing has to be asked again. Most benchmarks are done before this, and it's easier
/// for an agent to get the result right away.
const MAX_WAIT_BEFORE_TASK: Duration = Duration::from_secs(10);
const TASK_POLL_INTERVAL_MS: u64 = 2000;
const PROGRESS_INTERVAL: Duration = Duration::from_secs(3);

/// How long the directories of servers that didn't stop properly are kept
const MAX_AGE: Duration = Duration::from_secs(2 * 24 * 60 * 60);

const BENCHMARK_TOOL: &str = "benchmark";
const SLAY_PROMPT: &str = "slay";

type Outcome = Result<String, String>;

fn client_of(context: &RequestContext<RoleServer>) -> Option<McpClient> {
    let client = context.client_info()?;
    Some(McpClient {
        name: client.name,
        version: client.version,
        protocol_version: context
            .protocol_version()
            .map(|version| version.to_string()),
    })
}

#[derive(Clone)]
struct Job {
    number: usize,
    tsconfig: PathBuf,
    started: Instant,
    stage: Arc<StdMutex<String>>,
    outcome: watch::Receiver<Option<Outcome>>,
    task: AbortHandle,
    /// the one that started it
    client: Option<McpClient>,
}

impl Job {
    fn seconds(&self) -> f64 {
        self.started.elapsed().as_secs_f64()
    }

    fn stage(&self) -> String {
        self.stage
            .lock()
            .map(|stage| stage.clone())
            .unwrap_or_default()
    }

    /// Waits until there's a result. A copy of it, because a reference would keep the benchmark from writing it.
    async fn finished(&mut self) -> Outcome {
        match self.outcome.wait_for(Option::is_some).await {
            Ok(outcome) => outcome.clone().expect("to have waited for it"),
            Err(_) => Err("The benchmark was stopped.".to_string()),
        }
    }
}

/// A call that waits for a job
struct Waiter {
    job: Job,
    /// whether it's the one that started the job
    is_first: bool,
}

impl Waiter {
    fn explain(&self, outcome: Outcome) -> Outcome {
        match outcome {
            Ok(report) if !self.is_first => Ok(format!(
                "This is the benchmark that you were waiting for. It was started {:.0} seconds ago, so it doesn't include any changes from after that.\n\n{report}",
                self.job.seconds()
            )),
            outcome => outcome,
        }
    }
}

fn to_result(outcome: Outcome) -> CallToolResult {
    match outcome {
        Ok(text) => CallToolResult::success(vec![ContentBlock::text(text)]),
        Err(text) => CallToolResult::error(vec![ContentBlock::text(text)]),
    }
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
}

struct Shared {
    base: AppData,
    /// what relative paths are relative to
    working_directory: PathBuf,
    /// for the outputs of this server, and nothing else
    directory: PathBuf,
    max_wait: Duration,
    max_wait_before_task: Duration,
    state: Mutex<State>,
    /// the last one that was opened, also if the user has closed it
    app: Mutex<Option<Child>>,
}

#[derive(Clone)]
pub struct TypeSlayerMcpServer {
    shared: Arc<Shared>,
    tasks: TaskManager,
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
struct InspectParameters {
    /// Anything from a report: the path of a file (`src/file.ts`), a line in one (`src/file.ts:12`), the name of a type as it's declared (`Props`), or the id of a type (`1234`)
    target: String,
}

#[derive(Debug, Default, Deserialize, Serialize, JsonSchema)]
struct AwardsParameters {
    /// Show everyone in this category, like `source_unionTypes`. Leave it out for the winner of every category, which is also where the names of the categories are.
    category: Option<String>,
    /// With a `category`: leave out the types that are from dependencies and from TypeScript itself, and those without a location
    own_code_only: Option<bool>,
    /// With a `category`: how many to show. The default is 25, and 200 is the most.
    limit: Option<usize>,
    /// With a `category`: how many to skip
    offset: Option<usize>,
}

#[derive(Debug, Default, Deserialize, Serialize, JsonSchema)]
struct TreemapParameters {
    /// Only show what's in this directory, like `src/components`
    directory: Option<String>,
    /// How many lines to show at most. The default is 60, and 500 is the most.
    limit: Option<usize>,
}

#[derive(Debug, Default, Deserialize, Serialize, JsonSchema)]
struct OpenParameters {
    /// What to show. Leave it out for the start page.
    page: Option<Page>,
    /// The id of a type, for `type_graph` or `search`.
    type_id: Option<usize>,
}

#[derive(Debug, Default, Deserialize, Serialize, JsonSchema)]
struct TypeGraphParameters {
    /// The id of a type, to only highlight that one and everything that it's connected to. Leave it out for all of them.
    type_id: Option<usize>,
    /// Open the image on the user's screen as well, because most agents don't show the images of tools to their users. If they want to explore the graph, use `open_in_app` instead.
    show_user: Option<bool>,
    /// How long to let the graph settle, in seconds of the app. It's simulated, so it doesn't take that long. The default is 10, and 60 is the most.
    settle_seconds: Option<u32>,
}

#[derive(Debug, Deserialize, Serialize, JsonSchema)]
struct QueryParameters {
    /// One `SELECT` statement, for SQLite
    sql: String,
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
            tasks: TaskManager::new(),
            tool_router: Self::tool_router(),
            prompt_router: Self::prompt_router(),
        }
    }

    #[tool(
        title = "Benchmark a project",
        description = "Type checks a TypeScript project with its own compiler, and reports how long that takes, which files, lines and comparisons are slow, and which type declarations are the likely cause, with their locations. Start here. Call it again after every change: it then compares with the first benchmark, including new type errors. Works with type errors in the project. Doesn't change any files in it. Don't change the project until it's done. If it takes long it can return before that, and then it says how to get the result.",
        annotations(read_only_hint = true, open_world_hint = false)
    )]
    async fn benchmark(
        &self,
        Parameters(BenchmarkParameters {
            project,
            new_baseline,
        }): Parameters<BenchmarkParameters>,
        context: RequestContext<RoleServer>,
    ) -> Result<CallToolResponse, String> {
        let called = Instant::now();
        let client = client_of(&context);
        let waiter = match projects::resolve(project.as_deref(), &self.shared.working_directory) {
            Ok(project) => {
                self.join_or_start(project, new_baseline == Some(true), client.clone())
                    .await
            }
            Err(e) => Err(e),
        };
        let mut waiter = match waiter {
            Ok(waiter) => waiter,
            Err(e) => {
                let result = Err(e.as_str());
                self.shared
                    .record(BENCHMARK_TOOL, client, called, result)
                    .await;
                return Err(e);
            }
        };

        let supports_tasks = context
            .client_capabilities()
            .is_some_and(|capabilities| capabilities.supports_tasks());
        let progress_token = context.meta.get_progress_token();
        let deadline = Instant::now()
            + if supports_tasks {
                self.shared.max_wait_before_task
            } else {
                self.shared.max_wait
            };
        let mut interval = tokio::time::interval(PROGRESS_INTERVAL);
        loop {
            tokio::select! {
                outcome = waiter.job.finished() => {
                    self.forget(&waiter.job).await;
                    return Ok(to_result(waiter.explain(outcome)).into());
                }
                () = context.ct.cancelled() => {
                    self.cancel(&waiter.job).await;
                    return Err("The benchmark was canceled.".to_string());
                }
                () = tokio::time::sleep_until(deadline.into()) => {
                    if supports_tasks {
                        return Ok(CallToolResponse::Task(CreateTaskResult::new(self.continue_as_task(waiter))));
                    }
                    return Ok(to_result(Ok(format!(
                        "The benchmark isn't done yet. It has been going for {:.0} seconds, and right now it's {}. It continues in the background: call `benchmark` with the same `project` to wait for the result. Don't change the project until then.",
                        waiter.job.seconds(),
                        waiter.job.stage()
                    ))).into());
                }
                _ = interval.tick() => {
                    let Some(token) = progress_token.clone() else { continue };
                    let elapsed = waiter.job.seconds();
                    let progress = ProgressNotificationParam::new(token, elapsed)
                        .with_message(format!("{} ({elapsed:.0}s)", waiter.job.stage()));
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

        if self.is_busy().await {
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
        title = "Inspect a file, line or type",
        description = "What the last benchmark knows about one thing in its report. For a file: how long it took, which lines in it are slow, and how many types its declarations made. For a line: the slow code that it's a part of, which types that compares, and the type that's declared there. For a type: what it's made of, how many versions of it there are and with which type arguments, which other types use it, and which slow comparisons it's in.",
        annotations(read_only_hint = true, open_world_hint = false)
    )]
    async fn inspect(
        &self,
        Parameters(InspectParameters { target }): Parameters<InspectParameters>,
    ) -> Outcome {
        self.look(move |run, paths| report::inspect(run, &target, paths))
            .await
    }

    #[tool(
        title = "See the award winners",
        description = "Which types are the largest and the most used, in the last benchmark. There's a category for everything that a type can be made of or used for: the most union members, intersection members and type arguments, the most instantiated generic types, the types that are the most in unions, conditional types, `keyof`, constraints and so on, and the types that are the longest when written out (which also finds huge string literals). Also hot spots, every limit of the compiler that was hit, duplicate packages, and how many types there are of each kind. Without `category` it shows the winner of every category, with `category` it shows everyone in it. Use it to see what's unusual about the types of a project, also if they aren't slow.",
        annotations(read_only_hint = true, open_world_hint = false)
    )]
    async fn awards(
        &self,
        Parameters(AwardsParameters {
            category,
            own_code_only,
            limit,
            offset,
        }): Parameters<AwardsParameters>,
    ) -> Outcome {
        self.look(move |run, paths| {
            let awards = run
                .awards
                .get_or_init(|| Awards::new(run))
                .as_ref()
                .map_err(String::clone)?;
            match category.filter(|category| !category.trim().is_empty()) {
                Some(category) => awards.category(
                    run,
                    &category,
                    own_code_only == Some(true),
                    offset.unwrap_or(0),
                    limit,
                    paths,
                ),
                None => Ok(awards.overview(run, paths)),
            }
        })
        .await
    }

    #[tool(
        title = "See the treemap",
        description = "How long the last benchmark took to check every directory and file, as a tree with the slowest ones first (a heatmap of the project). Use it to see which part of a project the time goes to, and `directory` to go deeper into one of them.",
        annotations(read_only_hint = true, open_world_hint = false)
    )]
    async fn treemap(
        &self,
        Parameters(TreemapParameters { directory, limit }): Parameters<TreemapParameters>,
    ) -> Outcome {
        self.look(move |run, paths| treemap::treemap(run, directory.as_deref(), limit, paths))
            .await
    }

    #[tool(
        title = "Query the trace",
        description = "Runs a SQL query (SQLite, only `SELECT`) on the trace and the types of the last benchmark, for what the other tools don't answer. It's like the trace processor of Perfetto. Shows 200 rows at most. The tables:\n\n- `slice`: what the compiler did. `id`, `parent_id` and `depth` (what it's a part of), `name`, `category`, `start_ms`, `dur_ms`, `self_ms` (without its children), `path`, `line`, `end_line`, `source_id` and `target_id` (the types that were compared), `type_id`, `args` (JSON). Names: `checkSourceFile`, `checkExpression`, `checkVariableDeclaration`, `checkDeferredNode`, `structuredTypeRelatedTo` (is source assignable to target?), `getVariancesWorker`, `createSourceFile` (parsing), `bindSourceFile`, `findSourceFile`, `resolveModuleNamesWorker`, … and `…_DepthLimit` for limits that were hit, with a `dur_ms` of 0. Small pieces of code aren't in a trace, only what took a while. Parsing and binding happen in parallel, so the times of those overlap.\n- `type`: `id`, `name`, `kind` (like `Union` or `Object`), `display` (written out, the first 4,000 characters; NULL if it only has a name), `display_bytes` (of all of it), `path`, `line`, `end_line`, `package` (NULL for the project's own code), `union_members`, `intersection_members`, `type_arguments`, `alias_type_arguments` (how many).\n- `relation`: `source_id` is made of `target_id`, `kind` says how: `unionTypes`, `intersectionTypes`, `typeArguments`, `aliasTypeArguments`, `instantiatedType`, `conditionalCheckType`, `conditionalExtendsType`, `constraintType`, `keyofType`, `aliasType`, …\n- `file`: `path`, `package`, `check_ms`.\n\nExamples:\n- `SELECT name, path, line, COUNT(*) AS types FROM type WHERE package IS NULL AND path IS NOT NULL GROUP BY name, path, line ORDER BY types DESC LIMIT 20`\n- `SELECT s.dur_ms, s.path, s.line, c.dur_ms AS compare_ms, coalesce(a.display, a.name) AS source, coalesce(b.display, b.name) AS target FROM slice s JOIN slice c ON c.parent_id = s.id JOIN type a ON a.id = c.source_id JOIN type b ON b.id = c.target_id WHERE c.name = 'structuredTypeRelatedTo' ORDER BY c.dur_ms DESC LIMIT 10`",
        annotations(read_only_hint = true, open_world_hint = false)
    )]
    async fn query(
        &self,
        Parameters(QueryParameters { sql }): Parameters<QueryParameters>,
    ) -> Outcome {
        self.look(move |run, paths| {
            run.database
                .get_or_init(|| Database::new(run, paths))
                .as_ref()
                .map_err(String::clone)?
                .query(&sql)
        })
        .await
    }

    #[tool(
        title = "Open in the TypeSlayer app",
        description = "Opens the last benchmark in the TypeSlayer app on the user's screen, at the page that you choose. Use it when the user wants to see something themselves, like the type graph: there they can zoom in, move around, and click on types. With `type_id`, it's about that type. If you opened the app before, this replaces it.",
        annotations(
            read_only_hint = false,
            destructive_hint = false,
            open_world_hint = false
        )
    )]
    async fn open_in_app(
        &self,
        Parameters(OpenParameters { page, type_id }): Parameters<OpenParameters>,
    ) -> Outcome {
        let run = self.latest().await?;
        let number = run.number;
        if let Some(id) = type_id
            && !(1..run.types.len()).contains(&id)
        {
            return Err(format!(
                "There's no such type. Benchmark {number} has ids from 1 to {}, and they're different in every benchmark.",
                run.types.len().saturating_sub(1)
            ));
        }
        // the graph is the one that shows where a type is
        let page = page.or(type_id.map(|_| Page::TypeGraph));
        let path = page.map(|page| page.path(type_id)).transpose()?;
        let is_at = match &path {
            Some(path) => format!(" at `{path}`"),
            None => String::new(),
        };
        let mut app = self.shared.app.lock().await;
        let directory = self.shared.directory.join("app");
        app::open(&self.shared.base, run, &directory, path, &mut app).await?;
        Ok(format!(
            "Benchmark {number} is open in the TypeSlayer app{is_at}. The menu on the left has the other pages, like the Treemap, Award Winners and Type Graph."
        ))
    }

    #[tool(
        title = "Draw the type graph",
        description = "Draws the type graph of the last benchmark as an image: every type is a dot, every reference from one type to another is a line, and types that have to do with each other end up close together. The most connected types have their name in it. Use it when the user wants to see their types, or to see if there are big clusters. It's also saved as a file. When the user wants to see the graph, `open_in_app` with the page `type_graph` is better: there it moves, and they can zoom in and click on types. If they want an image, set `show_user` to true to open it on their screen. With `type_id` it's about one type and what that's connected to.",
        annotations(
            read_only_hint = false,
            destructive_hint = false,
            open_world_hint = false
        )
    )]
    async fn type_graph(
        &self,
        Parameters(TypeGraphParameters {
            type_id,
            show_user,
            settle_seconds,
        }): Parameters<TypeGraphParameters>,
    ) -> Result<CallToolResult, String> {
        let run = self.latest().await?;
        if self.is_busy().await {
            return Err("There's a benchmark going on, and drawing the graph would make it slower. Call `benchmark` first to wait for it.".to_string());
        }
        let paths = Paths(self.shared.working_directory.clone());
        // One for every day, because directories in here are removed when nothing was added to them for a while. The one
        // of this server doesn't last that long.
        let now = chrono::Local::now();
        let directory = self
            .shared
            .base
            .data_dir
            .join("mcp")
            .join(now.format("images-%Y%m%d").to_string());
        let project = run.project.root.file_name().unwrap_or_default();
        let name = format!(
            "{}-types-{}.png",
            project.to_string_lossy(),
            now.format("%Y%m%d-%H%M%S-%3f")
        );
        let path = directory.join(name);
        let file = path.clone();
        let (small, description) = tokio::task::spawn_blocking(move || {
            let layout = {
                let mut last = run.layout.lock().map_err(|e| e.to_string())?;
                match &*last {
                    Some(layout) if layout.is_for(settle_seconds) => layout.clone(),
                    _ => {
                        let layout = Arc::new(Layout::new(&run.types, settle_seconds));
                        last.insert(layout).clone()
                    }
                }
            };
            let picture = type_graph::draw(&layout, &run, type_id, &paths)?;
            std::fs::create_dir_all(&directory)
                .and_then(|()| std::fs::write(&file, &picture.large))
                .map_err(|e| format!("Couldn't save the image: {e}"))?;
            Ok::<_, String>((picture.small, picture.description))
        })
        .await
        .map_err(|e| e.to_string())??;

        let shown = if show_user == Some(true) {
            match open_file(&path).await {
                Ok(()) => "It's open on the user's screen now.".to_string(),
                Err(e) => format!(
                    "It couldn't be opened on the user's screen ({e}). Give them the path of the file instead."
                ),
            }
        } else {
            "The user probably can't see this image, only you can. If they want to see the graph, call `open_in_app` with the page `type_graph`. If they want this image, call this again with `show_user: true`, or give them the path of the file.".to_string()
        };
        let text = format!(
            "{description}\n{shown}\nThe file, at twice the size: {}\nIt's removed after two days, so copy it if it has to stay.",
            path.display()
        );
        let image = ContentBlock::image(
            base64::engine::general_purpose::STANDARD.encode(small),
            "image/png",
        );
        Ok(CallToolResult::success(vec![
            ContentBlock::text(text),
            image,
        ]))
    }

    async fn is_busy(&self) -> bool {
        let state = self.shared.state.lock().await;
        let job = state.job.as_ref();
        job.is_some_and(|job| job.outcome.borrow().is_none())
    }

    /// Finds something in the last benchmark
    async fn look(&self, find: impl FnOnce(&Run, &Paths) -> Outcome + Send + 'static) -> Outcome {
        let run = self.latest().await?;
        let paths = Paths(self.shared.working_directory.clone());
        tokio::task::spawn_blocking(move || find(&run, &paths))
            .await
            .map_err(|e| e.to_string())?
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

    /// There's one job at a time. This is the one that's going on if it's for the same project, or else a new one.
    async fn join_or_start(
        &self,
        project: Project,
        new_baseline: bool,
        client: Option<McpClient>,
    ) -> Result<Waiter, String> {
        let mut state = self.shared.state.lock().await;
        match &state.job {
            Some(job) if job.tsconfig == project.tsconfig => {
                return Ok(Waiter {
                    job: job.clone(),
                    is_first: false,
                });
            }
            Some(job) if job.outcome.borrow().is_none() => {
                return Err(format!(
                    "There's another benchmark going on, of {} ({:.0} seconds so far). Two at the same time would make each other slower. Wait for that one first.",
                    job.tsconfig.display(),
                    job.seconds()
                ));
            }
            // no one came back for the result of the last one
            _ => {}
        }
        let job = self.start(&mut state, project, new_baseline, client);
        state.job = Some(job.clone());
        Ok(Waiter {
            job,
            is_first: true,
        })
    }

    /// Whether it was still there
    async fn forget(&self, job: &Job) -> bool {
        let mut state = self.shared.state.lock().await;
        let is_current = state
            .job
            .as_ref()
            .is_some_and(|current| current.number == job.number);
        if is_current {
            state.job = None;
        }
        is_current
    }

    async fn cancel(&self, job: &Job) {
        job.task.abort();
        // others can be waiting for the same one
        if self.forget(job).await {
            let result = Err("The benchmark was canceled.");
            self.shared
                .record(BENCHMARK_TOOL, job.client.clone(), job.started, result)
                .await;
        }
    }

    /// From here on the client asks how it's going, and the agent can do something else.
    fn continue_as_task(&self, mut waiter: Waiter) -> Task {
        fn status(job: &Job) -> String {
            format!(
                "{} ({:.0}s). Don't change the project until it's done.",
                job.stage(),
                job.seconds()
            )
        }

        let server = self.clone();
        // there's no end to how long the results are kept, because they're small and this process stops with the session
        let options = TaskOptions::new()
            .with_ttl_ms(None)
            .with_poll_interval_ms(TASK_POLL_INTERVAL_MS)
            .with_status_message(status(&waiter.job));
        self.tasks.spawn(options, move |context| {
            Box::pin(async move {
                let mut interval = tokio::time::interval(PROGRESS_INTERVAL);
                loop {
                    tokio::select! {
                        outcome = waiter.job.finished() => {
                            server.forget(&waiter.job).await;
                            context.set_status_message("Done");
                            return Ok(to_result(waiter.explain(outcome)));
                        }
                        () = context.cancelled() => {
                            server.cancel(&waiter.job).await;
                            return Err(TaskExit::Cancelled);
                        }
                        _ = interval.tick() => context.set_status_message(status(&waiter.job)),
                    }
                }
            })
        })
    }

    fn start(
        &self,
        state: &mut State,
        project: Project,
        new_baseline: bool,
        client: Option<McpClient>,
    ) -> Job {
        state.benchmarks += 1;
        let number = state.benchmarks;
        let stage = Arc::new(StdMutex::new("starting".to_string()));
        let (sender, outcome) = watch::channel(None);
        let tsconfig = project.tsconfig.clone();

        let shared = self.shared.clone();
        let stage_of_task = stage.clone();
        let client_of_task = client.clone();
        let started = Instant::now();
        let task = tokio::spawn(async move {
            let result = shared
                .benchmark(project, number, new_baseline, &stage_of_task)
                .await;
            // Here and not in the call, because that can be over already. There can also be several for one benchmark.
            let (outcome, benchmark) = match result {
                Ok((report, benchmark)) => (Ok(report), Some(benchmark)),
                Err(e) => (Err(e), None),
            };
            let result = outcome.as_ref().map(|_| benchmark).map_err(String::as_str);
            shared
                .record(BENCHMARK_TOOL, client_of_task, started, result)
                .await;
            let _ = sender.send(Some(outcome));
        });
        Job {
            number,
            tsconfig,
            started,
            stage,
            outcome,
            task: task.abort_handle(),
            client,
        }
    }
}

impl Shared {
    fn new(base: AppData, working_directory: PathBuf) -> Self {
        let directory = base.data_dir.join("mcp").join(generate_session_id());
        Self {
            base,
            working_directory,
            directory,
            max_wait: MAX_WAIT,
            max_wait_before_task: MAX_WAIT_BEFORE_TASK,
            state: Mutex::default(),
            app: Mutex::default(),
        }
    }

    async fn benchmark(
        &self,
        project: Project,
        number: usize,
        new_baseline: bool,
        stage: &StdMutex<String>,
    ) -> Result<(String, McpBenchmark), String> {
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
        let milliseconds = |metrics: &bench::Metrics| (metrics.check * 1000.0).round() as u64;
        let benchmark = McpBenchmark {
            number,
            check_time: milliseconds(&run.metrics),
            baseline_check_time: history
                .baseline
                .as_ref()
                .map(|baseline| milliseconds(&baseline.metrics)),
            type_count: run.metrics.types,
            type_errors: run.errors.len(),
        };
        let summary = Summary::from(&run);
        if history.baseline.is_none() {
            history.baseline = Some(summary.clone());
        }
        history.previous = Some(summary);

        // these files can be huge, so only the last ones are kept
        if let Some(old) = state.latest.replace(Arc::new(run)) {
            let _ = tokio::fs::remove_dir_all(&old.outputs_dir).await;
        }
        Ok((report, benchmark))
    }

    /// For the analytics
    async fn record(
        &self,
        tool: &str,
        client: Option<McpClient>,
        started: Instant,
        result: Result<Option<McpBenchmark>, &str>,
    ) {
        let tool = tool.to_string();
        let duration = started.elapsed().as_millis() as u64;
        match result {
            Ok(benchmark) => {
                let args = EventMcpToolCallSuccessArgs {
                    tool,
                    duration,
                    client,
                    benchmark,
                };
                EventMcpToolCallSuccess::send(&self.base, args).await;
            }
            Err(message) => {
                let args = EventMcpToolCallFailArgs {
                    tool,
                    duration,
                    client,
                    message: message.to_string(),
                };
                EventMcpToolCallFail::send(&self.base, args).await;
            }
        }
    }

    async fn clean_up(&self) {
        let mut state = self.state.lock().await;
        if let Some(job) = state.job.take() {
            job.task.abort();
        }
        // if it can't be locked, then it's being opened right now
        let never_opened = self.app.try_lock().is_ok_and(|app| app.is_none());
        if never_opened {
            let _ = tokio::fs::remove_dir_all(&self.directory).await;
        }
    }
}

/// With whatever program the user has for it
async fn open_file(path: &Path) -> Result<(), String> {
    const MAX: Duration = Duration::from_secs(5);
    let path = path.to_path_buf();
    let (sender, receiver) = tokio::sync::oneshot::channel();
    // not one of tokio's, because it would wait for it when the server stops
    std::thread::spawn(move || {
        let opened = tauri_plugin_opener::open_path(path, None::<&str>);
        let _ = sender.send(opened.map_err(|e| e.to_string()));
    });
    match tokio::time::timeout(MAX, receiver).await {
        Ok(result) => result.map_err(|e| e.to_string())?,
        // some programs only return when they're closed
        Err(_) => Ok(()),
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
        context: RequestContext<RoleServer>,
    ) -> Vec<PromptMessage> {
        self.shared
            .record(SLAY_PROMPT, client_of(&context), Instant::now(), Ok(None))
            .await;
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
                .enable_tasks()
                .build(),
        )
        .with_server_info(
            Implementation::new("typeslayer", env!("CARGO_PKG_VERSION"))
                .with_title("TypeSlayer")
                .with_website_url("https://github.com/dimitropoulos/typeslayer"),
        )
        .with_instructions(INSTRUCTIONS)
    }

    async fn call_tool(
        &self,
        request: CallToolRequestParams,
        context: RequestContext<RoleServer>,
    ) -> Result<CallToolResponse, ErrorData> {
        let started = Instant::now();
        let tool = request.name.to_string();
        let client = client_of(&context);
        let is_known = self.tool_router.get(&tool).is_some();
        let result = self
            .tool_router
            .call(ToolCallContext::new(self, request, context))
            .await;

        const WRONG_ARGUMENTS: &str = "The arguments weren't right.";
        let error = match &result {
            Err(_) => Some(WRONG_ARGUMENTS),
            Ok(CallToolResponse::Complete(done)) if done.is_error == Some(true) => {
                let text = done.content.first().and_then(|content| content.as_text());
                let text = text.map_or("", |text| text.text.as_str());
                // what comes after this can have the arguments in it
                let is_wrong = text.starts_with("failed to deserialize parameters");
                Some(if is_wrong { WRONG_ARGUMENTS } else { text })
            }
            Ok(_) => None,
        };
        // it takes care of the rest itself, because it can go on after the call
        if tool == BENCHMARK_TOOL && error != Some(WRONG_ARGUMENTS) {
            return result;
        }
        let outcome = error.map_or(Ok(None), Err);
        if is_known {
            self.shared.record(&tool, client, started, outcome).await;
        }
        result
    }

    async fn get_task(
        &self,
        request: GetTaskParams,
        _context: RequestContext<RoleServer>,
    ) -> Result<GetTaskResult, ErrorData> {
        Ok(GetTaskResult::new(self.tasks.get_task(&request.task_id)?))
    }

    async fn update_task(
        &self,
        request: UpdateTaskParams,
        _context: RequestContext<RoleServer>,
    ) -> Result<(), ErrorData> {
        self.tasks
            .update_task(&request.task_id, request.input_responses)
    }

    async fn cancel_task(
        &self,
        request: CancelTaskParams,
        _context: RequestContext<RoleServer>,
    ) -> Result<(), ErrorData> {
        self.tasks.cancel_task(&request.task_id)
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
    use crate::analytics::ANALYTICS_EVENTS_FILENAME;
    use crate::{
        commands::generate::tests::{app_data, project},
        utils::tests::TempDir,
    };
    use rmcp::{
        RoleClient,
        model::{
            CallToolRequestParams, ClientCapabilities, ClientConfig, GetPromptRequestParams,
            TaskPayload, TaskStatus,
        },
        service::RunningService,
    };
    use serde_json::{Value, json};

    struct Agent {
        client: RunningService<RoleClient, ClientConfig>,
        shared: Arc<Shared>,
        _data_dir: TempDir,
    }

    impl Agent {
        async fn new(working_directory: &Path, max_wait: Duration) -> Self {
            Self::with_capabilities(working_directory, max_wait, ClientCapabilities::default())
                .await
        }

        async fn with_capabilities(
            working_directory: &Path,
            max_wait: Duration,
            capabilities: ClientCapabilities,
        ) -> Self {
            let data_dir = TempDir::new();
            let base = app_data(working_directory, data_dir.path());
            let mut shared = Shared::new(base, working_directory.to_path_buf());
            // tests don't send analytics
            shared.base.settings.analytics_consent.clear();
            shared.max_wait = max_wait;
            shared.max_wait_before_task = max_wait;
            let server = TypeSlayerMcpServer::new(shared);
            let shared = server.shared.clone();
            let (server_side, client_side) = tokio::io::duplex(4096);
            tokio::spawn(async move {
                let _ = server.serve(server_side).await.unwrap().waiting().await;
            });
            Self {
                client: ClientConfig::new(capabilities, Implementation::new("test", "1"))
                    .serve(client_side)
                    .await
                    .unwrap(),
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

    /// What was recorded for the analytics
    fn events(agent: &Agent) -> Vec<Value> {
        let path = agent.shared.base.data_dir.join(ANALYTICS_EVENTS_FILENAME);
        std::fs::read_to_string(path)
            .unwrap()
            .lines()
            .map(|line| serde_json::from_str(line).unwrap())
            .filter(|event: &Value| event["name"].as_str().unwrap().starts_with("mcp_"))
            .collect()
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
            ("inspect", json!({ "target": "slow.ts" })),
            ("awards", json!({})),
            ("treemap", json!({})),
            ("type_graph", json!({})),
            ("query", json!({ "sql": "SELECT 1" })),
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
            .call("inspect", json!({ "target": "slow.ts" }))
            .await
            .unwrap();
        assert!(file.contains("`Boxes` line 3"), "{file}");
        let boxes = agent
            .call("inspect", json!({ "target": "Boxes" }))
            .await
            .unwrap();
        assert!(boxes.contains("Declared at slow.ts:3"), "{boxes}");
        let error = agent
            .call("inspect", json!({ "target": "boxe" }))
            .await
            .unwrap_err();
        assert!(error.contains("Did you mean: Boxes"), "{error}");

        let line = agent
            .call("inspect", json!({ "target": "slow.ts:3" }))
            .await
            .unwrap();
        assert!(line.contains("# `Boxes`, or a part of it"), "{line}");
        assert!(line.contains("Declared at slow.ts:3"), "{line}");
        let line = agent
            .call("inspect", json!({ "target": "slow.ts(5,1)" }))
            .await
            .unwrap();
        assert!(line.starts_with("# slow.ts:5"), "{line}");
        let error = agent
            .call("inspect", json!({ "target": "nope.ts:3" }))
            .await
            .unwrap_err();
        assert!(error.contains("doesn't exist"), "{error}");

        // the raw files are where it says
        let raw: Vec<&str> = report
            .lines()
            .filter_map(|line| line.strip_prefix("- ")?.split_once(".json has "))
            .map(|(path, _)| path)
            .collect();
        assert_eq!(raw.len(), 2, "{report}");
        for path in raw {
            assert!(Path::new(&format!("{path}.json")).is_file(), "{path}");
        }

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
    async fn answers_anything_about_a_benchmark() {
        let Some(project) = project() else { return };
        let text = "All work and no play. ".repeat(1_000);
        write(&project, "slow.ts", SLOW);
        write(
            &project,
            "text.ts",
            &format!("// a comment\nexport const text = \"{text}\" as const;\n"),
        );
        // more than 100,000 combinations
        write(
            &project,
            "limit.ts",
            "type D = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;\n\nexport type Many = `${D}${D}${D}${D}${D}${D}`;\n",
        );
        let agent = Agent::new(project.path(), MAX_WAIT).await;
        let report = agent.call("benchmark", json!({})).await.unwrap();
        assert!(report.contains("## Worth knowing"), "{report}");
        assert!(report.contains("- 22.0 kB at text.ts:2"), "{report}");
        let line = agent
            .call("inspect", json!({ "target": "text.ts:2" }))
            .await
            .unwrap();
        assert!(line.contains("string literal type of 22.0 kB"), "{line}");

        let awards = agent.call("awards", json!({})).await.unwrap();
        assert!(awards.contains("`trivia_largestDisplay`"), "{awards}");
        assert!(awards.contains("1,000 union members: `Boxes"), "{awards}");
        let unions = agent
            .call(
                "awards",
                json!({ "category": "source_unionTypes", "own_code_only": true, "limit": 1 }),
            )
            .await
            .unwrap();
        assert!(unions.contains("\n1. 1,000 union members"), "{unions}");
        assert!(!unions.contains("\n2. "), "{unions}");
        let limit = agent
            .call(
                "awards",
                json!({ "category": "checkCrossProductUnion_DepthLimit" }),
            )
            .await
            .unwrap();
        assert!(limit.contains("1. while checking limit.ts"), "{limit}");
        let error = agent
            .call("awards", json!({ "category": "nicest" }))
            .await
            .unwrap_err();
        assert!(error.contains("source_unionTypes"), "{error}");

        let run = agent.shared.state.lock().await.latest.clone().unwrap();
        awards::tests::assert_same_as_in_the_app(&run);

        let treemap = agent.call("treemap", json!({})).await.unwrap();
        assert!(treemap.contains(" slow.ts\n"), "{treemap}");
        let error = agent
            .call("treemap", json!({ "directory": "nope" }))
            .await
            .unwrap_err();
        assert!(error.contains("None of the files"), "{error}");

        let graph = agent
            .client
            .call_tool(CallToolRequestParams::new("type_graph"))
            .await
            .unwrap();
        let text = &graph.content[0].as_text().unwrap().text;
        assert!(text.contains("union: "), "{text}");
        assert!(text.contains("`Boxes<"), "{text}");
        let small = &graph.content[1].as_image().unwrap().data;
        let small = base64::engine::general_purpose::STANDARD
            .decode(small)
            .unwrap();
        let small = image::load_from_memory(&small).unwrap();
        let path = text
            .lines()
            .find_map(|line| line.strip_prefix("The file, at twice the size: "))
            .unwrap();
        let large = image::open(path).unwrap();
        assert_eq!(large.width(), small.width() * 2);
        let error = agent
            .call("type_graph", json!({ "type_id": 0 }))
            .await
            .unwrap_err();
        assert!(error.contains("There's no such type"), "{error}");

        for (arguments, message) in [
            (json!({ "type_id": 0 }), "There's no such type"),
            (json!({ "page": "treemap", "type_id": 1 }), "Only the pages"),
        ] {
            let error = agent.call("open_in_app", arguments).await.unwrap_err();
            assert!(error.contains(message), "{error}");
        }

        let query = async |sql: &str| agent.call("query", json!({ "sql": sql })).await;
        let rows = query("SELECT COUNT(*) AS n FROM type WHERE name = 'Boxes' AND path = 'slow.ts' AND package IS NULL AND line = 3").await.unwrap();
        assert!(rows.starts_with("| n |\n|---|\n| "), "{rows}");
        assert!(!rows.contains("| 0 |"), "{rows}");
        let rows = query("SELECT p.name, p.path FROM slice s JOIN slice p ON p.id = s.parent_id WHERE s.name = 'checkCrossProductUnion_DepthLimit'").await.unwrap();
        assert!(rows.contains("| limit.ts |"), "{rows}");
        let rows = query("SELECT id FROM type").await.unwrap();
        assert!(rows.contains("the first 200"), "{rows}");
        // only reading, and only from there
        for sql in [
            "DELETE FROM type",
            "DROP TABLE type",
            "ATTACH DATABASE 'stolen.db' AS stolen",
            "VACUUM INTO 'stolen.db'",
            "PRAGMA journal_mode = OFF",
            "SELECT load_extension('stolen')",
            "SELECT 1; SELECT 2",
            "SELECT nope FROM type",
        ] {
            let error = query(sql).await.unwrap_err();
            assert!(error.starts_with("The query didn't work. "), "{error}");
        }
        assert!(!project.path().join("stolen.db").exists());
        assert!(query("SELECT COUNT(*) FROM type").await.is_ok());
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

    async fn start_task(agent: &Agent) -> String {
        let response = agent
            .client
            .call_tool_once(CallToolRequestParams::new("benchmark"))
            .await
            .unwrap();
        let CallToolResponse::Task(created) = response else {
            panic!("not a task: {response:?}");
        };
        created.task.task_id
    }

    async fn wait_for_task(agent: &Agent, id: &str) -> TaskPayload {
        tokio::time::timeout(Duration::from_secs(60), async {
            loop {
                let params = GetTaskParams::new(id);
                let task = agent.client.peer().get_task(params).await.unwrap().task;
                if task.status().is_terminal() {
                    break task.payload;
                }
                assert!(task.task.status_message.unwrap().contains("Don't change"));
                tokio::time::sleep(Duration::from_millis(50)).await;
            }
        })
        .await
        .unwrap()
    }

    #[tokio::test]
    async fn becomes_a_task_when_the_client_supports_it() {
        let Some(project) = project() else { return };
        let agent = Agent::with_capabilities(
            project.path(),
            Duration::from_millis(1),
            ClientCapabilities::builder().enable_tasks().build(),
        )
        .await;

        // canceling it stops it, and then there's room for another one
        let id = start_task(&agent).await;
        let params = CancelTaskParams::new(id.clone());
        agent.client.peer().cancel_task(params).await.unwrap();
        let payload = wait_for_task(&agent, &id).await;
        assert_eq!(payload.status(), TaskStatus::Cancelled);
        assert!(agent.shared.state.lock().await.job.is_none());
        let recorded = events(&agent);
        assert_eq!(recorded.len(), 1, "{recorded:?}");
        assert_eq!(recorded[0]["data"]["reason"], "The benchmark was canceled.");

        // the file is changed while it's going on
        let id = start_task(&agent).await;
        write(&project, "one.ts", "export const one: number = 1;\n");
        let TaskPayload::Completed { result } = wait_for_task(&agent, &id).await else {
            panic!("not completed");
        };
        let report = result["content"][0]["text"].as_str().unwrap();
        assert!(report.contains("# Benchmark 2 (the baseline)"), "{report}");
        assert!(report.contains("were changed while"), "{report}");
        assert!(report.contains("- one.ts"), "{report}");
        assert!(report.contains("`new_baseline: true`"), "{report}");
        let recorded = events(&agent);
        assert_eq!(recorded.len(), 2, "{recorded:?}");
        assert_eq!(recorded[1]["data"]["benchmark"]["number"], 2);
    }

    #[tokio::test]
    async fn records_every_call_once() {
        let Some(project) = project() else { return };
        let agent = Agent::new(project.path(), MAX_WAIT).await;
        let secret = project.path().join("secret").to_string_lossy().into_owned();

        let _ = agent.call("inspect", json!({ "target": "Secret" })).await;
        let _ = agent.call("benchmark", json!({ "project": secret })).await;
        agent.call("benchmark", json!({})).await.unwrap();
        let _ = agent.call("inspect", json!({ "target": "Secret" })).await;
        agent.call("find_projects", json!({})).await.unwrap();
        write(&project, "one.ts", "export const one: string = 1;\n");
        agent.call("benchmark", json!({})).await.unwrap();
        let slay = GetPromptRequestParams::new("slay");
        agent.client.get_prompt(slay).await.unwrap();
        // these don't get to a tool
        for (tool, arguments) in [
            ("inspect", json!({ "target": 1 })),
            (
                "benchmark",
                json!({ "newBaseline": 1, "new_baseline": "Secret" }),
            ),
            ("nope", json!({})),
        ] {
            let arguments = arguments.as_object().unwrap().clone();
            let params = CallToolRequestParams::new(tool).with_arguments(arguments);
            let _ = agent.client.call_tool(params).await;
        }

        let recorded = events(&agent);
        let summary: Vec<String> = recorded
            .iter()
            .map(|event| {
                let data = &event["data"];
                assert_eq!(data["client"]["name"], "test");
                assert!(data["client"]["protocolVersion"].is_string());
                format!(
                    "{} {}",
                    data["tool"].as_str().unwrap(),
                    data["reason"].as_str().unwrap_or("worked")
                )
            })
            .collect();
        assert_eq!(
            summary,
            [
                "inspect There's nothing to look at yet.",
                "benchmark … doesn't exist.",
                "benchmark worked",
                "inspect There's no type with the name `…` in benchmark ….",
                "find_projects worked",
                "benchmark worked",
                "slay worked",
                "inspect The arguments weren't right.",
                "benchmark The arguments weren't right.",
            ]
            .map(|line| line.replace("`…`", "…"))
        );
        let first = &recorded[2]["data"]["benchmark"];
        let second = &recorded[5]["data"]["benchmark"];
        assert!(first["baselineCheckTime"].is_null());
        assert_eq!(second["baselineCheckTime"], first["checkTime"]);
        assert_eq!(
            (&second["number"], &second["typeErrors"]),
            (&json!(2), &json!(1))
        );
        assert!(!serde_json::to_string(&recorded).unwrap().contains("ecret"));
    }

    #[tokio::test]
    async fn gets_past_problems_with_the_setup() {
        let Some(project) = project() else { return };
        let configure = |options: &str, rest: &str| {
            write(
                &project,
                "tsconfig.json",
                &format!(
                    r#"{{ "compilerOptions": {{ "types": [], {options} }}, "include": ["one.ts"]{rest} }}"#
                ),
            );
        };
        write(&project, "one.ts", "export const one: number = 1;\n");
        let data_dir = TempDir::new();
        let mut base = app_data(project.path(), data_dir.path());
        base.settings.analytics_consent.clear();
        let benchmark = async |base: &AppData| {
            let outputs = TempDir::new();
            bench::Benchmark {
                base,
                project: projects::resolve(None, project.path()).unwrap(),
                number: 1,
                outputs_dir: outputs.path().to_path_buf(),
                on_stage: &|_| {},
            }
            .run()
            .await
        };

        // `composite` normally turns on what these need
        configure(
            r#""composite": true, "declarationMap": true, "emitDeclarationOnly": true"#,
            "",
        );
        let run = benchmark(&base).await.unwrap();
        assert_eq!(run.errors, Vec::<String>::new());

        // a mistake in the flags of the app
        base.settings.extra_tsc_flags = "--build --nonsense".to_string();
        benchmark(&base).await.unwrap();

        configure(r#""target": "es5""#, "");
        let error = benchmark(&base).await.unwrap_err();
        assert!(error.contains("- `target`: use `es2015`"), "{error}");

        configure(
            r#""strict": true"#,
            r#", "extends": "./.nuxt/tsconfig.json""#,
        );
        let run = benchmark(&base).await.unwrap();
        let missing = setup::what_is_missing(&run.errors).unwrap();
        assert!(missing.contains("nuxt prepare"), "{missing}");

        write(&project, "one.ts", "export const one = {;\n");
        let error = benchmark(&base).await.unwrap_err();
        assert!(error.starts_with("There are syntax errors"), "{error}");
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
            "inspect",
            "awards",
            "treemap",
            "type_graph",
            "query",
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
