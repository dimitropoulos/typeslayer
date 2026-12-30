//! These run the program like someone does, with a real compiler: the one that this repository uses itself.

use serde_json::Value;
use std::{
    path::{Path, PathBuf},
    process::{Command, Output, Stdio},
};
use typeslayer_core::utils::tests::TempDir;

struct Project {
    dir: TempDir,
}

/// 1,000,000 combinations, when the limit is 100,000. The comment hides the error, so `tsc` is happy.
const TOO_LARGE: &str = "type D = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;
type Ten = `${D}${D}${D}`;
// @ts-expect-error
export type All = `${Ten}${Ten}`;
";

#[cfg(unix)]
fn link_dir(target: &Path, link: &Path) {
    std::os::unix::fs::symlink(target, link).unwrap();
}

/// A junction, because not everyone is allowed to make symlinks on Windows
#[cfg(windows)]
fn link_dir(target: &Path, link: &Path) {
    let target = target.to_string_lossy();
    let output = Command::new("cmd")
        .args(["/c", "mklink", "/J"])
        .arg(link)
        // `mklink` doesn't know the kind of path that `canonicalize` returns
        .arg(target.trim_start_matches(r"\\?\"))
        .output()
        .unwrap();
    assert!(output.status.success(), "{output:?}");
}

impl Project {
    /// `None` when the dependencies aren't installed
    fn new(files: &[(&str, &str)]) -> Option<Self> {
        let typescript = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("../typeslayer/node_modules/typescript")
            .canonicalize()
            .ok()?;
        let project = Self {
            dir: TempDir::new(),
        };
        let modules = project.root().join("node_modules");
        std::fs::create_dir_all(&modules).unwrap();
        link_dir(&typescript, &modules.join("typescript"));
        project.write(
            "tsconfig.json",
            r#"{ "compilerOptions": { "strict": true, "noEmit": true, "types": [] } }"#,
        );
        for (name, contents) in files {
            project.write(name, contents);
        }
        Some(project)
    }

    fn root(&self) -> PathBuf {
        self.dir.path().join("project")
    }

    fn write(&self, name: &str, contents: &str) {
        let path = self.root().join(name);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, contents).unwrap();
    }

    fn run(&self, arguments: &[&str]) -> Output {
        Command::new(env!("CARGO_BIN_EXE_typeslayer-cli"))
            .args(arguments)
            .current_dir(self.root())
            .env("TYPESLAYER_DATA_DIR", self.dir.path().join("data"))
            .stdin(Stdio::null())
            .output()
            .unwrap()
    }

    fn succeeds(&self, arguments: &[&str]) -> String {
        let output = self.run(arguments);
        assert!(output.status.success(), "{arguments:?}: {output:?}");
        String::from_utf8(output.stdout).unwrap()
    }

    fn fails(&self, code: i32, arguments: &[&str]) -> String {
        let output = self.run(arguments);
        assert_eq!(output.status.code(), Some(code), "{output:?}");
        String::from_utf8(output.stdout).unwrap() + &String::from_utf8(output.stderr).unwrap()
    }

    fn json(&self, arguments: &[&str]) -> Value {
        serde_json::from_str(&self.succeeds(arguments)).unwrap()
    }
}

#[test]
fn check_finds_what_the_compiler_hides() {
    let Some(project) = Project::new(&[("large.ts", TOO_LARGE)]) else {
        return;
    };
    let found = project.fails(1, &["check"]);
    assert!(found.contains("the compiler gave up once"), "{found}");
    assert!(found.contains("large.ts"), "{found}");
    assert!(
        found.contains("checkCrossProductUnion (size: 1,000,000)"),
        "{found}"
    );
    assert!(found.contains("doesn't report an error"), "{found}");

    let allowed = ["check", "--allow", "checkCrossProductUnion", "--json"];
    let allowed = project.json(&allowed);
    assert_eq!(allowed["ok"], true);
    assert_eq!(allowed["projects"][0]["limits"][0]["fails"], false);

    // the same, with a trace that's there already
    let traces = project.dir.path().join("traces");
    let traces = traces.to_str().unwrap();
    let compiler = project.root().join("node_modules/typescript/bin/tsc");
    let output = Command::new("node")
        .arg(compiler)
        .args(["--generateTrace", traces])
        .current_dir(project.root())
        .output()
        .unwrap();
    assert!(output.status.success(), "{output:?}");
    project.fails(1, &["check", "--trace", traces]);
    let result = project.json(&["analyze-trace", traces]);
    let hits = &result["depthLimits"]["checkCrossProductUnion_DepthLimit"];
    assert_eq!(hits[0]["args"]["size"], 1_000_000);

    project.write("large.ts", "export const fine = 1;\n");
    let found = project.succeeds(&["check"]);
    assert!(
        found.contains("the compiler didn't give up on anything"),
        "{found}"
    );
    // nothing is left of the compiler's files, which can be huge
    let sessions = project.dir.path().join("data/cli");
    let left = std::fs::read_dir(sessions)
        .unwrap()
        .flatten()
        .flat_map(|session| std::fs::read_dir(session.path()).unwrap())
        .count();
    assert_eq!(left, 0);
}

#[test]
fn check_follows_references() {
    let Some(project) = Project::new(&[
        (
            "tsconfig.json",
            r#"{ "files": [], "references": [{ "path": "./a" }, { "path": "./b" }] }"#,
        ),
        (
            "a/tsconfig.json",
            r#"{ "compilerOptions": { "composite": true, "types": [] } }"#,
        ),
        ("a/fine.ts", "export const fine = 1;\n"),
        (
            "b/tsconfig.json",
            r#"{ "compilerOptions": { "composite": true, "types": [] }, "references": [{ "path": "../a" }] }"#,
        ),
        ("b/large.ts", TOO_LARGE),
    ]) else {
        return;
    };
    let found = project.fails(1, &["check"]);
    let projects: Vec<&str> = found
        .lines()
        .filter(|line| line.contains("tsconfig.json: "))
        .collect();
    assert_eq!(projects.len(), 2, "{found}");
    assert!(found.contains("b/large.ts"), "{found}");
}

/// The compiler does this for every type like it, so there's nothing wrong with the project.
#[test]
fn check_accepts_recursive_types() {
    let Some(project) = Project::new(&[(
        "recursive.ts",
        "interface A<T> { value: T; next: A<A<T>> }
interface B<T> { value: T; next: B<B<T>> }
declare const a: A<string>;
export const b: B<string> = a;
",
    )]) else {
        return;
    };
    let found = project.succeeds(&["check"]);
    assert!(
        found.contains("and allowed: recursiveTypeRelatedTo ("),
        "{found}"
    );
    let found = project.fails(1, &["check", "--strict"]);
    // the line is only there if it was slow enough to be in the trace
    assert!(found.contains("recursive.ts"), "{found}");
}

#[test]
fn check_says_when_it_could_not_check() {
    let Some(project) = Project::new(&[]) else {
        return;
    };
    let error = project.fails(2, &["check"]);
    assert!(error.contains("no files to check"), "{error}");
    let error = project.fails(2, &["check", "nowhere"]);
    assert!(error.contains("doesn't exist"), "{error}");
}

#[test]
fn remembers_the_last_benchmark() {
    let Some(project) = Project::new(&[
        ("src/large.ts", TOO_LARGE),
        (
            "src/box.ts",
            "export interface Box<T> { value: T }\nexport const box: Box<string> = { value: \"a\" };\n",
        ),
    ]) else {
        return;
    };
    let error = project.fails(2, &["inspect", "src/box.ts"]);
    assert!(error.contains("Run `benchmark` first"), "{error}");
    let error = project.fails(2, &["bug-report"]);
    assert!(error.contains("there hasn't been one yet"), "{error}");

    let report = project.succeeds(&["benchmark"]);
    assert!(
        report.contains("# Benchmark 1 (the baseline): tsconfig.json"),
        "{report}"
    );
    assert!(!report.contains(": true`"), "{report}");

    // every one of these is another process
    let found = project.succeeds(&["inspect", "Box"]);
    assert!(found.contains("src/box.ts:1"), "{found}");
    let found = project.succeeds(&["awards", "source_unionTypes", "--limit", "1"]);
    assert!(found.contains("source_unionTypes"), "{found}");
    let found = project.succeeds(&["treemap"]);
    assert!(found.contains("box.ts"), "{found}");
    let found = project.succeeds(&[
        "query",
        "SELECT count(*) AS boxes FROM type WHERE name = 'Box'",
    ]);
    assert!(found.contains("boxes"), "{found}");
    let zip = project.dir.path().join("report.zip");
    let found = project.succeeds(&["bug-report", "--output", zip.to_str().unwrap()]);
    assert!(found.contains("report.zip"), "{found}");
    assert!(zip.metadata().unwrap().len() > 0);

    let second = project.json(&["benchmark", "--json"]);
    assert_eq!(second["number"], 2);
    assert_eq!(second["baseline"]["number"], 1);
    assert!(second["metrics"]["types"].as_u64().unwrap() > 0);
    let outputs = PathBuf::from(second["outputsDirectory"].as_str().unwrap());
    assert!(outputs.join("trace.json").is_file());
    // only the last one is kept
    assert!(!outputs.with_file_name("1").exists());
    let third = project.json(&["benchmark", "--json", "--new-baseline"]);
    assert_eq!(third["baseline"], Value::Null);
}

#[test]
fn sends_no_feedback_without_someone_who_agrees() {
    let Some(project) = Project::new(&[]) else {
        return;
    };
    let arguments = [
        "feedback",
        "--goal",
        "test",
        "--outcome",
        "not-solved",
        "--did-not-work",
        "this",
    ];
    let shown = project.fails(2, &arguments);
    assert!(shown.contains("What didn't work: this"), "{shown}");
    assert!(shown.contains("Nothing was sent."), "{shown}");
    let error = project.fails(2, &arguments[..5]);
    assert!(error.contains("no feedback in it yet"), "{error}");
    assert!(error.contains("`--did-not-work`"), "{error}");
}
