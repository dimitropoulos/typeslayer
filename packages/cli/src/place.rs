//! Where the compiler gave up, for the limits that it doesn't say a line for

use std::{fs, sync::OnceLock};

use regex::Regex;
use typeslayer_core::analyze_trace::DepthLimitKind;

/// What it reports, if nobody hides it
fn error_code(kind: DepthLimitKind) -> Option<&'static str> {
    match kind {
        DepthLimitKind::CheckCrossProductUnion | DepthLimitKind::RemoveSubtypes => Some("TS2590"),
        DepthLimitKind::CheckTypeRelatedTo => Some("TS2859"),
        DepthLimitKind::GetTypeAtFlowNode => Some("TS2563"),
        DepthLimitKind::InstantiateType => Some("TS2589"),
        DepthLimitKind::RecursiveTypeRelatedTo
        | DepthLimitKind::TraceUnionsOrIntersectionsTooLarge
        | DepthLimitKind::TypeRelatedToDiscriminatedType => None,
    }
}

/// The lines with a comment that hides errors
fn suppressions(code: &str) -> Vec<usize> {
    static COMMENT: OnceLock<Regex> = OnceLock::new();
    let comment = COMMENT.get_or_init(|| {
        Regex::new(r"(//+|/\*+|^\s*\**)\s*@ts-(expect-error|ignore)\b")
            .expect("it's always the same")
    });
    let lines = code.lines().enumerate();
    lines
        .filter(|(_, line)| comment.is_match(line))
        .map(|(index, _)| index + 1)
        .collect()
}

/// The lines in the file at `path` where it can be. If there's an error for it, then it's the line of that. If there isn't,
/// then somebody hides it, so it's below one of these comments.
pub fn candidates(kind: DepthLimitKind, path: &str, errors: &[String]) -> Vec<usize> {
    let Some(code) = error_code(kind) else {
        return Vec::new();
    };
    static ERROR: OnceLock<Regex> = OnceLock::new();
    let error = ERROR.get_or_init(|| {
        Regex::new(r"^(.+)\((\d+),\d+\): error (TS\d+):").expect("it's always the same")
    });
    let slashes = |path: &str| path.replace('\\', "/").to_lowercase();
    let file = slashes(path);
    let mut reported: Vec<usize> = errors
        .iter()
        .filter_map(|line| {
            let found = error.captures(line)?;
            let reported = slashes(&found[1]);
            // they're relative to the project
            let name = reported.trim_start_matches("../").trim_start_matches("./");
            (&found[3] == code && file.ends_with(name)).then(|| found[2].parse().ok())?
        })
        .collect();
    reported.dedup();
    if !reported.is_empty() {
        return reported;
    }
    fs::read_to_string(path).map_or(Vec::new(), |code| suppressions(&code))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_the_comments_that_hide_errors() {
        let code = "// @ts-expect-error too deep\nlet a;\n  /* @ts-ignore */\n/**\n * @ts-ignore\n */\n// don't use @ts-ignore\nf(// @ts-ignore\n)\nconst text = \"@ts-ignore\";";
        assert_eq!(suppressions(code), [1, 3, 5, 8]);
    }

    #[test]
    fn prefers_what_the_compiler_says() {
        let errors = [
            "src/b.ts(3,1): error TS2590: Expression produces a union type",
            "src/a.ts(4,2): error TS2322: Type",
            "src/a.ts(5,2): error TS2590: Expression produces a union type",
        ]
        .map(String::from);
        let find = |kind| candidates(kind, "/nowhere/src/a.ts", &errors);
        assert_eq!(find(DepthLimitKind::CheckCrossProductUnion), [5]);
        assert!(find(DepthLimitKind::InstantiateType).is_empty());
        assert!(find(DepthLimitKind::RecursiveTypeRelatedTo).is_empty());
    }
}
