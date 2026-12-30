use crate::{
    analytics::{
        TypeSlayerEvent,
        event_analyze_trace_fail::{EventAnalyzeTraceFail, EventAnalyzeTraceFailArgs},
        event_analyze_trace_success::{EventAnalyzeTraceSuccess, EventAnalyzeTraceSuccessArgs},
        event_generate_trace_fail::{EventGenerateTraceFail, EventGenerateTraceFailArgs},
        event_generate_trace_success::{EventGenerateTraceSuccess, EventGenerateTraceSuccessArgs},
        event_type_graph_fail::{EventTypeGraphFail, EventTypeGraphFailArgs},
        event_type_graph_success::{EventTypeGraphSuccess, EventTypeGraphSuccessArgs},
    },
    analyze_trace::{
        AnalyzeTraceOptions, AnalyzeTraceResult, analyze_trace, constants::ANALYZE_TRACE_FILENAME,
    },
    app_data::AppData,
    commands::tasks::{TaskId, start_task},
    process_controller::{CommandOutput, ProcessController},
    type_graph::{TYPE_GRAPH_FILENAME, TypeGraph},
    utils::make_cli_arg,
    validate::{
        compiler_outputs::{normalize_compiler_outputs, remove_compiler_outputs},
        pprof::{find_cpu_pprof, pprof_to_cpuprofile},
        trace_json::{TRACE_JSON_FILENAME, TraceEvent, load_trace_json},
        types_json::{TYPES_JSON_FILENAME, TypesJsonSchema, load_types_json, restore_paths},
        utils::CPU_PROFILE_FILENAME,
    },
};
use std::path::Path;
use std::time::Instant;
use tauri::{AppHandle, State};
use tokio::{fs, sync::Mutex};
use tracing::{debug, error, info};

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
    tauri::async_runtime::spawn_blocking(f)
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
    run_blocking(move || remove_compiler_outputs(&dir_to_clean)).await?;

    let command_output = app_data.call_typescript(process_controller, flag).await?;

    let normalized = run_blocking(move || normalize_compiler_outputs(&outputs_dir)).await;
    Ok((command_output, normalized))
}

#[tauri::command]
pub async fn generate_trace(
    app: AppHandle,
    state: State<'_, &Mutex<AppData>>,
    process_controller: State<'_, ProcessController>,
) -> Result<(), String> {
    let _guard = start_task(app, TaskId::GenerateTrace)?;

    let mut app_data = state.lock().await;
    let outputs_dir = app_data.outputs_dir().to_string_lossy().to_string();
    let start_time = Instant::now();

    info!("[generate_trace] will write outputs under {}", outputs_dir);
    let (command_output, normalized) = run_generate_trace(&app_data, &process_controller).await?;
    let CommandOutput {
        status,
        stdout,
        stderr,
    } = command_output;
    let exit_success = status.success();

    // Check for failure via exit code or error patterns in stderr
    if !exit_success || stderr.contains("Error:") || stderr.contains("EACCES:") {
        let duration = start_time.elapsed().as_millis() as u64;

        EventGenerateTraceFail::send(
            &app_data,
            EventGenerateTraceFailArgs {
                duration,
                stdout: Some(stdout.clone()),
                stderr: Some(stderr.clone()),
            },
        )
        .await;
        return Err(format!(
            "generate trace failed:\nSTDOUT:\n{stdout}\nSTDERR:\n{stderr}"
        ));
    }
    // after the above, since that's the better explanation if there's nothing to normalize
    normalized?;

    info!("[generate_trace] Listing files in output directory: {outputs_dir}");
    if let Ok(entries) = std::fs::read_dir(&outputs_dir) {
        for entry in entries.flatten() {
            if let Ok(file_name) = entry.file_name().into_string() {
                info!("  Found file: {}", file_name);
            }
        }
    } else {
        info!("[generate_trace] Could not read outputs directory: {outputs_dir}");
    }

    let ((types, types_json_file_size), (trace, trace_json_file_size)) =
        validate_types_and_trace_async(&outputs_dir).await?;
    app_data.types_json = types;
    app_data.trace_json = trace;
    let duration = start_time.elapsed().as_millis() as u64;
    app_data.update_typeslayer_config_toml().await;
    debug!(
        "[generate_trace] cached {} types and {} trace events",
        app_data.types_json.len(),
        app_data.trace_json.len()
    );

    EventGenerateTraceSuccess::send(
        &app_data,
        EventGenerateTraceSuccessArgs {
            duration,
            stdout: Some(stdout),
            stderr: Some(stderr),
            trace_json_file_size,
            types_json_file_size,
        },
    )
    .await;

    Ok(())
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
async fn run_generate_cpu_profile(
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

    let CommandOutput {
        status,
        stdout,
        stderr,
    } = app_data.call_typescript(process_controller, flag).await?;

    if !status.success() {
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

#[tauri::command]
pub async fn generate_cpu_profile(
    app: AppHandle,
    state: State<'_, &Mutex<AppData>>,
    process_controller: State<'_, ProcessController>,
) -> Result<(), String> {
    let _guard = start_task(app, TaskId::GenerateCpuProfile)?;

    let mut app_data = state.lock().await;
    let outputs_dir = app_data.outputs_dir().to_string_lossy().to_string();

    info!(
        "[generate_cpu_profile]: will write profile under {}",
        outputs_dir
    );
    run_generate_cpu_profile(&app_data, &process_controller).await?;

    // On success, read and cache CPU profile contents
    let path = Path::new(&outputs_dir).join(CPU_PROFILE_FILENAME);
    match tokio::fs::read_to_string(&path).await {
        Ok(contents) => {
            app_data.cpu_profile = Some(contents);
            debug!(
                "[generate_cpu_profile] cached CPU profile of size {} bytes",
                app_data.cpu_profile.as_ref().map_or(0, |s| s.len())
            );
            app_data.update_typeslayer_config_toml().await;
        }
        Err(e) => error!("Failed to read CPU profile after generation: {}", e),
    };

    Ok(())
}

#[tauri::command]
pub async fn generate_analyze_trace(
    app: AppHandle,
    state: State<'_, &Mutex<AppData>>,
    options: Option<AnalyzeTraceOptions>,
) -> Result<(), String> {
    let _guard = start_task(app, TaskId::GenerateAnalyzeTrace)?;

    let mut app_data = state.lock().await;
    let start_time = Instant::now();

    let outputs_dir = app_data.outputs_dir().to_string_lossy().to_string();
    debug!(
        "[generate_analyze_trace] reading inputs and writing output under {}",
        outputs_dir
    );

    let trace_dir_for_log = outputs_dir.clone();
    let handle =
        tauri::async_runtime::spawn_blocking(move || match analyze_trace(&outputs_dir, options) {
            Ok(result) => {
                debug!("[generate_analyze_trace] Analyze trace completed successfully");
                Ok::<AnalyzeTraceResult, String>(result)
            }
            Err(e) => {
                error!("Analyze trace failed: {}", e);
                Err(e)
            }
        });

    match handle.await {
        Ok(Ok(analyze_trace_result)) => {
            let duration = start_time.elapsed().as_millis() as u64;
            app_data.analyze_trace = Some(analyze_trace_result);
            EventAnalyzeTraceSuccess::send(&app_data, EventAnalyzeTraceSuccessArgs { duration })
                .await;
            app_data.update_typeslayer_config_toml().await;
            debug!(
                "[generate_analyze_trace] wrote {} in {}",
                ANALYZE_TRACE_FILENAME, trace_dir_for_log
            );

            debug!("[generate_analyze_trace] completed");
            Ok(())
        }
        Ok(Err(e)) => {
            let duration = start_time.elapsed().as_millis() as u64;
            EventAnalyzeTraceFail::send(
                &app_data,
                EventAnalyzeTraceFailArgs {
                    duration,
                    reason: e.clone(),
                },
            )
            .await;
            Err(format!("[generate_analyze_trace] analyze_trace error: {e}"))
        }
        Err(e) => {
            let duration = start_time.elapsed().as_millis() as u64;
            EventAnalyzeTraceFail::send(
                &app_data,
                EventAnalyzeTraceFailArgs {
                    duration,
                    reason: format!("Join error: {}", e),
                },
            )
            .await;
            Err(format!("[generate_analyze_trace] join error: {e}"))
        }
    }
}

/// Build the in-memory graph from the loaded `types_json` and store in AppData via `State`.
#[tauri::command]
pub async fn generate_type_graph(
    app: AppHandle,
    state: State<'_, &Mutex<AppData>>,
) -> Result<(), String> {
    let _guard = start_task(app, TaskId::GenerateTypeGraph)?;

    let mut app_data = state.lock().await;
    let start_time = Instant::now();

    let types: &TypesJsonSchema = {
        // Check if both types.json and trace.json exist
        if app_data.types_json.is_empty() {
            let duration = start_time.elapsed().as_millis() as u64;
            let reason = "Cannot build type graph: types.json is required".to_string();
            EventTypeGraphFail::send(
                &app_data,
                EventTypeGraphFailArgs {
                    duration,
                    reason: reason.clone(),
                },
            )
            .await;
            return Err(reason);
        }

        if app_data.trace_json.is_empty() {
            let duration = start_time.elapsed().as_millis() as u64;
            let reason = "Cannot build type graph: trace.json is required".to_string();
            EventTypeGraphFail::send(
                &app_data,
                EventTypeGraphFailArgs {
                    duration,
                    reason: reason.clone(),
                },
            )
            .await;
            return Err(reason);
        }

        &app_data.types_json
    };

    let graph = TypeGraph::from_types(types, app_data.settings.award_limit);
    let duration = start_time.elapsed().as_millis() as u64;

    app_data.type_graph = Some(graph);

    EventTypeGraphSuccess::send(&app_data, EventTypeGraphSuccessArgs { duration }).await;

    let outputs_dir = app_data.outputs_dir();
    let path = outputs_dir.join(TYPE_GRAPH_FILENAME);
    let json = match serde_json::to_string_pretty(&app_data.type_graph) {
        Ok(j) => j,
        Err(e) => {
            let duration = start_time.elapsed().as_millis() as u64;
            let reason = format!("Failed to serialize type_graph: {e}");
            EventTypeGraphFail::send(
                &app_data,
                EventTypeGraphFailArgs {
                    duration,
                    reason: reason.clone(),
                },
            )
            .await;
            return Err(reason);
        }
    };
    if let Err(e) = fs::create_dir_all(&outputs_dir).await {
        let duration = start_time.elapsed().as_millis() as u64;
        let reason = format!("Failed to create outputs dir: {e}");
        EventTypeGraphFail::send(
            &app_data,
            EventTypeGraphFailArgs {
                duration,
                reason: reason.clone(),
            },
        )
        .await;
        return Err(reason);
    }
    if let Err(e) = fs::write(&path, json).await {
        let duration = start_time.elapsed().as_millis() as u64;
        let reason = format!("Failed to write {}: {e}", path.display());
        EventTypeGraphFail::send(
            &app_data,
            EventTypeGraphFailArgs {
                duration,
                reason: reason.clone(),
            },
        )
        .await;
        return Err(reason);
    }
    Ok(())
}

#[tauri::command]
pub async fn generate_all(
    app: AppHandle,
    state: State<'_, &Mutex<AppData>>,
    process_controller: State<'_, ProcessController>,
) -> Result<(), String> {
    generate_trace(app.clone(), state.clone(), process_controller.clone()).await?;
    generate_cpu_profile(app.clone(), state.clone(), process_controller.clone()).await?;
    generate_analyze_trace(app.clone(), state.clone(), None).await?;
    generate_type_graph(app, state).await?;
    Ok(())
}

#[tauri::command]
pub async fn cancel_generation(
    process_controller: State<'_, ProcessController>,
) -> Result<(), String> {
    process_controller.request_cancel()
}

/// These run a real compiler: the one that this repository uses itself.
#[cfg(test)]
pub mod tests {
    use super::*;
    use crate::{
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
            tsconfig_paths: vec![],
            selected_tsconfig: Some(project_root.join("tsconfig.json")),
            package_manager: PackageManager::NPM,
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
            .join("../node_modules/typescript")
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
        assert_eq!(files, ["analyze-trace.json", "trace.json", "types.json"]);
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
