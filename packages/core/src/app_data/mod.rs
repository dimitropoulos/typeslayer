pub mod command;
pub mod compiler;
pub mod edit_config;
pub mod init;
pub mod old_config;
pub mod settings;

use crate::{
    analytics::{
        TypeSlayerEvent, all_events,
        event_app_started_success::{EventAppStartedSuccess, EventAppStartedSuccessArgs},
    },
    analyze_trace::{AnalyzeTraceResult, constants::ANALYZE_TRACE_FILENAME},
    app_data::{
        command::{PackageJSON, PackageManager, TSCCommand},
        compiler::{
            DEFAULT_FLAGS, OLD_DEFAULT_FLAGS, OLD_MEMORY, fix_dashes, launch_script, missing_flag,
        },
        init::{
            config_in, init_analyze_trace, init_cpu_profile, init_project_root,
            init_selected_tsconfig_with, init_session_id, init_settings, init_type_errors,
            init_type_graph, init_types_and_trace, init_verbose,
            init_version_and_maybe_clear_outputs,
        },
        settings::Settings,
    },
    generate::TYPE_ERRORS_FILENAME,
    layercake::LayerCake,
    process_controller::{CommandOutput, ProcessController},
    type_graph::{TYPE_GRAPH_FILENAME, TypeGraph},
    utils::{
        CONFIG_FILENAME, OUTPUTS_DIRECTORY, TSCONFIG_FILENAME, file_mtime_iso, get_platform,
        make_cli_arg, quote_if_needed,
    },
    validate::{
        trace_json::{TRACE_JSON_FILENAME, TraceEvent},
        types_json::{TYPES_JSON_FILENAME, TypesJsonSchema},
        utils::CPU_PROFILE_FILENAME,
    },
};
use serde::{Deserialize, Serialize};
use std::{borrow::Cow, cmp::Ordering, path::PathBuf};
use std::{fs::File, io::BufReader};
use tokio::fs;
use tracing::{debug, error, info, warn};
use ts_rs::TS;

#[derive(Debug, Clone, Deserialize, Serialize, PartialEq, Eq, TS)]
#[ts(export)]
pub enum AppMode {
    GUI,
    CLI,
    /// The command line too, but nobody is watching
    CI,
    MCP,
}

impl AppMode {
    pub fn is_command_line(&self) -> bool {
        matches!(self, Self::CLI | Self::CI)
    }
}

/// Says which project the files in the outputs directory are about
const OUTPUTS_OF_FILENAME: &str = "project.json";

#[derive(Debug, PartialEq, Deserialize, Serialize)]
struct OutputsOf {
    root: PathBuf,
    tsconfig: Option<PathBuf>,
}

const FULL_NAMES: &str = "--noErrorTruncation";

#[derive(Clone)]
pub struct AppData {
    pub project_root: PathBuf,
    pub types_json: TypesJsonSchema,
    pub trace_json: Vec<TraceEvent>,
    pub analyze_trace: Option<AnalyzeTraceResult>,
    pub cpu_profile: Option<String>,
    /// what the compiler reported when it made them
    pub type_errors: Vec<String>,
    pub tsconfig_paths: Vec<PathBuf>,
    pub selected_tsconfig: Option<PathBuf>,
    pub package_manager: PackageManager,
    /// Use the TypeScript of the project, no matter how old it is. That only works without a trace.
    pub project_compiler: bool,
    pub settings: Settings,
    pub verbose: bool,
    pub cake: LayerCake,
    pub type_graph: Option<TypeGraph>,
    pub data_dir: PathBuf,
    /// Where the compiler and the analysis write their files
    pub outputs_dir: PathBuf,
    pub platform: String,
    pub version: String,
    pub session_id: String,
    pub mode: AppMode,
}

impl AppData {
    pub async fn new(data_dir: PathBuf, mode: AppMode) -> Result<Self, String> {
        info!("[AppData::new] using base data_dir: {}", data_dir.display());
        // there's nothing yet the first time
        if let Err(e) = tokio::fs::create_dir_all(&data_dir).await {
            warn!("could not create {}: {e}", data_dir.display());
        }

        // The outputs belong to the app. The others make their own, so they don't load, clear, or replace these.
        let uses_outputs = mode == AppMode::GUI;
        let version = if uses_outputs {
            init_version_and_maybe_clear_outputs(&data_dir).await?
        } else {
            env!("CARGO_PKG_VERSION").to_string()
        };

        // Build a single LayerCake and reuse it across init functions
        let mut cake = config_in(&data_dir).await?;
        cake.rename_in_config("settings", "awardLimit", "findingsLimit");

        let project_root = init_project_root(&mut cake);
        let outputs_dir = data_dir.join(OUTPUTS_DIRECTORY);
        let settings = init_settings(&mut cake);
        let verbose = init_verbose(&mut cake);
        let session_id = init_session_id(&mut cake);

        let package_manager = match Self::find_package_manager(project_root.clone()).await {
            Ok(package_manager) => package_manager,
            // it's looked up again for the project that's benchmarked, and the others have to start to say what's wrong
            Err(_) if !uses_outputs => PackageManager::NPM,
            Err(e) => return Err(e),
        };

        let platform = get_platform();

        let mut app = Self {
            project_root,
            package_manager,
            project_compiler: false,
            types_json: Vec::new(),
            trace_json: Vec::new(),
            analyze_trace: None,
            cpu_profile: None,
            type_errors: Vec::new(),
            tsconfig_paths: Vec::new(),
            selected_tsconfig: None,
            settings,
            verbose,
            cake,
            type_graph: None,
            data_dir,
            outputs_dir,
            platform,
            version,
            session_id,
            mode,
        };
        if uses_outputs {
            app.discover_tsconfigs().await?;
            app.selected_tsconfig = init_selected_tsconfig_with(&mut app.cake, &app.tsconfig_paths);
            app.select_last_tsconfig();
            app.load_outputs().await;
            app.update_typeslayer_config_toml().await;
        }
        // the app isn't there before it shows something, see `launch.rs`
        if app.mode != AppMode::GUI {
            EventAppStartedSuccess::send(&app, EventAppStartedSuccessArgs {}).await;
        }
        Ok(app)
    }

    pub fn outputs_dir(&self) -> PathBuf {
        self.outputs_dir.clone()
    }

    fn current_project(&self) -> OutputsOf {
        OutputsOf {
            root: self.project_root.clone(),
            tsconfig: self.selected_tsconfig.clone(),
        }
    }

    /// `None` if nobody knows, like for files that someone put there
    fn outputs_of(&self) -> Option<OutputsOf> {
        let json = std::fs::read(self.outputs_dir.join(OUTPUTS_OF_FILENAME)).ok()?;
        serde_json::from_slice(&json).ok()
    }

    /// The outputs are about this project from now on. Every project has the same directory, so this is how to know whose they are.
    pub fn claim_outputs(&self) -> Result<(), String> {
        let path = self.outputs_dir.join(OUTPUTS_OF_FILENAME);
        let json = serde_json::to_vec(&self.current_project()).map_err(|e| e.to_string())?;
        std::fs::create_dir_all(&self.outputs_dir)
            .and_then(|()| std::fs::write(&path, json))
            .map_err(|e| format!("Failed to write {path:?}: {e}"))
    }

    /// Goes on with the tsconfig of last time, if nobody asked for another one
    fn select_last_tsconfig(&mut self) {
        if self.cake.has_env("TSCONFIG") || self.cake.has_flag("--tsconfig") {
            return;
        }
        if let Some(last) = self.outputs_of()
            && last.root == self.project_root
            && let Some(tsconfig) = last.tsconfig
            && self.tsconfig_paths.contains(&tsconfig)
        {
            self.selected_tsconfig = Some(tsconfig);
        }
    }

    pub fn has_full_names(&self) -> bool {
        self.settings.extra_tsc_flags.contains(FULL_NAMES)
    }

    /// Has the compiler shorten long types. In full they can take twice as much time and memory, or a lot more.
    pub fn without_full_names(&self) -> Self {
        let mut app = self.clone_without_outputs();
        let flags = &mut app.settings.extra_tsc_flags;
        *flags = flags.replace(FULL_NAMES, "");
        app
    }

    /// With a large project, the outputs can be gigabytes
    pub fn clone_without_outputs(&self) -> Self {
        Self {
            types_json: Vec::new(),
            trace_json: Vec::new(),
            analyze_trace: None,
            cpu_profile: None,
            type_errors: Vec::new(),
            type_graph: None,
            project_compiler: self.project_compiler,
            verbose: self.verbose,
            project_root: self.project_root.clone(),
            tsconfig_paths: self.tsconfig_paths.clone(),
            selected_tsconfig: self.selected_tsconfig.clone(),
            package_manager: self.package_manager.clone(),
            settings: self.settings.clone(),
            cake: self.cake.clone(),
            data_dir: self.data_dir.clone(),
            outputs_dir: self.outputs_dir.clone(),
            platform: self.platform.clone(),
            version: self.version.clone(),
            session_id: self.session_id.clone(),
            mode: self.mode.clone(),
        }
    }

    pub fn forget_outputs(&mut self) {
        self.types_json = Vec::new();
        self.trace_json = Vec::new();
        self.analyze_trace = None;
        self.cpu_profile = None;
        self.type_errors = Vec::new();
        self.type_graph = None;
    }

    /// Also in a file, so that they're still there the next time that the app starts
    pub fn set_type_errors(&mut self, errors: Vec<String>) {
        let path = self.outputs_dir.join(TYPE_ERRORS_FILENAME);
        let written = serde_json::to_vec(&errors)
            .map_err(|e| e.to_string())
            .and_then(|json| std::fs::write(&path, json).map_err(|e| e.to_string()));
        if let Err(e) = written {
            error!("Failed to write {path:?}: {e}");
        }
        self.type_errors = errors;
    }

    /// Only what's about this project. The files of another one stay there, for when someone goes back to it.
    async fn load_outputs(&mut self) {
        self.forget_outputs();
        if self
            .outputs_of()
            .is_some_and(|other| other != self.current_project())
        {
            return;
        }
        (self.types_json, self.trace_json) =
            init_types_and_trace(&self.outputs_dir, &self.project_root).await;
        self.analyze_trace = init_analyze_trace(&self.outputs_dir).await;
        self.type_graph = init_type_graph(&self.outputs_dir).await;
        self.cpu_profile = init_cpu_profile(&self.outputs_dir).await;
        self.type_errors = init_type_errors(&self.outputs_dir);
    }

    pub async fn select_tsconfig(&mut self, tsconfig: Option<PathBuf>) {
        if self.selected_tsconfig != tsconfig {
            self.selected_tsconfig = tsconfig;
            self.load_outputs().await;
        }
    }

    pub async fn set_project_root(&mut self, new_root: PathBuf) -> Result<(), String> {
        let before = self.current_project();
        let result = self.change_project_root(new_root).await;
        if self.current_project() != before {
            self.load_outputs().await;
        }
        result
    }

    async fn change_project_root(&mut self, new_root: PathBuf) -> Result<(), String> {
        if !new_root.exists() {
            self.selected_tsconfig = None;
            self.tsconfig_paths = vec![];
            self.project_root = PathBuf::from(".");
            return Err(format!(
                "project_root path does not exist: {}",
                new_root.display()
            ));
        }

        self.project_root = new_root;

        let package_manager = Self::find_package_manager(self.project_root.clone()).await?;
        self.package_manager = package_manager;

        let previous_selection = self.selected_tsconfig.clone();

        self.discover_tsconfigs().await?;

        // Try to keep previous selection if it still exists
        if let Some(prev) = previous_selection
            && self.tsconfig_paths.contains(&prev)
        {
            self.selected_tsconfig = Some(prev);
            return Ok(());
        }

        // Otherwise, auto-detect
        self.selected_tsconfig = init_selected_tsconfig_with(&mut self.cake, &self.tsconfig_paths);

        Ok(())
    }

    pub async fn discover_tsconfigs(&mut self) -> Result<(), String> {
        self.tsconfig_paths.clear();

        // Search for tsconfig*.json files in the project directory and subdirectories
        let mut entries = fs::read_dir(&self.project_root)
            .await
            .map_err(|e| format!("Could not read dir {e}"))?;
        loop {
            let entry = entries
                .next_entry()
                .await
                .map_err(|e| format!("Could not read dir {e}"))?;
            let Some(entry) = entry else {
                break;
            };

            if let Ok(file_name) = entry.file_name().into_string()
                && file_name.starts_with("tsconfig")
                && file_name.ends_with(".json")
            {
                self.tsconfig_paths.push(entry.path());
            }
        }

        // Sort with tsconfig.json first
        self.tsconfig_paths.sort_by(|a, b| {
            let a_is_main = a.file_name().is_some_and(|name| name == TSCONFIG_FILENAME);
            let b_is_main = b.file_name().is_some_and(|name| name == TSCONFIG_FILENAME);
            match (a_is_main, b_is_main) {
                (true, false) => Ordering::Less,
                (false, true) => Ordering::Greater,
                _ => a.cmp(b),
            }
        });

        Ok(())
    }

    /// The command that starts Node.js in the way that the project's package manager wants it
    fn node_command(&self) -> Vec<&str> {
        match self.package_manager {
            // Yarn PNP may be enabled which puts dependencies in a .zip file.
            // `require` is patched by Yarn to support this.
            // This means it's critically important Node is run through Yarn.
            PackageManager::Yarn => vec!["yarn", "node"],

            // Everything else is unlikely to be different but better safe than sorry.
            PackageManager::PNPM => vec!["pnpm", "exec", "node"],
            PackageManager::Bun => vec!["bun", "run", "node"],
            PackageManager::NPM => vec!["node"],
        }
    }

    pub fn get_tsc_call(&self, user_flags: &str) -> TSCCommand {
        let mut args = self.node_command();
        let is_old = self.project_compiler && !self.is_in_go();
        if is_old {
            args.push(OLD_MEMORY);
        }

        args.push("--eval");

        // Only here to satisfy lifetimes. Super let when?
        let compiler_script = format!(r#""{}""#, launch_script(self.compiler()));
        args.push(&compiler_script);

        // This "dummy-arg" `slay-gurrrl-slay` is seemingly unavoidable for three reasons:
        // 1) TypeScript itself expects to be called as `node path/to/tsc.js` which results in the first two args to `process.argv` being set to something like `["path/to-node", "path/to/tsc.js", ...]`.
        //    Therefore it ignores the first two args but when `node --eval` is called `process.argv` would ordinarily be set to just `["path/to/node", ...]`.
        // 2) Something like `node --eval 'import(...)' --project ...` will interpret `--project` as a flag to Node and error with "node: bad option: --project".
        // 3) The `--` pattern that is more idiomatic is unfortunately always completely stripped by `yarn node` in 1.0, even if there are multiple. Though even if it didn't it'd need to be `-- --` because Node will strip the first `--`, correctly, as that indicates the end of its args leaving TypeScript still needing a dummy arg.
        args.push("slay-gurrrl-slay");

        // Before the extra flags, because the last one wins and that leaves the user free to choose differently.
        args.extend(if is_old {
            OLD_DEFAULT_FLAGS
        } else {
            DEFAULT_FLAGS
        });

        let extra_flags = fix_dashes(&self.settings.extra_tsc_flags);
        if !extra_flags.is_empty() {
            args.push(&extra_flags);
        }

        if !user_flags.is_empty() {
            args.push(user_flags);
        }

        // Only here to satisfy lifetimes. Super let when?
        let tsconfig_string: String;
        if self.settings.apply_tsc_project_flag
            && let Some(ref tsconfig) = self.selected_tsconfig
        {
            args.push("--project");

            tsconfig_string = quote_if_needed(&tsconfig.to_string_lossy());
            args.push(&tsconfig_string);
        }

        TSCCommand::new(args.join(" "))
    }

    pub async fn get_example_tsc_call(&self) -> String {
        let outputs_dir = self.outputs_dir().to_string_lossy().to_string();
        let flag = make_cli_arg("--generateTrace", &outputs_dir);
        self.get_tsc_call(&flag).to_string()
    }

    pub async fn call_typescript(
        &self,
        process_controller: &ProcessController,
        flag: String,
    ) -> Result<CommandOutput, String> {
        self.check_typescript_version().await?;

        let outputs_dir = self.outputs_dir().to_string_lossy().to_string();

        fs::create_dir_all(&outputs_dir)
            .await
            .map_err(|e| format!("Failed to create data directory: {e}"))?;

        info!("[call_typescript] Outputs directory: {}", outputs_dir);
        self.run_compiler(process_controller, flag).await
    }

    /// Adds the flags that this project turns out to need
    pub async fn run_compiler(
        &self,
        process_controller: &ProcessController,
        mut flags: String,
    ) -> Result<CommandOutput, String> {
        let cwd = &self.project_root;
        info!("[run_compiler] Working directory: {:?}", cwd);
        // Only a trace has types that someone reads. The compiler also writes the message of an error that a comment ignores,
        // and in full that can be gigabytes.
        let mut app = if flags.contains("--generateTrace") {
            Cow::Borrowed(self)
        } else {
            Cow::Owned(self.without_full_names())
        };
        loop {
            let tsc_command = app.get_tsc_call(&flags);
            info!("[run_compiler] Executing command: {}", tsc_command);
            let output = process_controller
                .run_command(tsc_command.into_process(cwd))
                .await?
                .ok_or("Command canceled")?;

            if let Some(translated) = app.with_translated_tsconfig(&output.stdout).await {
                app = Cow::Owned(translated);
                continue;
            }
            let known = format!("{} {flags}", self.settings.extra_tsc_flags);
            let Some(missing) = missing_flag(&output.stdout, &known) else {
                return Ok(output);
            };
            info!("[run_compiler] Trying it again with {missing}");
            flags = format!("{flags} {missing}");
        }
    }
}

#[derive(serde::Serialize)]
struct OutputTimestamps {
    types_json: Option<String>,
    trace_json: Option<String>,
    analyze_trace: Option<String>,
    type_graph: Option<String>,
    cpu_profile: Option<String>,
}

#[derive(serde::Serialize)]
struct TypeSlayerConfig<'a> {
    project_root: &'a str,
    outputs_dir: &'a str,
    verbose: bool,
    platform: &'a str,
    version: &'a str,
    /// so that the ones that come later can be on, see `with_new_events`
    known_analytics_events: Vec<String>,
    settings: &'a Settings,
    outputs: OutputTimestamps,
}

impl AppData {
    pub async fn update_typeslayer_config_toml(&self) {
        let data_dir = &self.data_dir;
        let outputs_dir = self.outputs_dir();
        let config_path = data_dir.join(CONFIG_FILENAME);
        let types_path = outputs_dir.join(TYPES_JSON_FILENAME.trim_start_matches('/'));
        let trace_path = outputs_dir.join(TRACE_JSON_FILENAME.trim_start_matches('/'));
        let analyze_path = outputs_dir.join(ANALYZE_TRACE_FILENAME);
        let type_graph_path = outputs_dir.join(TYPE_GRAPH_FILENAME.trim_start_matches('/'));
        let cpu_path = outputs_dir.join(CPU_PROFILE_FILENAME);

        let outputs = OutputTimestamps {
            types_json: file_mtime_iso(&types_path).await,
            trace_json: file_mtime_iso(&trace_path).await,
            analyze_trace: file_mtime_iso(&analyze_path).await,
            type_graph: file_mtime_iso(&type_graph_path).await,
            cpu_profile: file_mtime_iso(&cpu_path).await,
        };

        let cfg = TypeSlayerConfig {
            project_root: &self.project_root.to_string_lossy(),
            outputs_dir: &outputs_dir.to_string_lossy(),
            verbose: self.verbose,
            platform: &self.platform,
            version: &self.version,
            known_analytics_events: all_events(),
            settings: &self.settings,
            outputs,
        };

        match toml::to_string(&cfg) {
            Ok(s) => {
                if let Err(e) = fs::create_dir_all(&outputs_dir).await {
                    error!("Failed to create temp dir for config: {}", e);
                    return;
                }
                if let Err(e) = fs::write(&config_path, s).await {
                    error!(
                        "Failed to write config file {}: {}",
                        config_path.display(),
                        e
                    );
                } else {
                    debug!(
                        "[update_typeslayer_config_toml] Wrote updated config to {}",
                        config_path.display()
                    );
                }
            }
            Err(e) => error!("Failed to serialize config: {}", e),
        }
    }

    pub async fn clear_outputs_dir(&mut self) -> Result<(), String> {
        let outputs_dir = self.outputs_dir();

        fs::create_dir_all(&outputs_dir)
            .await
            .map_err(|e| format!("failed to ensure outputs directory exists: {e}"))?;

        if outputs_dir.exists() {
            let mut entries = fs::read_dir(&outputs_dir)
                .await
                .map_err(|e| format!("Could not read dir {e}"))?;
            loop {
                let entry = entries
                    .next_entry()
                    .await
                    .map_err(|e| format!("failed to read outputs directory: {e}"))?;
                let Some(entry) = entry else { break };

                let path = entry.path();
                if path.is_dir() {
                    fs::remove_dir_all(&path)
                        .await
                        .map_err(|e| format!("failed to remove directory {path:?}: {e}"))?;
                } else {
                    fs::remove_file(&path)
                        .await
                        .map_err(|e| format!("failed to remove file {path:?}: {e}"))?;
                }
            }
        }

        self.forget_outputs();
        debug!(
            "[clear_outputs_dir] Cleared outputs directory: {}",
            outputs_dir.display()
        );
        self.update_typeslayer_config_toml().await;
        Ok(())
    }

    pub async fn find_package_manager(project_root: PathBuf) -> Result<PackageManager, String> {
        tokio::task::spawn_blocking(move || {
            let package_json_path = project_root.join("package.json");

            // If package.json doesn't exist, default to npm
            let package_json = match File::open(&package_json_path) {
                Ok(file) => file,
                Err(_) => {
                    info!(
                        "[find_package_manager] No package.json found at {}, defaulting to npm",
                        package_json_path.display()
                    );
                    return Ok(PackageManager::NPM);
                }
            };

            let package_json: PackageJSON =
                serde_json::from_reader(BufReader::new(package_json))
                    .map_err(|e| format!("Failed to parse package.json: {e}"))?;

            match package_json.package_manager {
                Some(package_manager) => {
                    let package_manager = package_manager
                        .split("@")
                        .next()
                        .unwrap_or(&package_manager);
                    let result = match package_manager {
                        "npm" => Ok(PackageManager::NPM),
                        "pnpm" => Ok(PackageManager::PNPM),
                        "yarn" => Ok(PackageManager::Yarn),
                        "bun" => Ok(PackageManager::Bun),
                        _ => Err(format!("Unsupported packageManager {package_manager}")),
                    };
                    debug!(
                        "[find_package_manager] Detected packageManager '{}' in {:?}, using {:?}",
                        package_manager,
                        package_json_path,
                        result.as_ref().ok()
                    );
                    result
                }
                None => {
                    info!(
                        "[find_package_manager] No packageManager field in {}, defaulting to npm",
                        package_json_path.display()
                    );
                    Ok(PackageManager::NPM)
                }
            }
        })
        .await
        .map_err(|e| format!("could not run thread: {e}"))?
    }
}
