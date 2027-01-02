//! Lets the compiler that comes with TypeSlayer check a project that's still made for an older version.
//!
//! TypeScript 7 refuses settings that were common before, and then it checks nothing at all. What replaces them is always the
//! same, so nobody should have to migrate a project only to find out what makes it slow. The translated tsconfig extends the one
//! of the project, and it's outside of the project.

use super::{AppData, compiler::Compiler};
use crate::{process_controller::ProcessController, utils::TSCONFIG_FILENAME};
use serde::{Deserialize, de::DeserializeOwned};
use serde_json::{Map, Value, json};
use std::path::{Component, Path, PathBuf};
use tracing::{info, warn};

/// In the directory with the outputs
pub const TRANSLATED_TSCONFIG: &str = "tsconfig.for-typescript-7.json";

/// That a setting was removed, or a value of it, or that the `paths` need a `baseUrl`, or that there are files outside of the
/// `rootDir`: that's the directory of the tsconfig now if it isn't set
const REFUSED: [&str; 4] = [
    "error TS5102: ",
    "error TS5108: ",
    "error TS5090: ",
    "error TS6059: ",
];

/// Without a replacement, or they're always on
const REMOVED: [&str; 17] = [
    "alwaysStrict",
    "allowSyntheticDefaultImports",
    "charset",
    "downlevelIteration",
    "esModuleInterop",
    "importsNotUsedAsValues",
    "keyofStringsOnly",
    "noImplicitUseStrict",
    "noStrictGenericChecks",
    "out",
    "outFile",
    "preserveValueImports",
    "suppressExcessPropertyErrors",
    "suppressImplicitAnyIndexErrors",
    "ignoreDeprecations",
    "prepend",
    "baseUrl",
];

/// `/repo/app/../shared/a.ts` is `/repo/shared/a.ts`, which is how the compiler writes it
pub fn without_dots(path: &Path) -> PathBuf {
    let mut result = PathBuf::new();
    for component in path.components() {
        match component {
            Component::CurDir => {}
            Component::ParentDir => {
                result.pop();
            }
            component => result.push(component),
        }
    }
    result
}

fn absolute(directory: &Path, path: &str) -> String {
    without_dots(&directory.join(path))
        .to_string_lossy()
        .replace('\\', "/")
}

fn strings(value: Option<&Value>) -> Option<Vec<&str>> {
    Some(
        value?
            .as_array()?
            .iter()
            .filter_map(Value::as_str)
            .collect(),
    )
}

/// `shown` is what the compiler makes of `tsconfig`. Some defaults are different since TypeScript 6, so those are written down if
/// the project is for an earlier one.
fn translate(shown: &Value, tsconfig: &Path, is_before_6: bool) -> Option<Value> {
    let directory = tsconfig.parent()?;
    let options = shown.get("compilerOptions")?.as_object()?;
    let option = |name: &str| {
        options
            .get(name)
            .and_then(Value::as_str)
            .unwrap_or_default()
    };
    let is_one_of = |name: &str, values: &[&str]| {
        values
            .iter()
            .any(|value| option(name).eq_ignore_ascii_case(value))
    };
    let all = |paths: Vec<&str>| -> Vec<String> {
        paths.iter().map(|path| absolute(directory, path)).collect()
    };

    let mut new = Map::new();
    for name in REMOVED {
        if options.contains_key(name) {
            new.insert(name.to_string(), Value::Null);
        }
    }
    if options.contains_key("baseUrl") {
        let base = without_dots(&directory.join(option("baseUrl")));
        let mut paths = Map::new();
        let old = options.get("paths").and_then(Value::as_object);
        for (name, targets) in old.into_iter().flatten() {
            let targets = strings(Some(targets))?;
            let targets: Vec<String> = targets.iter().map(|path| absolute(&base, path)).collect();
            paths.insert(name.clone(), json!(targets));
        }
        // what an import like `components/button` needs
        paths
            .entry("*")
            .or_insert_with(|| json!([absolute(&base, "*")]));
        new.insert("paths".to_string(), Value::Object(paths));
    }
    if is_one_of("moduleResolution", &["node", "node10", "classic"]) {
        new.insert("moduleResolution".to_string(), json!("bundler"));
        // the old one didn't look at the `exports` of packages, so there can be imports of what's not in there
        new.insert("resolvePackageJsonExports".to_string(), json!(false));
    }
    if is_one_of("module", &["none", "amd", "umd", "system"]) {
        new.insert("module".to_string(), json!("esnext"));
    }
    if is_one_of("target", &["es3", "es5"]) {
        new.insert("target".to_string(), json!("es2015"));
    }
    // only matters for where the output goes, and there is none
    let root = directory.ancestors().last()?;
    new.insert("rootDir".to_string(), json!(absolute(root, "")));
    if is_before_6 {
        for (name, before) in [
            ("strict", json!(false)),
            ("noUncheckedSideEffectImports", json!(false)),
            ("types", json!(["*"])),
        ] {
            if !options.contains_key(name) {
                new.insert(name.to_string(), before);
            }
        }
    }

    // The compiler looks for these from where the tsconfig is, and that's somewhere else now
    let types = strings(new.get("types").or(options.get("types")));
    let type_roots = match strings(options.get("typeRoots")) {
        Some(roots) => Some(all(roots)),
        None => types.map(|types| {
            let modules: Vec<PathBuf> = directory
                .ancestors()
                .map(|directory| directory.join("node_modules"))
                .filter(|directory| directory.is_dir())
                .collect();
            let mut roots: Vec<PathBuf> = modules.iter().map(|dir| dir.join("@types")).collect();
            // for something like `vite/client`. With a `*` it would be every package that there is.
            if !types.contains(&"*") {
                roots.extend(modules);
            }
            roots.iter().map(|root| absolute(root, "")).collect()
        }),
    };
    if let Some(type_roots) = type_roots {
        new.insert("typeRoots".to_string(), json!(type_roots));
    }

    let mut config = json!({
        "extends": absolute(directory, &tsconfig.file_name()?.to_string_lossy()),
        "compilerOptions": new,
    });
    // these start from where the tsconfig is too, if it doesn't say anything about the files
    match strings(shown.get("include")) {
        Some(include) => config["include"] = json!(all(include)),
        None => {
            config["files"] = json!(all(strings(shown.get("files"))?));
            config["include"] = json!([]);
        }
    }
    let mut exclude = strings(shown.get("exclude")).unwrap_or_default();
    exclude.extend(
        ["outDir", "declarationDir"]
            .map(option)
            .iter()
            .filter(|dir| !dir.is_empty()),
    );
    config["exclude"] = json!(all(exclude));
    let references: Vec<Value> = shown
        .get("references")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(|reference| {
            Some(json!({ "path": absolute(directory, reference.get("path")?.as_str()?) }))
        })
        .collect();
    if !references.is_empty() {
        config["references"] = json!(references);
    }
    Some(config)
}

impl AppData {
    /// What the compiler makes of the tsconfig and everything that it extends
    pub async fn show_config<Config: DeserializeOwned>(&self) -> Option<Config> {
        let mut app = self.clone();
        app.settings.extra_tsc_flags = String::new();
        let command = app
            .get_tsc_call("--showConfig")
            .into_process(&self.project_root);
        let controller = ProcessController::that_kills_descendants();
        let output = controller.run_command(command).await.ok()??;
        // a package manager can say things of its own first
        let json = &output.stdout[output.stdout.find('{')?..];
        let mut configs = serde_json::Deserializer::from_str(json).into_iter::<Config>();
        configs.next()?.ok()
    }

    /// The default flags turn `incremental` off, so without this nobody would see what it costs.
    pub async fn incremental_note(&self) -> Option<String> {
        #[derive(Default, Deserialize)]
        struct Options {
            incremental: Option<bool>,
        }
        #[derive(Deserialize)]
        #[serde(rename_all = "camelCase")]
        struct Config {
            #[serde(default)]
            compiler_options: Options,
        }
        if !self
            .settings
            .extra_tsc_flags
            .contains("--incremental false")
        {
            return None;
        }
        let config = self.show_config::<Config>().await?;
        (config.compiler_options.incremental == Some(true)).then(|| {
            "The tsconfig turns on `incremental`, and TypeSlayer measures without it. It makes the next check faster, if the .tsbuildinfo file of the last one is still there. Where it isn't, like in most CI jobs, it only costs time (about 15% in a large web app). If that's the case, add `--incremental false` to the command in CI, or keep the file between the runs.".to_string()
        })
    }

    /// The same, but with a tsconfig that TypeScript 7 accepts. `None` if that isn't what's wrong.
    pub(super) async fn with_translated_tsconfig(&self, stdout: &str) -> Option<Self> {
        let flags = &self.settings.extra_tsc_flags;
        if self.compiler() != Compiler::Own
            || !REFUSED.iter().any(|error| stdout.contains(error))
            // then it's not about the tsconfig that we know of
            || flags.split_whitespace().any(|flag| flag == "--project" || flag == "-p")
        {
            return None;
        }
        let tsconfig = self
            .selected_tsconfig
            .clone()
            .filter(|_| self.settings.apply_tsc_project_flag)
            .unwrap_or_else(|| self.project_root.join(TSCONFIG_FILENAME));
        let translated = self.outputs_dir().join(TRANSLATED_TSCONFIG);
        if tsconfig == translated {
            return None;
        }

        let shown: Value = self.show_config().await?;
        let config = translate(&shown, &tsconfig, self.is_for_before_6())?;
        let json = serde_json::to_vec_pretty(&config).ok()?;
        // not everything that runs the compiler has outputs
        let _ = tokio::fs::create_dir_all(self.outputs_dir()).await;
        if let Err(e) = tokio::fs::write(&translated, json).await {
            warn!("[with_translated_tsconfig] could not write {translated:?}: {e}");
            return None;
        }
        info!("[with_translated_tsconfig] using {translated:?} instead of {tsconfig:?}");
        let mut app = self.clone();
        app.selected_tsconfig = Some(translated);
        app.settings.apply_tsc_project_flag = true;
        Some(app)
    }

    /// What to know about it, if the last run needed a translated tsconfig
    pub fn translation_note(&self) -> Option<String> {
        let path = self.outputs_dir().join(TRANSLATED_TSCONFIG);
        let config: Value = serde_json::from_slice(&std::fs::read(&path).ok()?).ok()?;
        let old: Vec<String> = config["compilerOptions"]
            .as_object()?
            .keys()
            // the others are only there because it's in another directory, or because a default is different
            .filter(|name| {
                REMOVED.contains(&name.as_str())
                    || ["module", "moduleResolution", "target"].contains(&name.as_str())
            })
            .map(|name| format!("`{name}`"))
            .collect();
        Some(if old.is_empty() {
            format!(
                "TypeScript 7 has other defaults for the tsconfig than before, so this used a copy of it with the old ones, next to the trace: {TRANSLATED_TSCONFIG}."
            )
        } else {
            format!(
                "TypeScript 7 doesn't accept some settings of the tsconfig anymore ({}), so this used a translated copy of it, next to the trace: {TRANSLATED_TSCONFIG}. Those have to change before the project can upgrade.",
                old.join(", "),
            )
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::utils::tests::TempDir;

    #[test]
    fn replaces_what_was_removed() {
        let shown = json!({
            "compilerOptions": {
                "baseUrl": "./src",
                "paths": { "~/*": ["./*", "../shared/*"] },
                "moduleResolution": "node",
                "module": "commonjs",
                "target": "ES5",
                "esModuleInterop": false,
                "strict": true,
                "outDir": "./dist",
            },
            "include": ["src/**/*.ts", "../types/*.d.ts"],
            "references": [{ "path": "../core" }],
        });
        let config = translate(&shown, Path::new("/r/app/tsconfig.json"), false).unwrap();
        assert_eq!(
            config,
            json!({
                "extends": "/r/app/tsconfig.json",
                "compilerOptions": {
                    "baseUrl": null,
                    "esModuleInterop": null,
                    "paths": { "~/*": ["/r/app/src/*", "/r/app/shared/*"], "*": ["/r/app/src/*"] },
                    "moduleResolution": "bundler",
                    "resolvePackageJsonExports": false,
                    "rootDir": "/",
                    "target": "es2015",
                },
                "include": ["/r/app/src/**/*.ts", "/r/types/*.d.ts"],
                "exclude": ["/r/app/dist"],
                "references": [{ "path": "/r/core" }],
            })
        );
    }

    #[test]
    fn keeps_the_defaults_from_before_6() {
        let dir = TempDir::new();
        let modules = dir.path().join("node_modules");
        std::fs::create_dir_all(modules.join("@types")).unwrap();
        let tsconfig = dir.path().join("tsconfig.json");
        let shown = json!({ "compilerOptions": {}, "files": ["./a.ts"] });
        let options =
            |shown: &Value| translate(shown, &tsconfig, true).unwrap()["compilerOptions"].clone();
        let types = json!([absolute(&modules, "@types")]);
        let root = absolute(dir.path().ancestors().last().unwrap(), "");
        assert_eq!(
            options(&shown),
            json!({ "rootDir": root, "strict": false, "noUncheckedSideEffectImports": false, "types": ["*"], "typeRoots": types })
        );
        // without an `include`, it would be about the files next to the translated one
        let config = translate(&shown, &tsconfig, true).unwrap();
        assert_eq!(config["files"], json!([absolute(dir.path(), "a.ts")]));
        assert_eq!(config["include"], json!([]));

        let shown = json!({ "compilerOptions": { "types": ["vite/client"] }, "files": [] });
        assert_eq!(
            options(&shown)["typeRoots"],
            json!([absolute(&modules, "@types"), absolute(&modules, "")])
        );
    }
}
