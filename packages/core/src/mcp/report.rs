//! Puts a benchmark into words, for an agent. Everything has a location, and says what it means and what to do about it.

use super::{
    bench::{Metrics, OwnVersion, Run},
    files,
    insights::{Declaration, HotCode, Magnet, Origin, describe, place_of},
    patterns::TIME_OF_REMADE,
    setup,
    why::{MATTERS, is_cheap, share_of, types_from},
};
use crate::source_files::{Place, SourceFiles};
use crate::{
    analyze_trace::DepthLimitKind,
    app_data::old_config::without_dots,
    load_bearing::Branch,
    validate::{trace_json::TRACE_JSON_FILENAME, types_json::TYPES_JSON_FILENAME},
};
use regex::Regex;
use serde::{Deserialize, Serialize};
use std::{
    collections::{BTreeMap, HashMap, HashSet},
    fmt::Write,
    path::{Path, PathBuf},
    sync::{Mutex, OnceLock},
};

/// Differences in time that are smaller than this could be anything
const NOISE: f64 = 0.1;
const MAX_FILES: usize = 8;
/// per file
const MAX_CODE: usize = 3;
const MAX_CODE_FILES: usize = 6;
const MAX_ERRORS: usize = 10;

/// What's kept of earlier benchmarks, to compare with
#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Summary {
    pub number: usize,
    pub metrics: Metrics,
    pub errors: Vec<String>,
    pub files: HashMap<String, f64>,
    #[serde(default)]
    pub own_version: Option<OwnVersion>,
}

impl From<&Run> for Summary {
    fn from(run: &Run) -> Self {
        Self {
            number: run.number,
            metrics: run.metrics.clone(),
            errors: run.errors.clone(),
            own_version: run.own_version.clone(),
            files: run
                .insights
                .files
                .iter()
                .map(|file| (file.path.clone(), file.ms))
                .collect(),
        }
    }
}

/// Shows paths relative to where the agent works, when they're in there
pub struct Paths(pub PathBuf);

impl Paths {
    pub fn show(&self, path: &str) -> String {
        let shorter = without_pnpm_id(path);
        let path = shorter.as_deref().unwrap_or(path);
        match Path::new(path).strip_prefix(&self.0) {
            Ok(relative) => relative.to_string_lossy().replace('\\', "/"),
            Err(_) => self.show_outside(path).unwrap_or(path.to_string()),
        }
    }

    /// The other packages of a monorepo are next to this one. Their full paths are mostly the same text, over and over.
    fn show_outside(&self, path: &str) -> Option<String> {
        const MAX_UP: usize = 3;
        let (up, relative) = self
            .0
            .ancestors()
            .enumerate()
            // what's outside of the repository has nothing to do with it
            .take_while(|(up, _)| *up == 0 || !self.is_repository(up - 1))
            .skip(1)
            .take(MAX_UP)
            .find_map(|(up, dir)| Some((up, Path::new(path).strip_prefix(dir).ok()?)))?;
        let relative = relative.to_string_lossy().replace('\\', "/");
        let shorter = format!("{}{relative}", "../".repeat(up));
        (shorter.len() < path.len()).then_some(shorter)
    }

    fn is_repository(&self, up: usize) -> bool {
        let directory = self.0.ancestors().nth(up);
        directory.is_some_and(|directory| directory.join(".git").exists())
    }

    pub fn place(&self, place: &Place) -> String {
        match place.line {
            0 => self.show(&place.path),
            line => format!("{}:{line}", self.show(&place.path)),
        }
    }
}

/// With pnpm the real path of a package has its version, and everything that it was installed with. That can be longer than all
/// the rest of a line. There are links to it that are short, and lead to the same file.
fn without_pnpm_id(path: &str) -> Option<String> {
    static LINKS: Mutex<BTreeMap<String, Option<String>>> = Mutex::new(BTreeMap::new());
    const STORE: &str = "/node_modules/.pnpm/";
    let (root, inside) = path.split_once(STORE)?;
    let id = inside.split_once('/')?.0;
    let name = package_of(path)?;
    let package = format!("{root}{STORE}{id}/node_modules/{name}");
    let rest = path.strip_prefix(&package)?;
    let mut links = LINKS.lock().ok()?;
    let link = links.entry(package.clone()).or_insert_with(|| {
        let real = std::fs::canonicalize(&package).ok()?;
        [
            format!("{root}/node_modules/{name}"),
            format!("{root}{STORE}node_modules/{name}"),
        ]
        .into_iter()
        .find(|link| std::fs::canonicalize(link).is_ok_and(|other| other == real))
    });
    Some(format!("{}{rest}", link.as_ref()?))
}

pub fn count(n: u64) -> String {
    let digits = n.to_string();
    let mut result = String::new();
    for (i, digit) in digits.chars().enumerate() {
        if i > 0 && (digits.len() - i).is_multiple_of(3) {
            result.push(',');
        }
        result.push(digit);
    }
    result
}

pub fn duration(ms: f64) -> String {
    if ms >= 1000.0 {
        format!("{:.2}s", ms / 1000.0)
    } else {
        format!("{ms:.0}ms")
    }
}

/// Of a text
pub fn size(bytes: usize) -> String {
    match bytes {
        ..1_000 => format!("{bytes} bytes"),
        1_000..1_000_000 => format!("{:.1} kB", bytes as f64 / 1e3),
        _ => format!("{:.1} MB", bytes as f64 / 1e6),
    }
}

fn types_made(n: usize) -> String {
    match n {
        1 => "1 type".to_string(),
        n => format!("{} types", count(n as u64)),
    }
}

pub fn percent(part: f64, total: f64) -> String {
    if total <= 0.0 {
        return "0%".to_string();
    }
    format!("{:.0}%", part / total * 100.0)
}

/// The package that a file is from, unless it's the project's own
pub fn package_of(path: &str) -> Option<&str> {
    let (_, inside) = path.rsplit_once("node_modules/")?;
    let parts = if inside.starts_with('@') { 2 } else { 1 };
    let end = inside
        .match_indices('/')
        .nth(parts - 1)
        .map_or(inside.len(), |(i, _)| i);
    Some(&inside[..end])
}

/// `lib.dom.d.ts` and the others that come with the compiler. Every project has the types of those.
pub fn is_standard_library(path: &str) -> bool {
    package_of(path)
        .is_some_and(|package| package == "typescript" || package.starts_with("@typescript/"))
        && path
            .rsplit('/')
            .next()
            .is_some_and(|name| name.starts_with("lib."))
}

pub fn source_line(sources: &mut SourceFiles, place: &Place) -> String {
    sources.line(place).map_or(String::new(), |line| {
        format!("  `{}`", line.replace('`', "'"))
    })
}

/// What it means when it was hit, and what to do about it
pub fn explain_limit(kind: DepthLimitKind) -> (&'static str, &'static str) {
    match kind {
        DepthLimitKind::CheckCrossProductUnion => (
            "a template literal or intersection of unions would have more than 100,000 combinations",
            "Don't multiply the unions with each other. Check the parts separately, or use `string` for one of them.",
        ),
        DepthLimitKind::CheckTypeRelatedTo => (
            "comparing two types got too deep or too complex, so the compiler gave up",
            "One of these types is most likely recursive. Give the recursive part a name with an `interface`, or annotate the value so that a simpler type is compared.",
        ),
        DepthLimitKind::GetTypeAtFlowNode => (
            "a function has too much control flow to follow",
            "Look for a very long function, or a very long list of assignments or calls, and split it up. Annotate the variables in it.",
        ),
        DepthLimitKind::InstantiateType => (
            "a generic type recursed too deep, or was filled in too many times for a single expression",
            "Give the recursion a limit or make it tail-recursive, or give it smaller input. If there's a `@ts-ignore` or `@ts-expect-error` for \"excessively deep and possibly infinite\", then that's hiding this.",
        ),
        DepthLimitKind::RecursiveTypeRelatedTo => (
            "two recursive types were compared up to a depth where the compiler assumes that they're the same. That's normal, and any project with recursive types has it",
            "Only look into it if the comparison is slow, or if something is accepted that shouldn't be. Then use a named `interface` for the recursive part, because those can be compared by name.",
        ),
        DepthLimitKind::RemoveSubtypes => (
            "a union was so large that simplifying it took too many comparisons",
            "Annotate the array or the return type that this union is inferred for, so that it doesn't have to be made out of all the elements.",
        ),
        DepthLimitKind::TraceUnionsOrIntersectionsTooLarge => (
            "two large unions or intersections were compared member by member",
            "Make at least one of the two smaller, or compare with a wider type like `string`.",
        ),
        DepthLimitKind::TypeRelatedToDiscriminatedType => (
            "an object matches too many combinations of a discriminated union",
            "Use fewer discriminating properties, or narrow the value before it's assigned.",
        ),
    }
}

/// The report of a benchmark
pub fn report(
    run: &Run,
    baseline: Option<&Summary>,
    previous: Option<&Summary>,
    paths: &Paths,
) -> String {
    let mut out = String::new();
    let mut sources = SourceFiles::default();
    let metrics = &run.metrics;
    let insights = &run.insights;

    let role = if baseline.is_none() {
        " (the baseline)"
    } else {
        ""
    };
    let _ = writeln!(
        out,
        "# Benchmark {}{role}: {}\n",
        run.number,
        paths.show(&run.project.tsconfig.to_string_lossy())
    );
    if let Some(note) = &run.note {
        let _ = writeln!(out, "Note: {note}\n");
    }
    if !run.changed_files.is_empty() {
        let _ = writeln!(
            out,
            "**These files were changed while the benchmark was going on, so don't rely on it: it can be a mix of before and after.** Call `benchmark` again{}, and don't change anything until it's done.",
            if baseline.is_none() {
                " with `new_baseline: true`"
            } else {
                ""
            }
        );
        let changed: Vec<String> = run
            .changed_files
            .iter()
            .map(|file| paths.show(file))
            .collect();
        write_list(&mut out, changed.iter());
        out.push('\n');
    }
    let _ = writeln!(
        out,
        "Checking took **{:.2}s** ({}), out of {:.2}s in total. {} types, {} instantiations, {} files, {} MB.",
        metrics.check,
        match run.samples {
            1 => "1 run".to_string(),
            samples => format!("fastest of {samples} runs"),
        },
        metrics.total,
        count(metrics.types),
        count(metrics.instantiations),
        count(metrics.files),
        count(metrics.memory_kb / 1024),
    );

    if let Some(own) = &run.own_version {
        let _ = writeln!(
            out,
            "With the project's own TypeScript {}: checking took **{:.2}s**, out of {:.2}s in total. {} types, {} MB.",
            own.version,
            own.metrics.check,
            own.metrics.total,
            count(own.metrics.types),
            count(own.metrics.memory_kb / 1024)
        );
    }

    if let Some(baseline) = baseline {
        write_comparison(&mut out, run, baseline, previous, paths);
    } else {
        if let Some(missing) = setup::what_is_missing(&run.errors, &run.project.root) {
            let _ = writeln!(out, "\n{missing}");
        }
        write_errors(&mut out, &run.errors);
        if metrics.total < 2.0 {
            let _ = writeln!(
                out,
                "\nThat's quick already. If this project is slow in an editor or in CI, then make sure that this is the right tsconfig, and that it's the type checking that's slow."
            );
        }
    }
    if metrics.total >= 2.0 && metrics.check < metrics.total * 0.5 {
        let _ = writeln!(
            out,
            "\nMost of the time isn't spent on checking types: parsing takes {:.2}s and binding {:.2}s. The project loads a lot of code, so look for files that don't have to be included (generated code, a large dependency that's imported for one type, a `types` option that's missing).",
            metrics.parse, metrics.bind
        );
    }

    let causes = find_causes(run, paths, &mut sources);
    write_conclusion(&mut out, run, &causes);

    let total: f64 = insights.files.iter().map(|file| file.ms).sum();
    let _ = writeln!(
        out,
        "\n## Where the time goes\n\nThis is where types are *used*. The reason that it's slow can be somewhere else, see the causes below.\n\nFiles, by share of the checking time:"
    );
    // every project has this, and nobody can change it
    let (standard, others): (Vec<_>, Vec<_>) = insights
        .files
        .iter()
        .partition(|file| is_standard_library(&file.path));
    for file in others
        .iter()
        .take(MAX_FILES)
        .filter(|file| file.ms >= 1.0 && file.ms >= total * 0.005)
    {
        let _ = writeln!(
            out,
            "- {} ({}) {}",
            percent(file.ms, total),
            duration(file.ms),
            paths.show(&file.path)
        );
    }
    let standard: f64 = standard.iter().map(|file| file.ms).sum();
    if standard >= total * 0.05 {
        let _ = writeln!(
            out,
            "- {} ({}) TypeScript's own `lib.*.d.ts` files. That's the same for every project that checks them, so it's not a problem of this one.",
            percent(standard, total),
            duration(standard)
        );
    }
    {
        // one file can have the same problem over and over again, and then the rest would never be seen
        let mut by_file: Vec<(&str, Vec<&HotCode>)> = Vec::new();
        for code in insights
            .code
            .iter()
            .filter(|code| code.ms >= 2.0 && !is_standard_library(&code.place.path))
        {
            match by_file
                .iter_mut()
                .find(|(path, _)| *path == code.place.path)
            {
                Some((_, codes)) => codes.push(code),
                None => by_file.push((&code.place.path, vec![code])),
            }
        }
        if !by_file.is_empty() {
            let _ = writeln!(out, "\nSlowest code:");
        }
        for (path, codes) in by_file.iter().take(MAX_CODE_FILES) {
            for code in codes.iter().take(MAX_CODE) {
                let _ = writeln!(
                    out,
                    "- {} {}{}",
                    duration(code.ms),
                    paths.place(&code.place),
                    source_line(&mut sources, &code.place)
                );
            }
            if codes.len() > MAX_CODE {
                let rest: f64 = codes[MAX_CODE..].iter().map(|code| code.ms).sum();
                let _ = writeln!(
                    out,
                    "- {} … {} more places in {}, together",
                    duration(rest),
                    codes.len() - MAX_CODE,
                    paths.show(path)
                );
            }
        }
        if by_file.len() > MAX_CODE_FILES {
            let _ = writeln!(
                out,
                "- … and {} other files",
                by_file.len() - MAX_CODE_FILES
            );
        }
    }

    write_comparisons(&mut out, run, paths);
    write_origins(&mut out, run);
    write_causes(&mut out, &causes);
    write_worth_knowing(&mut out, run, paths, &mut sources);
    write_next_steps(&mut out, run, baseline.is_some());
    out
}

fn write_errors(out: &mut String, errors: &[String]) {
    if errors.is_empty() {
        let _ = writeln!(out, "No type errors.");
        return;
    }
    let _ = writeln!(
        out,
        "\nThe project has {} type error{} already. That doesn't affect the benchmark, but don't add to them:",
        errors.len(),
        if errors.len() == 1 { "" } else { "s" }
    );
    write_list(out, errors.iter());
}

fn write_list<'a>(out: &mut String, items: impl ExactSizeIterator<Item = &'a String>) {
    let total = items.len();
    for item in items.take(MAX_ERRORS) {
        let _ = writeln!(out, "- {item}");
    }
    if total > MAX_ERRORS {
        let _ = writeln!(out, "- … {} more", total - MAX_ERRORS);
    }
}

fn change(before: f64, after: f64) -> String {
    if before <= 0.0 {
        return "-".to_string();
    }
    let ratio = after / before - 1.0;
    if ratio.abs() < 0.0005 {
        return "same".to_string();
    }
    format!("{:+.1}%", ratio * 100.0)
}

/// The lines move when code changes, so those can't be used to tell which errors are new
fn new_errors<'a>(before: &[String], after: &'a [String]) -> Vec<&'a String> {
    fn key(error: &str) -> String {
        match (error.find('('), error.find("): error ")) {
            (Some(start), Some(end)) if start < end => {
                format!("{}{}", &error[..start], &error[end + 1..])
            }
            _ => error.to_string(),
        }
    }
    let mut known: HashMap<String, usize> = HashMap::new();
    for error in before {
        *known.entry(key(error)).or_default() += 1;
    }
    after
        .iter()
        .filter(|error| match known.get_mut(&key(error)) {
            Some(count) if *count > 0 => {
                *count -= 1;
                false
            }
            _ => true,
        })
        .collect()
}

fn write_comparison(
    out: &mut String,
    run: &Run,
    baseline: &Summary,
    previous: Option<&Summary>,
    paths: &Paths,
) {
    let now = &run.metrics;
    let before = &baseline.metrics;
    let previous = previous.filter(|previous| previous.number != baseline.number);

    let _ = writeln!(
        out,
        "\n## Compared with the baseline (benchmark {})\n",
        baseline.number
    );
    let since = previous.map_or(String::new(), |p| format!(" benchmark {} |", p.number));
    let _ = writeln!(out, "| | baseline |{since} now | since the baseline |");
    let _ = writeln!(
        out,
        "|---|---|{}---|---|",
        if previous.is_some() { "---|" } else { "" }
    );
    type Value = fn(&Metrics) -> f64;
    let seconds = |value: f64| format!("{value:.2}s");
    let whole = |value: f64| count(value as u64);
    type Format<'a> = &'a dyn Fn(f64) -> String;
    let rows: [(&str, Value, Format); 5] = [
        ("check time", |m| m.check, &seconds),
        ("total time", |m| m.total, &seconds),
        ("types", |m| m.types as f64, &whole),
        ("instantiations", |m| m.instantiations as f64, &whole),
        ("memory (KB)", |m| m.memory_kb as f64, &whole),
    ];
    for (name, value, format) in rows {
        let middle = previous.map_or(String::new(), |p| {
            format!(" {} |", format(value(&p.metrics)))
        });
        let _ = writeln!(
            out,
            "| {name} | {} |{middle} {} | {} |",
            format(value(before)),
            format(value(now)),
            change(value(before), value(now))
        );
    }

    // what the team itself is going to notice, until they upgrade
    if let (Some(before), Some(now)) = (&baseline.own_version, &run.own_version) {
        let (before, version, now) = (before.metrics.total, &now.version, now.metrics.total);
        let middle = previous.map_or(String::new(), |p| {
            let own = p.own_version.as_ref();
            let total = own.map_or("-".to_string(), |own| seconds(own.metrics.total));
            format!(" {total} |")
        });
        let _ = writeln!(
            out,
            "| total time with TypeScript {version} | {} |{middle} {} | {} |",
            seconds(before),
            seconds(now),
            change(before, now)
        );
    }

    let work = |m: &Metrics| (m.types as f64, m.instantiations as f64);
    let ((types_before, inst_before), (types_now, inst_now)) = (work(before), work(now));
    let less_work = types_now < types_before * 0.98 || inst_now < inst_before * 0.98;
    let more_work = types_now > types_before * 1.02 || inst_now > inst_before * 1.02;
    let faster = now.check < before.check * (1.0 - NOISE);
    let slower = now.check > before.check * (1.0 + NOISE);
    let verdict = match (faster, slower, less_work, more_work) {
        (true, _, _, _) => "**It's faster.**",
        (_, true, _, _) => {
            "**It's slower.** Undo the last change, unless something else was keeping the computer busy."
        }
        (_, _, true, false) => {
            "The compiler has less to do, but the difference in time is too small to be sure about."
        }
        (_, _, false, true) => {
            "The compiler has more to do than before, so this is a step in the wrong direction."
        }
        _ => {
            "**No real difference.** If you made a change for performance, it didn't help, so undo it and look for another cause."
        }
    };
    let _ = writeln!(
        out,
        "\n{verdict} (The numbers of types and instantiations are exact. Times vary by about 10% from one run to the next.)"
    );

    let new = new_errors(&baseline.errors, &run.errors);
    if !new.is_empty() {
        let _ = writeln!(
            out,
            "\n**{} new type error{} since the baseline. Fix {} first**, because a change that breaks the types isn't an improvement:",
            new.len(),
            if new.len() == 1 { "" } else { "s" },
            if new.len() == 1 { "it" } else { "these" },
        );
        write_list(out, new.into_iter());
    } else if run.errors.is_empty() {
        let _ = writeln!(out, "\nNo type errors.");
    } else {
        let _ = writeln!(
            out,
            "\nNo new type errors ({} from before).",
            run.errors.len()
        );
    }

    let mut files: Vec<(&str, f64, f64)> = run
        .insights
        .files
        .iter()
        .map(|file| {
            let before = baseline.files.get(&file.path).copied().unwrap_or(0.0);
            (file.path.as_str(), before, file.ms)
        })
        .collect();
    let current: HashSet<&str> = files.iter().map(|(path, ..)| *path).collect();
    files.extend(
        baseline
            .files
            .iter()
            .filter(|(path, _)| !current.contains(path.as_str()))
            .map(|(path, ms)| (path.as_str(), *ms, 0.0)),
    );
    files.retain(|(_, before, after)| (after - before).abs() >= 20.0_f64.max(before * NOISE));
    files.sort_by(|a, b| {
        (b.2 - b.1)
            .abs()
            .total_cmp(&(a.2 - a.1).abs())
            .then(a.0.cmp(b.0))
    });
    if !files.is_empty() {
        let _ = writeln!(out, "\nFiles that changed the most:");
        for (path, before, after) in files.iter().take(5) {
            let name = Path::new(path).file_name();
            let _ = writeln!(
                out,
                "- {}: {} → {}",
                match name {
                    Some(name) if is_standard_library(path) =>
                        format!("TypeScript's own `{}`", name.to_string_lossy()),
                    _ => paths.show(path),
                },
                duration(*before),
                duration(*after)
            );
        }
    }
}

pub fn describe_with_place(run: &Run, id: usize, paths: &Paths) -> String {
    let place = run
        .types
        .get(id)
        .and_then(place_of)
        .map_or(String::new(), |place| format!(" ({})", paths.place(&place)));
    format!(
        "`{}`{place} [id {id}]",
        describe(&run.types, &run.insights.names, id)
    )
}

fn write_comparisons(out: &mut String, run: &Run, paths: &Paths) {
    let slow: Vec<_> = run
        .insights
        .comparisons
        .iter()
        .filter(|comparison| {
            let is_standard = |id: usize| {
                run.types
                    .get(id)
                    .and_then(place_of)
                    .is_none_or(|place| is_standard_library(&place.path))
            };
            comparison.ms >= 20.0
                && !(is_standard(comparison.source) && is_standard(comparison.target))
        })
        .take(5)
        .collect();
    if slow.is_empty() {
        return;
    }
    let _ = writeln!(
        out,
        "\nSlowest comparisons of types (is A assignable to B?):"
    );
    for comparison in slow {
        let _ = writeln!(
            out,
            "- {}{}\n  - A: {}\n  - B: {}",
            duration(comparison.ms),
            match comparison.count {
                1 => String::new(),
                count => format!(" ({count} times)"),
            },
            describe_with_place(run, comparison.source, paths),
            describe_with_place(run, comparison.target, paths)
        );
    }
}

pub fn describe_origin(origin: &Origin) -> String {
    match origin {
        Origin::Package(name) => format!("`{name}`"),
        Origin::Project => "the files of the project".to_string(),
        Origin::TypeScript => "TypeScript's own `lib.*.d.ts` files".to_string(),
        Origin::Nowhere => {
            "not declared anywhere: unions, and parts of the others with something filled in"
                .to_string()
        }
    }
}

/// Which package they're from says more than which declaration: one that's used a lot has hundreds of those.
fn write_origins(out: &mut String, run: &Run) {
    let insights = &run.insights;
    let total = insights.type_count as f64;
    let _ = writeln!(
        out,
        "\n## Where the types come from\n\nMaking types is most of the work, so this says more than the times of the files."
    );
    for (origin, types) in insights.origins.iter().take(8) {
        if (*types as f64) < total * 0.01 {
            break;
        }
        let name = describe_origin(origin);
        let _ = writeln!(
            out,
            "- {} ({}) {name}",
            percent(*types as f64, total),
            count(*types as u64)
        );
    }
}

/// For a few libraries it's known what to ask for instead
pub fn lighter_version(magnet: &Magnet) -> Option<&'static str> {
    let package = package_of(&magnet.place.path)?;
    match (package, magnet.name.as_str()) {
        ("zod", "ZodType" | "_ZodType" | "ZodObject" | "ZodTypeAny")
            if magnet.place.path.contains("/v4/") =>
        {
            Some(
                "Zod has a small base type that's made for this: accept `z.core.$ZodType` where it says `ZodType` now, and get the result with `z.output<T>` (or `z.input<T>`) and not with `T extends ZodType<infer Output>`. A `$ZodType` has no methods, so parse with `z.parse(schema, value)`. Everybody who passes a schema can keep doing what they do. In a project with 1.7 million types, two lines of this removed 44% of them.",
            )
        }
        _ => None,
    }
}

struct Cause {
    /// how much of the work it's responsible for, as far as anyone can tell. From 0 to 1
    weight: f64,
    /// one sentence, without the evidence
    summary: String,
    text: String,
}

fn write_conclusion(out: &mut String, run: &Run, causes: &[Cause]) {
    if run.metrics.total < 2.0 {
        return;
    }
    let _ = writeln!(out, "\n## In short\n");
    let mut matter = causes
        .iter()
        .filter(|cause| cause.weight >= MATTERS)
        .peekable();
    if matter.peek().is_none() {
        let _ = writeln!(
            out,
            "No single cause stands out. The work is spread over the project, so a small change won't make a big difference. What's below is the best there is."
        );
        return;
    }
    for cause in matter.take(3) {
        let _ = writeln!(out, "- {}", cause.summary);
    }
}

fn find_causes(run: &Run, paths: &Paths, sources: &mut SourceFiles) -> Vec<Cause> {
    let insights = &run.insights;
    let type_count = insights.type_count.max(1) as f64;
    let total_ms: f64 = insights.files.iter().map(|file| file.ms).sum();
    let mut causes: Vec<Cause> = Vec::new();

    for magnet in &insights.magnets {
        let package = package_of(&magnet.place.path);
        let Some(share) = share_of(magnet, &insights.origins, insights.type_count, total_ms) else {
            continue;
        };
        let from_there = package.map_or(0, |package| types_from(package, &insights.origins));
        let mut text = format!(
            "**At least {} different types are compared with `{}`** ({}), and that took {}. The compiler works out every property and method of both sides, again for each of them{}. Most often that's because of one constraint, parameter or union that asks for all of `{}` and only needs a part of it. To fix it: ask for something smaller, like an `interface` with only what's used, or a base type.",
            count(magnet.sources as u64),
            magnet.name,
            paths.place(&magnet.place),
            duration(magnet.ms),
            package.map_or(String::new(), |package| format!(
                ". {} of all types are from `{package}`",
                percent(from_there as f64, type_count)
            )),
            magnet.name,
        );
        if let Some(advice) = lighter_version(magnet) {
            let _ = write!(text, " {advice}");
        }
        if magnet.mentions.is_empty() {
            let _ = write!(
                text,
                "\n   - No line of the project mentions it, so it's asked for by a dependency. Look at what's passed to that."
            );
        } else {
            text += "\n   These lines ask for it, and the first ones are the most likely:";
            for mention in &magnet.mentions {
                let _ = write!(
                    text,
                    "\n   - {}{}",
                    paths.place(mention),
                    source_line(sources, mention)
                );
            }
        }
        let summary = match (package, magnet.mentions.first()) {
            (Some(package), Some(mention)) => format!(
                "**{} of all types are from `{package}`, and a lot of different types are compared with its `{}`.** Start at {}, which asks for it.",
                percent(from_there as f64, type_count),
                magnet.name,
                paths.place(mention)
            ),
            (Some(package), None) => format!(
                "**{} of all types are from `{package}`, and a lot of different types are compared with its `{}`.**",
                percent(from_there as f64, type_count),
                magnet.name
            ),
            (None, _) => format!(
                "**Comparing with `{}` takes {} of the time.** It's declared at {}.",
                magnet.name,
                percent(magnet.ms, total_ms),
                paths.place(&magnet.place)
            ),
        };
        causes.push(Cause {
            weight: share,
            summary,
            text,
        });
    }

    for remade in &insights.remade {
        let whose = match &remade.package {
            Some(package) => format!("`{package}`"),
            None => paths.show(&remade.path),
        };
        let share = percent(remade.types as f64, type_count);
        let mut cause = format!(
            "**{share} of all types are unions that existed already.** {} different unions with types of {whose} are made again and again, {} times each. That's what happens when an object is spread whose type has a lot of optional properties: `{{ ...a, ...b }}` makes a new union for every property that `b` could have, and not only for those that are in it. To fix it: let `b` keep the small type of what's really in it. That's `const b = {{ … }} satisfies Css` instead of `const b: Css = {{ … }}`, and the same in what a function returns instead of writing down its return type. These unions are small, so that saves a lot of types and memory, and less time than you'd expect from their number.",
            count(remade.different as u64),
            count((remade.types / remade.different.max(1)) as u64),
        );
        if !remade.spreads.is_empty() {
            cause += "\n   These have a type that's written down, and are spread the most. It's found by name, so see if it's the right one:";
            for spread in &remade.spreads {
                let _ = write!(
                    cause,
                    "\n   - {} `{}: {}` at {}",
                    match spread.times {
                        1 => "once".to_string(),
                        times => format!("{} times", count(times as u64)),
                    },
                    spread.name,
                    spread.type_name,
                    paths.place(&spread.place)
                );
            }
        }
        causes.push(Cause {
            weight: remade.share * TIME_OF_REMADE,
            summary: match remade.spreads.first() {
                Some(spread) => format!(
                    "**{share} of all types are unions of {whose} that existed already, because objects with a large type are spread.** Start with `{}` at {}.",
                    spread.name,
                    paths.place(&spread.place)
                ),
                None => format!(
                    "**{share} of all types are unions of {whose} that existed already, because objects with a large type are spread.**"
                ),
            },
            text: cause,
        });
    }

    for data in &insights.data {
        let share = percent(data.ms, total_ms);
        let place = paths.place(&data.place);
        causes.push(Cause {
            weight: data.share,
            summary: format!(
                "**Checking the data at {place} takes {share} of the time.** It's a literal of {} lines.",
                count(data.lines as u64)
            ),
            text: format!(
                "**Data that's checked like code.** {place} is a literal of {} lines, and takes {} ({share}). The compiler makes a type for everything in it, and most likely nobody needs those. To fix it: keep the data in a `.js` or `.json` file, and put a declaration next to it that only says what kind of data it is. For `users.js` that's `users.d.ts`, and for `users.json` it's `users.d.json.ts` with the compiler option `allowArbitraryExtensions`. An annotation alone doesn't help much, because then every line is compared with it.",
                count(data.lines as u64),
                duration(data.ms)
            ),
        });
    }

    if let Some(slowest) = insights.slow_calls.first() {
        let mut cause = "**Calls of the same function that are slow together.** Each of them is too short to be noticed in the slowest code. The trace only has a part of those, so this is an estimate. To fix it: make the signature cheaper, because every call pays for it.".to_string();
        for calls in &insights.slow_calls {
            let _ = write!(
                cause,
                "\n   - {} ({}) for `{}(…)` in at least {} places, like {}",
                duration(calls.ms),
                percent(calls.ms, total_ms),
                calls.name,
                count(calls.places as u64),
                paths.place(&calls.example)
            );
            if let Some(place) = &calls.declared {
                let _ = write!(
                    cause,
                    ". Declared at {}{}",
                    paths.place(place),
                    source_line(sources, place)
                );
            } else {
                cause += ". It isn't declared in the project, so there's rarely something to do about it";
            }
            if let Some(advice) = calls.advice {
                let _ = write!(cause, ". {advice}");
            }
        }
        // for a function of a dependency there's rarely something to do about it
        let in_project = insights
            .slow_calls
            .iter()
            .filter(|calls| calls.declared.is_some())
            .map(|calls| calls.share)
            .fold(0.0, f64::max);
        causes.push(Cause {
            weight: in_project.max((slowest.share * 0.25).min(MATTERS * 0.9)),
            summary: match insights
                .slow_calls
                .iter()
                .find(|calls| calls.declared.is_some())
            {
                Some(calls) => format!(
                    "**Calls of `{}` take {} of the time**, in at least {} places. It's declared at {}.",
                    calls.name,
                    percent(calls.ms, total_ms),
                    count(calls.places as u64),
                    calls
                        .declared
                        .as_ref()
                        .map_or(String::new(), |place| paths.place(place))
                ),
                None => String::new(),
            },
            text: cause,
        });
    }

    for limit in &insights.depth_limits {
        // every project with recursive types has these
        if limit.kind.is_normal() {
            continue;
        }
        // that's not something that anyone can fix, and it happens in healthy projects too
        let is_standard = !limit.type_ids.is_empty()
            && limit.type_ids.iter().all(|id| {
                run.types
                    .get(*id)
                    .and_then(place_of)
                    .is_some_and(|place| is_standard_library(&place.path))
            });
        if is_standard {
            continue;
        }
        let (what, fix) = explain_limit(limit.kind);
        let mut cause = format!(
            "**A limit of the compiler was hit {}**: {what}. {fix}",
            match limit.count {
                1 => "once".to_string(),
                count => format!("{} times", self::count(count as u64)),
            }
        );
        for id in &limit.type_ids {
            let _ = write!(cause, "\n   - {}", describe_with_place(run, *id, paths));
        }
        // with these it only takes another way, so they rarely matter
        let is_minor = matches!(
            limit.kind,
            DepthLimitKind::TypeRelatedToDiscriminatedType | DepthLimitKind::RemoveSubtypes
        );
        causes.push(Cause {
            weight: if is_minor { MATTERS / 2.0 } else { MATTERS },
            summary: format!(
                "**The compiler gave up {}**: {what}.",
                match limit.count {
                    1 => "on a type once".to_string(),
                    count => format!("on a type {} times", self::count(count as u64)),
                }
            ),
            text: cause,
        });
    }

    let minimum = 300.max(insights.type_count / 50);
    let prolific: Vec<&Declaration> = insights
        .declarations
        .iter()
        .filter(|declaration| {
            declaration.types >= minimum && !is_standard_library(&declaration.place.path)
        })
        .take(6)
        .collect();
    if !prolific.is_empty() {
        let first = prolific[0];
        let weight = first.types as f64 / type_count;
        let summary = format!(
            "**`{}` makes {} of all types.** It's declared at {}.",
            first.name,
            percent(first.types as f64, type_count),
            paths.place(&first.place)
        );
        let mut cause = "**These declarations make the most types.** Every different set of type arguments makes new ones, and recursive or mapped types make them for every level and every property. To fix it: use them with smaller or fewer different types, stop the recursion earlier, or write the result down as an `interface`, so that it's made once.".to_string();
        for declaration in prolific {
            let _ = write!(
                cause,
                "\n   - {} types ({}): `{}` {}{}",
                count(declaration.types as u64),
                percent(declaration.types as f64, insights.type_count as f64),
                declaration.name,
                paths.place(&declaration.place),
                source_line(sources, &declaration.place)
            );
            if let Some(package) = package_of(&declaration.place.path) {
                let _ = write!(
                    cause,
                    " (from the dependency `{package}`, so change how it's used, or look for a newer version)"
                );
            }
        }
        causes.push(Cause {
            weight,
            summary,
            text: cause,
        });
    }

    let unions: Vec<_> = insights
        .unions
        .iter()
        .filter(|union| {
            !is_cheap(union.ms, total_ms)
                && !union
                    .place
                    .as_ref()
                    .is_some_and(|place| is_standard_library(&place.path))
        })
        .collect();
    // the standard library has one of about 900 members, that comes back in variations without a name
    if let Some(largest) = unions.iter().find(|union| union.members >= 1_000) {
        let weight = largest.ms / total_ms.max(1.0);
        let summary = format!(
            "**Comparing with a union of {} members takes {} of the time.**",
            count(largest.members as u64),
            percent(largest.ms, total_ms)
        );
        let mut cause = "**Large unions.** Comparing with a union can take a comparison with every member, and combining unions multiplies them. Most often they come from template literal types or from `keyof` something big. To fix it: don't spell out every combination (check the parts separately, or accept `string` and check the format in one place), and keep large unions out of props and parameters that are used a lot.".to_string();
        for union in unions.iter().take(4) {
            let place = union.place.as_ref();
            let _ = write!(
                cause,
                "\n   - {} members, {} to compare: `{}` {}[id {}]{}",
                count(union.members as u64),
                duration(union.ms),
                describe(&run.types, &run.insights.names, union.id),
                place.map_or(String::new(), |place| format!("{} ", paths.place(place))),
                union.id,
                place.map_or(String::new(), |place| source_line(sources, place))
            );
        }
        causes.push(Cause {
            weight,
            summary,
            text: cause,
        });
    }

    let intersections: Vec<_> = insights
        .intersections
        .iter()
        .filter(|intersection| intersection.place.is_some() && !is_cheap(intersection.ms, total_ms))
        .take(4)
        .collect();
    if let Some(slowest) = intersections.first() {
        let weight = slowest.ms / total_ms.max(1.0);
        let summary = format!(
            "**Comparing with an intersection of {} types takes {} of the time.**",
            slowest.members,
            percent(slowest.ms, total_ms)
        );
        let mut cause = "**Intersections of many types.** Those are checked member by member, every time again. An `interface` that `extends` the same types is checked once and compared by name, so prefer that where possible.".to_string();
        for intersection in intersections {
            let _ = write!(
                cause,
                "\n   - {} members: {}",
                intersection.members,
                describe_with_place(run, intersection.id, paths)
            );
        }
        causes.push(Cause {
            weight,
            summary,
            text: cause,
        });
    }

    let mut by_package: BTreeMap<&str, f64> = BTreeMap::new();
    let mut total = 0.0;
    for file in &insights.files {
        total += file.ms;
        if let Some(package) = package_of(&file.path)
            && !is_standard_library(&file.path)
        {
            *by_package.entry(package).or_default() += file.ms;
        }
    }
    let mut by_package: Vec<_> = by_package
        .into_iter()
        .filter(|(_, ms)| *ms >= total * 0.05)
        .collect();
    by_package.sort_by(|a, b| b.1.total_cmp(&a.1));
    if let Some((package, ms)) = by_package.first() {
        let weight = ms / total;
        let summary = format!(
            "**Checking the declarations of `{package}` takes {} of the time.**",
            percent(*ms, total)
        );
        let mut cause = "**Checking the declarations of dependencies takes a noticeable part of the time.** That's about the declarations themselves, and not about how they're used. See if there's a newer version, or if what imports them can do without, or can import something more specific.".to_string();
        for (package, ms) in by_package.iter().take(5) {
            let _ = write!(
                cause,
                "\n   - {} ({}) `{package}`",
                percent(*ms, total),
                duration(*ms)
            );
            if let Some(way) = way_to_package(run, package, paths) {
                let _ = write!(cause, ", because of {way}");
            }
        }
        cause += "\n   - The compiler option `skipLibCheck` leaves out exactly this part. What it costs: mistakes inside of `.d.ts` files aren't reported anymore, also in those of the project, and it doesn't help with types that are slow where they're used. So that's for the user to decide.";
        causes.push(Cause {
            weight,
            summary,
            text: cause,
        });
    }

    if !insights.duplicate_packages.is_empty() {
        let mut cause = "**There's more than one copy of some packages.** Their types are loaded and compared as if they have nothing to do with each other. Deduplicate them if they're large.".to_string();
        for package in insights.duplicate_packages.iter().take(8) {
            let versions: Vec<&str> = package
                .instances
                .iter()
                .map(|i| i.version.as_str())
                .collect();
            let _ = write!(cause, "\n   - `{}`: {}", package.name, versions.join(", "));
        }
        // it's always there in a monorepo, and it rarely costs much
        causes.push(Cause {
            weight: 0.0,
            summary: String::new(),
            text: cause,
        });
    }
    causes.sort_by(|a, b| b.weight.total_cmp(&a.weight));
    causes
}

fn write_causes(out: &mut String, causes: &[Cause]) {
    let _ = writeln!(out, "\n## Likely causes, the largest first\n");
    if causes.is_empty() {
        let _ = writeln!(
            out,
            "Nothing stands out: no declaration makes an unusual number of types, and there are no very large unions. Work from the slowest code above, and see `findings` for the largest and most used types. If that's evenly spread out too, then the project may just be this big, and that's worth telling the user."
        );
    }
    for (i, cause) in causes.iter().enumerate() {
        let _ = writeln!(out, "{}. {}", i + 1, cause.text);
    }
}

/// What doesn't have to be slow, but is unusual enough to tell someone about
fn write_worth_knowing(out: &mut String, run: &Run, paths: &Paths, sources: &mut SourceFiles) {
    let literals = &run.insights.huge_literals;
    if literals.is_empty() {
        return;
    }
    let _ = writeln!(
        out,
        "\n## Worth knowing\n\nThis may not be what's slow, but the user probably wants to hear about it.\n\n**String literal types with a very long text.** The compiler keeps all of it as a type. That's rarely slow: mostly it's the time to read it. But when something with that type is exported, then the text is also in its `.d.ts` file, or that can't be made at all (TS7056). To fix it: annotate it as `string` if nobody needs the exact text as a type, or load it from a file that isn't code."
    );
    for literal in literals.iter().take(5) {
        let _ = match &literal.place {
            Some(place) => writeln!(
                out,
                "- {} at {}{} [id {}]",
                size(literal.bytes),
                paths.place(place),
                source_line(sources, place),
                literal.id
            ),
            None => writeln!(
                out,
                "- {} [id {}], made out of other types: `{}`",
                size(literal.bytes),
                literal.id,
                describe(&run.types, &run.insights.names, literal.id)
            ),
        };
    }
    if literals.len() > 5 {
        let _ = writeln!(out, "- … {} more", literals.len() - 5);
    }
}

/// From the last file of the project to the package, like `src/a.ts:1 → sass → immutable`
fn way_to_package(run: &Run, package: &str, paths: &Paths) -> Option<String> {
    let graph = run.file_graph()?;
    let slowest = run
        .insights
        .files
        .iter()
        .filter(|file| package_of(&file.path) == Some(package))
        .max_by(|a, b| a.ms.total_cmp(&b.ms))?;
    let way = graph.way_to(graph.find(&slowest.path)?, &mut SourceFiles::default());
    let start = way
        .iter()
        .rposition(|step| package_of(&step.path).is_none())?;
    let line = way.get(start + 1)?.line;
    let mut steps = vec![match line {
        Some(line) => format!("{}:{line}", paths.show(&way[start].path)),
        None => paths.show(&way[start].path),
    }];
    for step in &way[start + 1..] {
        let name = format!("`{}`", package_of(&step.path)?);
        if steps.last() != Some(&name) {
            steps.push(name);
        }
    }
    Some(steps.join(" → "))
}

fn write_next_steps(out: &mut String, run: &Run, has_baseline: bool) {
    let _ = writeln!(
        out,
        "\n## What to do now\n\nRead the declarations and the slowest code above. `inspect` shows more about anything in this report: a file, a line (`file.ts:12`), a type, or an id. Then make **one** change{}, and call `benchmark` again to see if it helped. Keep the behavior and the type safety the same: `any`, `@ts-ignore`, `skipLibCheck` and leaving files out hide a problem, they don't fix it.",
        if has_baseline { " at a time" } else { "" }
    );
    let _ = writeln!(
        out,
        "\nThere's more than what's in this report:\n- `findings` has the first ones of every category: the largest unions, the most used and most instantiated types, the longest types, and so on\n- `treemap` has the time of every directory and file\n- `files` says why a file or a package is there, and what would be gone without it\n- `checkers` shows how much it helps to have several checkers at once, like `tsc` has by default. This was with 1\n- `query` answers anything else about the trace and the types, in SQL\n- `guide` with the topic `fixes` has what was measured to help, and what doesn't\n\nThis is what the compiler wrote. These files can be huge, so use `query` instead of reading them. The next benchmark replaces them.\n- {} has every type, by id (the paths in it are in lowercase)\n- {} has what the compiler did and how long that took",
        run.outputs_dir.join(TYPES_JSON_FILENAME).display(),
        run.outputs_dir.join(TRACE_JSON_FILENAME).display()
    );
}

/// What someone wants to know more about
#[derive(Debug, PartialEq)]
enum Target<'a> {
    Id(usize),
    /// The line is there if it was mentioned
    Path(&'a str, Option<usize>),
    Name(&'a str),
}

impl<'a> Target<'a> {
    /// Anything that a report or the compiler prints: `src/a.ts`, `src/a.ts:12`, `src/a.ts(12,5)`, `Box`, `[id 12]`, …
    fn parse(target: &'a str) -> Self {
        static LINE: OnceLock<Regex> = OnceLock::new();
        let line = LINE
            .get_or_init(|| Regex::new(r"^(.+?)(?::(\d+)(?::\d+)?|\((\d+)(?:,\d+)?\))$").unwrap());
        static IS_PATH: OnceLock<Regex> = OnceLock::new();
        let is_path = IS_PATH.get_or_init(|| {
            Regex::new(r"^[^<>{}|&\x22]*\.(?:[cm]?[jt]sx?|json|vue|svelte)$").unwrap()
        });

        let target = target.trim().trim_matches('`').trim();
        let id = target.trim_start_matches('[').trim_end_matches(']');
        let id = id.strip_prefix("id").unwrap_or(id);
        if let Ok(id) = id.trim_start_matches(':').trim().parse() {
            return Self::Id(id);
        }
        let (path, line) = match line.captures(target) {
            Some(captures) => (
                captures.get(1).map_or(target, |path| path.as_str()),
                captures
                    .get(2)
                    .or(captures.get(3))
                    .and_then(|line| line.as_str().parse().ok()),
            ),
            None => (target, None),
        };
        if is_path.is_match(path) {
            return Self::Path(path, line);
        }
        // `Box<string>` is about `Box`
        Self::Name(target.split('<').next().unwrap_or(target).trim())
    }
}

/// More about anything that's in a report
pub fn inspect(run: &Run, target: &str, paths: &Paths) -> Result<String, String> {
    match Target::parse(target) {
        Target::Id(id) => inspect_id(run, id, paths),
        Target::Name(name) => inspect_name(run, name, paths),
        Target::Path(path, line) => {
            // the compiler may have looked at it from another directory
            let candidates = [paths.0.join(path), run.project.root.join(path)];
            let file = candidates
                .iter()
                .find(|path| path.is_file())
                .ok_or_else(|| format!("{} doesn't exist.", candidates[0].display()))?;
            let file = without_dots(file);
            match line {
                Some(line) => inspect_line(run, &file, line, paths),
                None => inspect_file(run, &file, paths),
            }
        }
    }
}

fn warn_if_changed(out: &mut String, run: &Run, file: &Path) {
    if std::fs::metadata(file)
        .and_then(|metadata| metadata.modified())
        .is_ok_and(|modified| modified > run.finished)
    {
        let _ = writeln!(
            out,
            "This file has changed since the benchmark, so the lines can be off. Run `benchmark` again to update them.\n"
        );
    }
}

fn write_slowest_comparison(out: &mut String, run: &Run, code: &HotCode, paths: &Paths) {
    if let Some((source, target, ms)) = code.comparison
        && ms >= code.ms * 0.3
    {
        let _ = writeln!(
            out,
            "  - {} of that to see if {} is assignable to {}",
            duration(ms),
            describe_with_place(run, source, paths),
            describe_with_place(run, target, paths)
        );
    }
}

/// The code on a line, and the types that are declared there
fn inspect_line(run: &Run, file: &Path, line: usize, paths: &Paths) -> Result<String, String> {
    let is_file = |path: &str| Path::new(path) == file;
    let shown = format!("{}:{line}", paths.show(&file.to_string_lossy()));
    let mut sources = SourceFiles::default();
    let mut out = format!("# {shown} in benchmark {}\n\n", run.number);
    warn_if_changed(&mut out, run, file);

    let code: Vec<&HotCode> = run
        .insights
        .code
        .iter()
        .filter(|code| {
            is_file(&code.place.path) && (code.place.line..=code.end_line).contains(&line)
        })
        .collect();
    if code.is_empty() {
        let _ = writeln!(
            out,
            "There's no code on this line that took more than about 10ms to check."
        );
    } else {
        let _ = writeln!(out, "Slow code that this line is a part of:");
        for code in code {
            let _ = writeln!(
                out,
                "- {} {}{}",
                duration(code.ms),
                match code.end_line {
                    end if end > code.place.line => format!("lines {}-{end}", code.place.line),
                    _ => format!("line {}", code.place.line),
                },
                source_line(&mut sources, &code.place)
            );
            write_slowest_comparison(&mut out, run, code, paths);
        }
    }

    // the smallest declaration around it
    let mut declared: Option<((usize, usize), Vec<usize>)> = None;
    for t in &run.types {
        let Some(location) = t
            .first_declaration
            .as_ref()
            .or(t.reference_location.as_ref())
        else {
            continue;
        };
        let (start, end) = (location.start.line, location.end.line);
        if !(start..=end).contains(&line) || !is_file(&location.path) {
            continue;
        }
        match &mut declared {
            Some((range, ids)) if *range == (start, end) => ids.push(t.id),
            Some((range, _)) if range.1 - range.0 <= end - start => {}
            _ => declared = Some(((start, end), vec![t.id])),
        }
    }
    for literal in &run.insights.huge_literals {
        if let Some(place) = &literal.place
            && place.line == line
            && is_file(&place.path)
        {
            let _ = writeln!(
                out,
                "\nThere's a string literal type of {} here [id {}].",
                size(literal.bytes),
                literal.id
            );
        }
    }
    match declared {
        Some((_, ids)) => {
            out.push('\n');
            write_types(&mut out, run, &ids, None, paths);
        }
        None => {
            let _ = writeln!(
                out,
                "\nNo types with a location of their own are declared here. Use `inspect` on the whole file to see what's slow in it."
            );
        }
    }
    Ok(out)
}

/// Everything about one file
fn inspect_file(run: &Run, file: &Path, paths: &Paths) -> Result<String, String> {
    let is_file = |path: &str| Path::new(path) == file;
    let insights = &run.insights;
    let shown = paths.show(&file.to_string_lossy());
    let position = insights.files.iter().position(|f| is_file(&f.path));
    let declarations: Vec<_> = insights
        .declarations
        .iter()
        .filter(|declaration| is_file(&declaration.place.path))
        .collect();
    if position.is_none() && declarations.is_empty() {
        return Err(format!(
            "{shown} wasn't part of benchmark {} ({}). Either that project doesn't include it, or it's a declaration file that isn't checked.",
            run.number,
            paths.show(&run.project.tsconfig.to_string_lossy())
        ));
    }

    let mut out = format!("# {shown} in benchmark {}\n\n", run.number);
    warn_if_changed(&mut out, run, file);
    let mut sources = SourceFiles::default();
    if let Some(position) = position {
        let total: f64 = insights.files.iter().map(|file| file.ms).sum();
        let ms = insights.files[position].ms;
        let _ = writeln!(
            out,
            "Checking it takes {}, {} of the project. It's number {} of {} files.",
            duration(ms),
            percent(ms, total),
            position + 1,
            insights.files.len()
        );
    }
    files::write_reason(&mut out, run, &file.to_string_lossy(), paths);

    let code: Vec<_> = insights
        .code
        .iter()
        .filter(|code| is_file(&code.place.path))
        .collect();
    if code.is_empty() {
        let _ = writeln!(
            out,
            "\nThere's no single piece of code in it that took more than about 10ms."
        );
    } else {
        let _ = writeln!(out, "\n## Slowest code");
        for code in code.iter().take(25) {
            let _ = writeln!(
                out,
                "- {} line {}{}",
                duration(code.ms),
                code.place.line,
                source_line(&mut sources, &code.place)
            );
            write_slowest_comparison(&mut out, run, code, paths);
        }
        if code.len() > 25 {
            let _ = writeln!(out, "- … {} more", code.len() - 25);
        }
    }
    if !declarations.is_empty() {
        let _ = writeln!(out, "\n## Types that are made by the declarations in it");
        for declaration in declarations.iter().take(20) {
            let _ = writeln!(
                out,
                "- {} `{}` line {}{}",
                count(declaration.types as u64),
                declaration.name,
                declaration.place.line,
                source_line(&mut sources, &declaration.place)
            );
        }
        if declarations.len() > 20 {
            let _ = writeln!(out, "- … {} more declarations", declarations.len() - 20);
        }
    }
    Ok(out)
}

fn inspect_id(run: &Run, id: usize, paths: &Paths) -> Result<String, String> {
    if id == 0 || id >= run.types.len() {
        return Err(format!(
            "There's no type {id}. Benchmark {} has {} types, and ids are different in every benchmark.",
            run.number,
            run.types.len().saturating_sub(1)
        ));
    }
    let mut out = String::new();
    write_types(&mut out, run, &[id], None, paths);
    Ok(out)
}

fn inspect_name(run: &Run, name: &str, paths: &Paths) -> Result<String, String> {
    let names = || {
        run.types
            .iter()
            .filter_map(|t| t.symbol_name.as_deref().map(|name| (t.id, name)))
    };
    let ids: Vec<usize> = names()
        .filter(|(_, known)| *known == name)
        .map(|(id, _)| id)
        .collect();
    if !ids.is_empty() {
        let mut out = String::new();
        write_types(&mut out, run, &ids, Some(name), paths);
        return Ok(out);
    }

    let lowercase = name.to_lowercase();
    let mut similar: Vec<&str> = names()
        .map(|(_, known)| known)
        .filter(|known| known.to_lowercase().contains(&lowercase))
        .collect();
    similar.sort_unstable();
    similar.dedup();
    similar.truncate(20);
    Err(match similar.as_slice() {
        [] => format!(
            "There's no type with the name `{name}` in benchmark {}. Names are case sensitive, and an alias that only refers to another type may not have a type of its own. You can also use the line where it's declared, like `src/file.ts:12`.",
            run.number
        ),
        _ => format!(
            "There's no type `{name}`. Did you mean: {}?",
            similar.join(", ")
        ),
    })
}

/// What types are made of and who uses them. They're versions of the same type.
fn write_types(out: &mut String, run: &Run, ids: &[usize], name: Option<&str>, paths: &Paths) {
    let types = &run.types;
    let Some(first) = ids.first() else { return };
    let mut sources = SourceFiles::default();
    let set: HashSet<usize> = ids.iter().copied().collect();

    if ids.len() == 1 {
        let _ = writeln!(out, "# {}\n", describe_with_place(run, *first, paths));
    } else {
        let types_count = count(ids.len() as u64);
        // a line can be in the middle of something, and then its types are only called `T` or `K`
        let owner = place_of(&types[*first])
            .and_then(|place| run.insights.names.at(&place.path, place.line));
        let _ = match (name, owner) {
            (Some(name), _) => writeln!(out, "# `{name}`: {types_count} types\n"),
            (None, Some(owner)) => {
                writeln!(out, "# `{owner}`, or a part of it: {types_count} types\n")
            }
            (None, None) => writeln!(
                out,
                "# `{}`: {types_count} types\n",
                describe(types, &run.insights.names, *first)
            ),
        };
    }

    let mut places: Vec<(Place, usize)> = Vec::new();
    for place in ids.iter().filter_map(|id| place_of(&types[*id])) {
        match places.iter_mut().find(|(known, _)| *known == place) {
            Some((_, count)) => *count += 1,
            None => places.push((place, 1)),
        }
    }
    for (place, of) in places.iter().take(5) {
        let made = run
            .insights
            .declarations
            .iter()
            .find(|declaration| declaration.place == *place)
            .map_or(*of, |declaration| declaration.types);
        let _ = writeln!(
            out,
            "Declared at {}{}\nAlong with everything in it, this declaration made {}.",
            paths.place(place),
            source_line(&mut sources, place),
            types_made(made)
        );
    }

    let largest = ids
        .iter()
        .filter_map(|id| types[*id].display.as_ref())
        .map(String::len)
        .max()
        .unwrap_or(0);
    if largest >= 1_000 {
        let _ = writeln!(
            out,
            "Written out, {} {}.",
            if ids.len() > 1 {
                "the longest one is"
            } else {
                "it's"
            },
            size(largest)
        );
    }

    let mut examples: Vec<String> = Vec::new();
    for id in ids {
        let description = describe(types, &run.insights.names, *id);
        if !examples.contains(&description) {
            examples.push(description);
        }
        if examples.len() == 10 {
            break;
        }
    }
    if ids.len() > 1 {
        let _ = writeln!(out, "\nSome of the versions of it:");
        for example in &examples {
            let _ = writeln!(out, "- `{example}`");
        }
    }

    let t = &types[*first];
    let relationships = t.get_relationships();
    if !relationships.is_empty() {
        let _ = writeln!(
            out,
            "\nMade of{}:",
            if ids.len() > 1 {
                format!(" (for id {first})")
            } else {
                String::new()
            }
        );
        let mut by_kind: BTreeMap<String, Vec<usize>> = BTreeMap::new();
        for link in relationships {
            let kind = serde_json::to_value(&link.kind)
                .ok()
                .and_then(|kind| kind.as_str().map(str::to_string))
                .unwrap_or_default();
            by_kind.entry(kind).or_default().push(link.target);
        }
        for (kind, targets) in by_kind {
            let _ = writeln!(out, "- {kind} ({}):", count(targets.len() as u64));
            for target in targets.iter().take(6) {
                let _ = writeln!(out, "  - {}", describe_with_place(run, *target, paths));
            }
        }
    }

    // who refers to it, by where they're declared
    let mut users: HashMap<String, (usize, usize)> = HashMap::new();
    for user in types.iter().filter(|t| !set.contains(&t.id)) {
        if user
            .get_relationships()
            .iter()
            .any(|link| set.contains(&link.target))
        {
            let key =
                place_of(user).map_or("(no location)".to_string(), |place| paths.place(&place));
            users.entry(key).or_insert((user.id, 0)).1 += 1;
        }
    }
    let mut users: Vec<_> = users.into_iter().collect();
    users.sort_by(|a, b| b.1.1.cmp(&a.1.1).then(a.0.cmp(&b.0)));
    if !users.is_empty() {
        let _ = writeln!(out, "\nUsed by:");
        for (place, (id, times)) in users.iter().take(10) {
            let _ = writeln!(
                out,
                "- {} at {place}, like `{}` [id {id}]",
                types_made(*times),
                describe(types, &run.insights.names, *id)
            );
        }
        if users.len() > 10 {
            let _ = writeln!(out, "- … {} more places", users.len() - 10);
        }
    }

    write_hanging(out, run, *first, paths);

    let mut comparisons = run
        .insights
        .comparisons
        .iter()
        .filter(|comparison| {
            let is_it = |id: usize| {
                set.contains(&id)
                    || types
                        .get(id)
                        .and_then(place_of)
                        .is_some_and(|place| places.iter().any(|(known, _)| *known == place))
            };
            comparison.ms >= 5.0 && (is_it(comparison.source) || is_it(comparison.target))
        })
        .peekable();
    if comparisons.peek().is_some() {
        let _ = writeln!(out, "\nSlow comparisons with it:");
        for comparison in comparisons.take(8) {
            let _ = writeln!(
                out,
                "- {} to see if {} is assignable to {}",
                duration(comparison.ms),
                describe_with_place(run, comparison.source, paths),
                describe_with_place(run, comparison.target, paths)
            );
        }
    }
}

/// Everything that's built with a type, as a tree
fn write_hanging(out: &mut String, run: &Run, id: usize, paths: &Paths) {
    const DEPTH: usize = 4;
    const LIMIT: usize = 5;
    let Some(tree) = run.type_users().tree(id, DEPTH, LIMIT) else {
        return;
    };
    if tree.hanging == 0 {
        return;
    }
    let _ = writeln!(
        out,
        "\nWhat hangs on {}: {} of the {} types in this program are built with it, directly or through other types. Every one is counted once, under the type that it needs to get here:",
        if tree.own > 1 {
            "all versions of it"
        } else {
            "it"
        },
        count(tree.hanging as u64),
        count(run.insights.type_count as u64)
    );
    write_branches(out, run, &tree, 0, paths);
}

fn write_branches(out: &mut String, run: &Run, branch: &Branch, depth: usize, paths: &Paths) {
    let indent = "  ".repeat(depth);
    for child in &branch.branches {
        let _ = write!(
            out,
            "{indent}- {}",
            count((child.own + child.hanging) as u64)
        );
        let _ = match (&child.name, &child.path) {
            (Some(name), Some(path)) => {
                let line = child.line.unwrap_or(0);
                let place = Place {
                    path: path.clone(),
                    line,
                };
                write!(
                    out,
                    ": `{name}` at {} [id {}]",
                    paths.place(&place),
                    child.id
                )
            }
            _ => write!(out, ": {}", describe_with_place(run, child.id, paths)),
        };
        if child.own > 1 {
            let _ = write!(out, ", {} versions", count(child.own as u64));
        }
        out.push('\n');
        write_branches(out, run, child, depth + 1, paths);
    }
    // at the end of the tree it's clear from the numbers that there's more
    if branch.others.branches > 0 && !branch.branches.is_empty() {
        let _ = writeln!(
            out,
            "{indent}- {}: {} more",
            count(branch.others.types as u64),
            count(branch.others.branches as u64)
        );
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn shows_short_paths() {
        let paths = Paths(PathBuf::from("/home/me/repo/apps/server"));
        for (path, shown) in [
            ("/home/me/repo/apps/server/src/a.ts", "src/a.ts"),
            ("/home/me/repo/apps/web/a.ts", "../web/a.ts"),
            ("/home/me/repo/packages/x/a.ts", "../../packages/x/a.ts"),
            ("/usr/lib/a.ts", "/usr/lib/a.ts"),
        ] {
            assert_eq!(paths.show(path), shown);
            // what's shown can be given back
            assert_eq!(without_dots(&paths.0.join(shown)), Path::new(path));
        }
    }

    #[test]
    fn understands_what_to_inspect() {
        for (target, expected) in [
            ("src/a.ts", Target::Path("src/a.ts", None)),
            ("`src/a.ts:12`", Target::Path("src/a.ts", Some(12))),
            ("src/a.ts:12:5", Target::Path("src/a.ts", Some(12))),
            ("src/a.ts(12,5)", Target::Path("src/a.ts", Some(12))),
            ("C:\\p\\a.tsx:3", Target::Path("C:\\p\\a.tsx", Some(3))),
            ("a.d.mts", Target::Path("a.d.mts", None)),
            ("app/[id]/page.tsx", Target::Path("app/[id]/page.tsx", None)),
            ("12", Target::Id(12)),
            ("id 12", Target::Id(12)),
            ("[id 12]", Target::Id(12)),
            ("id:12", Target::Id(12)),
            ("Box", Target::Name("Box")),
            ("`Box<string>`", Target::Name("Box")),
            ("identity", Target::Name("identity")),
            ("Map<\"a.ts\">", Target::Name("Map")),
        ] {
            assert_eq!(Target::parse(target), expected, "{target}");
        }
    }

    fn errors(errors: &[&str]) -> Vec<String> {
        errors.iter().map(|error| error.to_string()).collect()
    }

    #[test]
    fn only_new_errors_count() {
        let before = errors(&[
            "a.ts(1,2): error TS1: one",
            "a.ts(5,2): error TS1: one",
            "error TS9: x",
        ]);
        // moved to another line
        let after = errors(&["a.ts(3,2): error TS1: one", "error TS9: x"]);
        assert!(new_errors(&before, &after).is_empty());
        let after = errors(&[
            "a.ts(1,2): error TS1: one",
            "a.ts(2,2): error TS1: one",
            "a.ts(3,2): error TS1: one",
            "b.ts(1,2): error TS1: one",
        ]);
        assert_eq!(new_errors(&before, &after), [&after[2], &after[3]]);
    }

    #[test]
    fn recognizes_packages() {
        for (path, package, standard) in [
            ("/p/src/a.ts", None, false),
            ("/p/node_modules/react/index.d.ts", Some("react"), false),
            (
                "/p/node_modules/@types/node/fs.d.ts",
                Some("@types/node"),
                false,
            ),
            (
                "/p/node_modules/.pnpm/zod@4.0.0/node_modules/zod/index.d.ts",
                Some("zod"),
                false,
            ),
            (
                "/p/node_modules/@typescript/typescript-linux-x64/lib/lib.dom.d.ts",
                Some("@typescript/typescript-linux-x64"),
                true,
            ),
        ] {
            assert_eq!(package_of(path), package, "{path}");
            assert_eq!(is_standard_library(path), standard, "{path}");
        }
    }

    #[test]
    fn formats_numbers() {
        assert_eq!(count(5), "5");
        assert_eq!(count(1234567), "1,234,567");
        assert_eq!(duration(1234.0), "1.23s");
        assert_eq!(duration(12.4), "12ms");
        assert_eq!(change(100.0, 50.0), "-50.0%");
        assert_eq!(change(100.0, 100.0), "same");
    }
}
