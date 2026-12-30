use crate::{on_stage, open_session, print, print_json};
use clap::{Args, builder::PossibleValuesParser};
use serde::Serialize;
use std::{
    collections::{BTreeMap, HashSet},
    fmt::Write,
    path::PathBuf,
    process::ExitCode,
};
use typeslayer_core::{
    analyze_trace::{AnalyzeTraceOptions, AnalyzeTraceResult, DepthLimitKind, analyze},
    mcp::{
        bench,
        projects::{self, Project},
        report::{Paths, count, explain_limit},
    },
};

#[derive(Args)]
pub struct CheckArguments {
    /// A directory or a tsconfig. This directory by default. If it only refers to other projects, those are checked
    project: Option<String>,
    /// Look at what `tsc --generateTrace` made already, instead of running the compiler
    #[arg(long, value_name = "DIRECTORY", conflicts_with = "project")]
    trace: Option<PathBuf>,
    /// Don't fail for this limit. Can be there several times
    #[arg(long, value_name = "LIMIT", value_parser = PossibleValuesParser::new(limit_names()))]
    allow: Vec<String>,
    /// Also fail for the limits that are a normal part of comparing types: recursiveTypeRelatedTo and
    /// traceUnionsOrIntersectionsTooLarge
    #[arg(long)]
    strict: bool,
    /// For a script
    #[arg(long)]
    json: bool,
}

const SUFFIX: &str = "_DepthLimit";

fn name_of(kind: DepthLimitKind) -> String {
    let name = kind.event_name();
    name.strip_suffix(SUFFIX).unwrap_or(&name).to_string()
}

fn limit_names() -> Vec<&'static str> {
    // it's needed until the end of the program, and there are only a few
    DepthLimitKind::all()
        .iter()
        .map(|kind| &*name_of(*kind).leak())
        .collect()
}

/// The first one is what the compiler does with every recursive type: it assumes that they're the same from some depth on. A
/// project that uses something like Zod has hundreds of those. For the other one it doesn't stop, it's only slow.
fn is_normal(kind: DepthLimitKind) -> bool {
    matches!(
        kind,
        DepthLimitKind::RecursiveTypeRelatedTo | DepthLimitKind::TraceUnionsOrIntersectionsTooLarge
    )
}

/// The same limit at the same place
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct Hit {
    limit: String,
    #[serde(skip)]
    kind: DepthLimitKind,
    path: Option<String>,
    line: Option<usize>,
    character: Option<usize>,
    times: usize,
    /// The compiler gave up, and that isn't allowed here
    fails: bool,
    /// What it was about, for the worst one of these
    details: serde_json::Map<String, serde_json::Value>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Checked {
    #[serde(skip_serializing_if = "Option::is_none")]
    tsconfig: Option<PathBuf>,
    #[serde(skip_serializing_if = "Option::is_none")]
    type_errors: Option<usize>,
    limits: Vec<Hit>,
    warnings: Vec<String>,
}

impl Checked {
    fn new(result: AnalyzeTraceResult, arguments: &CheckArguments) -> Self {
        let mut limits: Vec<Hit> = Vec::new();
        for (kind, hits) in result.depth_limits {
            let limit = name_of(kind);
            let is_allowed =
                arguments.allow.contains(&limit) || (is_normal(kind) && !arguments.strict);
            for hit in hits {
                // the worst one is the first one
                if let Some(same) = limits.iter_mut().find(|other| {
                    other.kind == kind
                        && other.path == hit.path
                        && other.line == hit.start_line
                        && other.character == hit.start_char
                }) {
                    same.times += 1;
                    continue;
                }
                let event = serde_json::to_value(&hit.event).unwrap_or_default();
                let mut details = event["args"].as_object().cloned().unwrap_or_default();
                details.remove("checkerId");
                limits.push(Hit {
                    limit: limit.clone(),
                    kind,
                    path: hit.path,
                    line: hit.start_line,
                    character: hit.start_char,
                    times: 1,
                    fails: !is_allowed,
                    details,
                });
            }
        }
        limits.sort_by_key(|hit| !hit.fails);
        Self {
            tsconfig: None,
            type_errors: None,
            limits,
            warnings: result.warnings,
        }
    }

    fn fails(&self) -> bool {
        self.limits.iter().any(|hit| hit.fails)
    }

    fn describe(&self, paths: &Paths) -> String {
        let mut out = String::new();
        if let Some(tsconfig) = &self.tsconfig {
            let _ = write!(out, "{}: ", paths.show(&tsconfig.to_string_lossy()));
        }
        let failures: usize = self
            .limits
            .iter()
            .filter(|hit| hit.fails)
            .map(|hit| hit.times)
            .sum();
        let _ = match failures {
            0 => writeln!(out, "the compiler didn't give up on anything."),
            1 => writeln!(out, "the compiler gave up once."),
            _ => writeln!(
                out,
                "the compiler gave up {} times.",
                count(failures as u64)
            ),
        };
        if failures > 0 && self.type_errors == Some(0) {
            out += "It doesn't report an error, so that's easy to miss.\n";
        }

        let mut explained = HashSet::new();
        for hit in self.limits.iter().filter(|hit| hit.fails) {
            let place = match (&hit.path, hit.line, hit.character) {
                (Some(path), Some(line), Some(character)) => {
                    format!("{}:{line}:{character}", paths.show(path))
                }
                (Some(path), ..) => format!("somewhere in {}", paths.show(path)),
                _ => "somewhere".to_string(),
            };
            let details: Vec<String> = hit
                .details
                .iter()
                // those are only known to whoever has the types
                .filter(|(name, _)| !name.to_lowercase().ends_with("id"))
                .filter_map(|(name, value)| Some(format!("{name}: {}", count(value.as_u64()?))))
                .collect();
            let _ = write!(out, "\n{place}\n  {}", hit.limit);
            if !details.is_empty() {
                let _ = write!(out, " ({})", details.join(", "));
            }
            if hit.times > 1 {
                let _ = write!(out, ", {} times", count(hit.times as u64));
            }
            out.push('\n');
            if explained.insert(hit.kind) {
                let (meaning, advice) = explain_limit(hit.kind);
                let _ = writeln!(out, "  This means that {meaning}.\n  {advice}");
            }
        }

        let mut allowed: BTreeMap<&str, usize> = BTreeMap::new();
        for hit in self.limits.iter().filter(|hit| !hit.fails) {
            *allowed.entry(&hit.limit).or_default() += hit.times;
        }
        if !allowed.is_empty() {
            let allowed: Vec<String> = allowed
                .iter()
                .map(|(limit, times)| format!("{limit} ({})", count(*times as u64)))
                .collect();
            let _ = writeln!(out, "\nAlso hit, and allowed: {}", allowed.join(", "));
        }
        for warning in &self.warnings {
            let _ = writeln!(out, "\n{warning}");
        }
        out
    }
}

/// 1 if there's something wrong with the project
pub async fn run(arguments: CheckArguments) -> Result<ExitCode, String> {
    let session = open_session().await?;
    let options = AnalyzeTraceOptions {
        expand_types: false,
        ..AnalyzeTraceOptions::default()
    };
    let mut checked = Vec::new();
    if let Some(directory) = &arguments.trace {
        checked.push(Checked::new(analyze(directory, &options)?, &arguments));
    } else {
        let project = projects::resolve(arguments.project.as_deref(), &session.working_directory)?;
        let mut visited: HashSet<Project> = HashSet::from([project.clone()]);
        let mut waiting = vec![project];
        while let Some(project) = waiting.pop() {
            on_stage(&format!("type checking {}", project.tsconfig.display()));
            let outputs = session.temporary_directory();
            let (metrics, errors) =
                bench::trace_once(&session.base, &project, outputs.path().to_path_buf()).await?;
            let has_files = metrics.files > 0;
            // one that builds others can have files of its own too
            for reference in project.references(&session.base).await {
                if visited.insert(reference.clone()) {
                    waiting.push(reference);
                }
            }
            if has_files {
                let result = analyze(outputs.path(), &options)?;
                checked.push(Checked {
                    tsconfig: Some(project.tsconfig),
                    type_errors: Some(errors.len()),
                    ..Checked::new(result, &arguments)
                });
            }
        }
        if checked.is_empty() {
            return Err("There are no files to check. Look at `files`, `include` and `references` in the tsconfig, or pass another one.".to_string());
        }
    }

    let fails = checked.iter().any(Checked::fails);
    if arguments.json {
        print_json(&serde_json::json!({ "ok": !fails, "projects": checked }))?;
    } else {
        let paths = session.paths();
        let texts: Vec<String> = checked.iter().map(|c| c.describe(&paths)).collect();
        print(&texts.join("\n"))?;
    }
    Ok(ExitCode::from(u8::from(fails)))
}
