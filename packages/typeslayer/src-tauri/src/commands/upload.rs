use crate::{
    analyze_trace::{AnalyzeTraceResult, analyze_trace, constants::ANALYZE_TRACE_FILENAME},
    app_data::AppData,
    type_graph::{TYPE_GRAPH_FILENAME, TypeGraph},
    validate::{
        compiler_outputs::{checker_id_from_filename, has_compiler_outputs, load_compiler_outputs},
        trace_json::{TRACE_JSON_FILENAME, load_trace_json},
        types_json::{TYPES_JSON_FILENAME, load_types_json},
        utils::CPU_PROFILE_FILENAME,
    },
};
use std::{
    io::BufReader,
    path::{Path, PathBuf},
};
use tauri::State;
use tokio::sync::Mutex;

// Helper function for common upload validation and file operations
async fn upload_file_with_validation<T, F, Fut, U>(
    file_path: PathBuf,
    dest_filename: &str,
    parser: F,
    state_updater: U,
    state: &State<'_, &Mutex<AppData>>,
) -> Result<(), String>
where
    F: Fn(PathBuf) -> Fut,
    Fut: Future<Output = Result<T, String>>,
    U: Fn(&mut AppData, T),
{
    if !file_path.exists() {
        return Err(format!("File does not exist: {file_path:?}"));
    }

    let parsed_data = parser(file_path.clone()).await?;

    // Copy file to outputs directory
    let mut app_data = state.lock().await;
    let outputs_dir = app_data.outputs_dir();

    tokio::fs::create_dir_all(&outputs_dir)
        .await
        .map_err(|e| format!("Failed to create outputs directory: {e}"))?;

    let dest = outputs_dir.join(dest_filename);
    tokio::fs::copy(&file_path, &dest)
        .await
        .map_err(|e| format!("Failed to copy file: {e}"))?;

    app_data.claim_outputs()?;

    // Update state
    state_updater(&mut app_data, parsed_data);
    app_data.update_typeslayer_config_toml().await;

    Ok(())
}

fn invalid_format(filename: &str, error: String) -> String {
    format!(
        "Invalid {filename} format. TypeSlayer needs the outputs of TypeScript 7.1 or later. {error}"
    )
}

// Helper to find paired trace/types files
fn find_paired_file(path: &Path, from: &str, to: &str) -> PathBuf {
    let default_name = format!("{from}.json");
    let filename = path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or(&default_name);
    let paired_filename = filename.replace(from, to);
    path.parent()
        .unwrap_or(Path::new("."))
        .join(paired_filename)
}

// Helper to regenerate analyze trace and type graph after upload
async fn regenerate_analysis_after_upload(
    state: &State<'_, &Mutex<AppData>>,
) -> Result<(), String> {
    let outputs_dir = state
        .lock()
        .await
        .outputs_dir()
        .to_string_lossy()
        .to_string();

    // Regenerate analyze trace
    let analyze_result = analyze_trace(&outputs_dir, None);
    let mut app_data = state.lock().await;
    if let Ok(result) = analyze_result {
        app_data.analyze_trace = Some(result);
    }

    // Generate type graph if both trace and types are available
    let should_generate_graph = !app_data.trace_json.is_empty() && !app_data.types_json.is_empty();

    if should_generate_graph {
        let types = &app_data.types_json;

        let graph = TypeGraph::from_types(types, app_data.settings.findings_limit);

        // Store in AppData and persist to disk
        app_data.type_graph = Some(graph);

        // Persist to outputs/type-graph.json
        let outputs_dir = app_data.outputs_dir();
        let path = outputs_dir.join(TYPE_GRAPH_FILENAME);
        let json = serde_json::to_string_pretty(&app_data.type_graph)
            .map_err(|e| format!("Failed to serialize type_graph: {e}"))?;

        std::fs::create_dir_all(&outputs_dir)
            .map_err(|e| format!("Failed to create outputs directory: {e}"))?;
        std::fs::write(&path, json).map_err(|e| format!("Failed to write type-graph.json: {e}"))?;
    }

    // Update outputs after regeneration
    app_data.update_typeslayer_config_toml().await;
    Ok(())
}

/// The compiler writes a types file for each checker. Those can't be used separately, nor without the `trace.json` that's
/// next to them, so uploading any of them means uploading all of them.
async fn upload_compiler_outputs(
    state: &State<'_, &Mutex<AppData>>,
    dir: PathBuf,
) -> Result<(), String> {
    let (outputs, types, trace) = load_compiler_outputs(dir)
        .await
        .map_err(|e| invalid_format("trace", e))?;

    {
        let mut app_data = state.lock().await;
        let outputs_dir = app_data.outputs_dir();
        tokio::fs::create_dir_all(&outputs_dir)
            .await
            .map_err(|e| format!("Failed to create outputs directory: {e}"))?;
        for (filename, contents) in [
            (TYPES_JSON_FILENAME, &outputs.types_json),
            (TRACE_JSON_FILENAME, &outputs.trace_json),
        ] {
            tokio::fs::write(outputs_dir.join(filename), contents)
                .await
                .map_err(|e| format!("Failed to write {filename}: {e}"))?;
        }

        app_data.claim_outputs()?;
        app_data.types_json = types;
        app_data.trace_json = trace;
        app_data.analyze_trace = None;
        app_data.type_graph = None;
        app_data.update_typeslayer_config_toml().await;
    }

    if let Err(e) = regenerate_analysis_after_upload(state).await {
        tracing::warn!("Failed to regenerate analysis after upload: {e}");
    }

    Ok(())
}

/// The directory to give to [`upload_compiler_outputs`], if that's what this file is part of
fn find_compiler_outputs_dir(file_path: &Path) -> Option<PathBuf> {
    let dir = file_path.parent()?;
    let filename = file_path.file_name()?.to_str()?;

    let is_compiler_output = checker_id_from_filename(filename).is_some()
        || (filename == TRACE_JSON_FILENAME && has_compiler_outputs(dir));
    is_compiler_output.then(|| dir.to_path_buf())
}

#[tauri::command]
pub async fn upload_trace_json(
    state: State<'_, &Mutex<AppData>>,
    file_path: PathBuf,
) -> Result<(), String> {
    if let Some(dir) = find_compiler_outputs_dir(&file_path) {
        return upload_compiler_outputs(&state, dir).await;
    }

    upload_file_with_validation(
        file_path.clone(),
        TRACE_JSON_FILENAME,
        async |path: PathBuf| {
            load_trace_json(path)
                .await
                .map_err(|e| invalid_format(TRACE_JSON_FILENAME, e))
        },
        |data, parsed| {
            data.trace_json = parsed;
            data.analyze_trace = None;
            data.type_graph = None;
        },
        &state,
    )
    .await?;

    // Handle paired types file
    let path = Path::new(&file_path);
    let types_path = find_paired_file(path, "trace", "types");
    if types_path.exists() {
        upload_file_with_validation(
            types_path,
            TYPES_JSON_FILENAME,
            async |path| {
                load_types_json(path)
                    .await
                    .map_err(|e| invalid_format(TYPES_JSON_FILENAME, e))
            },
            |data, parsed| {
                data.types_json = parsed;
            },
            &state,
        )
        .await?;
    };

    // Regenerate analyze trace and type graph after upload
    if let Err(e) = regenerate_analysis_after_upload(&state).await {
        tracing::warn!("Failed to regenerate analysis after trace upload: {e}");
    }

    Ok(())
}

#[tauri::command]
pub async fn upload_types_json(
    state: State<'_, &Mutex<AppData>>,
    file_path: PathBuf,
) -> Result<(), String> {
    if let Some(dir) = find_compiler_outputs_dir(&file_path) {
        return upload_compiler_outputs(&state, dir).await;
    }

    upload_file_with_validation(
        file_path.clone(),
        TYPES_JSON_FILENAME,
        async |path| {
            load_types_json(path)
                .await
                .map_err(|e| invalid_format(TYPES_JSON_FILENAME, e))
        },
        |data, parsed| {
            data.types_json = parsed;
            data.analyze_trace = None;
            data.type_graph = None;
        },
        &state,
    )
    .await?;

    // Handle paired trace file
    let path = Path::new(&file_path);
    let trace_path = find_paired_file(path, "types", "trace");
    if trace_path.exists() {
        upload_file_with_validation(
            trace_path,
            TRACE_JSON_FILENAME,
            async |path| {
                load_trace_json(path)
                    .await
                    .map_err(|e| invalid_format(TRACE_JSON_FILENAME, e))
            },
            |data, parsed| {
                data.trace_json = parsed;
            },
            &state,
        )
        .await?;
    };

    // Regenerate analyze trace and type graph after upload
    if let Err(e) = regenerate_analysis_after_upload(&state).await {
        tracing::warn!("Failed to regenerate analysis after types upload: {e}");
    }

    Ok(())
}

#[tauri::command]
pub async fn upload_cpu_profile(
    state: State<'_, &Mutex<AppData>>,
    file_path: PathBuf,
) -> Result<(), String> {
    upload_file_with_validation(
        file_path,
        CPU_PROFILE_FILENAME,
        async |path| {
            tauri::async_runtime::spawn_blocking(move || {
                let file = std::fs::File::open(&path)
                    .map_err(|e| format!("could not open cpu profile at {path:?}: {e}"))?;
                serde_json::from_reader(BufReader::new(file))
                    .map(|contents: serde_json::Value| contents.to_string())
                    .map_err(|e| format!("Invalid CPU profile format (not valid JSON): {e}"))
            })
            .await
            .map_err(|e| e.to_string())?
        },
        |data, contents| {
            data.cpu_profile = Some(contents);
        },
        &state,
    )
    .await?;

    Ok(())
}

#[tauri::command]
pub async fn upload_analyze_trace(
    state: State<'_, &Mutex<AppData>>,
    file_path: PathBuf,
) -> Result<(), String> {
    upload_file_with_validation(
        file_path,
        ANALYZE_TRACE_FILENAME,
        async |path| -> Result<AnalyzeTraceResult, String> {
            tauri::async_runtime::spawn_blocking(move || {
                let file = std::fs::File::open(&path)
                    .map_err(|e| format!("could not open cpu profile at {path:?}: {e}"))?;
                serde_json::from_reader(BufReader::new(file))
                    .map_err(|e| format!("Invalid CPU profile format (not valid JSON): {e}"))
            })
            .await
            .map_err(|e| e.to_string())?
        },
        |data, result| {
            data.analyze_trace = Some(result);
        },
        &state,
    )
    .await?;

    Ok(())
}

#[tauri::command]
pub async fn upload_type_graph(
    state: State<'_, &Mutex<AppData>>,
    file_path: PathBuf,
) -> Result<(), String> {
    upload_file_with_validation(
        file_path,
        TYPE_GRAPH_FILENAME.trim_start_matches('/'),
        async |path| -> Result<TypeGraph, String> {
            tauri::async_runtime::spawn_blocking(move || {
                let file = std::fs::File::open(&path)
                    .map_err(|e| format!("could not open cpu profile at {path:?}: {e}"))?;
                serde_json::from_reader(BufReader::new(file))
                    .map_err(|e| format!("Invalid CPU profile format (not valid JSON): {e}"))
            })
            .await
            .map_err(|e| e.to_string())?
        },
        |data, graph| {
            data.type_graph = Some(graph);
        },
        &state,
    )
    .await?;

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::utils::tests::TempDir;

    #[test]
    fn finds_the_directory_of_compiler_outputs() {
        let dir = TempDir::new();
        let path = |name: &str| dir.path().join(name);
        std::fs::write(path("trace.json"), "[]").unwrap();
        assert_eq!(find_compiler_outputs_dir(&path("trace.json")), None);
        assert_eq!(find_compiler_outputs_dir(&path("types.json")), None);

        std::fs::write(path("types_0.json"), "[]").unwrap();
        for name in ["trace.json", "types_0.json"] {
            assert_eq!(
                find_compiler_outputs_dir(&path(name)),
                Some(dir.path().to_path_buf()),
                "{name}"
            );
        }
        // someone's own name for it, which may have nothing to do with the files around it
        assert_eq!(find_compiler_outputs_dir(&path("trace-old.json")), None);
    }
}
