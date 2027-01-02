//! Has the compiler write its files, and reads them
use crate::{
    app_data::{AppData, old_config::TRANSLATED_TSCONFIG},
    checkers::CHECKERS_FILENAME,
    file_reasons::{EXPLAIN_FLAGS, FILE_REASONS_FILENAME, take_file_reasons},
    mcp::bench::parse_errors,
    process_controller::{CommandOutput, ProcessController},
    utils::make_cli_arg,
    validate::{
        compiler_outputs::{normalize_compiler_outputs, remove_compiler_outputs},
        pprof::{find_cpu_pprof, pprof_to_cpuprofile},
        trace_json::{TRACE_JSON_FILENAME, TraceEvent, load_trace_json},
        types_json::{TYPES_JSON_FILENAME, TypesJsonSchema, load_types_json, restore_paths},
        utils::CPU_PROFILE_FILENAME,
    },
};
use std::{path::Path, time::Duration};
use tokio::fs;
use tracing::{debug, info};

/// What the compiler reported in the run that the outputs are from
pub const TYPE_ERRORS_FILENAME: &str = "type_errors.json";

/// The type errors that it finished with, if that's all that's wrong. It checks everything anyway, so what it measured is as good
/// as without them. With a mistake in the configuration or the syntax it doesn't get to that, and then the trace says so, see
/// [`was_checked`].
pub fn only_type_errors(output: &CommandOutput) -> Option<Vec<String>> {
    // when it crashes, that's the same exit code
    let is_crash = ["panic:", "fatal error:", "Error:"]
        .iter()
        .any(|sign| output.stderr.contains(sign));
    if is_crash || !matches!(output.status.code(), Some(1 | 2)) {
        return None;
    }
    Some(parse_errors(&output.stdout)).filter(|errors| !errors.is_empty())
}

/// If the compiler got as far as checking types
pub fn was_checked(trace: &[TraceEvent]) -> bool {
    trace
        .iter()
        .any(|event| matches!(event, TraceEvent::CheckSourceFile { .. }))
}

/// Where the compiler puts its profiles, until they're converted
const PPROF_DIRECTORY: &str = "pprof";

fn file_size(path: &Path) -> Result<usize, String> {
    std::fs::metadata(path)
        .map(|meta| meta.len() as usize)
        .map_err(|e| format!("Expected file at {path:?}: {e}"))
}

async fn run_blocking<T: Send + 'static>(
    f: impl FnOnce() -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    tokio::task::spawn_blocking(f)
        .await
        .map_err(|e| e.to_string())?
}

// Async helper to validate outputs in outputs_dir and return parsed results
pub async fn validate_types_and_trace_async(
    outputs_dir: &str,
) -> Result<((TypesJsonSchema, usize), (Vec<TraceEvent>, usize)), String> {
    let types_path = Path::new(outputs_dir).join(TYPES_JSON_FILENAME.trim_start_matches('/'));
    let types_json_size = file_size(&types_path)?;

    let trace_path = Path::new(outputs_dir).join(TRACE_JSON_FILENAME.trim_start_matches('/'));
    let trace_json_size = file_size(&trace_path)?;

    // Read/parse concurrently
    let (types_res, trace_res) = tokio::join!(
        load_types_json(types_path.clone()),
        load_trace_json(trace_path.clone())
    );

    let mut types = types_res.map_err(|e| {
        format!(
            "[init_types_json] types.json validation failed: {e}\nExpected file at: {types_path:?}",
        )
    })?;
    let trace = trace_res.map_err(|e| {
        format!(
            "[init_trace_json] trace.json validation failed: {e}\nExpected file at: {trace_path:?}",
        )
    })?;
    restore_paths(&mut types, &trace);
    debug!(
        "[validate_types_and_trace_async] Loaded types.json ({} types) and trace.json ({} events)",
        types.len(),
        trace.len()
    );
    Ok(((types, types_json_size), (trace, trace_json_size)))
}

/// Has the compiler write a `types.json` and `trace.json` to the outputs directory.
/// The second result is about whether those could be made, which isn't expected to work if the compiler failed.
pub async fn run_generate_trace(
    app_data: &AppData,
    process_controller: &ProcessController,
) -> Result<(CommandOutput, Result<(), String>), String> {
    let outputs_dir = app_data.outputs_dir();
    let flag = make_cli_arg("--generateTrace", &outputs_dir.to_string_lossy());

    // so that they can't be mistaken for the outputs of this run
    let dir_to_clean = outputs_dir.clone();
    let reasons_path = outputs_dir.join(FILE_REASONS_FILENAME);
    let _ = fs::remove_file(&reasons_path).await;
    let _ = fs::remove_file(outputs_dir.join(CHECKERS_FILENAME)).await;
    let _ = fs::remove_file(outputs_dir.join(TRANSLATED_TSCONFIG)).await;
    run_blocking(move || remove_compiler_outputs(&dir_to_clean)).await?;

    let mut command_output = app_data
        .call_typescript(process_controller, format!("{flag} {EXPLAIN_FLAGS}"))
        .await?;

    // Nobody wants to see these in between the errors
    let stdout = std::mem::take(&mut command_output.stdout);
    let project_root = app_data.project_root.clone();
    command_output.stdout = run_blocking(move || {
        let (files, rest) = take_file_reasons(&stdout, &project_root);
        if !files.is_empty() {
            let json = serde_json::to_vec(&files).map_err(|e| e.to_string())?;
            std::fs::write(&reasons_path, json)
                .map_err(|e| format!("Failed to write {reasons_path:?}: {e}"))?;
        }
        Ok(rest)
    })
    .await?;

    let normalized = run_blocking(move || normalize_compiler_outputs(&outputs_dir)).await;
    Ok((command_output, normalized))
}

/// How long a trace with the full names of types can take, after only checking took this long
fn patience(checking: Duration) -> Duration {
    Duration::from_secs(10) + checking * 5
}

/// Like `run_generate_trace`, but it doesn't insist on the full names of types. There are projects where the compiler needs
/// more memory for a single one of them than most computers have, and checking them takes seconds.
pub async fn run_generate_trace_in_time(
    app_data: &AppData,
    process_controller: &ProcessController,
    checking: Option<Duration>,
) -> Result<(CommandOutput, Result<(), String>), String> {
    let Some(checking) = checking.filter(|_| app_data.has_full_names()) else {
        return run_generate_trace(app_data, process_controller).await;
    };
    let in_full = run_generate_trace(app_data, process_controller);
    match tokio::time::timeout(patience(checking), in_full).await {
        Ok(result) => result,
        Err(_) => {
            info!("[run_generate_trace_in_time] again, without the full names of types");
            run_generate_trace(&app_data.without_full_names(), process_controller).await
        }
    }
}

async fn remove_dir_if_exists(dir: &Path) -> Result<(), String> {
    match fs::remove_dir_all(dir).await {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => {
            Err(format!("Failed to remove {dir:?}: {e}"))
        }
        _ => Ok(()),
    }
}

/// Has the compiler write a `.cpuprofile` to the outputs directory.
pub async fn run_generate_cpu_profile(
    app_data: &AppData,
    process_controller: &ProcessController,
) -> Result<(), String> {
    let outputs_path = app_data.outputs_dir();
    let generation_path = outputs_path.join(CPU_PROFILE_FILENAME);
    let pprof_dir = outputs_path.join(PPROF_DIRECTORY);

    // every run adds more files
    remove_dir_if_exists(&pprof_dir).await?;
    fs::create_dir_all(&pprof_dir)
        .await
        .map_err(|e| format!("Failed to create {pprof_dir:?}: {e}"))?;
    let flag = make_cli_arg("--pprofDir", &pprof_dir.to_string_lossy());

    let output = app_data.call_typescript(process_controller, flag).await?;
    let has_type_errors = only_type_errors(&output).is_some();
    let CommandOutput {
        status,
        stdout,
        stderr,
    } = output;

    if !status.success() && !has_type_errors {
        return Err(format!(
            "generate CPU profile failed:\nSTDOUT:\n{stdout}\nSTDERR:\n{stderr}"
        ));
    }

    let pprof_dir_for_closure = pprof_dir.clone();
    run_blocking(move || {
        let path = find_cpu_pprof(&pprof_dir_for_closure)?;
        let pprof = std::fs::read(&path).map_err(|e| format!("Failed to read {path:?}: {e}"))?;
        std::fs::write(&generation_path, pprof_to_cpuprofile(&pprof)?)
            .map_err(|e| format!("Failed to write {generation_path:?}: {e}"))
    })
    .await?;
    remove_dir_if_exists(&pprof_dir).await
}

/// These run a real compiler: the one that this repository uses itself.
#[cfg(test)]
pub mod tests {
    use super::*;
    use crate::{
        analyze_trace::analyze_trace,
        app_data::{AppMode, command::PackageManager, settings::Settings},
        layercake::{LayerCake, LayerCakeInitArgs, Source},
        utils::{CONFIG_FILENAME, OUTPUTS_DIRECTORY, tests::TempDir},
    };
    use std::path::PathBuf;

    pub fn app_data(project_root: &Path, data_dir: &Path) -> AppData {
        AppData {
            project_root: project_root.to_path_buf(),
            types_json: vec![],
            trace_json: vec![],
            analyze_trace: None,
            cpu_profile: None,
            type_errors: vec![],
            tsconfig_paths: vec![],
            selected_tsconfig: Some(project_root.join("tsconfig.json")),
            package_manager: PackageManager::NPM,
            project_compiler: false,
            settings: Settings::default(),
            verbose: false,
            cake: LayerCake::new(LayerCakeInitArgs {
                config_filename: CONFIG_FILENAME,
                precedence: [Source::Env, Source::Flag, Source::File],
                env_prefix: "TYPESLAYER_",
            }),
            type_graph: None,
            data_dir: data_dir.to_path_buf(),
            outputs_dir: data_dir.join(OUTPUTS_DIRECTORY),
            platform: String::new(),
            version: String::new(),
            session_id: String::new(),
            mode: AppMode::CLI,
        }
    }

    #[cfg(unix)]
    fn link_dir(target: &Path, link: &Path) {
        std::os::unix::fs::symlink(target, link).unwrap();
    }

    /// A junction, because not everyone is allowed to make symlinks on Windows
    #[cfg(windows)]
    fn link_dir(target: &Path, link: &Path) {
        let target = target.to_string_lossy();
        let output = std::process::Command::new("cmd")
            .args(["/c", "mklink", "/J"])
            .arg(link)
            // `mklink` doesn't know the kind of path that `canonicalize` returns
            .arg(target.trim_start_matches(r"\\?\"))
            .output()
            .unwrap();
        assert!(output.status.success(), "{output:?}");
    }

    /// `None` when the dependencies aren't installed
    pub fn project() -> Option<TempDir> {
        let typescript = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("../typeslayer/node_modules/typescript")
            .canonicalize()
            .ok()?;
        let dir = TempDir::new();
        let write = |name: &str, contents: &str| {
            std::fs::write(dir.path().join(name), contents).unwrap();
        };
        std::fs::create_dir(dir.path().join("node_modules")).unwrap();
        link_dir(
            &typescript,
            &dir.path().join("node_modules").join("typescript"),
        );
        write(
            "tsconfig.json",
            r#"{ "compilerOptions": { "strict": true, "types": [] } }"#,
        );
        for name in ["one", "two", "three"] {
            write(
                &format!("{name}.ts"),
                &format!(
                    "export type Slay_{name}<T> = T extends string ? {{ {name}: T }} : never;\nexport const {name}: Slay_{name}<\"demon\"> = {{ {name}: \"demon\" }};\n"
                ),
            );
        }
        Some(dir)
    }

    async fn generate(app_data: &AppData) -> (TypesJsonSchema, Vec<TraceEvent>) {
        let (output, normalized) = run_generate_trace(app_data, &ProcessController::new())
            .await
            .unwrap();
        assert!(
            output.status.success(),
            "{}{}",
            output.stdout,
            output.stderr
        );
        normalized.unwrap();

        let outputs_dir = app_data.outputs_dir();
        let ((types, _), (trace, _)) =
            validate_types_and_trace_async(&outputs_dir.to_string_lossy())
                .await
                .unwrap();
        // types are looked up by their position
        assert!(types.iter().enumerate().all(|(index, t)| t.id == index));
        for name in ["Slay_one", "Slay_two", "Slay_three"] {
            assert!(
                types.iter().any(|t| t.symbol_name.as_deref() == Some(name)),
                "{name} is missing"
            );
        }
        // every relationship has to lead somewhere
        for link in types.iter().flat_map(|t| t.get_relationships()) {
            assert!(link.target > 0 && link.target < types.len(), "{link:?}");
        }
        analyze_trace(&outputs_dir.to_string_lossy(), None).unwrap();
        (types, trace)
    }

    #[tokio::test]
    async fn generates_a_trace() {
        let Some(project) = project() else { return };
        let data_dir = TempDir::new();
        let mut app_data = app_data(project.path(), data_dir.path());
        let (types_of_one, _) = generate(&app_data).await;

        // the user can still choose to have more checkers
        app_data.settings.extra_tsc_flags += " --checkers 3";
        let (types_of_three, trace) = generate(&app_data).await;
        assert!(types_of_three.len() > types_of_one.len());
        let checked_files = trace
            .iter()
            .filter(|event| event.name() == "checkSourceFile")
            .count();
        assert!(checked_files > 6);

        let mut files: Vec<_> = std::fs::read_dir(app_data.outputs_dir())
            .unwrap()
            .map(|entry| entry.unwrap().file_name().into_string().unwrap())
            .collect();
        files.sort();
        assert_eq!(
            files,
            [
                "analyze-trace.json",
                FILE_REASONS_FILENAME,
                "trace.json",
                "types.json"
            ]
        );
    }

    #[tokio::test]
    async fn generates_a_cpu_profile() {
        let Some(project) = project() else { return };
        let data_dir = TempDir::new();
        let app_data = app_data(project.path(), data_dir.path());

        run_generate_cpu_profile(&app_data, &ProcessController::new())
            .await
            .unwrap();

        let outputs_dir = app_data.outputs_dir();
        let profile = std::fs::read(outputs_dir.join(CPU_PROFILE_FILENAME)).unwrap();
        let profile: serde_json::Value = serde_json::from_slice(&profile).unwrap();
        assert!(
            profile["nodes"]
                .as_array()
                .is_some_and(|nodes| !nodes.is_empty())
        );
        assert!(!outputs_dir.join(PPROF_DIRECTORY).exists());
    }

    #[tokio::test]
    async fn reports_type_errors() {
        let Some(project) = project() else { return };
        std::fs::write(
            project.path().join("wrong.ts"),
            "export const n: number = 'one';",
        )
        .unwrap();
        let data_dir = TempDir::new();
        let app_data = app_data(project.path(), data_dir.path());

        let (output, _) = run_generate_trace(&app_data, &ProcessController::new())
            .await
            .unwrap();
        assert!(!output.status.success());
        assert!(output.stdout.contains("TS2322"), "{}", output.stdout);

        // and everything else is there anyway
        let errors = only_type_errors(&output).unwrap();
        assert!(
            errors[0].starts_with("wrong.ts(1,14): error TS2322"),
            "{errors:?}"
        );
        let outputs_dir = app_data.outputs_dir().to_string_lossy().into_owned();
        let ((types, _), (trace, _)) = validate_types_and_trace_async(&outputs_dir).await.unwrap();
        assert!(was_checked(&trace) && types.len() > 1);
        run_generate_cpu_profile(&app_data, &ProcessController::new())
            .await
            .unwrap();
        assert!(app_data.outputs_dir().join(CPU_PROFILE_FILENAME).exists());
    }

    #[tokio::test]
    async fn knows_when_nothing_was_checked() {
        let Some(project) = project() else { return };
        std::fs::write(project.path().join("wrong.ts"), "export const n = ;").unwrap();
        let data_dir = TempDir::new();
        let app_data = app_data(project.path(), data_dir.path());

        let (output, normalized) = run_generate_trace(&app_data, &ProcessController::new())
            .await
            .unwrap();
        assert!(!output.status.success());
        if normalized.is_ok() {
            let outputs_dir = app_data.outputs_dir().to_string_lossy().into_owned();
            let (_, (trace, _)) = validate_types_and_trace_async(&outputs_dir).await.unwrap();
            assert!(!was_checked(&trace));
        }
    }

    #[tokio::test]
    async fn only_traces_need_full_names() {
        let Some(project) = project() else { return };
        // the full name of this type doubles with every call
        let calls = 32;
        let huge = format!("{}1{}", "double(".repeat(calls), ")".repeat(calls));
        std::fs::write(
            project.path().join("huge.ts"),
            format!(
                "const double = <T>(t: T) => ({{ x: t, y: t }});\n// @ts-expect-error\nexport const n: string = {huge};"
            ),
        )
        .unwrap();
        let data_dir = TempDir::new();
        let app_data = app_data(project.path(), data_dir.path());
        assert!(app_data.has_full_names());

        let controller = ProcessController::that_kills_descendants();
        let checked = app_data.call_typescript(&controller, String::new());
        let output = tokio::time::timeout(Duration::from_secs(30), checked)
            .await
            .expect("it to be done in time")
            .unwrap();
        assert!(output.status.success(), "{}", output.stdout);
    }

    #[tokio::test]
    async fn refuses_versions_that_are_too_old() {
        let project = TempDir::new();
        let typescript = project.path().join("node_modules/typescript");
        std::fs::create_dir_all(&typescript).unwrap();
        std::fs::write(typescript.join("package.json"), r#"{ "version": "6.0.3" }"#).unwrap();
        let data_dir = TempDir::new();
        let app_data = app_data(project.path(), data_dir.path());

        let expected = "TypeSlayer needs TypeScript 7.1 or later, and this project has 6.0.";
        let controller = ProcessController::new();
        let trace = run_generate_trace(&app_data, &controller).await;
        assert_eq!(trace.err().as_deref(), Some(expected));
        let profile = run_generate_cpu_profile(&app_data, &controller).await;
        assert_eq!(profile.err().as_deref(), Some(expected));
    }
}
