//! TypeSlayer for the command line and for CI. It can do everything that the MCP server can.

mod analytics;
mod annotations;
mod check;
mod ci;
mod comment;
mod compare;
mod markdown;
mod place;
mod results;
mod thresholds;
mod wording;

use check::CheckArguments;
use clap::{
    Args, CommandFactory, FromArgMatches, Parser, Subcommand,
    builder::{PossibleValuesParser, TypedValueParser},
};
use serde::de::DeserializeOwned;
use serde_json::json;
use std::{
    io::{self, BufRead, IsTerminal, Write},
    path::PathBuf,
    process::ExitCode,
    time::Instant,
};
use tokio::sync::OnceCell;
use typeslayer_core::{
    analytics::{event_cli_command_success::CliCheck, event_mcp_tool_call_success::McpBenchmark},
    analyze_trace::{AnalyzeTraceOptions, analyze},
    app_data::{AppData, AppMode},
    bug_report::{downloads_dir, filename},
    feedback::{Outcome, SUPPORT_EMAIL, address},
    mcp::{
        app::{self, Page},
        bench::BenchmarkOptions,
        checkers,
        feedback::FeedbackParameters,
        files, findings,
        guides::Topic,
        projects, query, report, run_mcp_server,
        session::Session,
        stop_signal, tool_definitions, treemap,
    },
    utils::get_typeslayer_base_data_dir,
};
use wording::for_command_line;

/// Find out why type checking a TypeScript project is slow, and see if a change made it better.
///
/// Start with `benchmark`. After that, `inspect`, `findings`, `treemap`, `files`, `query` and `open` are about the last benchmark in
/// this repository.
#[derive(Parser)]
#[command(name = "typeslayer-cli", version)]
struct Cli {
    #[command(subcommand)]
    command: Command,
    /// Don't send statistics about this. TYPESLAYER_DISABLE_ANALYTICS=true does the same
    #[arg(long, global = true)]
    disable_analytics: bool,
}

#[derive(Subcommand)]
enum Command {
    /// Find the hot spots in the files that `tsc --generateTrace` made, as JSON
    ///
    /// Does what @typescript/analyze-trace does, for TypeScript 7.1 and newer, and more. It doesn't change anything in the
    /// directory.
    AnalyzeTrace(AnalyzeTraceArguments),
    /// Fail if the compiler gave up on something, also if nobody sees that. Made for CI
    ///
    /// The compiler has limits on how deep and how large types can be. When it hits one, it stops and assumes something. A
    /// `@ts-expect-error` can hide that, and for some limits there isn't an error at all.
    ///
    /// It can also compare with an earlier time, fail if type checking became a lot more work, and comment on a pull request.
    ///
    /// The exit code is 1 if a limit was hit or something increased too much, and 2 if the project couldn't be checked. Type
    /// errors don't matter for it.
    Check(CheckArguments),
    /// Measure how long type checking takes, and what makes it slow
    ///
    /// Run it again after a change, and it compares with the first time.
    Benchmark {
        /// A directory or a tsconfig. This directory by default
        project: Option<String>,
        /// Compare with this benchmark from now on, instead of with the first one
        #[arg(long)]
        new_baseline: bool,
        /// Also time it with the TypeScript that the project has now, if that's an older version
        #[arg(long)]
        with_own_version: bool,
        /// Only the numbers, for a script
        #[arg(long)]
        json: bool,
    },
    /// List the TypeScript projects in a directory
    FindProjects {
        directory: Option<String>,
        /// Check all of them, and show the slowest ones first, and which files are checked more than once
        #[arg(long)]
        measure: bool,
    },
    /// Show everything about a file, a line or a type
    Inspect {
        /// Like `src/file.ts`, `src/file.ts:12`, `Props`, or the id of a type
        target: String,
    },
    /// See which types are the largest and the most used
    #[command(alias = "awards")]
    Findings {
        /// Show everyone in this category, and not only the first of each
        category: Option<String>,
        /// Leave out what's from dependencies and from TypeScript itself
        #[arg(long, requires = "category")]
        own_code_only: bool,
        /// How many to show, up to 200 [default: 25]
        #[arg(long, requires = "category")]
        limit: Option<usize>,
        /// How many to skip
        #[arg(long, requires = "category")]
        offset: Option<usize>,
    },
    /// Show how long every directory and file took
    Treemap {
        /// Only what's in here
        directory: Option<String>,
        /// How many lines to show, up to 500 [default: 60]
        #[arg(long)]
        limit: Option<usize>,
    },
    /// See how much several checkers at once help, and which of them have to wait
    ///
    /// TypeScript 7 checks with 4 at the same time. Everything else here only uses 1, because then every type is counted once.
    Checkers {
        /// A directory or a tsconfig. This directory by default
        project: Option<String>,
        /// All of the numbers, for a script
        #[arg(long)]
        json: bool,
    },
    /// Show why a file or a package is there, and what it brings along
    ///
    /// The shortest way to it, everything that imports it, and what would be gone without it. Without a target, it shows which
    /// packages and files bring the most others along.
    #[command(alias = "why")]
    Files {
        /// Like `src/file.ts`, `src/components` or `react`
        target: Option<String>,
        /// How many lines to show in every list, up to 200 [default: 15]
        #[arg(long)]
        limit: Option<usize>,
    },
    /// Ask anything about the trace and the types, in SQL
    Query {
        /// One `SELECT` statement, for SQLite
        sql: String,
    },
    /// Learn what makes types slow, and what helps
    Guide {
        #[arg(default_value = "overview", value_parser = named::<Topic>(&["overview", "fixes", "types", "trace", "queries"]))]
        topic: Topic,
    },
    /// Open the last benchmark in the TypeSlayer app
    Open {
        #[arg(value_parser = named::<Page>(&["type-graph", "treemap", "findings", "search", "speedscope", "perfetto"]))]
        page: Option<Page>,
        /// The id of a type, for `type-graph` or `search`
        #[arg(long)]
        type_id: Option<usize>,
    },
    /// Save everything about the last benchmark in a zip file, to share it. Nothing is sent
    BugReport {
        /// What went wrong
        #[arg(long)]
        description: Option<String>,
        /// Where to save it. In your downloads by default
        #[arg(long)]
        output: Option<PathBuf>,
    },
    /// Be the MCP server, for an agent. It's the same one as `typeslayer mcp`, and it works on computers without a screen
    Mcp,
    /// Tell the makers of TypeSlayer how it went. You see what's sent before it is
    Feedback(FeedbackArguments),
}

#[derive(Args)]
struct AnalyzeTraceArguments {
    /// What was given to `--generateTrace`
    directory: PathBuf,
    /// Always show what takes at least this many milliseconds
    #[arg(long, alias = "forceMillis", default_value_t = AnalyzeTraceOptions::default().force_millis)]
    force_millis: f64,
    /// Never show what takes less than this many milliseconds
    #[arg(long, alias = "skipMillis", default_value_t = AnalyzeTraceOptions::default().skip_millis)]
    skip_millis: f64,
    /// Leave out what the types in the hot spots are
    #[arg(long, alias = "no-expandTypes")]
    no_expand_types: bool,
    /// Show what's in between those two if it's at least this part of what it's in, from 0 to 1
    #[arg(long, default_value_t = AnalyzeTraceOptions::default().min_span_parent_percentage)]
    min_span_parent_percentage: f64,
    /// Show the modules that a declaration file imports at least this many times
    #[arg(long, default_value_t = AnalyzeTraceOptions::default().import_expression_threshold)]
    import_expression_threshold: usize,
    // analyze-trace has this. Here it's always JSON.
    #[arg(long, hide = true)]
    json: bool,
}

#[derive(Args)]
struct FeedbackArguments {
    /// What you wanted to get done
    #[arg(long)]
    goal: String,
    #[arg(long, value_parser = named::<Outcome>(&["solved", "partly", "not-solved"]))]
    outcome: Outcome,
    #[arg(long)]
    worked: Option<String>,
    #[arg(long)]
    did_not_work: Option<String>,
    /// What you had to find out in another way, or what was hard to understand
    #[arg(long)]
    missing: Option<String>,
    #[arg(long)]
    suggestion: Option<String>,
    /// How to reach you, if you want an answer
    #[arg(long)]
    contact: Option<String>,
    /// Send a bug report as well
    #[arg(long)]
    attach_bug_report: bool,
}

/// One of the names that the MCP server has too. There they're in snake case.
fn named<T: DeserializeOwned + Clone + Send + Sync + 'static>(
    names: &'static [&'static str],
) -> impl TypedValueParser<Value = T> {
    PossibleValuesParser::new(names)
        .try_map(|name| serde_json::from_value::<T>(json!(name.replace('-', "_"))))
}

/// It's not a problem if nobody wants to see the rest, like with `| head`.
fn print(text: &str) -> Result<(), String> {
    let mut stdout = io::stdout().lock();
    match writeln!(stdout, "{}", text.trim_end()).and_then(|()| stdout.flush()) {
        Err(e) if e.kind() != io::ErrorKind::BrokenPipe => Err(e.to_string()),
        _ => Ok(()),
    }
}

fn print_json(value: &impl serde::Serialize) -> Result<(), String> {
    print(&serde_json::to_string_pretty(value).map_err(|e| e.to_string())?)
}

/// Not on stdout, because that can go to a file
fn on_stage(stage: &str) {
    eprintln!("{stage}…");
}

/// The settings, and everything else that's the same for all of the commands
async fn base() -> Result<AppData, String> {
    static BASE: OnceCell<AppData> = OnceCell::const_new();
    let mode = if ci::provider().is_some() {
        AppMode::CI
    } else {
        AppMode::CLI
    };
    let base = BASE.get_or_try_init(|| AppData::new(get_typeslayer_base_data_dir(), mode));
    base.await.cloned()
}

async fn open_session() -> Result<Session, String> {
    let base = base().await?;
    let working_directory = std::env::current_dir().map_err(|e| e.to_string())?;
    Ok(Session::open(base, working_directory))
}

fn ask(question: &str) -> Result<bool, String> {
    if !io::stdin().is_terminal() {
        return Err(
            "Only you can decide to send this, so run it in a terminal. Nothing was sent."
                .to_string(),
        );
    }
    print!("{question} [y/N] ");
    let _ = io::stdout().flush();
    let mut answer = String::new();
    io::stdin()
        .lock()
        .read_line(&mut answer)
        .map_err(|e| e.to_string())?;
    Ok(matches!(answer.trim().to_lowercase().as_str(), "y" | "yes"))
}

async fn send_feedback(session: &Session, arguments: FeedbackArguments) -> Result<(), String> {
    let feedback = FeedbackParameters {
        goal: Some(arguments.goal),
        outcome: Some(arguments.outcome),
        did_not_work: arguments.did_not_work,
        missing: arguments.missing,
        suggestion: arguments.suggestion,
        worked: arguments.worked,
        contact: arguments.contact,
        ..FeedbackParameters::default()
    };
    let draft = session
        .draft(feedback.into_feedback()?, arguments.attach_bug_report)
        .await?;
    print(&draft.preview())?;
    let answer = ask("\nSend this to the makers of TypeSlayer?");
    if answer == Ok(true) {
        return print(&draft.send(&address()).await?);
    }
    if let Some(report) = &draft.report {
        let _ = std::fs::remove_file(&report.path);
    }
    answer?;
    print("Nothing was sent.")
}

/// A command that worked, which includes a `check` that found something
struct Done {
    code: ExitCode,
    benchmark: Option<McpBenchmark>,
    check: Option<CliCheck>,
}

async fn run(command: Command) -> Result<Done, String> {
    let mut done = Done {
        code: ExitCode::SUCCESS,
        benchmark: None,
        check: None,
    };
    match command {
        Command::AnalyzeTrace(arguments) => {
            let options = AnalyzeTraceOptions {
                force_millis: arguments.force_millis,
                skip_millis: arguments.skip_millis,
                expand_types: !arguments.no_expand_types,
                min_span_parent_percentage: arguments.min_span_parent_percentage,
                import_expression_threshold: arguments.import_expression_threshold,
            };
            print_json(&analyze(&arguments.directory, &options)?)?;
        }
        Command::Check(arguments) => {
            let (code, check) = check::run(arguments).await?;
            done.code = code;
            done.check = Some(check);
        }
        // see `main`
        Command::Mcp => {}
        Command::Guide { topic } => print(&for_command_line(&topic.text()))?,
        Command::FindProjects { directory, measure } => {
            let session = open_session().await?;
            let directory = session
                .working_directory
                .join(directory.unwrap_or_default());
            let paths = session.paths();
            let found = if measure {
                projects::measure(&session.base, &directory, &paths, None, &on_stage).await?
            } else {
                projects::overview(&directory, &paths).await?
            };
            print(&for_command_line(&found))?;
        }
        Command::Benchmark {
            project,
            new_baseline,
            with_own_version,
            json,
        } => {
            let mut session = open_session().await?;
            let project = projects::resolve(project.as_deref(), &session.working_directory)?;
            let options = BenchmarkOptions {
                new_baseline,
                with_own_version,
            };
            let result = session.benchmark(project, options, &on_stage).await?;
            done.benchmark = Some(McpBenchmark::new(&result.run, result.baseline.as_ref()));
            if json {
                let run = &result.run;
                print_json(&json!({
                    "number": run.number,
                    "tsconfig": run.project.tsconfig,
                    "metrics": run.metrics,
                    "samples": run.samples,
                    "byDefault": run.by_default,
                    "ownVersion": run.own_version,
                    "typeErrors": run.errors,
                    "changedFiles": run.changed_files,
                    "baseline": result.baseline.map(|baseline| json!({
                        "number": baseline.number,
                        "metrics": baseline.metrics,
                        "byDefault": baseline.by_default,
                    })),
                    "outputsDirectory": run.outputs_dir,
                }))?;
            } else {
                print(&for_command_line(&result.report))?;
            }
        }
        Command::Inspect { target } => {
            let session = open_session().await?;
            let run = session.latest().await?;
            let found = report::inspect(&run, &target, &session.paths())?;
            print(&for_command_line(&found))?;
        }
        Command::Findings {
            category,
            own_code_only,
            limit,
            offset,
        } => {
            let session = open_session().await?;
            let run = session.latest().await?;
            let found = findings::findings(
                &run,
                category.as_deref(),
                own_code_only,
                offset,
                limit,
                &session.paths(),
            )?;
            print(&for_command_line(&found))?;
        }
        Command::Treemap { directory, limit } => {
            let session = open_session().await?;
            let run = session.latest().await?;
            let found = treemap::treemap(&run, directory.as_deref(), limit, &session.paths())?;
            print(&for_command_line(&found))?;
        }
        Command::Checkers { project, json } => {
            let session = open_session().await?;
            let project = match projects::resolve(project.as_deref(), &session.working_directory) {
                // with several of them it's most likely about the one that was just benchmarked
                Err(_) if project.is_none() && session.has_benchmark() => {
                    session.latest().await?.project
                }
                project => project?,
            };
            let measured = session.measure_checkers(&project, &on_stage).await?;
            if json {
                print_json(&measured)?;
            } else {
                let report = checkers::report(&measured, &project, &session.paths());
                print(&for_command_line(&report))?;
            }
        }
        Command::Files { target, limit } => {
            let session = open_session().await?;
            let run = session.latest().await?;
            let found = files::files(&run, target.as_deref(), limit, &session.paths())?;
            print(&for_command_line(&found))?;
        }
        Command::Query { sql } => {
            let session = open_session().await?;
            let run = session.latest().await?;
            print(&query::query(&run, &sql, &session.paths())?)?;
        }
        Command::Open { page, type_id } => {
            let session = open_session().await?;
            let page = session.open_in_app(app::program()?, page, type_id).await?;
            let at = page.map_or(String::new(), |page| format!(", at {page}"));
            print(&format!(
                "The last benchmark is open in the TypeSlayer app{at}."
            ))?;
        }
        Command::BugReport {
            description,
            output,
        } => {
            let session = open_session().await?;
            let path = match output {
                Some(output) if output.is_dir() => output.join(filename()),
                Some(output) => output,
                None => downloads_dir()
                    .ok()
                    .filter(|directory| directory.is_dir())
                    .unwrap_or_else(|| session.working_directory.clone())
                    .join(filename()),
            };
            let description = description.unwrap_or_else(|| "(nothing)".to_string());
            let report = session.bug_report(description, path).await?;
            print(&format!(
                "Saved in {} ({}). It wasn't sent to anybody. This is what's in it:\n\n{}\n\nYou can share it with your team, who can open it in the TypeSlayer app, or email it to {SUPPORT_EMAIL}.",
                report.path.display(),
                report.size(),
                report.contents
            ))?;
        }
        Command::Feedback(arguments) => send_feedback(&open_session().await?, arguments).await?,
    }
    Ok(done)
}

/// The tables are in the description of the MCP server's tool already.
fn describe_tables(command: clap::Command) -> clap::Command {
    let tools = tool_definitions();
    let description = tools
        .iter()
        .find(|tool| tool["name"] == "query")
        .and_then(|tool| tool["description"].as_str())
        .unwrap_or_default();
    let description = for_command_line(description);
    command.mut_subcommand("query", |query| query.long_about(description))
}

/// Nothing may be written to stdout, because that's for the agent.
async fn serve_mcp() -> ExitCode {
    let served = match AppData::new(get_typeslayer_base_data_dir(), AppMode::MCP).await {
        Ok(base) => run_mcp_server(base).await.map_err(|e| e.to_string()),
        Err(e) => Err(e),
    };
    if let Err(e) = &served {
        eprintln!("MCP server error: {e}");
    }
    // not by returning, because that waits for the next message on stdin
    std::process::exit(served.is_err().into())
}

#[tokio::main]
async fn main() -> ExitCode {
    let matches = describe_tables(Cli::command()).get_matches();
    let cli = Cli::from_arg_matches(&matches).unwrap_or_else(|e| e.exit());
    if matches!(cli.command, Command::Mcp) {
        return serve_mcp().await;
    }
    let name = matches.subcommand_name().unwrap_or_default();
    let started = Instant::now();
    let result = tokio::select! {
        result = run(cli.command) => result,
        // this stops the compiler too, along with everything that it started
        () = stop_signal() => {
            eprintln!("Stopped.");
            return ExitCode::from(130);
        }
    };
    if let Err(e) = &result {
        eprintln!("{}", for_command_line(e));
    }
    if !cli.disable_analytics {
        analytics::record(name, started.elapsed(), &result).await;
    }
    match result {
        Ok(done) => done.code,
        // 1 means that `check` found something
        Err(_) => ExitCode::from(2),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn has_valid_arguments() {
        describe_tables(Cli::command()).debug_assert();
    }

    /// What the docs say about the commands and the tools comes from here. This fails if that's outdated.
    #[test]
    fn docs_are_up_to_date() {
        let plain = |text: Option<&clap::builder::StyledStr>| text.map(ToString::to_string);
        let mut cli = describe_tables(Cli::command());
        cli.build();
        let commands: Vec<_> = cli
            .get_subcommands()
            .filter(|command| !command.is_hide_set() && command.get_name() != "help")
            .map(|command| {
                let arguments: Vec<_> = command
                    .get_arguments()
                    .filter(|argument| {
                        // the ones of all commands are in the text above them
                        !argument.is_hide_set()
                            && !argument.is_global_set()
                            && argument.get_id() != "help"
                    })
                    .map(|argument| {
                        let values: Vec<_> = argument
                            .get_possible_values()
                            .iter()
                            .filter(|value| !value.is_hide_set())
                            .map(|value| value.get_name().to_owned())
                            .collect();
                        json!({
                            // brackets around it mean that it's optional, and a flag doesn't say so by itself
                            "name": argument.to_string(),
                            "description": plain(argument.get_long_help().or(argument.get_help())),
                            "isOption": !argument.is_positional(),
                            "values": if argument.get_action().takes_values() { values } else { Vec::new() },
                        })
                    })
                    .collect();
                json!({
                    "name": command.get_name(),
                    "summary": plain(command.get_about()),
                    "description": plain(command.get_long_about().or(command.get_about())),
                    "arguments": arguments,
                })
            })
            .collect();
        let tools: Vec<_> = tool_definitions()
            .into_iter()
            .map(|tool| {
                json!({
                    "name": tool["name"],
                    "title": tool["title"].as_str().or(tool["annotations"]["title"].as_str()),
                    "description": tool["description"],
                    "inputSchema": tool["inputSchema"],
                })
            })
            .collect();

        for (name, content) in [
            ("cli-commands", json!(commands)),
            ("mcp-tools", json!(tools)),
        ] {
            let path = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
                .join("../docs/src/generated")
                .join(name)
                .with_extension("json");
            if std::env::var_os("UPDATE_DOCS").is_some() {
                let text = serde_json::to_string_pretty(&content).unwrap();
                std::fs::create_dir_all(path.parent().unwrap()).unwrap();
                std::fs::write(&path, text + "\n").unwrap();
            } else {
                let current: serde_json::Value =
                    serde_json::from_slice(&std::fs::read(&path).unwrap()).unwrap();
                assert!(
                    current == content,
                    "{name}.json is outdated. Run `pnpm --filter @typeslayer/docs generate`"
                );
            }
        }
    }

    #[test]
    fn accepts_the_options_of_analyze_trace() {
        let line = "typeslayer-cli analyze-trace traces --json --forceMillis=20 --skipMillis 10 --no-expandTypes";
        let Command::AnalyzeTrace(arguments) = Cli::parse_from(line.split(' ')).command else {
            panic!("not the right command");
        };
        assert_eq!(arguments.directory, PathBuf::from("traces"));
        assert_eq!(arguments.force_millis, 20.0);
        assert_eq!(arguments.skip_millis, 10.0);
        assert!(arguments.no_expand_types);
    }

    #[test]
    fn knows_every_name() {
        // it's an error if one of the names isn't what it stands for
        for (command, argument) in [
            ("guide", "topic"),
            ("open", "page"),
            ("feedback", "outcome"),
        ] {
            let cli = Cli::command();
            let command_definition = cli.find_subcommand(command).unwrap();
            let argument = command_definition
                .get_arguments()
                .find(|a| a.get_id() == argument)
                .unwrap();
            let names = argument.get_possible_values();
            assert!(!names.is_empty());
            for name in names {
                let mut line = vec!["typeslayer-cli", command];
                if command == "feedback" {
                    line.extend(["--goal", "x", "--outcome"]);
                }
                line.push(name.get_name());
                if let Err(e) = Cli::try_parse_from(line) {
                    panic!("{e}");
                }
            }
        }
    }
}
