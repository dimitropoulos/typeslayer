//! Finds out which `tsconfig.json` someone means

use super::{
    bench,
    report::{Paths, count},
};
use crate::{
    app_data::{AppData, command::PackageManager, compiler::uses_yarn_pnp},
    process_controller::ProcessController,
    utils::{TSCONFIG_FILENAME, default_extra_tsc_flags},
};
use serde::{Deserialize, Serialize};
use std::{
    fmt::Write,
    path::{Path, PathBuf},
    time::Instant,
};

#[derive(Debug, Clone, PartialEq, Eq, Hash, Deserialize, Serialize)]
pub struct Project {
    /// Where the compiler runs, which decides which version of it that is
    pub root: PathBuf,
    pub tsconfig: PathBuf,
}

/// Directories that don't have projects of their own
const SKIPPED_DIRECTORIES: &[&str] = &["node_modules", "dist", "build", "out", "coverage"];
const MAX_DEPTH: usize = 8;
const MAX_PROJECTS: usize = 500;
/// Not every client starts the server in the project. It can be someone's home directory too.
const MAX_DIRECTORIES: usize = 20_000;

fn is_tsconfig(path: &Path) -> bool {
    path.file_name()
        .and_then(|name| name.to_str())
        .is_some_and(|name| name.starts_with("tsconfig") && name.ends_with(".json"))
}

/// Every `tsconfig*.json` in a directory and the ones below it
pub fn find_tsconfigs(directory: &Path) -> Vec<PathBuf> {
    fn visit(directory: &Path, depth: usize, visited: &mut usize, found: &mut Vec<PathBuf>) {
        *visited += 1;
        if *visited > MAX_DIRECTORIES {
            return;
        }
        let Ok(entries) = std::fs::read_dir(directory) else {
            return;
        };
        let mut entries: Vec<_> = entries.flatten().collect();
        entries.sort_by_key(|entry| entry.file_name());
        let mut directories = Vec::new();
        for entry in entries {
            let name = entry.file_name().to_string_lossy().into_owned();
            // doesn't follow symlinks, because those are how packages in a monorepo refer to each other
            let Ok(kind) = entry.file_type() else {
                continue;
            };
            if kind.is_dir() {
                if !name.starts_with('.') && !SKIPPED_DIRECTORIES.contains(&name.as_str()) {
                    directories.push(entry.path());
                }
            } else if is_tsconfig(&entry.path()) && found.len() < MAX_PROJECTS {
                found.push(entry.path());
            }
        }
        if depth < MAX_DEPTH {
            for directory in directories {
                visit(&directory, depth + 1, visited, found);
            }
        }
    }
    let mut found = Vec::new();
    visit(directory, 0, &mut 0, &mut found);
    found
}

fn tsconfigs_in(directory: &Path) -> Vec<PathBuf> {
    let Ok(entries) = std::fs::read_dir(directory) else {
        return Vec::new();
    };
    let mut paths: Vec<PathBuf> = entries
        .flatten()
        .map(|entry| entry.path())
        .filter(|path| is_tsconfig(path))
        .collect();
    paths.sort();
    paths
}

fn list(paths: &[PathBuf]) -> String {
    const MAX: usize = 30;
    let mut lines: Vec<String> = paths
        .iter()
        .take(MAX)
        .map(|path| format!("- {}", path.display()))
        .collect();
    if paths.len() > MAX {
        lines.push(format!("- … and {} more", paths.len() - MAX));
    }
    lines.join("\n")
}

async fn find_all(directory: &Path) -> Result<Vec<PathBuf>, String> {
    if !directory.is_dir() {
        return Err(format!("{} isn't a directory.", directory.display()));
    }
    let tsconfigs = {
        let directory = directory.to_path_buf();
        tokio::task::spawn_blocking(move || find_tsconfigs(&directory))
            .await
            .map_err(|e| e.to_string())?
    };
    if tsconfigs.is_empty() {
        return Err(format!("There's no tsconfig in {}.", directory.display()));
    }
    Ok(tsconfigs)
}

/// The projects in a directory
pub async fn overview(directory: &Path, paths: &Paths) -> Result<String, String> {
    let tsconfigs = find_all(directory).await?;
    let mut out = format!(
        "{} project{}:\n",
        tsconfigs.len(),
        if tsconfigs.len() == 1 { "" } else { "s" }
    );
    for tsconfig in &tsconfigs {
        let _ = writeln!(out, "- {}", paths.show(&tsconfig.to_string_lossy()));
    }
    Ok(out)
}

/// Checks the projects in a directory, one by one, and sorts them by how long that takes
pub async fn measure(
    base: &AppData,
    directory: &Path,
    paths: &Paths,
    deadline: Option<Instant>,
    on_stage: &(dyn Fn(&str) + Send + Sync),
) -> Result<String, String> {
    let tsconfigs = find_all(directory).await?;
    let show = |tsconfig: &Path| paths.show(&tsconfig.to_string_lossy());
    let mut measured = Vec::new();
    let mut empty = Vec::new();
    let mut failed = Vec::new();
    let mut skipped = Vec::new();
    for tsconfig in tsconfigs {
        let Some(root) = tsconfig.parent().map(Path::to_path_buf) else {
            continue;
        };
        let project = Project { root, tsconfig };
        on_stage(&format!("type checking {}", show(&project.tsconfig)));
        let measuring = bench::measure(base, &project);
        let result = match deadline {
            Some(deadline) => tokio::time::timeout_at(deadline.into(), measuring).await,
            None => Ok(measuring.await),
        };
        match result {
            Ok(Ok((metrics, _))) if metrics.files == 0 => empty.push(project.tsconfig),
            Ok(Ok((metrics, errors))) => measured.push((project.tsconfig, metrics, errors)),
            Ok(Err(reason)) => failed.push((project.tsconfig, reason)),
            Err(_) => skipped.push(project.tsconfig),
        }
    }
    measured.sort_by(|a, b| b.1.check.total_cmp(&a.1.check));

    let mut out = String::new();
    if !measured.is_empty() {
        out += "| project | check time | total time | types | instantiations | files | type errors |\n|---|---|---|---|---|---|---|\n";
    }
    for (tsconfig, metrics, errors) in &measured {
        let _ = writeln!(
            out,
            "| {} | {:.2}s | {:.2}s | {} | {} | {} | {errors} |",
            show(tsconfig),
            metrics.check,
            metrics.total,
            count(metrics.types),
            count(metrics.instantiations),
            count(metrics.files),
        );
    }
    for (title, tsconfigs) in [
        (
            "No files of their own (these only refer to other projects, or are meant to be extended)",
            empty,
        ),
        (
            "Not finished in time (the first one was being checked, so it may be the slow one)",
            skipped,
        ),
    ] {
        if !tsconfigs.is_empty() {
            let _ = writeln!(out, "\n{title}:");
            for tsconfig in tsconfigs {
                let _ = writeln!(out, "- {}", show(&tsconfig));
            }
        }
    }
    if !failed.is_empty() {
        let _ = writeln!(out, "\nCouldn't be checked:");
        for (tsconfig, reason) in failed {
            let _ = writeln!(
                out,
                "- {}: {}",
                show(&tsconfig),
                reason.lines().next().unwrap_or_default()
            );
        }
    }
    out += "\nCall `benchmark` with the slowest one as `project` to find out why.";
    Ok(out)
}

/// `path` can be a directory, a tsconfig, a package.json, or a source file. Without one it's the directory that the server
/// was started in.
pub fn resolve(path: Option<&str>, working_directory: &Path) -> Result<Project, String> {
    let path = match path.map(str::trim).filter(|path| !path.is_empty()) {
        Some(path) => working_directory.join(path),
        None => working_directory.to_path_buf(),
    };
    if !path.exists() {
        return Err(format!("{} doesn't exist.", path.display()));
    }

    let is_json = path
        .extension()
        .is_some_and(|extension| extension == "json");
    let is_package_json = path.file_name().is_some_and(|name| name == "package.json");
    if path.is_file() && is_json && !is_package_json {
        let root = path.parent().unwrap_or(Path::new("/")).to_path_buf();
        return Ok(Project {
            root,
            tsconfig: path,
        });
    }

    let directory = if path.is_file() {
        path.parent().unwrap_or(Path::new("/")).to_path_buf()
    } else {
        path
    };

    // the closest one, like an editor does it
    for root in directory.ancestors() {
        let tsconfig = root.join(TSCONFIG_FILENAME);
        if tsconfig.is_file() {
            return Ok(Project {
                root: root.to_path_buf(),
                tsconfig,
            });
        }
        let others = tsconfigs_in(root);
        match others.as_slice() {
            [] => {}
            [only] => {
                return Ok(Project {
                    root: root.to_path_buf(),
                    tsconfig: only.clone(),
                });
            }
            _ => {
                return Err(format!(
                    "There's no {TSCONFIG_FILENAME} in {}, but there are others. Pass one of these as `project`:\n{}",
                    root.display(),
                    list(&others)
                ));
            }
        }
        // don't end up in someone else's project
        if root.join(".git").exists() {
            break;
        }
    }

    let below = find_tsconfigs(&directory);
    match below.as_slice() {
        [] => Err(format!(
            "There's no {TSCONFIG_FILENAME} in or around {}. Pass the path of the project (or of its tsconfig) as `project`.",
            directory.display()
        )),
        [only] => Ok(Project {
            root: only.parent().unwrap_or(Path::new("/")).to_path_buf(),
            tsconfig: only.clone(),
        }),
        _ => Err(format!(
            "There are several projects in {}. Pass one of these as `project`, or use `find_projects` with `measure: true` to see which are slow:\n{}",
            directory.display(),
            list(&below)
        )),
    }
}

impl Project {
    /// The app's settings, for this project
    pub async fn app_data(&self, base: &AppData, outputs_dir: PathBuf) -> AppData {
        let mut app = base.clone();
        app.project_root = self.root.clone();
        app.selected_tsconfig = Some(self.tsconfig.clone());
        app.settings.apply_tsc_project_flag = true;
        // not the ones from the app: nobody would know why it doesn't work if there's a mistake in those
        app.settings.extra_tsc_flags = default_extra_tsc_flags() + " --extendedDiagnostics";
        app.outputs_dir = outputs_dir;
        app.package_manager = self.package_manager().await;
        app
    }

    /// In a monorepo it's only mentioned at the root
    async fn package_manager(&self) -> PackageManager {
        for directory in self.root.ancestors() {
            if directory.join("package.json").is_file()
                && let Ok(package_manager) =
                    AppData::find_package_manager(directory.to_path_buf()).await
                && !matches!(package_manager, PackageManager::NPM)
            {
                // pnpm and Yarn can want to download another version of themselves first. That's slow, and it never ends
                // if there's no network, like in the sandbox of an agent. Bun can be there without Node.js.
                let is_needed =
                    matches!(package_manager, PackageManager::Bun) || uses_yarn_pnp(&self.root);
                return if is_needed {
                    package_manager
                } else {
                    PackageManager::NPM
                };
            }
            if directory.join(".git").exists() {
                break;
            }
        }
        PackageManager::NPM
    }

    /// The projects that this one refers to
    pub async fn references(&self, base: &AppData) -> Vec<Project> {
        #[derive(Deserialize)]
        struct Reference {
            path: String,
        }
        #[derive(Deserialize)]
        struct Config {
            #[serde(default)]
            references: Vec<Reference>,
        }

        let mut app = self.app_data(base, PathBuf::new()).await;
        app.settings.extra_tsc_flags = String::new();
        let command = app.get_tsc_call("--showConfig").into_process(&self.root);
        let controller = ProcessController::that_kills_descendants();
        let Ok(Some(output)) = controller.run_command(command).await else {
            return Vec::new();
        };
        // a package manager can say things of its own first
        let json = output.stdout.find('{').map_or("", |i| &output.stdout[i..]);
        let mut configs = serde_json::Deserializer::from_str(json).into_iter::<Config>();
        let Some(Ok(config)) = configs.next() else {
            return Vec::new();
        };
        config
            .references
            .iter()
            .filter_map(|reference| {
                let path = self.root.join(&reference.path);
                let tsconfig = if path.is_dir() {
                    path.join(TSCONFIG_FILENAME)
                } else {
                    path
                };
                let tsconfig = tsconfig.canonicalize().map_or(tsconfig, clean);
                Some(Project {
                    root: tsconfig.parent()?.to_path_buf(),
                    tsconfig,
                })
            })
            .filter(|project| project.tsconfig.is_file())
            .collect()
    }
}

/// `canonicalize` returns a kind of path on Windows that not everything understands
fn clean(path: PathBuf) -> PathBuf {
    match path.to_str().and_then(|path| path.strip_prefix(r"\\?\")) {
        Some(path) if !path.starts_with("UNC") => PathBuf::from(path),
        _ => path,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::utils::tests::TempDir;

    #[tokio::test]
    async fn only_uses_the_package_manager_when_it_has_to() {
        let monorepo = TempDir::new();
        let root = monorepo.path().join("packages/app");
        std::fs::create_dir_all(&root).unwrap();
        std::fs::write(root.join("package.json"), "{}").unwrap();
        let project = Project {
            tsconfig: root.join("tsconfig.json"),
            root,
        };
        let with = async |package_manager: &str| {
            let json = format!(r#"{{ "packageManager": "{package_manager}" }}"#);
            std::fs::write(monorepo.path().join("package.json"), json).unwrap();
            project.package_manager().await
        };

        assert!(matches!(with("pnpm@10.6.5").await, PackageManager::NPM));
        assert!(matches!(with("yarn@4.6.0").await, PackageManager::NPM));
        assert!(matches!(with("bun@1.3.0").await, PackageManager::Bun));

        // there's no node_modules, so only Yarn can find anything
        std::fs::write(monorepo.path().join(".pnp.cjs"), "").unwrap();
        assert!(matches!(with("yarn@4.6.0").await, PackageManager::Yarn));
    }

    fn write(root: &Path, files: &[&str]) {
        for file in files {
            let path = root.join(file);
            std::fs::create_dir_all(path.parent().unwrap()).unwrap();
            std::fs::write(path, "{}").unwrap();
        }
    }

    fn resolved(path: Option<&str>, directory: &Path) -> Result<String, String> {
        let root = directory.ancestors().find(|d| d.join(".git").exists());
        resolve(path, directory).map(|project| {
            assert_eq!(project.tsconfig.parent(), Some(project.root.as_path()));
            project
                .tsconfig
                .strip_prefix(root.unwrap())
                .unwrap()
                .to_string_lossy()
                .replace('\\', "/")
        })
    }

    #[test]
    fn finds_the_project_that_someone_means() {
        let dir = TempDir::new();
        let root = dir.path();
        write(
            root,
            &[
                ".git/HEAD",
                "package.json",
                "packages/app/tsconfig.json",
                "packages/app/tsconfig.test.json",
                "packages/app/src/main.ts",
                "packages/lib/tsconfig.lib.json",
                "packages/two/tsconfig.a.json",
                "packages/two/tsconfig.b.json",
                "packages/app/node_modules/dependency/tsconfig.json",
            ],
        );

        let app = root.join("packages/app");
        for (path, directory, expected) in [
            (None, app.clone(), "packages/app/tsconfig.json"),
            (Some(""), app.clone(), "packages/app/tsconfig.json"),
            (None, app.join("src"), "packages/app/tsconfig.json"),
            (
                Some("packages/app"),
                root.into(),
                "packages/app/tsconfig.json",
            ),
            (
                Some("packages/app/src/main.ts"),
                root.into(),
                "packages/app/tsconfig.json",
            ),
            (
                Some("tsconfig.test.json"),
                app.clone(),
                "packages/app/tsconfig.test.json",
            ),
            (
                Some("packages/lib"),
                root.into(),
                "packages/lib/tsconfig.lib.json",
            ),
        ] {
            assert_eq!(resolved(path, &directory).as_deref(), Ok(expected));
        }

        let error = resolved(None, root).unwrap_err();
        assert!(error.contains("several projects"), "{error}");
        assert!(error.contains("tsconfig.lib.json"), "{error}");
        assert!(!error.contains("node_modules"), "{error}");
        let error = resolved(Some("packages/two"), root).unwrap_err();
        assert!(error.contains("tsconfig.b.json"), "{error}");
        let error = resolved(Some("nope"), root).unwrap_err();
        assert!(error.contains("doesn't exist"), "{error}");
    }

    #[test]
    fn does_not_look_outside_of_the_repository() {
        let dir = TempDir::new();
        write(
            dir.path(),
            &["tsconfig.json", "repo/.git/HEAD", "repo/a.ts"],
        );
        let error = resolved(None, &dir.path().join("repo")).unwrap_err();
        assert!(error.contains("in or around"), "{error}");
    }
}
