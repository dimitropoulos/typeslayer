//! Puts it into words what several checkers at once are good for in a project

use super::{
    projects::Project,
    report::{Paths, count, duration, percent},
};
use crate::checkers::{Checkers, DEFAULT_CHECKERS};
use std::fmt::Write;

/// Files that take less than this aren't worth a line
const MAX_FILES: usize = 5;
const MAX_PACKAGES: usize = 10;

/// With less than this, nobody notices that a checker has to wait
const IDLE_SHARE: f64 = 0.2;

pub fn report(checkers: &Checkers, project: &Project, paths: &Paths) -> String {
    let Checkers {
        lanes,
        single,
        parallel,
    } = checkers;
    let name = paths.show(&project.tsconfig.to_string_lossy());
    let mut out = format!("# {name} with {DEFAULT_CHECKERS} checkers, and with 1\n\n");
    let _ = writeln!(
        out,
        "TypeScript 7 uses {DEFAULT_CHECKERS} checkers by default (`--checkers`). Everything else in TypeSlayer is about a run with 1, so that every type is counted once.\n"
    );
    let _ = writeln!(
        out,
        "| | 1 checker | {DEFAULT_CHECKERS} checkers |\n|---|---|---|"
    );
    let _ = writeln!(
        out,
        "| check time | {:.2}s | {:.2}s |",
        single.check, parallel.check
    );
    let _ = writeln!(
        out,
        "| total time | {:.2}s | {:.2}s |",
        single.total, parallel.total
    );
    let _ = writeln!(
        out,
        "| types | {} | {} |",
        count(single.types),
        count(parallel.types)
    );
    let _ = writeln!(
        out,
        "| instantiations | {} | {} |",
        count(single.instantiations),
        count(parallel.instantiations)
    );
    let _ = writeln!(
        out,
        "| memory | {} MB | {} MB |",
        count(single.memory_kb / 1024),
        count(parallel.memory_kb / 1024)
    );

    let speedup = if parallel.check > 0.0 {
        single.check / parallel.check
    } else {
        1.0
    };
    let _ = writeln!(
        out,
        "\nWith {DEFAULT_CHECKERS} checkers, checking is **{speedup:.1} times as fast** as with 1. {}",
        match speedup {
            ..1.1 => "So they don't help here, and `--checkers 1` would need less memory.",
            1.1..2.0 => "There's a lot of work that isn't divided, see below.",
            _ => "That's a good result: there's always some work that all of them have to do.",
        }
    );

    let end = lanes.end();
    let _ = writeln!(
        out,
        "\n## Who had to wait\n\nEvery file is checked by one checker, and the compiler decides which one before it starts. This is with a trace, so it's slower than the times above.\n"
    );
    for checker in &lanes.checkers {
        let _ = write!(
            out,
            "- Checker {}: {} files, {} types, ",
            checker.id,
            count(checker.files.len() as u64),
            count(checker.types as u64)
        );
        let idle = end - checker.end;
        let _ = if idle <= 0.0 {
            writeln!(out, "done last, after {}", duration(end))
        } else {
            writeln!(
                out,
                "done after {}, then {} ({}) with nothing to do",
                duration(checker.end),
                duration(idle),
                percent(idle, end)
            )
        };
    }
    let idle_share = lanes.idle_share();
    let _ = writeln!(
        out,
        "\nTogether, the checkers had nothing to do for {} of the time.",
        percent(idle_share, 1.0)
    );
    if let Some(last) = lanes.last()
        && idle_share >= IDLE_SHARE
    {
        let mut files: Vec<_> = last.files.iter().collect();
        files.sort_by(|a, b| b.duration.total_cmp(&a.duration));
        let _ = writeln!(
            out,
            "\nThe others waited for checker {}. What took it the longest:\n",
            last.id
        );
        for file in files.iter().take(MAX_FILES) {
            let _ = writeln!(
                out,
                "- {} {} ({} of all the time)",
                duration(file.duration),
                paths.show(&file.path),
                percent(file.duration, end)
            );
        }
        let _ = writeln!(
            out,
            "\nA file can't be divided, so a slow one keeps everyone waiting. Making those faster, or splitting them up, helps more than anything else here."
        );
    }

    if !lanes.repeated.is_empty() {
        let again: usize = lanes.repeated.iter().map(|repeated| repeated.again).sum();
        let _ = writeln!(
            out,
            "\n## What was made more than once\n\nThe checkers don't share types: each one makes all that it needs. That's {} types that another checker had made already, out of the ones that are declared somewhere:\n",
            count(again as u64)
        );
        for repeated in lanes.repeated.iter().take(MAX_PACKAGES) {
            let _ = writeln!(
                out,
                "- {}: {} types, {} of them again",
                repeated.package.as_deref().unwrap_or("not from a package"),
                count(repeated.types as u64),
                count(repeated.again as u64)
            );
        }
        if lanes.repeated.len() > MAX_PACKAGES {
            let _ = writeln!(out, "- … {} more", lanes.repeated.len() - MAX_PACKAGES);
        }
        let _ = writeln!(
            out,
            "\nA type that's expensive to make is paid for in every checker that needs it, so those are the ones to look at with `findings` and `inspect`."
        );
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{checkers::tests::lanes, mcp::bench::Metrics};
    use std::path::PathBuf;

    #[test]
    fn says_what_keeps_the_others_waiting() {
        let metrics = |check: f64, types: u64| Metrics {
            check,
            types,
            ..Metrics::default()
        };
        let project = Project {
            root: PathBuf::from("/"),
            tsconfig: PathBuf::from("/tsconfig.json"),
        };
        let report = |parallel: f64| {
            let checkers = Checkers {
                lanes: lanes(),
                single: metrics(3.0, 1000),
                parallel: metrics(parallel, 2500),
            };
            report(&checkers, &project, &Paths(PathBuf::from("/")))
        };
        let text = report(1.0);
        for expected in [
            "| check time | 3.00s | 1.00s |",
            "| types | 1,000 | 2,500 |",
            "**3.0 times as fast**",
            "- Checker 0: 1 files, 4 types, done after 20ms, then 80ms (80%) with nothing to do",
            "- Checker 1: 2 files, 3 types, done last, after 100ms",
            "nothing to do for 60% of the time",
            "- 80ms b.ts (80% of all the time)",
            "- zod: 3 types, 1 of them again",
        ] {
            assert!(text.contains(expected), "{expected}\n{text}");
        }
        assert!(report(3.0).contains("they don't help here"));
    }
}
