use crate::{
    analytics::with_new_events,
    analyze_trace::{AnalyzeTraceResult, constants::ANALYZE_TRACE_FILENAME},
    app_data::Settings,
    generate::TYPE_ERRORS_FILENAME,
    layercake::{
        LayerCake, LayerCakeInitArgs, ResolveArrayOfStringsArgs, ResolveBoolArgs,
        ResolveNumberArgs, ResolveStringArgs, Source,
    },
    type_graph::{TYPE_GRAPH_FILENAME, TypeGraph},
    utils::{
        AVAILABLE_EDITORS, CONFIG_FILENAME, OUTPUTS_DIRECTORY, TSCONFIG_FILENAME,
        default_extra_tsc_flags, detect_project_root_from_cwd, validate_project_root_path,
    },
    validate::{
        compiler_outputs::{has_compiler_outputs, load_compiler_outputs},
        trace_json::{TRACE_JSON_FILENAME, TraceEvent, load_trace_json},
        types_json::{TYPES_JSON_FILENAME, TypesJsonSchema, load_types_json, restore_paths},
        utils::CPU_PROFILE_FILENAME,
    },
};
use nanoid::nanoid;
use std::{
    io::BufReader,
    path::{Path, PathBuf},
};
use tokio::fs;
use tracing::{debug, info};

/// The settings from the environment, the command line, and the file in the data directory
pub async fn config_in(data_dir: &Path) -> Result<LayerCake, String> {
    let mut cake = LayerCake::new(LayerCakeInitArgs {
        config_filename: CONFIG_FILENAME,
        precedence: [Source::Env, Source::Flag, Source::File],
        env_prefix: "TYPESLAYER_",
    });
    cake.load_config_in_dir(data_dir.to_string_lossy().to_string())
        .await?;
    Ok(cake)
}

#[derive(serde::Deserialize)]
struct ConfigVersion {
    version: String,
}

pub async fn init_version_and_maybe_clear_outputs(data_dir: &Path) -> Result<String, String> {
    let current_version = env!("CARGO_PKG_VERSION").to_string();
    let config_path = data_dir.join(CONFIG_FILENAME);
    let config_version = if let Ok(contents) = fs::read_to_string(&config_path).await {
        if let Ok(cfg) = toml::from_str::<ConfigVersion>(&contents) {
            Some(cfg.version)
        } else {
            None
        }
    } else {
        None
    };

    let versions_match = matches!(config_version, Some(ref v) if v == &current_version);

    if !versions_match {
        let outputs_dir = data_dir.join(OUTPUTS_DIRECTORY);
        debug!(
            "[init_version_and_maybe_clear_outputs] version mismatch or no config found (found: {:?}, current: {}), clearing outputs at {}",
            config_version,
            current_version,
            outputs_dir.display()
        );

        if outputs_dir.exists()
            && let Ok(mut entries) = fs::read_dir(&outputs_dir).await
        {
            while let Ok(Some(entry)) = entries.next_entry().await {
                let path = entry.path();
                if path.is_file()
                    && let Err(e) = fs::remove_file(&path).await
                {
                    info!(
                        "[init_version] failed to remove file {}: {}",
                        path.display(),
                        e
                    );
                }
            }
        }
    }
    Ok(current_version)
}

pub fn init_project_root(cake: &mut LayerCake) -> PathBuf {
    // If neither env nor CLI flag have been provided, favor the current working directory
    // when it already contains a package.json. This prevents stale typeslayer.toml entries
    // from overriding local runs.
    let no_env_or_flag = !cake.has_env("PROJECT_ROOT") && !cake.has_flag("--project-root");
    if no_env_or_flag && let Some(cwd_dir) = detect_project_root_from_cwd() {
        info!(
            "[init_project_root] using project_root from current directory: {}",
            cwd_dir.display()
        );
        return cwd_dir;
    }

    let resolved = cake.resolve_string(ResolveStringArgs {
        env: "PROJECT_ROOT",
        flag: "--project-root",
        file: "project_root",
        default: || {
            std::env::current_dir()
                .map(|p| p.to_string_lossy().to_string())
                .unwrap_or_else(|_| ".".to_string())
        },
        validate: |s| validate_project_root_path(s).map(|p| p.to_string_lossy().to_string()),
    });
    let path = PathBuf::from(resolved);
    info!(
        "[init_project_root] resolved project_root from config/env/flag: {}",
        path.display()
    );
    path
}

/// These are a pair, so either both of them are there or neither is.
pub async fn init_types_and_trace(
    outputs_dir: &Path,
    project_root: &Path,
) -> (TypesJsonSchema, Vec<TraceEvent>) {
    let types_path = outputs_dir.join(TYPES_JSON_FILENAME);
    let trace_path = outputs_dir.join(TRACE_JSON_FILENAME);
    if types_path.exists() && trace_path.exists() {
        match tokio::try_join!(load_types_json(types_path), load_trace_json(trace_path)) {
            Ok((mut types, trace)) => {
                debug!("[init_types_and_trace] loaded from {outputs_dir:?}");
                restore_paths(&mut types, &trace);
                return (types, trace);
            }
            Err(e) => {
                info!("[init_types_and_trace] startup ingestion failed at {outputs_dir:?}: {e}")
            }
        }
    }

    // someone may have used `--generateTrace .`
    if has_compiler_outputs(project_root) {
        match load_compiler_outputs(project_root.to_path_buf()).await {
            Ok((_, mut types, trace)) => {
                restore_paths(&mut types, &trace);
                debug!("[init_types_and_trace] loaded from {project_root:?}");
                return (types, trace);
            }
            Err(e) => {
                info!("[init_types_and_trace] startup ingestion failed at {project_root:?}: {e}")
            }
        }
    }

    debug!("[init_types_and_trace] no valid files found at startup");
    (Vec::new(), Vec::new())
}

pub async fn init_analyze_trace(outputs_dir: &Path) -> Option<AnalyzeTraceResult> {
    let analyze_path = outputs_dir.join(ANALYZE_TRACE_FILENAME);
    read_file(ANALYZE_TRACE_FILENAME, analyze_path).await
}

pub async fn init_type_graph(outputs_dir: &Path) -> Option<TypeGraph> {
    let path = outputs_dir.join(TYPE_GRAPH_FILENAME.trim_start_matches('/'));
    read_file(TYPE_GRAPH_FILENAME, path).await
}

pub fn init_type_errors(outputs_dir: &Path) -> Vec<String> {
    std::fs::read(outputs_dir.join(TYPE_ERRORS_FILENAME))
        .ok()
        .and_then(|json| serde_json::from_slice(&json).ok())
        .unwrap_or_default()
}

pub async fn init_cpu_profile(outputs_dir: &Path) -> Option<String> {
    let cpu_profile_path = outputs_dir.join(CPU_PROFILE_FILENAME);
    match std::fs::read_to_string(&cpu_profile_path) {
        Ok(s) => {
            debug!(
                "[init_cpu_profile] [{}] loaded CPU profile",
                CPU_PROFILE_FILENAME
            );
            Some(s)
        }
        Err(e) => {
            info!(
                "[init_cpu_profile] [{}] failed to read CPU profile at {}: {e}",
                CPU_PROFILE_FILENAME,
                cpu_profile_path.display()
            );
            None
        }
    }
}

async fn read_file<T: Send + serde::de::DeserializeOwned + 'static>(
    name: &'static str,
    path: PathBuf,
) -> Option<T> {
    let path_display = path.display().to_string();
    let result = tokio::task::spawn_blocking(move || {
        let result = {
            match std::fs::File::open(&path) {
                Ok(file) => {
                    serde_json::from_reader(BufReader::new(file)).map_err(|e| e.to_string())
                }
                Err(err) if err.kind() == std::io::ErrorKind::NotFound => {
                    debug!("[read_file] [{name}] no valid analyze-trace.json found at startup");
                    return None;
                }
                Err(err) => Err(err.to_string()),
            }
        };

        match result {
            Ok(result) => Some(result),
            Err(e) => {
                info!(
                    "[read_file] [{name}] startup ingestion failed at {}: {}",
                    path.display(),
                    e
                );
                None
            }
        }
    })
    .await;

    match result {
        Ok(result) => {
            debug!("[read_file] [{name}] loaded from {:?}", path_display);
            result
        }
        Err(err) => {
            info!("[read_file] failed to run task: {err}");
            None
        }
    }
}

pub fn init_settings(cake: &mut LayerCake) -> Settings {
    let relative_paths = cake.resolve_bool(ResolveBoolArgs {
        env: "RELATIVE_PATHS",
        flag: "--relative-paths",
        file: "settings.relativePaths",
        default: || true,
    });
    let prefer_editor_open = cake.resolve_bool(ResolveBoolArgs {
        env: "PREFER_EDITOR_OPEN",
        flag: "--prefer-editor-open",
        file: "settings.preferEditorOpen",
        default: || true,
    });
    let preferred_editor = Some(cake.resolve_string(ResolveStringArgs {
        env: "PREFERRED_EDITOR",
        flag: "--preferred-editor",
        file: "settings.preferredEditor",
        default: || "code".to_string(),
        validate: |s| {
            if AVAILABLE_EDITORS.iter().any(|(cmd, _)| *cmd == s) {
                Ok(s.to_string())
            } else {
                Err(format!("Editor {s:?} not in available editors list"))
            }
        },
    }));
    let extra_tsc_flags = cake.resolve_string(ResolveStringArgs {
        env: "EXTRA_TSC_FLAGS",
        flag: "--extra-tsc-flags",
        file: "settings.extraTscFlags",
        default: default_extra_tsc_flags,
        validate: |s| Ok(s.to_string()),
    });
    let apply_tsc_project_flag = cake.resolve_bool(ResolveBoolArgs {
        env: "APPLY_TSC_PROJECT_FLAG",
        flag: "--apply-tsc-project-flag",
        file: "settings.applyTscProjectFlag",
        default: || true,
    });
    let max_nodes = cake.resolve_number(ResolveNumberArgs {
        env: "MAX_NODES",
        flag: "--max-nodes",
        file: "settings.maxNodes",
        default: || Settings::default().max_nodes,
        validate: |n| {
            if *n <= 10_000_000 {
                Ok(*n)
            } else {
                Err("maxNodes must not exceed 10,000,000".to_string())
            }
        },
    });

    let disable_analytics = cake.resolve_bool(ResolveBoolArgs {
        env: "DISABLE_ANALYTICS",
        flag: "--disable-analytics",
        file: "settings.disableAnalytics",
        default: || false,
    });

    let analytics_consent = if disable_analytics {
        Vec::new()
    } else {
        let consent = cake.resolve_array_of_strings(ResolveArrayOfStringsArgs {
            env: "ANALYTICS_CONSENT",
            flag: "--analytics-consent",
            file: "settings.analyticsConsent",
            default: || Settings::default().analytics_consent,
            validate: |items| Ok(items.to_vec()),
        });
        if cake.is_from_file("ANALYTICS_CONSENT") {
            let known = cake.get_config_array_of_strings("known_analytics_events");
            with_new_events(consent, known)
        } else {
            consent
        }
    };

    let findings_limit = cake.resolve_number(ResolveNumberArgs {
        env: "FINDINGS_LIMIT",
        flag: "--findings-limit",
        file: "settings.findingsLimit",
        default: || Settings::default().findings_limit,
        validate: |n| {
            if *n < 1 {
                return Err("findingsLimit must be greater or equal to 1".to_string());
            }
            if *n > 10_000 {
                return Err("findingsLimit must not be greater than 10,000".to_string());
            }

            Ok(*n)
        },
    });

    Settings {
        relative_paths,
        prefer_editor_open,
        preferred_editor,
        extra_tsc_flags,
        apply_tsc_project_flag,
        max_nodes,
        findings_limit,
        analytics_consent,
    }
}

pub fn init_verbose(cake: &mut LayerCake) -> bool {
    cake.resolve_bool(ResolveBoolArgs {
        env: "VERBOSE",
        flag: "--verbose",
        file: "verbose",
        default: || cfg!(debug_assertions),
    })
}

pub fn init_selected_tsconfig_with(
    cake: &mut LayerCake,
    tsconfig_paths: &[PathBuf],
) -> Option<PathBuf> {
    let auto_detect = || {
        // Prefer tsconfig.json, then first found tsconfig
        for path in tsconfig_paths.iter() {
            if path
                .file_name()
                .is_some_and(|name| name == TSCONFIG_FILENAME)
            {
                return path.to_string_lossy().to_string();
            }
        }
        tsconfig_paths
            .first()
            .map(|p| p.to_string_lossy().to_string())
            .unwrap_or_default()
    };

    let result = cake.resolve_string(ResolveStringArgs {
        env: "TSCONFIG",
        flag: "--tsconfig",
        file: "settings.tsconfig",
        default: auto_detect,
        validate: |s| {
            if s.is_empty() || tsconfig_paths.iter().any(|p| p.to_string_lossy() == s) {
                Ok(s.to_string())
            } else {
                Err(format!("tsconfig {s:?} not found in discovered paths"))
            }
        },
    });

    if result.is_empty() {
        None
    } else {
        Some(PathBuf::from(result))
    }
}

const ALPHABET: [char; 62] = [
    '1', '2', '3', '4', '5', '6', '7', '8', '9', '0', 'a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i',
    'j', 'k', 'l', 'm', 'n', 'o', 'p', 'q', 'r', 's', 't', 'u', 'v', 'w', 'x', 'y', 'z', 'A', 'B',
    'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L', 'M', 'N', 'O', 'P', 'Q', 'R', 'S', 'T', 'U',
    'V', 'W', 'X', 'Y', 'Z',
];

pub fn generate_session_id() -> String {
    nanoid!(8, &ALPHABET)
}

pub fn init_session_id(cake: &mut LayerCake) -> String {
    let id = cake.resolve_string(ResolveStringArgs {
        env: "SESSION_ID",
        flag: "--session-id",
        file: "session_id",
        default: || generate_session_id(),
        validate: |s| Ok(s.to_string()),
    });
    tracing::info!("[init_session_id] resolved session_id = '{}'", id);
    id
}
