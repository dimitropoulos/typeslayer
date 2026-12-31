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

/// The only way to start it here, so that a test is never counted as someone who uses it
fn program(directory: &Path, data: &Path) -> Command {
    let mut command = Command::new(env!("CARGO_BIN_EXE_typeslayer-cli"));
    command
        .current_dir(directory)
        .env("TYPESLAYER_DATA_DIR", data)
        .env("TYPESLAYER_DISABLE_ANALYTICS", "true")
        // these tests run in a pull request too, and that's not what they're about
        .env_remove("GITHUB_REPOSITORY")
        .env_remove("GITHUB_SERVER_URL")
        .stdin(Stdio::null());
    command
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
        program(&self.root(), &self.dir.path().join("data"))
            .args(arguments)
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

/// It's in the log of the computer, also if it isn't sent
#[test]
fn records_what_it_did_without_names() {
    let Some(project) = Project::new(&[("secret.ts", TOO_LARGE)]) else {
        return;
    };
    let last_event = || -> Value {
        let log = project.dir.path().join("data/events.ndjson");
        let log = std::fs::read_to_string(log).unwrap();
        serde_json::from_str(log.lines().last().unwrap()).unwrap()
    };

    project.fails(1, &["check"]);
    let event = last_event();
    assert_eq!(event["name"], "cli_command_success");
    assert_eq!(event["data"]["command"], "check");
    let check = &event["data"]["check"];
    assert_eq!(check["passed"], false);
    assert_eq!(
        check["limits"],
        serde_json::json!({ "checkCrossProductUnion": 1 })
    );
    assert!(check["typeCount"].as_u64() > Some(0));
    assert!(!event.to_string().contains("secret"), "{event}");

    project.succeeds(&["benchmark"]);
    assert_eq!(last_event()["data"]["benchmark"]["number"], 1);

    project.fails(2, &["inspect", "secret.tsx"]);
    let event = last_event();
    assert_eq!(event["name"], "cli_command_fail");
    assert!(!event.to_string().contains("secret"), "{event}");

    // with this flag there's no trace of it at all, wherever it is
    project.succeeds(&["--disable-analytics", "guide"]);
    project.succeeds(&["guide", "--disable-analytics"]);
    assert_eq!(last_event(), event);
}

#[test]
fn check_finds_what_the_compiler_hides() {
    let Some(project) = Project::new(&[("large.ts", TOO_LARGE)]) else {
        return;
    };
    let found = project.fails(1, &["check"]);
    assert!(found.contains("the compiler gave up once"), "{found}");
    // the compiler doesn't say where, but that's where the comment is
    assert!(found.contains("large.ts:3"), "{found}");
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

/// Many different types from one generic one
fn many_types(n: usize) -> String {
    let mut code = String::from(
        "type Deep<T, N extends number, A extends unknown[] = []> = A[\"length\"] extends N ? T : { value: Deep<T, N, [...A, T]> };\n",
    );
    for i in 0..n {
        code += &format!(
            "export const v{i} = null as unknown as Deep<{i}, 20>;\nexport const w{i}: Deep<{i}, 20> = v{i};\n"
        );
    }
    code
}

#[test]
fn check_compares_with_a_baseline() {
    let Some(project) = Project::new(&[("src/many.ts", &many_types(20))]) else {
        return;
    };
    let compared = [
        "check",
        "--baseline",
        "results/base.json",
        "--markdown",
        "report.md",
    ];
    // the first time there's nothing yet
    let output = project.run(&[&compared[..], &["--save", "results/base.json"]].concat());
    assert!(output.status.success(), "{output:?}");
    let stderr = String::from_utf8_lossy(&output.stderr).into_owned();
    assert!(stderr.contains("There's no baseline yet"), "{stderr}");
    let baseline = std::fs::read_to_string(project.root().join("results/base.json")).unwrap();
    let baseline: Value = serde_json::from_str(&baseline).unwrap();
    let results = &baseline["projects"][0];
    // it has to work on another computer
    assert_eq!(results["tsconfig"], "tsconfig.json");
    assert!(
        results["typesByOrigin"]["src/many.ts"].as_u64() > Some(0),
        "{results}"
    );

    // it's exactly the same every time
    let same = project.succeeds(&compared);
    for metric in ["Instantiations", "Types"] {
        let line = same.lines().find(|line| line.contains(metric)).unwrap();
        assert!(line.ends_with("(the same)"), "{same}");
    }

    project.write("src/many.ts", &many_types(2_000));
    let more = project.fails(1, &compared);
    assert!(more.contains("That's too much, the most is +10%"), "{more}");
    let report = std::fs::read_to_string(project.root().join("report.md")).unwrap();
    assert!(
        report.starts_with("### 🔴 type checking got too expensive"),
        "{report}"
    );
    assert!(report.contains("- `src/many.ts`: +"), "{report}");

    // somebody decided that it's worth it
    project.write(
        "typeslayer.toml",
        "[check.max-increase]\ninstantiations = false\ntypes = false\n",
    );
    project.succeeds(&compared);
    // an option counts more
    project.fails(1, &[&compared[..], &["--max-increase", "10%"]].concat());
    project.write("typeslayer.toml", "[check.max]\ntypes = 1_000\n");
    let more = project.fails(1, &["check"]);
    assert!(
        more.contains("That's too much, the most is 1,000"),
        "{more}"
    );
    project.write("typeslayer.toml", "[check]\nmaximum = 1\n");
    let error = project.fails(2, &["check"]);
    assert!(error.contains("typeslayer.toml"), "{error}");
    assert!(error.contains("maximum"), "{error}");
}

#[test]
fn check_can_only_fail_for_what_is_new() {
    let Some(project) = Project::new(&[("src/large.ts", TOO_LARGE)]) else {
        return;
    };
    project.fails(1, &["check", "--save", "base.json"]);
    let only_new = ["check", "--baseline", "base.json"];
    project.fails(1, &[&only_new[..], &["--only-new=false"]].concat());
    let known = project.succeeds(&only_new);
    assert!(known.contains("didn't give up on anything new"), "{known}");
    assert!(
        known.contains("in the baseline too: checkCrossProductUnion (1)"),
        "{known}"
    );

    project.write("src/another.ts", TOO_LARGE);
    let arguments = [&only_new[..], &["--annotate", "--code-quality", "q.json"]].concat();
    let found = project.fails(1, &arguments);
    assert!(found.contains("src/another.ts"), "{found}");
    assert!(!found.contains("src/large.ts"), "{found}");
    assert_eq!(found.matches("::error file=src/another.ts").count(), 1);
    // GitLab finds out what's new by itself
    let quality = std::fs::read_to_string(project.root().join("q.json")).unwrap();
    let quality: Value = serde_json::from_str(&quality).unwrap();
    assert_eq!(quality.as_array().unwrap().len(), 2);

    // Otherwise a CI could never start with it: GitLab only keeps what a job made if the job was fine.
    let missing = [
        "check",
        "--baseline",
        "nowhere.json",
        "--markdown",
        "first.md",
    ];
    let first = project.succeeds(&missing);
    assert!(first.contains("because there's no baseline yet"), "{first}");
    let report = std::fs::read_to_string(project.root().join("first.md")).unwrap();
    assert!(
        report.starts_with("### 🟡 the compiler gave up twice"),
        "{report}"
    );

    // what the GitHub App gets
    let arguments = [&only_new[..], &["--github-app", "app.json"]].concat();
    project.fails(1, &arguments);
    let app = std::fs::read_to_string(project.root().join("app.json")).unwrap();
    let app: Value = serde_json::from_str(&app).unwrap();
    assert_eq!(app["format"], 1);
    assert_eq!(app["ok"], false);
    assert_eq!(app["fine"], false);
    assert_eq!(app["comment"], "problems");
    assert_eq!(app["annotations"].as_array().unwrap().len(), 1);
    assert_eq!(app["annotations"][0]["path"], "src/another.ts");
    let title = app["title"].as_str().unwrap();
    let report = app["report"].as_str().unwrap();
    assert!(report.starts_with(&format!("### {title}")), "{report}");

    let error = project.fails(2, &["check", "--only-new"]);
    assert!(error.contains("--baseline"), "{error}");
}

#[test]
fn check_takes_several_projects() {
    let Some(project) = Project::new(&[
        (
            "b/tsconfig.json",
            r#"{ "compilerOptions": { "types": [] } }"#,
        ),
        ("b/fine.ts", "export const fine = 1;\n"),
        (
            "a/tsconfig.json",
            r#"{ "compilerOptions": { "types": [] } }"#,
        ),
        ("a/fine.ts", "export const fine = 1;\n"),
    ]) else {
        return;
    };
    let results = project.json(&["check", "b", "a", "a/tsconfig.json", "--json"]);
    let projects: Vec<&str> = results["projects"]
        .as_array()
        .unwrap()
        .iter()
        .map(|project| project["tsconfig"].as_str().unwrap())
        .collect();
    assert_eq!(projects, ["a/tsconfig.json", "b/tsconfig.json"]);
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
    let found = project.succeeds(&["findings", "source_unionTypes", "--limit", "1"]);
    assert!(found.contains("source_unionTypes"), "{found}");
    let found = project.succeeds(&["treemap"]);
    // not the files, because one that took no time at all isn't shown on its own
    assert!(found.contains("**src/** (2 files)"), "{found}");
    for command in ["files", "why"] {
        let found = project.succeeds(&[command, "src/box.ts"]);
        assert!(found.contains("src/box.ts"), "{found}");
        assert!(found.contains("`include` of the tsconfig"), "{found}");
    }
    let found = project.succeeds(&["checkers"]);
    assert!(found.contains("## Who had to wait"), "{found}");
    assert!(found.contains("`findings` and `inspect`"), "{found}");
    let found = project.succeeds(&["checkers", "--json"]);
    let found: serde_json::Value = serde_json::from_str(&found).unwrap();
    assert!(found["single"]["check"].is_number(), "{found}");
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

/// Those are read with content mappers, see `contentMappers` in their tsconfigs
#[test]
fn checks_vue_and_svelte() {
    for (name, line) in [("vue", 6), ("svelte", 2)] {
        let root = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join(format!("../../testbed/{name}"));
        if !root.join("node_modules/typescript").exists() {
            // the dependencies aren't installed
            continue;
        }
        let data = TempDir::new();
        let run = |arguments: &[&str]| {
            let output = program(&root, data.path())
                .args(arguments)
                .output()
                .unwrap();
            let stdout = String::from_utf8(output.stdout).unwrap();
            let stderr = String::from_utf8(output.stderr).unwrap();
            (output.status.code(), stdout, stderr)
        };
        let component = format!("src/Counter.{name}");

        let (code, stdout, stderr) = run(&["check", "--json"]);
        assert_eq!(code, Some(1), "{name}: {stdout}{stderr}");
        let results: Value = serde_json::from_str(&stdout).unwrap();
        let project = &results["projects"][0];
        assert_eq!(project["typeErrors"], 0, "{name}: {stdout}");
        let hit = &project["limits"][0];
        assert_eq!(hit["limit"], "checkCrossProductUnion", "{name}: {stdout}");
        assert_eq!(hit["path"], component, "{name}: {stdout}");
        // the compiler only knows it for the code that the mapper made
        assert_eq!(hit["line"], Value::Null, "{name}: {stdout}");

        let (code, stdout, stderr) = run(&["benchmark"]);
        assert_eq!(code, Some(0), "{name}: {stdout}{stderr}");
        assert!(stdout.contains(&component), "{name}: {stdout}");

        let (code, stdout, stderr) = run(&["inspect", "CounterProps"]);
        assert_eq!(code, Some(0), "{name}: {stdout}{stderr}");
        let declaration = format!("{component}:{line}");
        assert!(stdout.contains(&declaration), "{name}: {stdout}");
    }
}
