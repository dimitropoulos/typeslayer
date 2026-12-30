//! The report for people who look at a pull request

use crate::{
    ci::Links,
    compare::{Comparison, Metric},
    results::{Checked, Hit, kind_of},
};
use std::{collections::HashSet, fmt::Write, path::Path};
use typeslayer_core::mcp::report::{count, explain_limit};

const MAX_HITS: usize = 10;
const MAX_ORIGINS: usize = 5;
const MAX_PROJECTS: usize = 50;
/// GitHub doesn't accept a comment of more than 65,536 characters.
const MAX_LENGTH: usize = 60_000;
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
fn code(text: &str) -> String {
    format!("`{}`", text.replace('`', "'").replace('|', "\\|"))
}

fn times(n: usize) -> String {
    match n {
        1 => "once".to_string(),
        2 => "twice".to_string(),
        n => format!("{} times", count(n as u64)),
    }
}

impl Report<'_> {
    fn place(&self, path: &str, line: Option<usize>) -> String {
        let text = code(&match line {
            Some(line) => format!("{path}:{line}"),
            None => path.to_string(),
        });
        let in_repository = self.directory.join(path);
        let in_repository = in_repository.to_string_lossy().replace('\\', "/");
        match self.links.file(&in_repository, line) {
            Some(url) => format!("[{text}]({url})"),
            None => text,
        }
    }

    /// Everything that fails. The first time also what's only accepted because nothing is known yet
    fn shown<'b>(&self, checked: &'b Checked) -> Vec<&'b Hit> {
        checked
            .limits
            .iter()
            .filter(|hit| hit.fails || (!hit.allowed && !self.has_baseline))
            .collect()
    }

    fn title(&self) -> String {
        let hits: Vec<&Hit> = self
            .projects
            .iter()
            .flat_map(|(checked, _)| self.shown(checked))
            .collect();
        if !hits.is_empty() {
            let gave_up = times(hits.iter().map(|hit| hit.times).sum());
            let is_new = self.has_baseline && hits.iter().all(|hit| hit.new == Some(true));
            let new = if is_new { ", and that's new" } else { "" };
            let icon = if hits.iter().any(|hit| hit.fails) {
                "❌"
            } else {
                "⚠️"
            };
            return format!("{icon} The compiler gave up {gave_up}{new}");
        }
        if self.projects.iter().any(|(_, change)| change.exceeds()) {
            return "❌ Type checking got too expensive".to_string();
        }
        let sum = |pick: fn(&crate::compare::Change) -> f64| -> f64 {
            let changes = self.projects.iter().filter_map(|(_, comparison)| {
                Some(pick(comparison.change(Metric::Instantiations)?))
            });
            changes.sum()
        };
        let (before, after) = (sum(|change| change.before), sum(|change| change.after));
        let percent = (after / before - 1.0) * 100.0;
        if before == 0.0 {
            "✅ The compiler didn't give up on anything".to_string()
        } else if percent >= 1.0 {
            format!("⚠️ Type checking is {percent:.0}% more work")
        } else if percent <= -1.0 {
            format!("✅ Type checking is {:.0}% less work", -percent)
        } else {
            "✅ Type checking is as much work as before".to_string()
        }
    }

    fn hits(&self, out: &mut String, checked: &Checked) {
        let hits = self.shown(checked);
        if hits.is_empty() {
            return;
        }
        let mut explained = HashSet::new();
        for hit in hits.iter().take(MAX_HITS) {
            let place = match &hit.path {
                Some(path) => self.place(path, hit.line),
                None => "Somewhere".to_string(),
            };
            let numbers = hit.numbers();
            let numbers = if numbers.is_empty() {
                String::new()
            } else {
                format!(" ({numbers})")
            };
            let _ = write!(out, "- {place}: {}{numbers}", code(&hit.limit));
            if hit.times > 1 {
                let _ = write!(out, ", {}", times(hit.times));
            }
            if hit.new == Some(true) && self.has_baseline {
                out.push_str(", **new**");
            }
            out.push('\n');
            if explained.insert(&hit.limit)
                && let Some(kind) = kind_of(&hit.limit)
            {
                let (meaning, advice) = explain_limit(kind);
                let _ = writeln!(out, "  This means that {meaning}. {advice}");
            }
        }
        if hits.len() > MAX_HITS {
            let _ = writeln!(out, "- … and {} more", hits.len() - MAX_HITS);
        }
        out.push_str("\nThe compiler carries on with a type that's wrong, and it's still slow. A `@ts-expect-error` or `@ts-ignore` only hides the message.\n\n");
    }

    fn changes(&self, out: &mut String, checked: &Checked, comparison: &Comparison) {
        if comparison.changes.is_empty() {
            if let Some(metrics) = &checked.metrics {
                out.push_str("| | |\n|---|--:|\n");
                for metric in Metric::ALL {
                    let value = metric.show(metric.of(metrics));
                    let _ = writeln!(out, "| {} | {value} |", metric.title());
                }
                out.push('\n');
            }
            return;
        }
        out.push_str("| | Before | Now | |\n|---|--:|--:|--:|\n");
        for change in &comparison.changes {
            let metric = change.metric;
            let _ = write!(
                out,
                "| {} | {} | {} | {}",
                metric.title(),
                metric.show(change.before),
                metric.show(change.after),
                change.describe()
            );
            if let Some(max) = change.exceeded {
                let _ = write!(out, " ❌ the most is +{max}%");
            }
            out.push_str(" |\n");
        }
        out.push('\n');
    }

    fn origins(&self, out: &mut String, comparison: &Comparison) {
        let origins: Vec<_> = comparison
            .origins
            .iter()
            .filter(|(_, difference)| difference.abs() >= MIN_ORIGIN)
            .take(MAX_ORIGINS)
            .collect();
        if origins.is_empty() {
            return;
        }
        out.push_str("Where there are more or fewer types from:\n\n");
        for (origin, difference) in origins {
            let is_more = *difference > 0;
            let origin = if origin.contains(['/', '\\']) && !origin.starts_with('@') {
                self.place(origin, None)
            } else {
                code(origin)
            };
            let sign = if is_more { '+' } else { '−' };
            let _ = writeln!(
                out,
                "- {origin}: {sign}{}",
                count(difference.unsigned_abs())
            );
        }
        out.push('\n');
    }

    fn project(&self, out: &mut String, checked: &Checked, comparison: &Comparison) {
        self.hits(out, checked);
        let known = checked.limits.iter().filter(|hit| !hit.allowed).count();
        let known = known - self.shown(checked).len();
        if known > 0 {
            let places = if known == 1 { "place" } else { "places" };
            let _ = writeln!(
                out,
                "It also gives up in {known} {places} where it did before.\n"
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
            let _ = writeln!(out, "🎉 Not hit anymore: {}\n", resolved.join(", "));
        }
        self.changes(out, checked, comparison);
        self.origins(out, comparison);
        for warning in &checked.warnings {
            let _ = writeln!(out, "> {}\n", warning.replace('\n', "\n> "));
        }
    }

    pub fn write(&self) -> String {
        let mut out = format!("### {}\n\n", self.title());
        match self.projects {
            [(checked, comparison)] => self.project(&mut out, checked, comparison),
            projects => {
                out.push_str(
                    "| Project | Instantiations | | Check time | |\n|---|--:|--:|--:|--:|\n",
                );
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
                    self.project(&mut out, checked, comparison);
                }
            }
        }
        if !self.has_baseline {
            out.push_str("There's nothing to compare with yet. That starts once this has run on the main branch.\n\n");
        }

        if out.len() > MAX_LENGTH {
            let mut end = MAX_LENGTH;
            while !out.is_char_boundary(end) {
                end -= 1;
            }
            let end = out[..end].rfind('\n').unwrap_or(end);
            out.truncate(end);
            out.push_str("\n\n… and there's more, but it doesn't fit in here.\n\n");
        }
        out.push_str("<sub>Instantiations are how often the compiler filled in a generic type. Unlike the time, that's the same on every computer. To see what's behind this, run `npx typeslayer` or `npx @typeslayer/cli benchmark`.</sub>\n");
        out
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{
        compare::{
            MaxIncrease, compare,
            tests::{checked, hit},
        },
        results::Results,
    };

    fn report(projects: Vec<Checked>, baseline: Option<Vec<Checked>>, max: &[&str]) -> String {
        let max: Vec<MaxIncrease> = max.iter().map(|max| max.parse().unwrap()).collect();
        let baseline = baseline.map(Results::new);
        let projects: Vec<_> = projects
            .into_iter()
            .map(|mut project| {
                let comparison = baseline
                    .as_ref()
                    .map_or_else(Comparison::default, |b| compare(&mut project, b, &max));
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
            more.starts_with("### ⚠️ Type checking is 35% more work"),
            "{more}"
        );
        assert!(
            more.contains("| Instantiations | 100,000 | 135,000 | +35% |"),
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
            too_much.contains("+35% ❌ the most is +10% |"),
            "{too_much}"
        );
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
            new.starts_with("### ❌ The compiler gave up once, and that's new"),
            "{new}"
        );
        assert!(new.contains("- [`src/a.ts:12`](https://example.com/packages/a/src/a.ts#L12): `checkCrossProductUnion` (size: 1,000,000), **new**"), "{new}");
        assert!(new.contains("combinations"), "{new}");

        let first = report(vec![checked(100_000, vec![limit()])], None, &[]);
        assert!(!first.contains("new"), "{first}");
        assert!(first.contains("nothing to compare with yet"), "{first}");

        let resolved = report(
            vec![checked(100_000, vec![])],
            Some(vec![checked(100_000, vec![limit()])]),
            &[],
        );
        assert!(
            resolved.contains("Not hit anymore: `checkCrossProductUnion` in `src/a.ts`"),
            "{resolved}"
        );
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
            Some((0..200).map(|index| project(index, 100_000)).collect()),
            &[],
        );
        assert!(text.len() < 65_000, "{}", text.len());
        assert!(
            text.contains("| `packages/3/tsconfig.json` | 200,000 | +100% |"),
            "{text}"
        );
        assert!(text.contains("it doesn't fit"));
        assert!(text.ends_with("</sub>\n"));
    }
}
