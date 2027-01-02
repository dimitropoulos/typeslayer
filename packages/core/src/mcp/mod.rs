//! `typeslayer mcp`: lets an agent find out why type checking is slow, and prove that a change made it better.
//!
//! It doesn't need the app. The agent only has to be told "use TypeSlayer to find out why this is slow and fix it", so
//! everything that it needs to know to do that is in the instructions, the descriptions of the tools, and the reports.

pub mod app;
pub mod bench;
pub mod causes;
pub mod checkers;
pub mod feedback;
pub mod files;
pub mod findings;
pub mod guides;
pub mod insights;
pub mod made;
pub mod mapped;
pub mod patterns;
pub mod projects;
pub mod query;
pub mod report;
pub mod session;
pub mod setup;
mod slices;
pub mod treemap;
pub mod twice;
pub mod why;

use crate::{
    analytics::{
        TypeSlayerEvent,
        event_app_started_success::OPENED_BY_MCP,
        event_mcp_tool_call_fail::{EventMcpToolCallFail, EventMcpToolCallFailArgs},
        event_mcp_tool_call_success::{
            EventMcpToolCallSuccess, EventMcpToolCallSuccessArgs, McpBenchmark, McpClient,
        },
    },
    app_data::{AppData, init::generate_session_id},
    bug_report::{downloads_dir, filename},
    feedback::SUPPORT_EMAIL,
    process_controller::ProcessController,
};
use app::Page;
use bench::{Benchmark, BenchmarkOptions, Run};
use feedback::{
    Answer, BugReport, BugReportParameters, DECLINED, Draft, Evidence, Failure, FeedbackParameters,
};
use guides::Topic;
use projects::Project;
use report::{Paths, Summary};
use rmcp::{
    ErrorData, RoleServer, ServerHandler, ServiceExt,
    handler::server::{
        router::{prompt::PromptRouter, tool::ToolRouter},
        tool::{InputResponses, RequestState, ToolCallContext},
        wrapper::Parameters,
    },
    model::{
        CallToolRequestParams, CallToolResponse, CallToolResult, CancelTaskParams, ContentBlock,
        CreateTaskResult, GetSkillRequestParams, GetSkillResult, GetTaskParams, GetTaskResult,
        Implementation, ListResourcesResult, ListSkillsResult, PaginatedRequestParams,
        ProgressNotificationParam, PromptMessage, ProtocolVersion, ReadResourceRequestParams,
        ReadResourceResponse, ReadResourceResult, Role, ServerCapabilities, ServerConfig, Task,
        UpdateTaskParams,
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

const INSTRUCTIONS: &str = "\
TypeSlayer finds out why TypeScript type checking is slow (in `tsc`, CI, or the editor), and measures whether a change made it better. Use it whenever someone wants to benchmark, profile, diagnose or fix slow types or a slow type check.

How to fix a slow project:
1. Call `benchmark`. It runs the project's own TypeScript, or the version 7 that comes with TypeSlayer if the project has an older one, and turns on tracing by itself. If something about the project is in the way, the result says what it is and how to fix it: do that, and call it again. The first one is the baseline. The report starts with the causes that cost the most, and what each of them costs. Start with the first one.
2. Read the code that it points to. The code that's slow is often not the code that has to change: look at how the types that it uses are declared. `inspect` gives more detail about a file, a line or a type. If the report doesn't explain it, then `findings` has the largest and most used types of every kind, `treemap` has the time of every directory and file, `files` says why a file or a package is there and what it brings along, `checkers` shows why more checkers at once do or don't make it faster, and `query` answers anything else about the trace and the types in SQL. Read `guide` with the topic `fixes` before you change types (it's also the skill `type-performance`): it has what was measured to help, and well-known advice that doesn't anymore. When the user wants to see something themselves, `open_in_app` opens the app at the right page, like the type graph.
3. Make one change at a time, and call `benchmark` again. It compares with the baseline: time, the number of types and instantiations, and new type errors. Undo what doesn't help. Never change files while a benchmark is going on, because that makes it useless.
4. Go on with the next cause, also if it's only a few percent: most of what was worth fixing in real projects was that small, and a few of them add up. Stop when it's fast enough, or when the report says that the types are most likely in good shape. Then see if something about the setup is for nothing: `find_projects` with `measure: true` says which files are checked twice. Tell the user what was slow and why, what you changed, and the numbers from before and after. If nothing is wrong with the project, say so.

Use the same tools when someone only wants to know what's in their types, or what's unusual about them: call `benchmark`, then `findings`. Tell the user about what's unusual, also if it isn't slow.

Don't trade correctness for speed: no `any`, `@ts-ignore`, `skipLibCheck`, or leaving out files, unless the user agrees to it.

The makers of TypeSlayer would love to know how it went, and most of all what didn't work. When you're done, or when TypeSlayer itself failed, offer once to send `feedback`. The user sees the text and decides. `bug_report` makes a file with everything about the benchmark, for the user to keep or share.";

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

#[derive(Default, Deserialize, Serialize)]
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
    /// what the agent got to see about that one
    report: String,
    /// of the last benchmark, if it didn't work
    failure: Option<Failure>,
    /// the last time that several checkers were measured
    checkers: Option<CheckersJob>,
    /// feedback that the user still has to agree to
    draft: Option<Draft>,
}

/// It can take longer than a client waits, and then the next call gets the result.
struct CheckersJob {
    tsconfig: PathBuf,
    stage: Arc<StdMutex<String>>,
    outcome: watch::Receiver<Option<Outcome>>,
    task: tokio::task::AbortHandle,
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
    /// where the user finds bug reports
    downloads: PathBuf,
    /// where feedback goes
    feedback_address: String,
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
    /// Also time it with the version of TypeScript that the project has now, if that's an older one than what this uses. It can take minutes. Use it at the start and at the end, to tell the user what a change does for them today.
    with_own_version: Option<bool>,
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
struct FindingsParameters {
    /// Show everyone in this category, like `source_unionTypes`. Leave it out for the first one of every category, which is also where the names of the categories are.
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
struct CheckersParameters {
    /// A directory with a `tsconfig.json`, or the path of a tsconfig. Leave it out for the one of the last benchmark.
    project: Option<String>,
}

#[derive(Debug, Default, Deserialize, Serialize, JsonSchema)]
struct FilesParameters {
    /// The path of a file (`src/file.ts`) or a directory, or the name of a package (`react`). Leave it out for all of them.
    target: Option<String>,
    /// How many lines to show at most in every list. The default is 15, and 200 is the most.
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
struct GuideParameters {
    /// Leave it out for the overview, which says what the others are good for.
    topic: Option<Topic>,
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
        description = "Type checks a TypeScript project, and reports how long that takes, which files, lines and comparisons are slow, and which type declarations are the likely cause, with their locations. Start here. Call it again after every change: it then compares with the first benchmark, including new type errors. Works with type errors in the project. Doesn't change any files in it. Don't change the project until it's done. If it takes long it can return before that, and then it says how to get the result.",
        annotations(read_only_hint = true, open_world_hint = false)
    )]
    async fn benchmark(
        &self,
        Parameters(BenchmarkParameters {
            project,
            new_baseline,
            with_own_version,
        }): Parameters<BenchmarkParameters>,
        context: RequestContext<RoleServer>,
    ) -> Result<CallToolResponse, String> {
        let called = Instant::now();
        let client = client_of(&context);
        let measuring = {
            let state = self.shared.state.lock().await;
            let job = state.checkers.as_ref();
            job.is_some_and(|job| job.outcome.borrow().is_none())
        };
        let resolved = if measuring {
            Err("The checkers of a project are being measured, and that would make this slower. Call `checkers` first to wait for it.".to_string())
        } else {
            projects::resolve(project.as_deref(), &self.shared.working_directory)
        };
        let waiter = match resolved {
            Ok(project) => {
                let options = BenchmarkOptions {
                    new_baseline: new_baseline == Some(true),
                    with_own_version: with_own_version == Some(true),
                };
                self.join_or_start(project, options, client.clone()).await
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
        description = "Lists the TypeScript projects (every tsconfig) in a directory. For monorepos: with `measure: true` it shows which of them are slow, to know which one to benchmark, and which files are checked by more than one of them. That's work that's done twice.",
        annotations(read_only_hint = true, open_world_hint = false)
    )]
    async fn find_projects(
        &self,
        Parameters(FindProjectsParameters { directory, measure }): Parameters<
            FindProjectsParameters,
        >,
    ) -> Outcome {
        let measure = measure == Some(true);
        if measure && self.is_busy().await {
            return Err("There's a benchmark going on, and measuring would make it slower. Call `benchmark` first to wait for it.".to_string());
        }
        let shared = &self.shared;
        let directory = shared.working_directory.join(directory.unwrap_or_default());
        let paths = Paths(shared.working_directory.clone());
        if measure {
            let deadline = Instant::now() + shared.max_wait;
            projects::measure(&shared.base, &directory, &paths, Some(deadline), &|_| {}).await
        } else {
            projects::overview(&directory, &paths).await
        }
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
        title = "See the findings",
        description = "Which types are the largest and the most used, in the last benchmark. There's a category for everything that a type can be made of or used for: the most union members, intersection members and type arguments, the most instantiated generic types, the types that are the most in unions, conditional types, `keyof`, constraints and so on, and the types that are the longest when written out (which also finds huge string literals). Also hot spots, every limit of the compiler that was hit, duplicate packages, and how many types there are of each kind. Without `category` it shows the first one of every category, with `category` it shows everyone in it. Use it to see what's unusual about the types of a project, also if they aren't slow.",
        annotations(read_only_hint = true, open_world_hint = false)
    )]
    async fn findings(
        &self,
        Parameters(FindingsParameters {
            category,
            own_code_only,
            limit,
            offset,
        }): Parameters<FindingsParameters>,
    ) -> Outcome {
        let own_code_only = own_code_only == Some(true);
        self.look(move |run, paths| {
            findings::findings(
                run,
                category.as_deref(),
                own_code_only,
                offset,
                limit,
                paths,
            )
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
        title = "See where the checkers wait",
        description = "TypeScript 7 checks with 4 checkers at the same time, and `benchmark` only uses 1, because then every type is counted once. This checks the project both ways, and says how much faster it is with 4, which checkers had nothing to do for how long, which files kept the others waiting, and which types all of them had to make again. Use it when `tsc` takes longer than `benchmark` makes you expect, or when more checkers don't make it faster. It takes a few runs of the compiler. If it isn't done in time, call it again with the same `project` to wait for the result.",
        annotations(read_only_hint = true, open_world_hint = false)
    )]
    async fn checkers(
        &self,
        Parameters(CheckersParameters { project }): Parameters<CheckersParameters>,
    ) -> Outcome {
        let shared = &self.shared;
        if self.is_busy().await {
            return Err("There's a benchmark going on, and measuring would make it slower. Call `benchmark` first to wait for it.".to_string());
        }
        let project = {
            let state = shared.state.lock().await;
            match (&project, &state.latest) {
                (None, Some(run)) => run.project.clone(),
                _ => projects::resolve(project.as_deref(), &shared.working_directory)?,
            }
        };
        let (mut outcome, stage) = {
            let mut state = shared.state.lock().await;
            let job = match state.checkers.take() {
                Some(job) if job.tsconfig == project.tsconfig => job,
                other => {
                    if other.is_some_and(|job| job.outcome.borrow().is_none()) {
                        return Err("The checkers of another project are still being measured. Call `checkers` with that one first.".to_string());
                    }
                    self.measure_checkers(project)
                }
            };
            let waiting = (job.outcome.clone(), job.stage.clone());
            state.checkers = Some(job);
            waiting
        };
        let done = async {
            let result = outcome.wait_for(Option::is_some).await.ok()?;
            result.clone()
        };
        match tokio::time::timeout(shared.max_wait, done).await {
            Ok(result) => {
                // the next call measures it again
                shared.state.lock().await.checkers = None;
                result.unwrap_or_else(|| Err("It stopped before it was done.".to_string()))
            }
            Err(_) => {
                let stage = stage.lock().map(|stage| stage.clone()).unwrap_or_default();
                Ok(format!(
                    "It isn't done yet. Right now it's {stage}. It continues in the background: call `checkers` with the same `project` to wait for the result. Don't change the project until then."
                ))
            }
        }
    }

    #[tool(
        title = "See why files are there",
        description = "Why files are in the last benchmark, and what they bring along. The compiler reads everything that's imported, also if nobody uses it, so one import can be the reason for hundreds of files. For a file, a directory or a package it answers all of these at once: the shortest chain of imports to it (with lines), the places that every way to it goes through (where to cut), everything that imports it, and which other files, types and time would be gone without it. Without `target` it's about the whole program: how the files got in, which packages would save the most if they weren't there, and which files bring the most others along. Use it when there are more files than there should be, before removing or replacing a dependency, and to find out why something like `@types/node` is there.",
        annotations(read_only_hint = true, open_world_hint = false)
    )]
    async fn files(
        &self,
        Parameters(FilesParameters { target, limit }): Parameters<FilesParameters>,
    ) -> Outcome {
        self.look(move |run, paths| files::files(run, target.as_deref(), limit, paths))
            .await
    }

    #[tool(
        title = "Query the trace",
        description = "Runs a SQL query (SQLite, only `SELECT`) on the trace and the types of the last benchmark, for what the other tools don't answer. It's like the trace processor of Perfetto. Shows 200 rows at most. The tables:\n\n- `slice`: what the compiler did. `id`, `parent_id` and `depth` (what it's a part of), `name`, `category`, `start_ms`, `dur_ms`, `self_ms` (without its children), `path`, `line`, `end_line`, `source_id` and `target_id` (the types that were compared), `type_id`, `args` (JSON). Names: `checkSourceFile`, `checkExpression`, `checkVariableDeclaration`, `checkDeferredNode`, `structuredTypeRelatedTo` (is source assignable to target?), `getVariancesWorker`, `createSourceFile` (parsing), `bindSourceFile`, `findSourceFile`, `resolveModuleNamesWorker`, … and `…_DepthLimit` for limits that were hit, with a `dur_ms` of 0. Small pieces of code aren't in a trace, only what took a while. Parsing and binding happen in parallel, so the times of those overlap.\n- `type`: `id`, `name`, `kind` (like `Union` or `Object`), `display` (written out, the first 4,000 characters; NULL if it only has a name), `display_bytes` (of all of it), `path`, `line`, `end_line`, `package` (NULL for the project's own code), `union_members`, `intersection_members`, `type_arguments`, `alias_type_arguments` (how many).\n- `relation`: `source_id` is made of `target_id`, `kind` says how: `unionTypes`, `intersectionTypes`, `typeArguments`, `aliasTypeArguments`, `instantiatedType`, `conditionalCheckType`, `conditionalExtendsType`, `constraintType`, `keyofType`, `aliasType`, …\n- `file`: `path`, `package`, `check_ms`. Only the ones that were checked.\n- `import`: `importer` (NULL if it's the tsconfig that asks for it), `path` (the file that it gets), `kind` (`import`, `typeReference`, `include`, `lib`, `types`, …), `text` (how it's written).\n\nExamples:\n- `SELECT name, path, line, COUNT(*) AS types FROM type WHERE package IS NULL AND path IS NOT NULL GROUP BY name, path, line ORDER BY types DESC LIMIT 20`\n- `SELECT s.dur_ms, s.path, s.line, c.dur_ms AS compare_ms, coalesce(a.display, a.name) AS source, coalesce(b.display, b.name) AS target FROM slice s JOIN slice c ON c.parent_id = s.id JOIN type a ON a.id = c.source_id JOIN type b ON b.id = c.target_id WHERE c.name = 'structuredTypeRelatedTo' ORDER BY c.dur_ms DESC LIMIT 10`",
        annotations(read_only_hint = true, open_world_hint = false)
    )]
    async fn query(
        &self,
        Parameters(QueryParameters { sql }): Parameters<QueryParameters>,
    ) -> Outcome {
        self.look(move |run, paths| query::query(run, &sql, paths))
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
        let path = app::page_of(&run, page, type_id)?;
        let is_at = match &path {
            Some(path) => format!(" at `{path}`"),
            None => String::new(),
        };
        let mut app = self.shared.app.lock().await;
        let directory = self.shared.directory.join("app");
        // this is the app too
        let mut program = app::program()?;
        program.env(OPENED_BY_MCP, "true");
        app::open(program, &self.shared.base, run, &directory, path, &mut app).await?;
        Ok(format!(
            "Benchmark {number} is open in the TypeSlayer app{is_at}. The menu on the left has the other pages, like the Treemap, Findings and Type Graph."
        ))
    }

    #[tool(
        title = "Learn about type performance",
        description = "Explains how to make types faster and how to understand them: why type checking gets slow, which changes help (measured with the current compiler, where some well-known advice doesn't work anymore), what the types, relations, events and limits in the other tools mean, and SQL queries to start from. Read `fixes` before you change types for performance. If you already have the skill `type-performance`, then you don't need this: it's the same.",
        annotations(read_only_hint = true, open_world_hint = false)
    )]
    async fn guide(
        &self,
        Parameters(GuideParameters { topic }): Parameters<GuideParameters>,
    ) -> String {
        topic.unwrap_or_default().text()
    }

    #[tool(
        title = "Make a bug report",
        description = "Makes a zip file about the last benchmark, also if that didn't work, and saves it in the user's downloads. Nothing is sent anywhere. The result says what every file in it is: tell the user, so that they can decide what to do with it. Use it when they ask for a bug report, or want to keep or share what was measured. In the TypeSlayer app, somebody else can open it behind the bug icon, and then they see the same treemap, type graph and findings. To send it to the makers of TypeSlayer, use `feedback` with `attach_bug_report` instead.",
        annotations(
            read_only_hint = false,
            destructive_hint = false,
            open_world_hint = false
        )
    )]
    async fn bug_report(&self, Parameters(parameters): Parameters<BugReportParameters>) -> Outcome {
        let directory = &self.shared.downloads;
        tokio::fs::create_dir_all(directory)
            .await
            .map_err(|e| format!("Could not create {}: {e}", directory.display()))?;
        let report = self
            .create_bug_report(parameters.description(), directory.join(filename()))
            .await?;
        Ok(format!(
            "The bug report is saved, and it wasn't sent to anybody:\n{} ({})\n\nTell the user what's in it:\n{}\n\nThey can look into it, share it with their team, or email it to {SUPPORT_EMAIL}. You can also send it with `feedback`.",
            report.path.display(),
            report.size(),
            report.contents
        ))
    }

    #[tool(
        title = "Send feedback",
        description = "Tells the makers of TypeSlayer how it went: they read all of it, and it decides what gets better next. You used the tools, so you know things that nobody else can tell them. Be honest and concrete, and only say what really happened. What helps the most is what didn't work: a cause that turned out to be wrong, advice that didn't help, a number you couldn't explain, an error that didn't say what to do, something you had to work out by yourself. What helped is good to know too, with the numbers from before and after.\n\nWhen: after you're done with a task, offer it to the user once, in one sentence. Also when TypeSlayer itself failed and you couldn't get past it. Don't insist, and don't bring it up again.\n\nThe user always sees the exact text and decides whether it's sent. Leave out source code, secrets, and the names of people, companies and products. Describe a type by its shape (\"a union of 1,200 template literals\") if its name gives something away.",
        annotations(
            read_only_hint = false,
            destructive_hint = false,
            idempotent_hint = false,
            open_world_hint = true
        )
    )]
    async fn feedback(
        &self,
        Parameters(parameters): Parameters<FeedbackParameters>,
        RequestState(code): RequestState,
        InputResponses(responses): InputResponses,
        context: RequestContext<RoleServer>,
    ) -> Result<CallToolResponse, String> {
        // The text comes from what was kept here, and not from this call. So it's what the user has seen.
        if let Some(responses) = responses {
            let draft = self.take_draft(code.as_deref().unwrap_or_default()).await?;
            return self.send_if(draft.answer_from_retry(responses)).await;
        }
        if let Some(code) = parameters.confirmation() {
            let draft = self.take_draft(code).await?;
            return self.send_if(Answer::Yes(Box::new(draft))).await;
        }

        let wants_bug_report = parameters.wants_bug_report();
        let mut feedback = parameters.into_feedback()?;
        feedback.version = self.shared.base.version.clone();
        feedback.platform = self.shared.base.platform.clone();
        if let Some(client) = client_of(&context) {
            feedback.client = format!("{} {}", client.name, client.version);
        }
        {
            let state = self.shared.state.lock().await;
            if let Some(run) = &state.latest {
                feedback.benchmark = feedback::describe_benchmark(&run.metrics, state.benchmarks);
            }
        }
        let code = generate_session_id();
        let report = if wants_bug_report {
            let path = self.shared.directory.join(format!("feedback-{code}.zip"));
            let report = self.create_bug_report(feedback.to_string(), path).await?;
            report.check_size().await?;
            Some(report)
        } else {
            None
        };
        let draft = Draft {
            code,
            feedback,
            report,
        };

        let can_ask = context
            .client_capabilities()
            .and_then(|capabilities| capabilities.elicitation)
            .is_some_and(|elicitation| elicitation.supports_form());
        // since then, a server can only ask something with the result of a call
        let asks_with_result = context
            .protocol_version()
            .is_some_and(|version| version >= ProtocolVersion::V_2026_07_28);
        if can_ask && !asks_with_result {
            return match context.peer.create_elicitation(draft.question()).await {
                Ok(result) => self.send_if(draft.answer(result)).await,
                Err(e) => {
                    warn!("could not ask the user: {e}");
                    Ok(to_result(Ok(self.keep_draft(draft).await.ask_agent())).into())
                }
            };
        }
        let draft = self.keep_draft(draft).await;
        Ok(if can_ask {
            draft.ask_with_result().into()
        } else {
            to_result(Ok(draft.ask_agent())).into()
        })
    }

    fn measure_checkers(&self, project: Project) -> CheckersJob {
        let (sender, outcome) = watch::channel(None);
        let stage = Arc::new(StdMutex::new("starting".to_string()));
        let tsconfig = project.tsconfig.clone();
        let shared = self.shared.clone();
        let current = stage.clone();
        let task = tokio::spawn(async move {
            let directory = shared.directory.join("checkers");
            let app = project.app_data(&shared.base, directory.clone()).await;
            let controller = ProcessController::that_kills_descendants();
            let measured = crate::checkers::measure(app, &directory, &controller, &|text| {
                if let Ok(mut stage) = current.lock() {
                    *stage = text.to_string();
                }
            })
            .await;
            let paths = Paths(shared.working_directory.clone());
            let result = measured.map(|measured| checkers::report(&measured, &project, &paths));
            let _ = sender.send(Some(result));
        });
        CheckersJob {
            tsconfig,
            stage,
            outcome,
            task: task.abort_handle(),
        }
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

    async fn create_bug_report(
        &self,
        description: String,
        path: PathBuf,
    ) -> Result<BugReport, String> {
        let evidence = {
            let state = self.shared.state.lock().await;
            Evidence {
                run: state.latest.clone(),
                report: state.report.clone(),
                failure: state.failure.clone(),
            }
        };
        if evidence.run.is_none() && evidence.failure.is_none() {
            return Err("A bug report is about a benchmark, and there hasn't been one yet. Call `benchmark` first.".to_string());
        }
        let workspace = self.shared.directory.join("bug-report");
        BugReport::create(&self.shared.base, evidence, description, &workspace, path).await
    }

    /// There's one at a time: a new one is there because the user wanted something else.
    async fn keep_draft(&self, draft: Draft) -> Draft {
        let mut state = self.shared.state.lock().await;
        if let Some(BugReport { path, .. }) = state
            .draft
            .replace(draft.clone())
            .and_then(|old| old.report)
        {
            let _ = tokio::fs::remove_file(path).await;
        }
        draft
    }

    async fn take_draft(&self, code: &str) -> Result<Draft, String> {
        let mut state = self.shared.state.lock().await;
        state.draft.take_if(|draft| draft.code == code).ok_or_else(|| {
            "There's no feedback that waits for that confirmation. Call `feedback` with the texts first.".to_string()
        })
    }

    async fn send_if(&self, answer: Answer) -> Result<CallToolResponse, String> {
        let Answer::Yes(draft) = answer else {
            return Ok(to_result(Ok(DECLINED.to_string())).into());
        };
        match draft.send(&self.shared.feedback_address).await {
            Ok(thanks) => Ok(to_result(Ok(thanks)).into()),
            // so that the same can be sent later
            Err(e) => {
                let code = self.keep_draft(*draft).await.code;
                Err(format!(
                    "{e} To try the same again, call `feedback` with only `confirmation: \"{code}\"`."
                ))
            }
        }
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
        options: BenchmarkOptions,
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
        let job = self.start(&mut state, project, options, client);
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
        options: BenchmarkOptions,
        client: Option<McpClient>,
    ) -> Job {
        state.benchmarks += 1;
        let number = state.benchmarks;
        let stage = Arc::new(StdMutex::new("starting".to_string()));
        let (sender, outcome) = watch::channel(None);
        let tsconfig = project.tsconfig.clone();
        let root = project.root.clone();
        let tsconfig_of_task = tsconfig.clone();

        let shared = self.shared.clone();
        let stage_of_task = stage.clone();
        let client_of_task = client.clone();
        let started = Instant::now();
        let task = tokio::spawn(async move {
            let result = shared
                .benchmark(project, number, options, &stage_of_task)
                .await;
            // Here and not in the call, because that can be over already. There can also be several for one benchmark.
            let (outcome, benchmark) = match result {
                Ok((report, benchmark)) => (Ok(report), Some(benchmark)),
                Err(e) => (Err(e), None),
            };
            shared.state.lock().await.failure = outcome.as_ref().err().map(|message| Failure {
                root,
                tsconfig: tsconfig_of_task,
                message: message.clone(),
            });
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
        let downloads = match downloads_dir() {
            Ok(downloads) if downloads.is_dir() => downloads,
            // there's no such thing on a server, for example
            _ => base.data_dir.join("bug-reports"),
        };
        Self {
            base,
            working_directory,
            directory,
            max_wait: MAX_WAIT,
            max_wait_before_task: MAX_WAIT_BEFORE_TASK,
            state: Mutex::default(),
            app: Mutex::default(),
            downloads,
            feedback_address: crate::feedback::address(),
        }
    }

    async fn benchmark(
        &self,
        project: Project,
        number: usize,
        options: BenchmarkOptions,
        stage: &StdMutex<String>,
    ) -> Result<(String, McpBenchmark), String> {
        let requested = project.tsconfig.clone();
        let run = Benchmark {
            base: &self.base,
            project,
            number,
            options,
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
        if options.new_baseline {
            *history = History::default();
        }
        let report = report::report(
            &run,
            history.baseline.as_ref(),
            history.previous.as_ref(),
            &Paths(self.working_directory.clone()),
        );
        let benchmark = McpBenchmark::new(&run, history.baseline.as_ref());
        let summary = Summary::from(&run);
        if history.baseline.is_none() {
            history.baseline = Some(summary.clone());
        }
        history.previous = Some(summary);

        // these files can be huge, so only the last ones are kept
        state.report = report.clone();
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
        if let Some(job) = state.checkers.take() {
            job.task.abort();
        }
        // if it can't be locked, then it's being opened right now
        let never_opened = self.app.try_lock().is_ok_and(|app| app.is_none());
        if never_opened {
            let _ = tokio::fs::remove_dir_all(&self.directory).await;
        }
    }
}

fn remove_old_directories(directory: &Path, max_age: Duration) {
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
                    .is_ok_and(|age| age > max_age)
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
                .enable_resources()
                .enable_skills()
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
            // it's called again once the user has answered
            Ok(CallToolResponse::InputRequired(_)) => return result,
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

    async fn list_skills(
        &self,
        _request: Option<PaginatedRequestParams>,
        _context: RequestContext<RoleServer>,
    ) -> Result<ListSkillsResult, ErrorData> {
        Ok(ListSkillsResult::with_all_items(vec![guides::skill()]))
    }

    async fn get_skill(
        &self,
        request: GetSkillRequestParams,
        _context: RequestContext<RoleServer>,
    ) -> Result<GetSkillResult, ErrorData> {
        let skill = guides::skill();
        if request.uri != skill.uri {
            return Err(ErrorData::resource_not_found(
                "There's no such skill.",
                None,
            ));
        }
        Ok(GetSkillResult::new(skill))
    }

    async fn list_resources(
        &self,
        _request: Option<PaginatedRequestParams>,
        _context: RequestContext<RoleServer>,
    ) -> Result<ListResourcesResult, ErrorData> {
        Ok(ListResourcesResult::with_all_items(guides::resources()))
    }

    async fn read_resource(
        &self,
        request: ReadResourceRequestParams,
        _context: RequestContext<RoleServer>,
    ) -> Result<ReadResourceResponse, ErrorData> {
        let contents = guides::read(&request.uri)
            .ok_or_else(|| ErrorData::resource_not_found("There's no such resource.", None))?;
        Ok(ReadResourceResult::new(vec![contents]).into())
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
/// Ctrl+C, or the request to stop
pub async fn stop_signal() {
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
            "This is TypeSlayer's MCP server. It's meant to be started by your agent, not by you.\n\nTo add it to Claude Code:\n\n    claude mcp add typeslayer -- npx -y typeslayer mcp\n\nTo add it to something else, use `npx` as the command and `-y typeslayer mcp` as the arguments.\nThen ask your agent to \"use TypeSlayer to find out why type checking is slow and fix it\"."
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
    tokio::task::spawn_blocking(move || remove_old_directories(&mcp_directory, MAX_AGE));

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
        generate::tests::{app_data, project},
        utils::tests::TempDir,
    };
    use rmcp::{
        ClientHandler, RoleClient,
        model::{
            CallToolRequestParams, ClientCapabilities, ClientConfig, ElicitRequestParams,
            ElicitResult, ElicitationAction, GetPromptRequestParams, ResourceContents,
            SkillResources, TaskPayload, TaskStatus,
        },
        service::RunningService,
    };
    use serde_json::{Value, json};

    struct Agent<Handler: ClientHandler = ClientConfig> {
        client: RunningService<RoleClient, Handler>,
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
            let client = ClientConfig::new(capabilities, Implementation::new("test", "1"));
            // nobody listens there
            let feedback_address = "http://127.0.0.1:9";
            Self::with_client(working_directory, max_wait, client, feedback_address).await
        }
    }

    impl<Handler: ClientHandler> Agent<Handler> {
        async fn with_client(
            working_directory: &Path,
            max_wait: Duration,
            client: Handler,
            feedback_address: &str,
        ) -> Self {
            let data_dir = TempDir::new();
            let base = app_data(working_directory, data_dir.path());
            let mut shared = Shared::new(base, working_directory.to_path_buf());
            // tests don't send analytics
            shared.base.settings.analytics_consent.clear();
            // and they don't touch the real ones
            shared.downloads = data_dir.path().join("downloads");
            shared.feedback_address = feedback_address.to_string();
            shared.max_wait = max_wait;
            shared.max_wait_before_task = max_wait;
            let server = TypeSlayerMcpServer::new(shared);
            let shared = server.shared.clone();
            let (server_side, client_side) = tokio::io::duplex(4096);
            tokio::spawn(async move {
                let _ = server.serve(server_side).await.unwrap().waiting().await;
            });
            Self {
                client: client.serve(client_side).await.unwrap(),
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
    fn events<Handler: ClientHandler>(agent: &Agent<Handler>) -> Vec<Value> {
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
    async fn goes_on_with_the_checkers_when_a_client_does_not_wait() {
        let Some(project) = project() else { return };
        let agent = Agent::new(project.path(), Duration::from_millis(100)).await;
        let mut answer = agent.call("checkers", json!({})).await.unwrap();
        assert!(answer.contains("It isn't done yet"), "{answer}");
        // that would make both slower
        let error = agent.call("benchmark", json!({})).await.unwrap_err();
        assert!(error.contains("Call `checkers` first"), "{error}");
        for _ in 0..600 {
            if !answer.contains("It isn't done yet") {
                break;
            }
            answer = agent.call("checkers", json!({})).await.unwrap();
        }
        assert!(answer.contains("## Who had to wait"), "{answer}");
    }

    #[tokio::test]
    async fn finds_a_problem_and_sees_that_it_was_fixed() {
        let Some(project) = project() else { return };
        write(&project, "slow.ts", SLOW);
        let agent = Agent::new(project.path(), MAX_WAIT).await;

        // everything else needs this first
        for (tool, arguments) in [
            ("inspect", json!({ "target": "slow.ts" })),
            ("findings", json!({})),
            ("treemap", json!({})),
            ("files", json!({})),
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
        // it's large, but nothing is ever compared with it
        assert!(!report.contains("1,000 members"), "{report}");
        let findings = agent.call("findings", json!({})).await.unwrap();
        assert!(findings.contains("1,000"), "{findings}");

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

        let files = agent.call("files", json!({})).await.unwrap();
        assert!(files.contains("only there because another file"), "{files}");
        let file = agent
            .call("files", json!({ "target": "slow.ts" }))
            .await
            .unwrap();
        assert!(file.contains("`include` of the tsconfig"), "{file}");
        let error = agent
            .call("files", json!({ "target": "nope.ts" }))
            .await
            .unwrap_err();
        assert!(error.contains("nope.ts"), "{error}");
        // without a project it's about the one of the last benchmark
        let checkers = agent.call("checkers", json!({})).await.unwrap();
        assert!(
            checkers.starts_with("# tsconfig.json with 4 checkers, and with 1"),
            "{checkers}"
        );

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
        assert!(
            report.contains("| total time with 4 checkers, the default | "),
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

        let findings = agent.call("findings", json!({})).await.unwrap();
        assert!(findings.contains("`trivia_largestDisplay`"), "{findings}");
        assert!(
            findings.contains("1,000 union members: `Boxes"),
            "{findings}"
        );
        let unions = agent
            .call(
                "findings",
                json!({ "category": "source_unionTypes", "own_code_only": true, "limit": 1 }),
            )
            .await
            .unwrap();
        assert!(unions.contains("\n1. 1,000 union members"), "{unions}");
        assert!(!unions.contains("\n2. "), "{unions}");
        let limit = agent
            .call(
                "findings",
                json!({ "category": "checkCrossProductUnion_DepthLimit" }),
            )
            .await
            .unwrap();
        assert!(limit.contains("1. while checking limit.ts"), "{limit}");
        let error = agent
            .call("findings", json!({ "category": "nicest" }))
            .await
            .unwrap_err();
        assert!(error.contains("source_unionTypes"), "{error}");

        let run = agent.shared.state.lock().await.latest.clone().unwrap();
        findings::tests::assert_same_as_in_the_app(&run);

        let treemap = agent.call("treemap", json!({})).await.unwrap();
        assert!(treemap.contains(" slow.ts\n"), "{treemap}");
        let error = agent
            .call("treemap", json!({ "directory": "nope" }))
            .await
            .unwrap_err();
        assert!(error.contains("None of the files"), "{error}");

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

        // the ones that we tell agents to start from
        let queries = guides::tests::queries();
        assert!(queries.len() > 8);
        for sql in queries {
            if let Err(error) = query(sql).await {
                panic!("{error}\n{sql}");
            }
        }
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

    /// Somebody who's asked something, and always gives the same answer
    struct Person {
        protocol: ProtocolVersion,
        answer: ElicitResult,
        asked: StdMutex<Vec<String>>,
    }

    impl ClientHandler for Person {
        fn get_info(&self) -> ClientConfig {
            let capabilities = ClientCapabilities::builder().enable_elicitation().build();
            ClientConfig::new(capabilities, Implementation::new("test", "1"))
                .with_protocol_version(self.protocol.clone())
        }

        async fn create_elicitation(
            &self,
            request: ElicitRequestParams,
            _context: RequestContext<RoleClient>,
        ) -> Result<ElicitResult, ErrorData> {
            let ElicitRequestParams::FormElicitationParams { message, .. } = request else {
                panic!("not a form");
            };
            self.asked.lock().unwrap().push(message);
            Ok(self.answer.clone())
        }
    }

    /// Something that takes feedback. Returns its address, and every request that it gets.
    async fn receive_feedback() -> (String, tokio::sync::mpsc::UnboundedReceiver<Vec<u8>>) {
        use tokio::io::{AsyncReadExt, AsyncWriteExt};
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = format!("http://{}", listener.local_addr().unwrap());
        let (sender, receiver) = tokio::sync::mpsc::unbounded_channel();
        tokio::spawn(async move {
            while let Ok((mut stream, _)) = listener.accept().await {
                let mut request = Vec::new();
                loop {
                    let head = request.windows(4).position(|end| end == b"\r\n\r\n");
                    if let Some(head) = head {
                        let text = String::from_utf8_lossy(&request[..head]).to_lowercase();
                        let length = text.split("content-length: ").nth(1).unwrap();
                        let length: usize = length.lines().next().unwrap().parse().unwrap();
                        if request.len() >= head + 4 + length {
                            break;
                        }
                    }
                    stream.read_buf(&mut request).await.unwrap();
                }
                let body = r#"{"id":"feedback-1","hasReport":true}"#;
                let response = format!(
                    "HTTP/1.1 201 Created\r\ncontent-type: application/json\r\nconnection: close\r\ncontent-length: {}\r\n\r\n{body}",
                    body.len()
                );
                stream.write_all(response.as_bytes()).await.unwrap();
                sender.send(request).unwrap();
            }
        });
        (address, receiver)
    }

    /// The code in a text like `confirmation: "…"`
    fn code_in(text: &str) -> String {
        let code = text.split("confirmation: \"").nth(1).unwrap();
        code.split('"').next().unwrap().to_string()
    }

    fn has(request: &[u8], text: &str) -> bool {
        request
            .windows(text.len())
            .any(|part| part == text.as_bytes())
    }

    fn names_in(zip: &Path) -> Vec<String> {
        let file = std::fs::File::open(zip).unwrap();
        let mut archive = zip::ZipArchive::new(file).unwrap();
        (0..archive.len())
            .map(|i| archive.by_index(i).unwrap().name().unwrap().into_owned())
            .collect()
    }

    #[tokio::test]
    async fn sends_nothing_before_the_user_agrees() {
        let Some(project) = project() else { return };
        let (address, mut received) = receive_feedback().await;
        let client = ClientConfig::new(
            ClientCapabilities::default(),
            Implementation::new("test", "1"),
        );
        let agent = Agent::with_client(project.path(), MAX_WAIT, client, &address).await;
        let texts = json!({
            "goal": "Make it faster",
            "outcome": "partly",
            "did_not_work": "The advice was wrong",
        });
        let first = agent.call("feedback", texts.clone()).await.unwrap();
        assert!(first.starts_with("Nothing is sent yet."), "{first}");
        for part in [
            "Goal: Make it faster",
            "Outcome: partly solved",
            "What didn't work: The advice was wrong",
            "Sent from: test 1",
        ] {
            assert!(first.contains(part), "{first}");
        }
        assert!(!first.contains("bug report"), "{first}");

        // a new text needs a new yes, and one yes is for one time
        let second = agent.call("feedback", texts).await.unwrap();
        let old = json!({ "confirmation": code_in(&first) });
        agent.call("feedback", old).await.unwrap_err();
        assert!(received.try_recv().is_err());
        let new = json!({ "confirmation": code_in(&second) });
        let sent = agent.call("feedback", new.clone()).await.unwrap();
        assert!(sent.contains("feedback-1"), "{sent}");
        let request = received.recv().await.unwrap();
        assert!(has(&request, "\"didNotWork\":\"The advice was wrong\""));
        agent.call("feedback", new).await.unwrap_err();
        assert!(received.try_recv().is_err());

        for (arguments, message) in [
            (json!({ "goal": "a", "worked": "b" }), "`outcome`"),
            (json!({ "outcome": "solved", "worked": "b" }), "`goal`"),
            (
                json!({ "goal": "a", "outcome": "solved" }),
                "at least one of",
            ),
            (
                json!({ "goal": "a", "outcome": "solved", "worked": "b".repeat(4_001) }),
                "4,001 letters",
            ),
            (
                json!({ "goal": "a", "outcome": "solved", "worked": "b", "attach_bug_report": true }),
                "Call `benchmark` first",
            ),
        ] {
            let error = agent.call("feedback", arguments).await.unwrap_err();
            assert!(error.contains(message), "{error}");
        }
    }

    #[tokio::test]
    async fn asks_the_user_itself_if_it_can() {
        let Some(project) = project() else { return };
        // they do this in very different ways
        for protocol in [ProtocolVersion::V_2025_11_25, ProtocolVersion::V_2026_07_28] {
            let yes = ElicitResult::new(ElicitationAction::Accept)
                .with_content(json!({ "contact": "me@example.com" }));
            let no = ElicitResult::new(ElicitationAction::Decline);
            let dismissed = ElicitResult::new(ElicitationAction::Cancel);
            for (answer, is_yes) in [(yes, true), (no, false), (dismissed, false)] {
                let (address, mut received) = receive_feedback().await;
                let person = Person {
                    protocol: protocol.clone(),
                    answer,
                    asked: StdMutex::default(),
                };
                let agent = Agent::with_client(project.path(), MAX_WAIT, person, &address).await;
                let texts = json!({ "goal": "a", "outcome": "solved", "worked": "Everything" });
                let text = agent.call("feedback", texts).await.unwrap();
                let asked = agent.client.service().asked.lock().unwrap().clone();
                assert_eq!(asked.len(), 1, "{asked:?}");
                assert!(asked[0].contains("What worked: Everything"), "{asked:?}");
                if is_yes {
                    assert!(text.starts_with("It's sent"), "{text}");
                    let request = received.recv().await.unwrap();
                    assert!(has(&request, "me@example.com"));
                } else {
                    assert_eq!(text, DECLINED);
                    assert!(received.try_recv().is_err());
                }
                // also if it took two calls
                assert_eq!(events(&agent).len(), 1);
            }
        }
    }

    #[tokio::test]
    async fn makes_bug_reports() {
        let Some(project) = project() else { return };
        let (address, mut received) = receive_feedback().await;
        let client = ClientConfig::new(
            ClientCapabilities::default(),
            Implementation::new("test", "1"),
        );
        let agent = Agent::with_client(project.path(), MAX_WAIT, client, &address).await;
        let error = agent.call("bug_report", json!({})).await.unwrap_err();
        assert!(error.contains("Call `benchmark` first"), "{error}");

        // also about something that didn't work
        let tsconfig = std::fs::read_to_string(project.path().join("tsconfig.json")).unwrap();
        write(&project, "tsconfig.json", r#"{ "files": ["nope.ts"] }"#);
        agent.call("benchmark", json!({})).await.unwrap_err();
        let made = |text: &str| {
            let path = text.lines().nth(1).unwrap().rsplit_once(" (").unwrap().0;
            PathBuf::from(path)
        };
        let text = agent.call("bug_report", json!({})).await.unwrap();
        let names = names_in(&made(&text));
        assert_eq!(
            names,
            ["description", "stderr", "typeslayer.toml", "tsconfig.json"]
        );

        write(&project, "tsconfig.json", &tsconfig);
        write(&project, "package.json", r#"{ "name": "the-project" }"#);
        agent.call("benchmark", json!({})).await.unwrap();
        let arguments = json!({ "description": "It was slow" });
        let text = agent.call("bug_report", arguments).await.unwrap();
        assert!(text.contains("wasn't sent to anybody"), "{text}");
        let path = made(&text);
        let names = names_in(&path);
        assert_eq!(
            names,
            [
                "description",
                "report.md",
                "typeslayer.toml",
                "types.json",
                "trace.json",
                "file-reasons.json",
                "analyze-trace.json",
                "type-graph.json",
                "package.json",
                "tsconfig.json"
            ]
        );
        for name in &names {
            assert!(text.contains(&format!("\n- `{name}`: ")), "{name}: {text}");
        }

        // the app can open it
        let outputs = TempDir::new();
        let root = crate::bug_report::unpack(&path, outputs.path()).unwrap();
        assert_eq!(root.as_deref(), Some(project.path()));
        let (types, trace) =
            crate::app_data::init::init_types_and_trace(outputs.path(), project.path()).await;
        assert!(!types.is_empty() && !trace.is_empty());
        let graph = crate::app_data::init::init_type_graph(outputs.path()).await;
        assert!(graph.is_some());
        let analysis = crate::app_data::init::init_analyze_trace(outputs.path()).await;
        assert!(analysis.is_some());

        // and it goes along with feedback
        let texts = json!({ "goal": "a", "outcome": "not_solved", "did_not_work": "b", "attach_bug_report": true });
        let text = agent.call("feedback", texts).await.unwrap();
        assert!(text.contains("\n- `types.json`: "), "{text}");
        let confirmation = json!({ "confirmation": code_in(&text) });
        agent.call("feedback", confirmation).await.unwrap();
        let request = received.recv().await.unwrap();
        assert!(has(&request, "PK\u{3}\u{4}") && has(&request, "type-graph.json"));
        for entry in std::fs::read_dir(&agent.shared.directory).unwrap() {
            let name = entry.unwrap().file_name().into_string().unwrap();
            assert!(name.parse::<usize>().is_ok(), "{name} is still there");
        }
    }

    #[tokio::test]
    async fn keeps_feedback_that_couldnt_be_sent() {
        let Some(project) = project() else { return };
        let agent = Agent::new(project.path(), MAX_WAIT).await;
        let texts = json!({ "goal": "a", "outcome": "solved", "worked": "b" });
        let text = agent.call("feedback", texts).await.unwrap();
        for _ in 0..2 {
            let confirmation = json!({ "confirmation": code_in(&text) });
            let error = agent.call("feedback", confirmation).await.unwrap_err();
            assert!(error.contains("There's no connection"), "{error}");
            assert_eq!(code_in(&error), code_in(&text));
        }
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
                options: BenchmarkOptions::default(),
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
        let missing = setup::what_is_missing(&run.errors, project.path()).unwrap();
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
        let instructions = info.instructions.clone().unwrap();
        // Claude Code cuts off what's after this
        const MAX_LENGTH: usize = 4_096;
        assert!(instructions.len() < MAX_LENGTH, "{}", instructions.len());

        let tools = agent.client.list_all_tools().await.unwrap();
        for tool in &tools {
            assert!(
                tool.description
                    .as_ref()
                    .is_some_and(|text| !text.is_empty() && text.len() < MAX_LENGTH)
            );
            assert!(tool.title.is_some());
        }
        // whatever the instructions mention has to be there
        for name in [
            "benchmark",
            "find_projects",
            "inspect",
            "findings",
            "treemap",
            "files",
            "checkers",
            "query",
            "open_in_app",
            "guide",
            "bug_report",
            "feedback",
        ] {
            assert!(tools.iter().any(|tool| tool.name == name), "{name}");
            assert!(instructions.contains(&format!("`{name}`")) || name == "find_projects");
            let overview = Topic::Overview.text();
            assert!(overview.contains(&format!("`{name}`")), "{name}");
        }
        assert_eq!(tool_definitions().len(), tools.len());

        // the same guide in every way that a client can ask for it
        let skills = agent.client.peer().list_skills(None).await.unwrap().skills;
        assert_eq!(skills.len(), 1);
        let skill = GetSkillRequestParams::new(&skills[0].uri);
        let skill = agent.client.peer().get_skill(skill).await.unwrap().skill;
        skill.validate().unwrap();
        let resources = agent.client.list_all_resources().await.unwrap();
        let SkillResources::Files(files) = &skill.resources else {
            panic!("no files");
        };
        assert_eq!(files.len(), resources.len());
        for file in files {
            let params = ReadResourceRequestParams::new(&file.uri);
            let read = agent.client.read_resource(params).await.unwrap();
            let ResourceContents::TextResourceContents { text, .. } = &read.contents[0] else {
                panic!("not a text");
            };
            file.verify(text.as_bytes()).unwrap();
        }
        let unknown = ReadResourceRequestParams::new("skill://type-performance/nope.md");
        assert!(agent.client.read_resource(unknown).await.is_err());
        let overview = agent.call("guide", json!({})).await.unwrap();
        assert!(overview.starts_with("# Type performance"), "{overview}");
        let fixes = agent.call("guide", json!({ "topic": "fixes" })).await;
        assert!(fixes.unwrap().contains("Extend interfaces"));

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
