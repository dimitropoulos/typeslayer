use crate::{
    annotations::{self, Annotation},
    ci::{Links, repository_root},
    comment::{Conversation, Outcome},
    compare::{Comparison, Max, MaxIncrease, compare},
    markdown::Report,
    on_stage, open_session, place, print, print_json,
    results::{Checked, Hit, Results, kind_of, name_of, write_file},
    thresholds::{Configuration, Thresholds},
};
use clap::{Args, ValueEnum, builder::PossibleValuesParser};
use serde::Serialize;
use std::{
    collections::{BTreeMap, BTreeSet, HashSet},
    fmt::Write,
    path::{Path, PathBuf},
    process::ExitCode,
    sync::OnceLock,
};
use typeslayer_core::{
    analytics::event_cli_command_success::CliCheck,
    analyze_trace::{
        AnalyzeTraceOptions, AnalyzeTraceResult, DepthLimitKind, analyze, analyze_with_origins,
    },
    mcp::{
        bench,
        projects::{self, Project},
        report::{Paths, count, explain_limit},
        setup::yarn_pnp_problem,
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
    /// Whether it's fine if something is in the baseline too [default: true]
    ///
    /// If there's no baseline yet then nothing is new, so the first time it only says what's there.
    #[arg(long, value_name = "BOOL", num_args = 0..=1, require_equals = true, default_missing_value = "true", requires = "baseline", help_heading = "Compare")]
    only_new: Option<bool>,
    /// Fail if type checking needs this much more than in the baseline, like `20%` or `types=20%`
    /// [default: 10% for instantiations and types]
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
    /// Fail if it's ever more than this, like `instantiations=5000000`
    ///
    /// For `memory` it's in MB, and for `check-time` in seconds. It's fine if it was more than that in the baseline already,
    /// and isn't more now.
    #[arg(
        long,
        value_name = "METRIC=NUMBER",
        conflicts_with = "trace",
        help_heading = "Compare"
    )]
    max: Vec<Max>,

    /// Write a report for people in this file
    #[arg(long, value_name = "FILE", help_heading = "Report")]
    markdown: Option<PathBuf>,
    /// Give the pull request or merge request that this runs for a thumbs-up, or comment if something is wrong
    ///
    /// If it's fixed later, then the comment goes away and there's a thumbs-up again. With `always`, there's a comment with
    /// the numbers also if everything is fine. It doesn't fail if it can't do that.
    #[arg(long, value_name = "WHEN", num_args = 0..=1, require_equals = true, default_missing_value = "problems", help_heading = "Report")]
    comment: Option<When>,
    /// Show the problems next to the code on GitHub
    #[arg(long, help_heading = "Report")]
    annotate: bool,
    /// Write a Code Quality report in this file, which GitLab shows in the merge request
    #[arg(long, value_name = "FILE", help_heading = "Report")]
    code_quality: Option<PathBuf>,
    /// Write everything that the TypeSlayer GitHub App needs in this file. `action.yml` uploads it, and the app does the rest
    #[arg(
        long,
        value_name = "FILE",
        conflicts_with = "comment",
        help_heading = "Report"
    )]
    github_app: Option<PathBuf>,
    /// The check of the app doesn't fail
    #[arg(long, hide = true, requires = "github_app")]
    advisory: bool,
    /// When the app comments
    #[arg(long, hide = true, requires = "github_app", value_name = "WHEN")]
    app_comment: Option<AppComment>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, ValueEnum, Serialize)]
#[serde(rename_all = "lowercase")]
enum AppComment {
    Problems,
    Always,
    Never,
}

/// The website's Worker reads this, see `packages/website/worker/github/report.ts`. It has to understand the ones of older
/// versions as well.
#[derive(Serialize)]
struct ForApp<'a> {
    format: u32,
    /// The projects, if somebody said which ones
    projects: &'a [String],
    /// Whether nothing fails
    ok: bool,
    /// Whether there's nothing that somebody has to look at
    fine: bool,
    /// Whether it's only advice
    advisory: bool,
    comment: AppComment,
    title: String,
    report: &'a str,
    annotations: Vec<Annotation>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, ValueEnum)]
enum When {
    Problems,
    Always,
}

fn limit_names() -> Vec<&'static str> {
    static NAMES: OnceLock<Vec<String>> = OnceLock::new();
    let names = NAMES.get_or_init(|| {
        let kinds = DepthLimitKind::all();
        kinds.iter().map(|kind| name_of(*kind)).collect()
    });
    names.iter().map(String::as_str).collect()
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
    fn new(
        result: AnalyzeTraceResult,
        thresholds: &Thresholds,
        paths: &Paths,
        errors: &[String],
    ) -> Self {
        let mut limits: Vec<Hit> = Vec::new();
        for (kind, hits) in result.depth_limits {
            let limit = name_of(kind);
            let allowed =
                thresholds.allow.contains(&limit) || (is_normal(kind) && !thresholds.strict);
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
                let candidates = match (&hit.path, hit.start_line) {
                    // there can be hundreds of the normal ones
                    (Some(path), None) if !allowed => place::candidates(kind, path, errors),
                    _ => Vec::new(),
                };
                let mut details = event["args"].as_object().cloned().unwrap_or_default();
                details.remove("checkerId");
                limits.push(Hit {
                    limit: limit.clone(),
                    path,
                    line: hit.start_line,
                    character: hit.start_char,
                    candidates,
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
    for too_much in &comparison.too_much {
        let metric = too_much.metric;
        let _ = writeln!(
            out,
            "\n{}: {}. That's too much, the most is {}",
            metric.title(),
            metric.show(too_much.value),
            metric.show(too_much.max)
        );
    }
    out
}

impl CheckArguments {
    /// The options count more than the file
    fn thresholds(
        &self,
        configuration: &Configuration,
        tsconfig: Option<&Path>,
    ) -> Result<Thresholds, String> {
        let mut thresholds = configuration.of(tsconfig, &limit_names())?;
        thresholds.allow.extend_from_slice(&self.allow);
        thresholds.strict |= self.strict;
        thresholds.only_new =
            self.only_new.unwrap_or(thresholds.only_new) && self.baseline.is_some();
        for max in &self.max_increase {
            thresholds.set_max_increase(*max);
        }
        for max in &self.max {
            thresholds.set_max(*max);
        }
        Ok(thresholds)
    }
}

/// Runs the compiler for all of these, and for the ones that they refer to
async fn check_projects(
    arguments: &CheckArguments,
    session: &typeslayer_core::mcp::session::Session,
    options: &AnalyzeTraceOptions,
    configuration: &Configuration,
) -> Result<Vec<(Checked, Thresholds)>, String> {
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
            let thresholds = arguments.thresholds(configuration, Some(&project.tsconfig))?;
            let mut found = Checked::new(result, &thresholds, &paths, &errors);
            // without its packages it's no surprise if it didn't give up on anything
            let without_packages = yarn_pnp_problem(&errors.join("\n"), &project.root);
            found.warnings.extend(without_packages.map(str::to_string));
            let found = Checked {
                tsconfig: Some(paths.show(&project.tsconfig.to_string_lossy())),
                type_errors: Some(errors.len()),
                metrics: Some(metrics),
                types_by_origin: origins
                    .into_iter()
                    .map(|(origin, types)| (paths.show(&origin), types))
                    .collect(),
                ..found
            };
            checked.push((found, thresholds));
        }
    }
    if checked.is_empty() {
        return Err("There are no files to check. Look at `files`, `include` and `references` in the tsconfig, or pass another one.".to_string());
    }
    Ok(checked)
}

fn explain(outcome: Result<Outcome, String>) -> String {
    match outcome {
        Ok(Outcome::ThumbsUp) => "Gave the pull request a thumbs-up.".to_string(),
        Ok(Outcome::Commented) => "Commented on the pull request.".to_string(),
        Ok(Outcome::OthersFailed) => {
            "Another check of TypeSlayer has a problem with this pull request, so there's no thumbs-up.".to_string()
        }
        // it's about the types, and those were checked
        Err(e) => e,
    }
}

/// For the analytics
fn summarize(projects: &[(Checked, Comparison)], has_baseline: bool, passed: bool) -> CliCheck {
    let mut summary = CliCheck {
        passed,
        projects: projects.len(),
        has_baseline,
        ..CliCheck::default()
    };
    let mut too_much = BTreeSet::new();
    let mut check_time = 0.0;
    for (checked, comparison) in projects {
        for hit in checked.failures() {
            *summary.limits.entry(hit.limit.clone()).or_default() += hit.times;
        }
        let increased = comparison.changes.iter();
        too_much.extend(
            increased
                .filter(|change| change.exceeded.is_some())
                .map(|change| change.metric)
                .chain(comparison.too_much.iter().map(|too_much| too_much.metric)),
        );
        if let Some(metrics) = &checked.metrics {
            check_time += metrics.check;
            summary.type_count += metrics.types;
            summary.instantiations += metrics.instantiations;
        }
        summary.type_errors += checked.type_errors.unwrap_or_default();
    }
    summary.check_time = (check_time * 1000.0).round() as u64;
    summary.too_much = too_much
        .into_iter()
        .map(|metric| metric.argument().to_string())
        .collect();
    summary
}

/// The exit code is 1 if there's something wrong with the project
pub async fn run(arguments: CheckArguments) -> Result<(ExitCode, CliCheck), String> {
    let session = open_session().await?;
    let configuration = Configuration::find(&session.working_directory, &limit_names())?;
    let options = AnalyzeTraceOptions {
        expand_types: false,
        ..AnalyzeTraceOptions::default()
    };
    let conversation = arguments
        .comment
        .and_then(|_| match Conversation::from_environment() {
            Ok(Some(conversation)) => Some(conversation),
            Ok(None) => {
                eprintln!("There's no pull request to comment on.");
                None
            }
            Err(e) => {
                eprintln!("{e}");
                None
            }
        });
    // the one that's there is about what the pull request was before, and maybe this can't be checked at all
    if let Some(conversation) = &conversation
        && let Err(e) = conversation.withdraw_thumbs_up().await
    {
        eprintln!("{e}");
    }
    // before anything that takes long, and before `--save` can replace it
    let baseline = arguments.baseline.as_deref().and_then(|path| {
        Results::read(path)
            .inspect_err(|e| eprintln!("{e} Nothing can be compared this time."))
            .ok()
    });

    let checked = match &arguments.trace {
        Some(directory) => {
            let thresholds = arguments.thresholds(&configuration, None)?;
            let result = analyze(directory, &options)?;
            vec![(
                Checked::new(result, &thresholds, &session.paths(), &[]),
                thresholds,
            )]
        }
        None => check_projects(&arguments, &session, &options, &configuration).await?,
    };
    let mut projects: Vec<(Checked, Comparison)> = checked
        .into_iter()
        .map(|(mut checked, thresholds)| {
            let comparison = compare(&mut checked, baseline.as_ref(), &thresholds);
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
    if arguments.markdown.is_some() || arguments.github_app.is_some() || conversation.is_some() {
        let report = Report {
            projects: &projects,
            has_baseline: baseline.is_some(),
            links: &Links::from_environment(),
            directory,
        };
        let text = report.write();
        if let Some(path) = &arguments.markdown {
            write_file(path, &text)?;
        }
        if let Some(path) = &arguments.github_app {
            let for_app = ForApp {
                format: 1,
                projects: &arguments.projects,
                ok: !fails,
                fine: report.is_fine(),
                advisory: arguments.advisory,
                comment: arguments.app_comment.unwrap_or(AppComment::Problems),
                title: report.title(),
                report: &text,
                annotations: annotations::of(&projects, directory),
            };
            let json = serde_json::to_string(&for_app).map_err(|e| e.to_string())?;
            write_file(path, &json)?;
        }
        if let Some(conversation) = conversation {
            // so that several of these can be about the same pull request
            let about = format!("{} {}", directory.display(), arguments.projects.join(" "));
            let is_fine = report.is_fine();
            let text = (!is_fine || arguments.comment == Some(When::Always)).then_some(&*text);
            eprintln!(
                "{}",
                explain(conversation.settle(&about, text, is_fine).await)
            );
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

    let summary = summarize(&projects, baseline.is_some(), !fails);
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
    Ok((ExitCode::from(u8::from(fails)), summary))
}
