//! Changing `typeslayer.toml` as text, in the app. Nothing of it is used if there's something wrong anywhere, because the
//! app doesn't start with settings that it can't read.

use super::{AppData, Settings, compiler::fix_dashes};
use crate::{
    analytics::all_events,
    type_graph::{TYPE_GRAPH_FILENAME, TypeGraph},
    utils::{AVAILABLE_EDITORS, default_extra_tsc_flags, validate_project_root_path},
};
use serde::{Deserialize, de::IgnoredAny};

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct EditedConfig {
    project_root: Option<String>,
    verbose: Option<bool>,
    #[serde(default)]
    settings: EditedSettings,
    // the app writes these itself, so whatever they are doesn't matter
    #[serde(rename = "outputs_dir")]
    _outputs_dir: Option<IgnoredAny>,
    #[serde(rename = "platform")]
    _platform: Option<IgnoredAny>,
    #[serde(rename = "version")]
    _version: Option<IgnoredAny>,
    #[serde(rename = "known_analytics_events")]
    _known_analytics_events: Option<IgnoredAny>,
    #[serde(rename = "outputs")]
    _outputs: Option<IgnoredAny>,
}

/// What's missing gets its default, just like when the app starts, except for the consent
#[derive(Default, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct EditedSettings {
    relative_paths: Option<bool>,
    prefer_editor_open: Option<bool>,
    preferred_editor: Option<String>,
    extra_tsc_flags: Option<String>,
    apply_tsc_project_flag: Option<bool>,
    max_nodes: Option<i32>,
    findings_limit: Option<i32>,
    analytics_consent: Option<Vec<String>>,
    /// A shorter way to turn all of them off
    disable_analytics: Option<bool>,
}

impl EditedSettings {
    fn into_settings(self, consent: &[String]) -> Result<Settings, String> {
        let default = Settings::default();
        let settings = Settings {
            relative_paths: self.relative_paths.unwrap_or(default.relative_paths),
            prefer_editor_open: self
                .prefer_editor_open
                .unwrap_or(default.prefer_editor_open),
            preferred_editor: self.preferred_editor.or(default.preferred_editor),
            extra_tsc_flags: self
                .extra_tsc_flags
                .map_or_else(default_extra_tsc_flags, |flags| fix_dashes(&flags)),
            apply_tsc_project_flag: self
                .apply_tsc_project_flag
                .unwrap_or(default.apply_tsc_project_flag),
            max_nodes: self.max_nodes.unwrap_or(default.max_nodes),
            findings_limit: self.findings_limit.unwrap_or(default.findings_limit),
            analytics_consent: if self.disable_analytics == Some(true) {
                Vec::new()
            } else {
                // never more than before without saying so. It can also be off because of the environment.
                self.analytics_consent.unwrap_or_else(|| consent.to_vec())
            },
        };

        if let Some(editor) = &settings.preferred_editor
            && !AVAILABLE_EDITORS.iter().any(|(known, _)| known == editor)
        {
            let known: Vec<_> = AVAILABLE_EDITORS.iter().map(|(known, _)| *known).collect();
            return Err(format!(
                "preferredEditor can't be {editor:?}. It has to be one of these: {}",
                known.join(", ")
            ));
        }
        if !(0..=10_000_000).contains(&settings.max_nodes) {
            return Err("maxNodes has to be between 0 and 10,000,000".to_string());
        }
        if !(1..=10_000).contains(&settings.findings_limit) {
            return Err("findingsLimit has to be between 1 and 10,000".to_string());
        }
        let known = all_events();
        if let Some(event) = settings
            .analytics_consent
            .iter()
            .find(|event| !known.contains(event))
        {
            return Err(format!(
                "analyticsConsent has {event:?} in it, but there's no such event. These are the ones that there are: {}",
                known.join(", ")
            ));
        }
        Ok(settings)
    }
}

impl AppData {
    /// Takes over what's in this text, and writes the file. That's in the format of the app, so comments don't stay.
    pub async fn edit_config(&mut self, text: &str) -> Result<(), String> {
        let config: EditedConfig = toml::from_str(text).map_err(|e| e.to_string())?;
        let settings = config
            .settings
            .into_settings(&self.settings.analytics_consent)?;
        let project_root = match config.project_root {
            Some(root) => {
                let root = validate_project_root_path(&root)?;
                (root != self.project_root).then_some(root)
            }
            None => None,
        };
        if let Some(root) = project_root {
            if !root.is_dir() {
                return Err(format!(
                    "There's no directory at {}, which is the project_root",
                    root.display()
                ));
            }
            // it's changed even if this doesn't work, so that has to be known first
            Self::find_package_manager(root.clone()).await?;
            self.set_project_root(root).await?;
        }

        let has_other_limit = settings.findings_limit != self.settings.findings_limit;
        self.settings = settings;
        self.verbose = config.verbose.unwrap_or(cfg!(debug_assertions));
        self.update_typeslayer_config_toml().await;
        if has_other_limit {
            self.regenerate_type_graph();
        }
        Ok(())
    }

    /// What's kept of it depends on the limit of the findings
    pub fn regenerate_type_graph(&mut self) {
        if self.types_json.is_empty() {
            return;
        }
        let graph = TypeGraph::from_types(&self.types_json, self.settings.findings_limit);
        if let Ok(json) = serde_json::to_string_pretty(&graph) {
            let _ = std::fs::create_dir_all(&self.outputs_dir);
            let _ = std::fs::write(self.outputs_dir.join(TYPE_GRAPH_FILENAME), json);
        }
        self.type_graph = Some(graph);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{
        generate::tests::app_data,
        utils::{CONFIG_FILENAME, tests::TempDir},
    };

    async fn app(directory: &TempDir) -> AppData {
        let app = app_data(directory.path(), directory.path());
        app.update_typeslayer_config_toml().await;
        app
    }

    fn saved(directory: &TempDir) -> String {
        std::fs::read_to_string(directory.path().join(CONFIG_FILENAME)).unwrap()
    }

    #[tokio::test]
    async fn takes_over_what_was_changed() {
        let directory = TempDir::new();
        let mut app = app(&directory).await;
        let before = saved(&directory);

        // what the app writes itself has to be fine
        app.edit_config(&before).await.unwrap();
        assert_eq!(saved(&directory), before);

        let text = before
            .replace("maxNodes = 1000000", "maxNodes = 5 # not many")
            .replace("relativePaths = true", "relativePaths = false");
        assert_ne!(text, before);
        app.edit_config(&text).await.unwrap();
        assert_eq!(app.settings.max_nodes, 5);
        assert!(!app.settings.relative_paths);
        assert!(saved(&directory).contains("maxNodes = 5\n"));
    }

    #[tokio::test]
    async fn uses_the_defaults_for_what_isnt_there() {
        let directory = TempDir::new();
        let mut app = app(&directory).await;
        app.settings.max_nodes = 5;
        app.edit_config("").await.unwrap();
        assert_eq!(app.settings.max_nodes, Settings::default().max_nodes);
        assert_eq!(app.project_root, directory.path());

        // it's in the docs
        app.edit_config("settings.disableAnalytics = true")
            .await
            .unwrap();
        assert!(app.settings.analytics_consent.is_empty());
        assert!(saved(&directory).contains("analyticsConsent = []"));

        // and it doesn't come back because a line is missing
        app.edit_config("").await.unwrap();
        assert!(app.settings.analytics_consent.is_empty());
    }

    #[tokio::test]
    async fn changes_nothing_if_something_is_wrong() {
        let directory = TempDir::new();
        let mut app = app(&directory).await;
        let before = saved(&directory);
        for (text, message) in [
            ("[settings", "line 1"),
            ("[settings]\nmaxNodes = \"many\"", "line 2"),
            ("[settings]\nmaxNode = 1", "unknown field `maxNode`"),
            ("[settings]\nmaxNodes = 10000001", "maxNodes"),
            ("[settings]\nfindingsLimit = 0", "findingsLimit"),
            ("[settings]\npreferredEditor = \"word\"", "code, cursor"),
            ("[settings]\nanalyticsConsent = [\"all\"]", "\"all\""),
            ("project_root = \"/not/here\"", "/not/here"),
            ("something = 1", "unknown field `something`"),
        ] {
            let error = app.edit_config(text).await.unwrap_err();
            assert!(error.contains(message), "{error}");
        }
        assert_eq!(saved(&directory), before);
    }

    #[tokio::test]
    async fn goes_to_another_project() {
        let directory = TempDir::new();
        let mut app = app(&directory).await;
        let other = directory.path().join("other");
        std::fs::create_dir(&other).unwrap();
        std::fs::write(other.join("tsconfig.json"), "{}").unwrap();
        let text = format!("project_root = {:?}", other.to_string_lossy());

        // and stays where it is if that can't work
        std::fs::write(other.join("package.json"), "nope").unwrap();
        assert!(app.edit_config(&text).await.is_err());
        assert_eq!(app.project_root, directory.path());

        std::fs::write(other.join("package.json"), "{}").unwrap();
        app.edit_config(&text).await.unwrap();
        assert_eq!(app.project_root, other);
        assert_eq!(app.selected_tsconfig, Some(other.join("tsconfig.json")));
    }
}
