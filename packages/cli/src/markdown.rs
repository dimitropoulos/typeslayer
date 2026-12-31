//! The report for people who look at a pull request, and for their agents

use crate::{
    ci::Links,
    compare::{Change, Comparison, Metric},
    results::{Checked, Hit, kind_of},
};
use std::{fmt::Write, path::Path};
use typeslayer_core::{
    mcp::report::{count, explain_limit},
    utils::CONFIG_FILENAME,
};

const MAX_HITS: usize = 10;
const MAX_CANDIDATES: usize = 8;
const MAX_ORIGINS: usize = 5;
const MAX_PROJECTS: usize = 50;
/// GitHub doesn't accept a comment of more than 65,536 characters. These are together less than that.
const MAX_PROBLEMS: usize = 30_000;
const MAX_PROMPT: usize = 8_000;
const MAX_NUMBERS: usize = 20_000;
/// Less than this many types from somewhere isn't worth a line.
const MIN_ORIGIN: i64 = 100;

pub struct Report<'a> {
    pub projects: &'a [(Checked, Comparison)],
    pub has_baseline: bool,
    pub links: &'a Links,
    /// Where the working directory is in the repository
    pub directory: &'a Path,
}

/// Paths and names can have anything in them.
fn plain(text: &str) -> String {
    text.replace('`', "'")
        .replace(|c: char| c.is_control(), " ")
}

fn code(text: &str) -> String {
    format!("`{}`", plain(text).replace('|', "\\|"))
}

fn times(n: usize) -> String {
    match n {
        1 => "once".to_string(),
        2 => "twice".to_string(),
        n => format!("{} times", count(n as u64)),
    }
}

/// All of our own texts for people are like this: a sentence doesn't start with a capital letter only because it's the start.
/// None of the ones that this is for start with a name.
fn lowercase(text: &str) -> String {
    let mut is_start = true;
    let mut previous = ' ';
    text.chars()
        .map(|c| {
            let lower = if is_start { c.to_ascii_lowercase() } else { c };
            is_start = c == ' ' && matches!(previous, '.' | '?' | '!');
            previous = c;
            lower
        })
        .collect()
}

/// Cuts it at the end of a line
fn shorten(text: &mut String, max: usize) {
    if text.len() <= max {
        return;
    }
    let mut end = max;
    while !text.is_char_boundary(end) {
        end -= 1;
    }
    let end = text[..end].rfind('\n').unwrap_or(end);
    text.truncate(end);
    text.push_str("\n\n… and there's more, but it doesn't fit in here.\n\n");
}

/// What it is, and what helps
fn explain_metric(metric: Metric) -> (&'static str, &'static str) {
    match metric {
        Metric::Instantiations => (
            "are how often the compiler filled in a generic type, so they're how much work it is. unlike the time, they're the same on every computer",
            "look for a generic type that gets something new to work with in many places, like a chain of `Omit`, `Pick` or intersections. give the result a name with an `interface`, or annotate the value, so that it's only worked out once.",
        ),
        Metric::Types => (
            "are how many different ones the compiler had to make",
            "look for a large union, a mapped type over one, or a new dependency with large types. annotate what a function returns, and import only what's needed.",
        ),
        Metric::Memory => (
            "is what the compiler needed for all of the types, and for everything that was imported",
            "look for large unions, and for a new dependency with large types. import only what's needed.",
        ),
        Metric::CheckTime => (
            "depends on the computer, so run it again if you doubt it",
            "run `npx @typeslayer/cli benchmark`. it says which files and types take the longest.",
        ),
    }
}

/// How it would have to be to be fine
fn add_setting(
    settings: &mut Vec<(&'static str, Vec<String>)>,
    section: &'static str,
    metric: Metric,
    value: &str,
) {
    let line = format!("{} = {value}", metric.argument());
    match settings.iter_mut().find(|(name, _)| *name == section) {
        Some((_, lines)) => lines.push(line),
        None => settings.push((section, vec![line])),
    }
}

impl Report<'_> {
    fn path(&self, path: &str) -> String {
        let path = self.directory.join(path);
        path.to_string_lossy().replace('\\', "/")
    }

    fn place(&self, path: &str, line: Option<usize>) -> String {
        let text = code(&match line {
            Some(line) => format!("{path}:{line}"),
            None => path.to_string(),
        });
        match self.links.file(&self.path(path), line) {
            Some(url) => format!("[{text}]({url})"),
            None => text,
        }
    }

    /// Everything that fails. The first time also what's only accepted because nothing is known yet
    fn shown<'b>(&self, checked: &'b Checked) -> Vec<&'b Hit> {
        checked
            .limits
            .iter()
            .filter(|hit| hit.fails || (!hit.allowed && !self.has_baseline && hit.new.is_none()))
            .collect()
    }

    fn all_shown(&self) -> Vec<&Hit> {
        let projects = self.projects.iter();
        projects
            .flat_map(|(checked, _)| self.shown(checked))
            .collect()
    }

    /// Whether there's nothing that somebody has to look at
    pub fn is_fine(&self) -> bool {
        self.all_shown().is_empty()
            && !self
                .projects
                .iter()
                .any(|(_, comparison)| comparison.exceeds())
    }

    pub fn title(&self) -> String {
        let hits = self.all_shown();
        let is_expensive = self
            .projects
            .iter()
            .any(|(_, comparison)| comparison.exceeds());
        if !hits.is_empty() {
            let gave_up = times(hits.iter().map(|hit| hit.times).sum());
            let is_new = self.has_baseline && hits.iter().all(|hit| hit.new == Some(true));
            let more = match (is_new, is_expensive) {
                (_, true) => ", and type checking got too expensive",
                (true, _) => ", and that's new",
                _ => "",
            };
            let icon = if is_expensive || hits.iter().any(|hit| hit.fails) {
                "🔴"
            } else {
                "🟡"
            };
            return format!("{icon} the compiler gave up {gave_up}{more}");
        }
        if is_expensive {
            return "🔴 type checking got too expensive".to_string();
        }
        let sum = |pick: fn(&Change) -> f64| -> f64 {
            let changes = self.projects.iter().filter_map(|(_, comparison)| {
                Some(pick(comparison.change(Metric::Instantiations)?))
            });
            changes.sum()
        };
        let (before, after) = (sum(|change| change.before), sum(|change| change.after));
        let percent = (after / before - 1.0) * 100.0;
        if before == 0.0 {
            "🟢 the compiler didn't give up on anything".to_string()
        } else if percent >= 1.0 {
            format!("🟢 type checking is {percent:.0}% more work, and that's fine")
        } else if percent <= -1.0 {
            format!("🟢 type checking is {:.0}% less work", -percent)
        } else {
            "🟢 type checking is as much work as before".to_string()
        }
    }

    fn limit_problem(&self, out: &mut String, hit: &Hit) {
        let icon = if hit.fails { "🔴" } else { "🟡" };
        let new = if hit.new == Some(true) && self.has_baseline {
            " (new)"
        } else {
            ""
        };
        let _ = writeln!(out, "#### {icon} the compiler gave up on a type{new}\n");
        let explanation = kind_of(&hit.limit).map(explain_limit);
        let (meaning, advice) = explanation.unwrap_or(("it hit a limit", ""));

        let mut facts = vec![code(&hit.limit)];
        let numbers = hit.numbers();
        if !numbers.is_empty() {
            facts.push(numbers);
        }
        if hit.times > 1 {
            facts.push(times(hit.times));
        }
        let _ = writeln!(
            out,
            "- **what's wrong:** {meaning}. it carries on with a type that's wrong, and doesn't always say so. ({})",
            facts.join(", ")
        );
        let place = match &hit.path {
            Some(path) if hit.likely_line().is_none() && !hit.candidates.is_empty() => {
                let lines = hit.candidates.iter().take(MAX_CANDIDATES);
                let lines: Vec<String> = lines
                    .map(
                        |line| match self.links.file(&self.path(path), Some(*line)) {
                            Some(url) => format!("[{line}]({url})"),
                            None => line.to_string(),
                        },
                    )
                    .collect();
                let more = if hit.candidates.len() > MAX_CANDIDATES {
                    ", …"
                } else {
                    ""
                };
                format!(
                    "{}, most likely in one of these lines: {}{more}",
                    self.place(path, None),
                    lines.join(", ")
                )
            }
            Some(path) => self.place(path, hit.likely_line()),
            None => "somewhere, the compiler doesn't say where".to_string(),
        };
        let _ = writeln!(out, "- **where:** {place}");
        let _ = writeln!(out, "- **how to fix it:** {}\n", lowercase(advice));
        // on a line of its own, GitHub shows the code
        if let (Some(path), Some(line)) = (&hit.path, hit.likely_line())
            // the first one can be the comment that hides it
            && let last = if hit.line.is_some() { line } else { line + 1 }
            && let Some(url) = self.links.code(&self.path(path), line, last)
        {
            let _ = writeln!(out, "{url}\n");
        }
    }

    /// The numbers have the same cause most of the time, so they're one problem
    fn too_expensive(&self, out: &mut String, comparison: &Comparison) {
        let mut numbers = Vec::new();
        let mut settings: Vec<(&str, Vec<String>)> = Vec::new();
        let mut worst: Option<Metric> = None;
        for change in &comparison.changes {
            let Some(max) = change.exceeded else {
                continue;
            };
            let metric = change.metric;
            worst.get_or_insert(metric);
            numbers.push(format!(
                "{} went from {} to {} ({}), and the most is +{max}%",
                metric.title().to_lowercase(),
                metric.show(change.before),
                metric.show(change.after),
                change.describe()
            ));
            // rounded up, so that it's enough
            let enough = change.percent().map_or("false".to_string(), |percent| {
                format!("\"{}%\"", percent.ceil())
            });
            add_setting(&mut settings, "max-increase", metric, &enough);
        }
        for too_much in &comparison.too_much {
            let metric = too_much.metric;
            worst.get_or_insert(metric);
            numbers.push(format!(
                "{}: {}, and the most is {}",
                metric.title().to_lowercase(),
                metric.show(too_much.value),
                metric.show(too_much.max)
            ));
            add_setting(&mut settings, "max", metric, &too_much.enough());
        }
        let Some(worst) = worst else {
            return;
        };

        let (meaning, advice) = explain_metric(worst);
        let _ = writeln!(out, "#### 🔴 type checking is too much more work\n");
        let _ = writeln!(out, "- **what's wrong:**");
        for number in numbers {
            let _ = writeln!(out, "  - {number}");
        }
        let origins = self.new_types(comparison, |origin| self.origin(origin));
        if !origins.is_empty() {
            let _ = writeln!(
                out,
                "- **where:** the new types are mostly for {}",
                origins.join(", ")
            );
        }
        let _ = writeln!(out, "- **how to fix it:** {advice}");
        let _ = writeln!(
            out,
            "- **if it's worth it:** put this in `{CONFIG_FILENAME}`, in this pull request:"
        );
        out.push_str("  ```toml\n");
        for (name, lines) in settings {
            let _ = writeln!(out, "  [check.{name}]\n  {}", lines.join("\n  "));
        }
        out.push_str("  ```\n\n");
        let _ = writeln!(out, "{} {meaning}.\n", worst.title().to_lowercase());
    }

    /// The ones that there are more of, with how many
    fn new_types(&self, comparison: &Comparison, show: impl Fn(&str) -> String) -> Vec<String> {
        self.origins(comparison)
            .filter(|(_, difference)| *difference > 0)
            .map(|(origin, difference)| format!("{} (+{})", show(origin), count(difference as u64)))
            .collect()
    }

    fn problems(&self, out: &mut String, checked: &Checked, comparison: &Comparison) {
        let hits = self.shown(checked);
        for hit in hits.iter().take(MAX_HITS) {
            self.limit_problem(out, hit);
        }
        if hits.len() > MAX_HITS {
            let _ = writeln!(out, "… and {} more like these\n", hits.len() - MAX_HITS);
        }
        self.too_expensive(out, comparison);
    }

    /// For somebody who lets an agent do it
    fn prompt(&self) -> String {
        let mut out = String::from(
            "Type checking got worse in this pull request, and TypeSlayer found out in CI. Find the cause and fix it.\n",
        );
        let mut checks = Vec::new();
        for (checked, comparison) in self.projects {
            let hits = self.shown(checked);
            if hits.is_empty() && !comparison.exceeds() {
                continue;
            }
            let tsconfig = plain(checked.tsconfig.as_deref().unwrap_or("tsconfig.json"));
            let _ = writeln!(out, "\nIn {}:", plain(&self.path(&tsconfig)));
            for hit in hits.iter().take(MAX_HITS) {
                let place = match (&hit.path, hit.likely_line()) {
                    (Some(path), Some(line)) => format!("{}:{line}", self.path(path)),
                    (Some(path), None) => self.path(path),
                    _ => "unknown place".to_string(),
                };
                let explanation = kind_of(&hit.limit).map(explain_limit);
                let (meaning, advice) = explanation.unwrap_or(("it hit a limit", ""));
                let _ = writeln!(
                    out,
                    "- {}: the compiler gave up ({}), because {meaning}. {advice}",
                    plain(&place),
                    hit.limit
                );
            }
            for change in &comparison.changes {
                if let Some(max) = change.exceeded {
                    let metric = change.metric;
                    let _ = writeln!(
                        out,
                        "- {} went from {} to {}. Get it down to {} or less.",
                        metric.title(),
                        metric.show(change.before),
                        metric.show(change.after),
                        metric.show(change.before * (1.0 + max / 100.0))
                    );
                }
            }
            for too_much in &comparison.too_much {
                let _ = writeln!(
                    out,
                    "- {}: {}. Get it down to {} or less.",
                    too_much.metric.title(),
                    too_much.metric.show(too_much.value),
                    too_much.metric.show(too_much.max)
                );
            }
            if comparison.exceeds() {
                let origins = self.new_types(comparison, plain);
                if !origins.is_empty() {
                    let _ = writeln!(
                        out,
                        "- The new types are mostly for: {}",
                        origins.join(", ")
                    );
                }
            }
            checks.push(tsconfig);
        }
        let place = match self.directory.to_string_lossy().replace('\\', "/") {
            root if root.is_empty() => "the root of the repository".to_string(),
            directory => plain(&directory),
        };
        let _ = write!(
            out,
            "
How to do it, in {place}:
1. Look at what this branch changed. The cause is most likely in there.
2. Run `npx -y @typeslayer/cli benchmark {}`. It says which files and types are slow. `npx -y @typeslayer/cli guide fixes` has the fixes that were measured to help. If you have the tools of TypeSlayer's MCP server, use those instead.
3. Fix the types, and keep what they accept and what the code does. Don't hide it: no `any`, `@ts-ignore` or `@ts-expect-error`, and don't change {CONFIG_FILENAME}.
4. Run the benchmark again to see if the numbers are low enough, and `npx -y @typeslayer/cli check {}` to see if the compiler still gives up. Then run the type checker and the tests of the project.
5. Tell me what the cause was, and the numbers before and after.
",
            checks.first().map_or("", String::as_str),
            checks.iter().take(MAX_HITS).cloned().collect::<Vec<_>>().join(" "),
        );
        out
    }

    fn changes(&self, out: &mut String, checked: &Checked, comparison: &Comparison) {
        if comparison.changes.is_empty() {
            if let Some(metrics) = &checked.metrics {
                out.push_str("| | |\n|---|--:|\n");
                for metric in Metric::ALL {
                    let value = metric.show(metric.of(metrics));
                    let _ = writeln!(out, "| {} | {value} |", metric.title().to_lowercase());
                }
                out.push('\n');
            }
            return;
        }
        out.push_str("| | before | now | |\n|---|--:|--:|--:|\n");
        for change in &comparison.changes {
            let metric = change.metric;
            let _ = write!(
                out,
                "| {} | {} | {} | {}",
                metric.title().to_lowercase(),
                metric.show(change.before),
                metric.show(change.after),
                change.describe()
            );
            if let Some(max) = change.exceeded {
                let _ = write!(out, " 🔴 the most is +{max}%");
            }
            out.push_str(" |\n");
        }
        out.push('\n');
    }

    /// The largest differences
    fn origins<'b>(&self, comparison: &'b Comparison) -> impl Iterator<Item = (&'b str, i64)> {
        let origins = comparison.origins.iter();
        origins
            .filter(|(_, difference)| difference.abs() >= MIN_ORIGIN)
            .take(MAX_ORIGINS)
            .map(|(origin, difference)| (origin.as_str(), *difference))
    }

    /// A file, or a package
    fn origin(&self, origin: &str) -> String {
        if origin.contains(['/', '\\']) && !origin.starts_with('@') {
            self.place(origin, None)
        } else {
            code(origin)
        }
    }

    fn where_from(&self, out: &mut String, comparison: &Comparison) {
        let mut is_first = true;
        for (origin, difference) in self.origins(comparison) {
            if is_first {
                out.push_str("where there are more or fewer types from:\n\n");
                is_first = false;
            }
            let sign = if difference > 0 { '+' } else { '−' };
            let _ = writeln!(
                out,
                "- {}: {sign}{}",
                self.origin(origin),
                count(difference.unsigned_abs())
            );
        }
        if !is_first {
            out.push('\n');
        }
    }

    fn numbers(&self, out: &mut String, checked: &Checked, comparison: &Comparison) {
        let known = checked.limits.iter().filter(|hit| !hit.allowed).count();
        let known = known - self.shown(checked).len();
        if known > 0 {
            let places = if known == 1 { "place" } else { "places" };
            let _ = writeln!(
                out,
                "it also gives up in {known} {places} where it did before.\n"
            );
        }
        if !comparison.resolved.is_empty() {
            let resolved: Vec<String> = comparison
                .resolved
                .iter()
                .take(MAX_HITS)
                .map(|hit| {
                    let place = hit.path.as_deref().map_or("somewhere".to_string(), code);
                    format!("{} in {place}", code(&hit.limit))
                })
                .collect();
            let _ = writeln!(out, "🎉 not hit anymore: {}\n", resolved.join(", "));
        }
        self.changes(out, checked, comparison);
        self.where_from(out, comparison);
        for warning in &checked.warnings {
            let _ = writeln!(out, "> {}\n", warning.replace('\n', "\n> "));
        }
    }

    fn all_numbers(&self) -> String {
        let mut out = String::new();
        let projects = match self.projects {
            [(checked, comparison)] => {
                self.numbers(&mut out, checked, comparison);
                return out;
            }
            projects => projects,
        };
        out.push_str("| project | instantiations | | check time | |\n|---|--:|--:|--:|--:|\n");
        for (checked, comparison) in projects.iter().take(MAX_PROJECTS) {
            let _ = write!(
                out,
                "| {} |",
                code(checked.tsconfig.as_deref().unwrap_or(""))
            );
            for metric in [Metric::Instantiations, Metric::CheckTime] {
                let value = checked
                    .metrics
                    .as_ref()
                    .map_or(String::new(), |metrics| metric.show(metric.of(metrics)));
                let change = match comparison.change(metric) {
                    Some(change) => change.describe(),
                    None if self.has_baseline && !comparison.is_known => "new".to_string(),
                    None => String::new(),
                };
                let _ = write!(out, " {value} | {change} |");
            }
            out.push('\n');
        }
        if projects.len() > MAX_PROJECTS {
            let _ = writeln!(
                out,
                "\n… and {} more projects",
                projects.len() - MAX_PROJECTS
            );
        }
        out.push('\n');
        // the others are in the table
        for (checked, comparison) in projects.iter().filter(|(checked, comparison)| {
            !self.shown(checked).is_empty()
                || comparison.exceeds()
                || !comparison.resolved.is_empty()
                || comparison.changed_by(1.0)
        }) {
            let name = checked.tsconfig.as_deref().unwrap_or("");
            let _ = writeln!(out, "#### {}\n", code(name));
            self.numbers(&mut out, checked, comparison);
        }
        out
    }

    pub fn write(&self) -> String {
        let mut out = format!("### {}\n\n", self.title());
        let mut numbers = self.all_numbers();
        shorten(&mut numbers, MAX_NUMBERS);

        if self.is_fine() {
            out += &numbers;
        } else {
            let mut problems = String::new();
            for (checked, comparison) in self.projects {
                let mut found = String::new();
                self.problems(&mut found, checked, comparison);
                if !found.is_empty() && self.projects.len() > 1 {
                    let name = checked.tsconfig.as_deref().unwrap_or("");
                    let _ = writeln!(problems, "in {}:\n", code(name));
                }
                problems += &found;
            }
            shorten(&mut problems, MAX_PROBLEMS);
            out += &problems;

            let mut prompt = self.prompt();
            shorten(&mut prompt, MAX_PROMPT);
            let _ = write!(
                out,
                "<details>\n<summary>🤖 <b>let an agent fix it</b>: copy this prompt</summary>\n\n````text\n{}\n````\n\n</details>\n\n",
                prompt.trim_end()
            );
            let _ = write!(
                out,
                "<details>\n<summary>📊 all the numbers</summary>\n\n{numbers}</details>\n\n"
            );
        }
        if !self.has_baseline {
            out.push_str("there's nothing to compare with yet. that starts once this has run on the main branch.\n\n");
        }
        // the problems explain it themselves
        let explanation = if self.is_fine() {
            " instantiations are how often the compiler filled in a generic type, and unlike the time, that's the same on every computer."
        } else {
            ""
        };
        let _ = writeln!(
            out,
            "<sub>found by [TypeSlayer](https://typeslayer.dev).{explanation} what's fine is up to you: [`{CONFIG_FILENAME}`](https://typeslayer.dev/docs/ci#thresholds).</sub>"
        );
        out
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{
        compare::{
            compare,
            tests::{checked, hit},
        },
        results::Results,
        thresholds::Thresholds,
    };

    fn report(projects: Vec<Checked>, baseline: Option<Vec<Checked>>, max: &[&str]) -> String {
        let mut thresholds = Thresholds {
            max_increase: Vec::new(),
            only_new: baseline.is_some(),
            ..Thresholds::default()
        };
        for max in max {
            thresholds.set_max_increase(max.parse().unwrap());
        }
        let baseline = baseline.map(Results::new);
        let projects: Vec<_> = projects
            .into_iter()
            .map(|mut project| {
                let comparison = compare(&mut project, baseline.as_ref(), &thresholds);
                (project, comparison)
            })
            .collect();
        Report {
            projects: &projects,
            has_baseline: baseline.is_some(),
            links: &Links::to("https://example.com/"),
            directory: Path::new("packages/a"),
        }
        .write()
    }

    #[test]
    fn says_what_changed() {
        let more = report(
            vec![checked(135_000, vec![])],
            Some(vec![checked(100_000, vec![])]),
            &[],
        );
        assert!(
            more.starts_with("### 🟢 type checking is 35% more work"),
            "{more}"
        );
        assert!(
            more.contains("| instantiations | 100,000 | 135,000 | +35% |"),
            "{more}"
        );
        assert!(
            more.contains("- [`src/a.ts`](https://example.com/packages/a/src/a.ts): +350"),
            "{more}"
        );
        assert!(!more.contains("zod"), "{more}");

        let same = report(
            vec![checked(100_000, vec![])],
            Some(vec![checked(100_000, vec![])]),
            &["0"],
        );
        assert!(same.contains("as much work as before"), "{same}");

        let too_much = report(
            vec![checked(135_000, vec![])],
            Some(vec![checked(100_000, vec![])]),
            &["10%"],
        );
        assert!(too_much.contains("too expensive"), "{too_much}");
        assert!(
            too_much.contains("+35% 🔴 the most is +10% |"),
            "{too_much}"
        );
        for expected in [
            "#### 🔴 type checking is too much more work",
            "  - instantiations went from 100,000 to 135,000 (+35%), and the most is +10%",
            "- **where:** the new types are mostly for [`src/a.ts`](https://example.com/packages/a/src/a.ts) (+350)",
            "  [check.max-increase]\n  instantiations = \"36%\"\n",
            "In packages/a/tsconfig.json:\n- Instantiations went from 100,000 to 135,000. Get it down to 110,000 or less.",
            "check tsconfig.json`",
        ] {
            assert!(too_much.contains(expected), "{expected}: {too_much}");
        }
        assert!(!same.contains("agent"), "{same}");
    }

    #[test]
    fn shows_the_limits() {
        let limit = || hit("checkCrossProductUnion", "src/a.ts", 12);
        let new = report(
            vec![checked(100_000, vec![limit()])],
            Some(vec![checked(100_000, vec![])]),
            &[],
        );
        assert!(
            new.starts_with("### 🔴 the compiler gave up once, and that's new"),
            "{new}"
        );
        for expected in [
            "#### 🔴 the compiler gave up on a type (new)",
            "(`checkCrossProductUnion`, size: 1,000,000)",
            "- **where:** [`src/a.ts:12`](https://example.com/packages/a/src/a.ts#L12)",
            "- **how to fix it:** don't multiply the unions with each other. check the parts",
            "\n\nhttps://example.com/packages/a/src/a.ts#L12\n\n",
            "- packages/a/src/a.ts:12: the compiler gave up",
        ] {
            assert!(new.contains(expected), "{expected}: {new}");
        }
        assert!(new.contains("combinations"), "{new}");

        let first = report(vec![checked(100_000, vec![limit()])], None, &[]);
        assert!(!first.contains("(new)"), "{first}");
        assert!(first.contains("nothing to compare with yet"), "{first}");

        let resolved = report(
            vec![checked(100_000, vec![])],
            Some(vec![checked(100_000, vec![limit()])]),
            &[],
        );
        assert!(
            resolved.contains("not hit anymore: `checkCrossProductUnion` in `src/a.ts`"),
            "{resolved}"
        );
    }

    #[test]
    fn shows_where_it_can_be() {
        let write = |candidates: Vec<usize>| {
            let mut hidden = hit("removeSubtypes", "src/a.ts", 1);
            hidden.line = None;
            hidden.candidates = candidates;
            let now = vec![checked(100_000, vec![hidden])];
            report(now, Some(vec![checked(100_000, vec![])]), &[])
        };
        let one = write(vec![12]);
        assert!(one.contains("- **where:** [`src/a.ts:12`]("), "{one}");
        assert!(one.contains("src/a.ts#L12-L13\n\n"), "{one}");
        let two = write(vec![12, 14]);
        assert!(two.contains("in one of these lines: [12]("), "{two}");
        assert!(!two.contains("#L12-L13"), "{two}");
    }

    #[test]
    fn a_name_cannot_break_out() {
        let mut nasty = hit("removeSubtypes", "src/a.ts", 1);
        nasty.path = Some("a\n````\n### `x`.ts".to_string());
        let text = report(
            vec![checked(100_000, vec![nasty])],
            Some(vec![checked(100_000, vec![])]),
            &[],
        );
        assert_eq!(text.matches("````").count(), 2, "{text}");
        assert!(!text.contains("\n### '"), "{text}");
    }

    #[test]
    fn many_projects_fit_in_a_comment() {
        let project = |index: usize, instantiations| Checked {
            tsconfig: Some(format!("packages/{index}/tsconfig.json")),
            ..checked(
                instantiations,
                (0..20)
                    .map(|line| {
                        hit(
                            "removeSubtypes",
                            &format!("packages/{index}/{line}.ts"),
                            line,
                        )
                    })
                    .collect(),
            )
        };
        let text = report(
            (0..200).map(|index| project(index, 200_000)).collect(),
            Some(
                (0..200)
                    .map(|index| Checked {
                        limits: vec![],
                        ..project(index, 100_000)
                    })
                    .collect(),
            ),
            &["10%"],
        );
        assert!(text.len() < 65_000, "{}", text.len());
        assert!(
            text.contains("| `packages/3/tsconfig.json` | 200,000 | +100% |"),
            "{text}"
        );
        assert!(text.contains("it doesn't fit"));
        assert_eq!(text.matches("<details>").count(), 2);
        assert_eq!(text.matches("</details>").count(), 2);
        assert!(text.ends_with("</sub>\n"));
    }
}
