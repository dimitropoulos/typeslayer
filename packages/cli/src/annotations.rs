//! Shows the limits next to the code, on GitHub and GitLab

use crate::{
    comment::fingerprint,
    compare::Comparison,
    results::{Checked, Hit, kind_of},
};
use serde::Serialize;
use serde_json::{Value, json};
use std::{collections::HashMap, fmt::Write, path::Path};
use typeslayer_core::mcp::report::explain_limit;

fn in_repository(directory: &Path, path: &str) -> String {
    let path = directory.join(path);
    path.to_string_lossy().replace('\\', "/")
}

fn explain(hit: &Hit) -> String {
    let explanation = kind_of(&hit.limit).map(explain_limit);
    let (meaning, advice) = explanation.unwrap_or(("it hit a limit", ""));
    format!("The compiler gave up here, because {meaning}. {advice}")
        .trim_end()
        .to_string()
}

fn too_expensive(comparison: &Comparison) -> Vec<String> {
    let increased = comparison.changes.iter().filter_map(|change| {
        let max = change.exceeded?;
        Some(format!(
            "{} went from {} to {} ({}), and the most is +{max}%.",
            change.metric.title(),
            change.metric.show(change.before),
            change.metric.show(change.after),
            change.describe()
        ))
    });
    let too_much = comparison.too_much.iter().map(|too_much| {
        format!(
            "{}: {}, and the most is {}.",
            too_much.metric.title(),
            too_much.metric.show(too_much.value),
            too_much.metric.show(too_much.max)
        )
    });
    increased.chain(too_much).collect()
}

/// Something to show next to the code
#[derive(Serialize)]
pub struct Annotation {
    /// From the root of the repository
    #[serde(skip_serializing_if = "Option::is_none")]
    pub path: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub line: Option<usize>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub character: Option<usize>,
    pub title: String,
    pub message: String,
}

/// Everything that fails. `directory` is where the working directory is in the repository.
pub fn of(projects: &[(Checked, Comparison)], directory: &Path) -> Vec<Annotation> {
    let mut all = Vec::new();
    for (checked, comparison) in projects {
        all.extend(checked.failures().map(|hit| {
            Annotation {
                path: hit
                    .path
                    .as_deref()
                    .map(|path| in_repository(directory, path)),
                line: hit.likely_line(),
                character: hit.character,
                title: format!("TypeSlayer: {}", hit.limit),
                message: explain(hit),
            }
        }));
        all.extend(
            too_expensive(comparison)
                .into_iter()
                .map(|message| Annotation {
                    path: None,
                    line: None,
                    character: None,
                    title: "TypeSlayer".to_string(),
                    message,
                }),
        );
    }
    all
}

/// What GitHub looks for in the output of a step
pub fn for_github(projects: &[(Checked, Comparison)], directory: &Path) -> String {
    // like @actions/core does it
    let escape = |text: &str| {
        text.replace('%', "%25")
            .replace('\r', "%0D")
            .replace('\n', "%0A")
    };
    let escape_property = |text: &str| escape(text).replace(':', "%3A").replace(',', "%2C");
    let mut out = String::new();
    for annotation in of(projects, directory) {
        out.push_str("::error ");
        if let Some(path) = &annotation.path {
            let _ = write!(out, "file={},", escape_property(path));
            if let Some(line) = annotation.line {
                let _ = write!(out, "line={line},");
            }
            if let Some(character) = annotation.character {
                let _ = write!(out, "col={character},");
            }
        }
        let title = escape_property(&annotation.title);
        let _ = writeln!(out, "title={title}::{}", escape(&annotation.message));
    }
    out
}

/// A Code Quality report. GitLab compares it with the one of the target branch by itself, so this has everything that isn't
/// allowed, also if it isn't new.
pub fn for_gitlab(projects: &[(Checked, Comparison)], directory: &Path) -> Value {
    let mut issues = Vec::new();
    for (checked, comparison) in projects {
        let tsconfig = checked.tsconfig.as_deref().unwrap_or("tsconfig.json");
        // without the line, because that moves
        let mut seen: HashMap<(&str, &str), usize> = HashMap::new();
        for hit in checked.limits.iter().filter(|hit| !hit.allowed) {
            let path = hit.path.as_deref().unwrap_or(tsconfig);
            let nth = seen.entry((&hit.limit, path)).or_default();
            *nth += 1;
            issues.push(json!({
                "description": explain(hit),
                "check_name": format!("typeslayer/{}", hit.limit),
                "fingerprint": fingerprint(&format!("{tsconfig} {} {path} {nth}", hit.limit)),
                "severity": "major",
                "location": {
                    "path": in_repository(directory, path),
                    "lines": { "begin": hit.likely_line().unwrap_or(1) },
                },
            }));
        }
        for message in too_expensive(comparison) {
            issues.push(json!({
                "description": message,
                "check_name": "typeslayer/thresholds",
                "fingerprint": fingerprint(&format!("{tsconfig} {message}")),
                "severity": "major",
                "location": { "path": in_repository(directory, tsconfig), "lines": { "begin": 1 } },
            }));
        }
    }
    json!(issues)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::compare::tests::{checked, hit};

    #[test]
    fn points_at_the_code() {
        let mut allowed = hit("recursiveTypeRelatedTo", "src/b.ts", 1);
        (allowed.allowed, allowed.fails) = (true, false);
        let mut known = hit("removeSubtypes", "src/b.ts", 1);
        known.fails = false;
        let hits = vec![
            hit("checkCrossProductUnion", "src/a,b.ts", 12),
            allowed,
            known,
        ];
        let projects = [(checked(1, hits), Comparison::default())];
        let github = for_github(&projects, Path::new("packages/a"));
        assert_eq!(github.lines().count(), 1, "{github}");
        assert!(
            github.starts_with("::error file=packages/a/src/a%2Cb.ts,line=12,col=1,title=TypeSlayer%3A checkCrossProductUnion::The compiler gave up here"),
            "{github}"
        );

        let gitlab = for_gitlab(&projects, Path::new("packages/a"));
        assert_eq!(gitlab.as_array().unwrap().len(), 2, "{gitlab}");
        assert_eq!(gitlab[0]["location"]["path"], "packages/a/src/a,b.ts");
        assert_eq!(gitlab[0]["location"]["lines"]["begin"], 12);
        assert_ne!(gitlab[0]["fingerprint"], gitlab[1]["fingerprint"]);
    }
}
