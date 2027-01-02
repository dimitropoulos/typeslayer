//! Finds out which `tsconfig.json` someone means

use super::{
    bench::{self, Measured},
    report::{Paths, count},
};
use crate::{
    app_data::{AppData, command::PackageManager, compiler::uses_yarn_pnp},
    utils::{TSCONFIG_FILENAME, default_extra_tsc_flags},
};
use regex::Regex;
use serde::{Deserialize, Serialize, de::DeserializeOwned};
use serde_json::{Map, Value};
use std::{
    cmp::Reverse,
    collections::{BTreeSet, HashMap, HashSet},
    fmt::Write,
    path::{Path, PathBuf},
    sync::LazyLock,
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

/// What a tsconfig extends, if that's a file and not a package
fn extended_files(tsconfig: &Path, json: &str) -> Vec<PathBuf> {
    static EXTENDS: LazyLock<Regex> =
        LazyLock::new(|| Regex::new(r#""extends"\s*:\s*("[^"]*"|\[[^\]]*\])"#).unwrap());
    static STRING: LazyLock<Regex> = LazyLock::new(|| Regex::new(r#""([^"]*)""#).unwrap());
    let Some((value, directory)) = EXTENDS.captures(json).zip(tsconfig.parent()) else {
        return Vec::new();
    };
    STRING
        .captures_iter(&value[1])
        .map(|name| name[1].to_string())
        .filter(|name| name.starts_with('.') || Path::new(name).is_absolute())
        .filter_map(|name| {
            let file = directory.join(&name);
            file.canonicalize()
                .or_else(|_| directory.join(format!("{name}.json")).canonicalize())
                .ok()
        })
        .filter(|file| file.is_file())
        .collect()
}

/// The ones that are only there to be extended, like a `tsconfig.base.json`. If one of those doesn't say which files it's about,
/// then the compiler takes every file below it. That's the whole repository, as a single project, and nobody ever checks that.
fn only_to_extend(tsconfigs: &[PathBuf]) -> HashSet<PathBuf> {
    static SELECTS_FILES: LazyLock<Regex> =
        LazyLock::new(|| Regex::new(r#""(files|include|references)"\s*:"#).unwrap());
    let contents: Vec<(&PathBuf, String)> = tsconfigs
        .iter()
        .filter_map(|tsconfig| Some((tsconfig, std::fs::read_to_string(tsconfig).ok()?)))
        .collect();
    let extended: HashSet<PathBuf> = contents
        .iter()
        .flat_map(|(tsconfig, json)| extended_files(tsconfig, json))
        .collect();
    contents
        .iter()
        .filter(|(tsconfig, json)| {
            // the compiler uses this name by itself, so it's a project also if there's another that extends it
            !tsconfig.ends_with(TSCONFIG_FILENAME)
                && !SELECTS_FILES.is_match(json)
                && tsconfig
                    .canonicalize()
                    .is_ok_and(|tsconfig| extended.contains(&tsconfig))
        })
        .map(|(tsconfig, _)| (*tsconfig).clone())
        .collect()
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
    let only_to_extend = only_to_extend(&tsconfigs);
    for tsconfig in tsconfigs {
        if only_to_extend.contains(&tsconfig) {
            empty.push(tsconfig);
            continue;
        }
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
            Ok(Ok(result)) if result.metrics.files == 0 => empty.push(project.tsconfig),
            Ok(Ok(result)) => measured.push((project, result)),
            Ok(Err(reason)) => failed.push((project.tsconfig, reason)),
            Err(_) => skipped.push(project.tsconfig),
        }
    }
    measured.sort_by(|a, b| b.1.metrics.check.total_cmp(&a.1.metrics.check));

    let mut out = String::new();
    if !measured.is_empty() {
        out += "| project | check time | total time | types | instantiations | files | type errors |\n|---|---|---|---|---|---|---|\n";
    }
    for (
        project,
        Measured {
            metrics, errors, ..
        },
    ) in &measured
    {
        let _ = writeln!(
            out,
            "| {} | {:.2}s | {:.2}s | {} | {} | {} | {errors} |",
            show(&project.tsconfig),
            metrics.check,
            metrics.total,
            count(metrics.types),
            count(metrics.instantiations),
            count(metrics.files),
        );
    }
    let mut notes: Vec<(&str, usize)> = Vec::new();
    for note in measured.iter().filter_map(|(_, m)| m.note.as_deref()) {
        match notes.iter_mut().find(|(other, _)| *other == note) {
            Some((_, times)) => *times += 1,
            None => notes.push((note, 1)),
        }
    }
    for (note, times) in notes {
        let _ = match times {
            1 => writeln!(out, "\nNote: {note}"),
            times => writeln!(
                out,
                "\nNote, and it's the same for {times} of these: {note}"
            ),
        };
    }
    let not_in_use: Vec<String> = measured
        .iter()
        .filter(|(_, result)| !result.is_in_use())
        .map(|(project, _)| show(&project.tsconfig))
        .collect();
    if !not_in_use.is_empty() {
        let _ = writeln!(
            out,
            "\nThese have more errors than files, so most likely nobody checks anything with them, or something has to be generated first: {}",
            not_in_use.join(", ")
        );
    }
    write_repeated_work(&mut out, base, &measured, paths).await;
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
        // it's often the same for all of them
        let mut by_reason: Vec<(String, Vec<String>)> = Vec::new();
        for (tsconfig, reason) in failed {
            let reason = reason.lines().next().unwrap_or_default();
            match by_reason.iter_mut().find(|(other, _)| other == reason) {
                Some((_, tsconfigs)) => tsconfigs.push(show(&tsconfig).to_string()),
                None => by_reason.push((reason.to_string(), vec![show(&tsconfig).to_string()])),
            }
        }
        for (reason, tsconfigs) in by_reason {
            let _ = writeln!(out, "- {}: {reason}", tsconfigs.join(", "));
        }
    }
    out += "\nCall `benchmark` with the slowest one as `project` to find out why.";
    Ok(out)
}

/// Another project that checks most of the files of this one too. Both are indexes, and the first is this one.
fn repeated(projects: &[&HashSet<PathBuf>]) -> Vec<(usize, usize, usize)> {
    /// Something of its own, like the tests, doesn't make it another project
    const MOST: f64 = 0.75;
    let mut found = Vec::new();
    for (index, sources) in projects.iter().enumerate() {
        let most = projects
            .iter()
            .enumerate()
            // of two with the same files, only one is too much
            .filter(|(other, others)| {
                *other != index && (others.len(), index) > (sources.len(), *other)
            })
            .map(|(other, others)| (sources.intersection(others).count(), other))
            .max_by_key(|(shared, other)| (*shared, usize::MAX - other));
        if let Some((shared, other)) = most
            && shared > 0
            && shared as f64 >= sources.len() as f64 * MOST
        {
            found.push((index, other, shared));
        }
    }
    found
}

/// A directory with a project, whose files are checked again by projects from elsewhere. That's what happens in a monorepo if a
/// package is imported as source code.
#[derive(Debug, PartialEq)]
struct CheckedAgain {
    directory: PathBuf,
    files: usize,
    /// the directories of the others
    by: Vec<PathBuf>,
}

/// The project that a file belongs to, if that's another one than the one in `root`
fn other_owner<'a>(
    directories: &HashSet<&'a Path>,
    root: &Path,
    source: &Path,
) -> Option<&'a Path> {
    let owner = source
        .ancestors()
        .skip(1)
        .find_map(|a| directories.get(a))?;
    (!root.starts_with(owner) && !owner.starts_with(root)).then_some(*owner)
}

fn checked_by_others(projects: &[(&Path, &HashSet<PathBuf>)]) -> Vec<CheckedAgain> {
    let directories: HashSet<&Path> = projects.iter().map(|(root, _)| *root).collect();
    let mut found: HashMap<&Path, (BTreeSet<&Path>, HashSet<&PathBuf>)> = HashMap::new();
    for (root, sources) in projects {
        for source in *sources {
            if let Some(owner) = other_owner(&directories, root, source) {
                let (by, files) = found.entry(owner).or_default();
                by.insert(root);
                files.insert(source);
            }
        }
    }
    let mut found: Vec<CheckedAgain> = found
        .into_iter()
        .map(|(owner, (by, files))| CheckedAgain {
            directory: owner.to_path_buf(),
            files: files.len(),
            by: by.into_iter().map(Path::to_path_buf).collect(),
        })
        .collect();
    found.sort_by_key(|again| {
        (
            Reverse(again.files * again.by.len()),
            again.directory.clone(),
        )
    });
    found
}

/// How many projects refer to each of these directories, so that they use its declarations
async fn referring_to(
    directories: &[&Path],
    base: &AppData,
    measured: &[(Project, Measured)],
) -> Vec<usize> {
    let mut times = vec![0; directories.len()];
    for (project, _) in measured {
        // asking the compiler takes a while, and most projects have none
        let has_any = std::fs::read_to_string(&project.tsconfig)
            .is_ok_and(|json| json.contains("\"references\""));
        if !has_any {
            continue;
        }
        let references = project.references(base).await;
        for (directory, times) in directories.iter().zip(&mut times) {
            let refers = references
                .iter()
                .any(|reference| reference.root == **directory);
            *times += usize::from(refers);
        }
    }
    times
}

async fn write_repeated_work(
    out: &mut String,
    base: &AppData,
    measured: &[(Project, Measured)],
    paths: &Paths,
) {
    const MAX: usize = 8;
    /// Nobody waits for the others
    const SLOW: f64 = 1.0;
    /// Seconds. With less than that, nobody notices
    const MIN_SAVED: f64 = 3.0;
    let show = |path: &Path| paths.show(&path.to_string_lossy()).to_string();
    let slow: Vec<&(Project, Measured)> = measured
        .iter()
        .filter(|(_, result)| result.metrics.total >= SLOW && result.is_in_use())
        .collect();

    let roots: Vec<(&Path, &HashSet<PathBuf>)> = measured
        .iter()
        .filter(|(_, result)| result.is_in_use())
        .map(|(project, result)| (project.root.as_path(), &result.sources))
        .collect();
    let by_others = checked_by_others(&roots);
    let owners: Vec<&Path> = by_others
        .iter()
        .map(|again| again.directory.as_path())
        .collect();
    let referring = referring_to(&owners, base, measured).await;
    let by_others: Vec<(CheckedAgain, usize)> = by_others
        .into_iter()
        .zip(referring)
        // one other project is normal, unless the rest does it in another way
        .filter(|(again, referring)| again.by.len() > 1 || *referring > 0)
        .collect();

    // The source code of a package that several projects import isn't what makes them the same. That's in the next section.
    let directories: HashSet<&Path> = roots.iter().map(|(root, _)| *root).collect();
    let own: Vec<HashSet<PathBuf>> = slow
        .iter()
        .map(|(project, result)| {
            let is_own = |source: &&PathBuf| {
                other_owner(&directories, &project.root, source).is_none_or(|owner| {
                    !by_others.iter().any(|(again, _)| again.directory == owner)
                })
            };
            result.sources.iter().filter(is_own).cloned().collect()
        })
        .collect();
    let repeated = repeated(&own.iter().collect::<Vec<_>>());
    if !repeated.is_empty() {
        *out += "\n## Checked twice\n\nThese projects have most of their files in common with another one. If both run, for example in CI, then see if one of them is enough, or if the second one can do without those files. If `strict` is a difference, then try it for all of the files: often there are only a few errors, and then it's one check. If it was split because one check needed too much memory, then measure that again: TypeScript 7 needs a lot less, and a few large parts are still faster than many small ones.\n";
    }
    for &(index, other, shared) in repeated.iter().take(MAX) {
        let ((project, result), (other, _)) = (slow[index], slow[other]);
        let total = own[index].len();
        let _ = write!(
            out,
            "- {} ({:.2}s): {} files are in {} too.",
            show(&project.tsconfig),
            result.metrics.total,
            if shared == total {
                format!("all {}", count(total as u64))
            } else {
                format!("{} of {}", count(shared as u64), count(total as u64))
            },
            show(&other.tsconfig),
        );
        let (own, others) = (
            project.compiler_options(base).await,
            other.compiler_options(base).await,
        );
        if let (Some(own), Some(others)) = (own, others) {
            let different = different_keys(&own, &others);
            *out += &match different.as_slice() {
                [] => " The same compiler options, too.".to_string(),
                keys if keys.len() > MAX => {
                    format!(" {} of their compiler options are different.", keys.len())
                }
                keys => format!(" Different options: `{}`.", keys.join("`, `")),
            };
            if only_writes_declarations(&own) {
                *out += if shared == total {
                    " This one writes declarations. With `\"noCheck\": true` in its tsconfig it only does that, and the other one still reports the errors."
                } else {
                    " This one writes declarations. With `\"noCheck\": true` in its tsconfig it only does that. Add the files that it has alone to the other one then, so that they're still checked."
                };
            }
        }
        *out += "\n";
    }
    if repeated.len() > 1 {
        let seconds = |projects: &mut dyn Iterator<Item = &(Project, Measured)>| -> f64 {
            projects.map(|(_, result)| result.metrics.total).sum()
        };
        let twice = seconds(&mut repeated.iter().map(|(index, ..)| slow[*index]));
        let all = seconds(&mut measured.iter());
        let _ = writeln!(
            out,
            "\nTogether, these {} take {twice:.1}s of the {all:.1}s that all projects take one after the other.",
            repeated.len()
        );
    }

    // in a small one it doesn't matter
    let is_much = |(again, referring): &&(CheckedAgain, usize)| match referring {
        0 => again.files * again.by.len() >= 200,
        // The fix is easy, so the time decides. Checking the package itself takes about as long as checking it again.
        _ => {
            let of = |root: &Path| {
                let of_root = measured.iter().filter(|(project, _)| project.root == *root);
                of_root
                    .map(|(_, result)| result.metrics.total)
                    .fold(0.0, f64::max)
            };
            let slow_ones = again.by.iter().filter(|root| of(root) >= SLOW).count();
            of(&again.directory) * slow_ones as f64 >= MIN_SAVED
        }
    };
    let by_others: Vec<_> = by_others.iter().filter(is_much).take(MAX).collect();
    if by_others.is_empty() {
        return;
    }
    *out += "\n## Checked again by the projects that use them\n\nThe source code of these is imported, and not declarations (`.d.ts`), so every project that uses it checks it again.";
    if by_others.iter().any(|(_, referring)| *referring == 0) {
        *out += " The quickest way out is one tsconfig that checks all of these packages together, if they can have the same compiler options. With project references, or with `types` in the package.json that points to built declarations, each of them is only checked once too, but those have to be built first.";
    }
    *out += "\n";
    for (again, referring) in by_others {
        let mut by: Vec<(f64, String)> = again
            .by
            .iter()
            .flat_map(|root| {
                measured
                    .iter()
                    .filter(move |(other, _)| other.root == *root)
            })
            .map(|(other, result)| (result.metrics.total, show(&other.tsconfig)))
            .collect();
        by.sort_by(|a, b| b.0.total_cmp(&a.0));
        let more = by.len().saturating_sub(MAX);
        let names: Vec<String> = by
            .iter()
            .take(MAX)
            .map(|(seconds, name)| format!("{name} ({seconds:.2}s)"))
            .collect();
        let _ = write!(
            out,
            "- {}: {} files, by {}{}.",
            show(&again.directory),
            count(again.files as u64),
            names.join(", "),
            match more {
                0 => String::new(),
                more => format!(" and {more} more"),
            }
        );
        if *referring > 0 {
            let _ = write!(
                out,
                " **No reference to it**, and {} a reference. Those only read its declarations. To fix it: add it to `references` in each of these tsconfigs, like the others have it.",
                match referring {
                    1 => "one other project has".to_string(),
                    referring => format!("{referring} other projects have"),
                }
            );
        }
        *out += "\n";
    }
}

/// Like for a package that others import, in TypeScript 5.6 and later
fn only_writes_declarations(options: &Map<String, Value>) -> bool {
    let is_on = |name| options.get(name) == Some(&Value::Bool(true));
    (is_on("declaration") || is_on("composite")) && !is_on("noEmit") && !is_on("noCheck")
}

/// The compiler options that aren't the same, without those that are only about what's written
fn different_keys(a: &Map<String, Value>, b: &Map<String, Value>) -> Vec<String> {
    const OUTPUT: [&str; 14] = [
        "declaration",
        "declarationDir",
        "declarationMap",
        "emitDeclarationOnly",
        "incremental",
        "inlineSources",
        "noCheck",
        "noEmit",
        "outDir",
        "plugins",
        "removeComments",
        "rootDir",
        "sourceMap",
        "tsBuildInfoFile",
    ];
    let keys: BTreeSet<&String> = a.keys().chain(b.keys()).collect();
    keys.into_iter()
        .filter(|key| !OUTPUT.contains(&key.as_str()) && a.get(*key) != b.get(*key))
        .cloned()
        .collect()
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

    let mut below = find_tsconfigs(&directory);
    let only_to_extend = only_to_extend(&below);
    below.retain(|tsconfig| !only_to_extend.contains(tsconfig));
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

    async fn config<Config: DeserializeOwned>(&self, base: &AppData) -> Option<Config> {
        let app = self.app_data(base, PathBuf::new()).await;
        app.show_config().await
    }

    async fn compiler_options(&self, base: &AppData) -> Option<Map<String, Value>> {
        #[derive(Deserialize)]
        #[serde(rename_all = "camelCase")]
        struct Config {
            #[serde(default)]
            compiler_options: Map<String, Value>,
        }
        Some(self.config::<Config>(base).await?.compiler_options)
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

        let Some(config) = self.config::<Config>(base).await else {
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

    fn files(names: &[&str]) -> HashSet<PathBuf> {
        names.iter().map(PathBuf::from).collect()
    }

    #[test]
    fn finds_projects_with_the_same_files() {
        let all = files(&["/a/1.ts", "/a/2.ts", "/a/3.ts"]);
        let again = all.clone();
        let part = files(&["/a/1.ts", "/a/2.ts"]);
        let other = files(&["/a/1.ts", "/b/2.ts", "/b/3.ts"]);
        // of the first two it's only one that's too much
        assert_eq!(
            repeated(&[&all, &again, &part, &other]),
            [(1, 0, 3), (2, 0, 2)]
        );
        assert_eq!(repeated(&[&part, &all]), [(0, 1, 2)]);
        assert!(repeated(&[&all, &files(&[])]).is_empty());
    }

    #[test]
    fn knows_what_only_writes_declarations() {
        let options = |json: Value| json.as_object().unwrap().clone();
        let writes = serde_json::json!({ "declaration": true, "noEmit": false });
        assert!(only_writes_declarations(&options(writes)));
        for other in [
            serde_json::json!({}),
            serde_json::json!({ "declaration": true, "noEmit": true }),
            serde_json::json!({ "composite": true, "noCheck": true }),
        ] {
            assert!(!only_writes_declarations(&options(other)));
        }
    }

    #[test]
    fn finds_packages_that_are_checked_by_others() {
        let ui = files(&["/r/ui/a.ts", "/r/ui/b.ts"]);
        let web = files(&["/r/web/a.ts", "/r/ui/a.ts", "/r/ui/b.ts"]);
        let docs = files(&["/r/docs/a.ts", "/r/ui/a.ts"]);
        let root = files(&["/r/scripts.ts", "/r/ui/a.ts"]);
        let projects = [
            (Path::new("/r/ui"), &ui),
            (Path::new("/r/web"), &web),
            (Path::new("/r/docs"), &docs),
            // it has everything in it, so it isn't someone who uses the package
            (Path::new("/r"), &root),
        ];
        assert_eq!(
            checked_by_others(&projects),
            [CheckedAgain {
                directory: PathBuf::from("/r/ui"),
                files: 2,
                by: vec![PathBuf::from("/r/docs"), PathBuf::from("/r/web")],
            }]
        );
    }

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

    #[test]
    fn knows_what_is_only_there_to_be_extended() {
        let dir = TempDir::new();
        for (file, json) in [
            // without `include`, these are about every file below them
            (
                "tsconfig.base.json",
                r#"{ "extends": "./tsconfig.lint.json" }"#,
            ),
            ("tsconfig.lint.json", r#"{ "compilerOptions": {} }"#),
            ("tsconfig.json", r#"{ "compilerOptions": {} }"#),
            ("tsconfig.build.json", r#"{ "extends": "./tsconfig.json" }"#),
            ("tsconfig.src.json", r#"{ "include": ["src"] }"#),
            (
                "packages/app/tsconfig.json",
                "{\n  // both\n  \"extends\": [\"../../tsconfig.base\", \"../../tsconfig.src.json\", \"@tsconfig/node26\"]\n}",
            ),
        ] {
            write(dir.path(), &[file]);
            std::fs::write(dir.path().join(file), json).unwrap();
        }
        let mut found: Vec<PathBuf> = only_to_extend(&find_tsconfigs(dir.path()))
            .into_iter()
            .collect();
        found.sort();
        assert_eq!(
            found,
            [
                dir.path().join("tsconfig.base.json"),
                dir.path().join("tsconfig.lint.json")
            ]
        );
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
