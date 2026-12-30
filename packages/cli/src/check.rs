use crate::{
    annotations,
    ci::{Links, repository_root},
    comment::{Conversation, Outcome},
    compare::{Comparison, MaxIncrease, compare, parse_percent},
    markdown::Report,
    on_stage, open_session, print, print_json,
    results::{Checked, Hit, Results, kind_of, name_of, write_file},
};
use clap::{Args, ValueEnum, builder::PossibleValuesParser};
use std::{
    collections::{BTreeMap, HashSet},
    fmt::Write,
    path::{Path, PathBuf},
    process::ExitCode,
};
use typeslayer_core::{
    analyze_trace::{
        AnalyzeTraceOptions, AnalyzeTraceResult, DepthLimitKind, analyze, analyze_with_origins,
    },
    mcp::{
        bench,
        projects::{self, Project},
        report::{Paths, count, explain_limit},
    },
};

#[derive(Args)]
pub struct CheckArguments {
    /// Directories or tsconfigs. This directory by default. If one only refers to other projects, those are checked
    projects: Vec<String>,
    /// Look at what `tsc --generateTrace` made already, instead of running the compiler
    #[arg(long, value_name = "DIRECTORY", conflicts_with_all = ["projects", "max_increase"])]
    trace: Option<PathBuf>,
    /// Don't fail for this limit. Can be there several times
    #[arg(long, value_name = "LIMIT", value_parser = PossibleValuesParser::new(limit_names()))]
    allow: Vec<String>,
    /// Also fail for the limits that are a normal part of comparing types: recursiveTypeRelatedTo and
    /// traceUnionsOrIntersectionsTooLarge
    #[arg(long)]
    strict: bool,
    /// For a script
    #[arg(long, conflicts_with = "annotate")]
    json: bool,

    /// Save the results in this file, for `--baseline`
    #[arg(long, value_name = "FILE", help_heading = "Compare")]
    save: Option<PathBuf>,
    /// Compare with the results in this file. It's fine if it isn't there yet
    #[arg(long, value_name = "FILE", help_heading = "Compare")]
    baseline: Option<PathBuf>,
    /// Only fail for limits that aren't in the baseline
    ///
    /// If there's no baseline yet then nothing is new, so the first time it only says what's there.
    #[arg(long, requires = "baseline", help_heading = "Compare")]
    only_new: bool,
    /// Fail if type checking needs this much more than in the baseline, like `10%` or `types=10%`
    ///
    /// Without a name it's about the instantiations, which are how often the compiler filled in a generic type. They're the
    /// best measure of how much work it is, and always the same for the same code. The others are `types`, `memory` and
    /// `check-time`. The time depends on the computer and on what else it does, so give that one some room.
    ///
    /// An increase that nobody would notice doesn't count: 1,000 instantiations or types, 10 MB, or 0.1 seconds.
    #[arg(
        long,
        value_name = "[METRIC=]PERCENT",
        requires = "baseline",
        help_heading = "Compare"
    )]
    max_increase: Vec<MaxIncrease>,

    /// Write a report for people in this file
    #[arg(long, value_name = "FILE", help_heading = "Report")]
    markdown: Option<PathBuf>,
    /// Comment on the pull request or merge request that this runs for, and update that comment the next time
    ///
    /// With `changes` there's only a new comment if a limit was hit, if something was fixed, or if type checking is a lot
    /// more or less work than in the baseline. It doesn't fail if it can't comment.
    #[arg(long, value_name = "WHEN", num_args = 0..=1, require_equals = true, default_missing_value = "changes", help_heading = "Report")]
    comment: Option<When>,
    /// What's a lot, for `--comment`
    #[arg(long, value_name = "PERCENT", default_value = "5%", value_parser = parse_percent, help_heading = "Report")]
    comment_above: f64,
    /// Show the problems next to the code on GitHub
    #[arg(long, help_heading = "Report")]
    annotate: bool,
    /// Write a Code Quality report in this file, which GitLab shows in the merge request
    #[arg(long, value_name = "FILE", help_heading = "Report")]
    code_quality: Option<PathBuf>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, ValueEnum)]
enum When {
    Changes,
    Always,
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

impl Checked {
    fn new(result: AnalyzeTraceResult, arguments: &CheckArguments, paths: &Paths) -> Self {
        let mut limits: Vec<Hit> = Vec::new();
        for (kind, hits) in result.depth_limits {
            let limit = name_of(kind);
            let allowed =
                arguments.allow.contains(&limit) || (is_normal(kind) && !arguments.strict);
            for hit in hits {
                let path = hit.path.as_deref().map(|path| paths.show(path));
                // the worst one is the first one
                if let Some(same) = limits.iter_mut().find(|other| {
                    other.limit == limit
                        && other.path == path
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
                    path,
                    line: hit.start_line,
                    character: hit.start_char,
                    times: 1,
                    allowed,
                    new: None,
                    fails: !allowed,
                    details,
                });
            }
        }
        limits.sort_by_key(|hit| hit.allowed);
        Self {
            limits,
            warnings: result.warnings,
            ..Self::default()
        }
    }

    fn describe(&self) -> String {
        let mut out = String::new();
        if let Some(tsconfig) = &self.tsconfig {
            let _ = write!(out, "{tsconfig}: ");
        }
        let failures: usize = self.failures().map(|hit| hit.times).sum();
        let accepted: usize = self
            .limits
            .iter()
            .filter(|hit| !hit.allowed && !hit.fails)
            .map(|hit| hit.times)
            .sum();
        let _ = match failures {
            0 if accepted > 0 => writeln!(out, "the compiler didn't give up on anything new."),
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
        for hit in self.failures() {
            let _ = write!(out, "\n{}\n  {}", hit.place(), hit.limit);
            let numbers = hit.numbers();
            if !numbers.is_empty() {
                let _ = write!(out, " ({numbers})");
            }
            if hit.times > 1 {
                let _ = write!(out, ", {} times", count(hit.times as u64));
            }
            out.push('\n');
            if explained.insert(&hit.limit)
                && let Some(kind) = kind_of(&hit.limit)
            {
                let (meaning, advice) = explain_limit(kind);
                let _ = writeln!(out, "  This means that {meaning}.\n  {advice}");
            }
        }

        let is_first = self.limits.iter().any(|hit| hit.new.is_none());
        let known = if is_first {
            "accepted, because there's no baseline yet"
        } else {
            "in the baseline too"
        };
        for (title, is_allowed) in [(known, false), ("allowed", true)] {
            let mut limits: BTreeMap<&str, usize> = BTreeMap::new();
            for hit in &self.limits {
                if !hit.fails && hit.allowed == is_allowed {
                    *limits.entry(&hit.limit).or_default() += hit.times;
                }
            }
            if !limits.is_empty() {
                let limits: Vec<String> = limits
                    .iter()
                    .map(|(limit, times)| format!("{limit} ({})", count(*times as u64)))
                    .collect();
                let _ = writeln!(out, "\nAlso hit, and {title}: {}", limits.join(", "));
            }
        }
        for warning in &self.warnings {
            let _ = writeln!(out, "\n{warning}");
        }
        out
    }
}

fn describe_comparison(comparison: &Comparison) -> String {
    let mut out = String::new();
    if !comparison.changes.is_empty() {
        out.push_str("\nCompared with the baseline:\n");
    }
    for change in &comparison.changes {
        let metric = change.metric;
        let _ = write!(
            out,
            "  {:<15} {} → {} ({})",
            metric.title(),
            metric.show(change.before),
            metric.show(change.after),
            change.describe()
        );
        if let Some(max) = change.exceeded {
            let _ = write!(out, ". That's too much, the most is +{max}%");
        }
        out.push('\n');
    }
    out
}

/// Runs the compiler for all of these, and for the ones that they refer to
async fn check_projects(
    arguments: &CheckArguments,
    session: &typeslayer_core::mcp::session::Session,
    options: &AnalyzeTraceOptions,
) -> Result<Vec<Checked>, String> {
    let paths = session.paths();
    let mut waiting = Vec::new();
    let mut visited: HashSet<Project> = HashSet::new();
    let mut add = |project: Project, waiting: &mut Vec<Project>| {
        if visited.insert(project.clone()) {
            waiting.push(project);
        }
    };
    if arguments.projects.is_empty() {
        let project = projects::resolve(None, &session.working_directory)?;
        add(project, &mut waiting);
    }
    for project in arguments.projects.iter().rev() {
        let project = projects::resolve(Some(project), &session.working_directory)?;
        add(project, &mut waiting);
    }

    let mut checked = Vec::new();
    while let Some(project) = waiting.pop() {
        on_stage(&format!("type checking {}", project.tsconfig.display()));
        let outputs = session.temporary_directory();
        let (metrics, errors) =
            bench::trace_once(&session.base, &project, outputs.path().to_path_buf()).await?;
        // one that builds others can have files of its own too
        for reference in project.references(&session.base).await {
            add(reference, &mut waiting);
        }
        if metrics.files > 0 {
            let (result, origins) = analyze_with_origins(outputs.path(), options)?;
            checked.push(Checked {
                tsconfig: Some(paths.show(&project.tsconfig.to_string_lossy())),
                type_errors: Some(errors.len()),
                metrics: Some(metrics),
                types_by_origin: origins
                    .into_iter()
                    .map(|(origin, types)| (paths.show(&origin), types))
                    .collect(),
                ..Checked::new(result, arguments, &paths)
            });
        }
    }
    if checked.is_empty() {
        return Err("There are no files to check. Look at `files`, `include` and `references` in the tsconfig, or pass another one.".to_string());
    }
    Ok(checked)
}

async fn comment(about: &str, report: &str, is_worth_it: bool) -> String {
    let outcome = match Conversation::from_environment() {
        Ok(Some(conversation)) => conversation.put(about, report, is_worth_it).await,
        Ok(None) => return "There's no pull request to comment on.".to_string(),
        Err(e) => Err(e),
    };
    match outcome {
        Ok(Outcome::Added) => "Commented on the pull request.".to_string(),
        Ok(Outcome::Updated) => "Updated the comment on the pull request.".to_string(),
        Ok(Outcome::NotNeeded) => "Nothing changed that's worth a comment.".to_string(),
        // it's about the types, and those were checked
        Err(e) => e,
    }
}

/// 1 if there's something wrong with the project
pub async fn run(arguments: CheckArguments) -> Result<ExitCode, String> {
    let session = open_session().await?;
    let options = AnalyzeTraceOptions {
        expand_types: false,
        ..AnalyzeTraceOptions::default()
    };
    // before anything that takes long, and before `--save` can replace it
    let baseline = arguments.baseline.as_deref().and_then(|path| {
        Results::read(path)
            .inspect_err(|e| eprintln!("{e} Nothing can be compared this time."))
            .ok()
    });

    let checked = match &arguments.trace {
        Some(directory) => vec![Checked::new(
            analyze(directory, &options)?,
            &arguments,
            &session.paths(),
        )],
        None => check_projects(&arguments, &session, &options).await?,
    };
    let mut projects: Vec<(Checked, Comparison)> = checked
        .into_iter()
        .map(|mut checked| {
            let Some(baseline) = &baseline else {
                if arguments.only_new {
                    for hit in &mut checked.limits {
                        hit.fails = false;
                    }
                }
                return (checked, Comparison::default());
            };
            let comparison = compare(&mut checked, baseline, &arguments.max_increase);
            if arguments.only_new {
                for hit in &mut checked.limits {
                    hit.fails &= hit.new == Some(true);
                }
            }
            (checked, comparison)
        })
        .collect();
    projects.sort_by(|(a, _), (b, _)| a.tsconfig.cmp(&b.tsconfig));
    let fails = projects
        .iter()
        .any(|(checked, comparison)| checked.failures().next().is_some() || comparison.exceeds());

    let root = repository_root(&session.working_directory);
    let directory = session
        .working_directory
        .strip_prefix(&root)
        .unwrap_or(Path::new(""));
    if arguments.markdown.is_some() || arguments.comment.is_some() {
        let report = Report {
            projects: &projects,
            has_baseline: baseline.is_some(),
            links: &Links::from_environment(),
            directory,
        }
        .write();
        if let Some(path) = &arguments.markdown {
            write_file(path, &report)?;
        }
        if let Some(when) = arguments.comment {
            let is_worth_it = when == When::Always
                || fails
                || projects.iter().any(|(_, comparison)| {
                    !comparison.resolved.is_empty()
                        || comparison.changed_by(arguments.comment_above)
                });
            // so that several of these can be about the same pull request
            let about = format!("{} {}", directory.display(), arguments.projects.join(" "));
            eprintln!("{}", comment(&about, &report, is_worth_it).await);
        }
    }
    if let Some(path) = &arguments.code_quality {
        let report = annotations::for_gitlab(&projects, directory);
        write_file(path, &format!("{report:#}\n"))?;
    }
    if arguments.annotate {
        print(&annotations::for_github(&projects, directory))?;
    }
    if !arguments.json {
        let texts: Vec<String> = projects
            .iter()
            .map(|(checked, comparison)| checked.describe() + &describe_comparison(comparison))
            .collect();
        print(&texts.join("\n"))?;
    }

    let results = Results {
        ok: !fails,
        ..Results::new(projects.into_iter().map(|(checked, _)| checked).collect())
    };
    if arguments.json {
        print_json(&results)?;
    }
    if let Some(path) = &arguments.save {
        results.write(path)?;
    }
    Ok(ExitCode::from(u8::from(fails)))
}
