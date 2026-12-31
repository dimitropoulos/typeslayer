//! Why every file is in the program. A trace doesn't say that, but `--explainFiles` does, and that can be in the same run.

use crate::{
    dominators::{DominatorTree, reachable},
    source_files::{Place, SourceFiles},
    validate::trace_json::TraceEvent,
};
use regex::Regex;
use serde::{Deserialize, Serialize};
use std::{
    collections::{HashMap, HashSet, VecDeque},
    path::Path,
    sync::OnceLock,
};

pub const FILE_REASONS_FILENAME: &str = "file-reasons.json";

/// In English, because that's what's parsed here. It's printed after everything else is done, so it doesn't make the
/// type checking slower.
pub const EXPLAIN_FLAGS: &str = "--explainFiles --locale en";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ReasonKind {
    /// `import`, `export … from`, `require()` and `import()`
    Import,
    /// `/// <reference path="…" />`
    Reference,
    /// `/// <reference types="…" />`
    TypeReference,
    /// `/// <reference lib="…" />`
    LibReference,
    /// The compiler imports it by itself, because of `importHelpers` or `jsx`
    AutomaticImport,
    /// It matches `include` in the tsconfig
    Include,
    /// It's in `files` in the tsconfig
    Files,
    /// It's in `lib` in the tsconfig
    Lib,
    /// What's there if the tsconfig doesn't have a `lib`
    DefaultLib,
    /// It's in `types` in the tsconfig
    Types,
    /// A package in `node_modules/@types`, which are all included if there's a `*` in `types`
    AutomaticTypes,
    Other,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FileReason {
    pub kind: ReasonKind,
    /// The file that asks for it, if it's not the tsconfig that does
    pub from: Option<String>,
    /// How it's written there: what's imported, the pattern of the `include`, or the name of the library
    pub text: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExplainedFile {
    pub path: String,
    pub reasons: Vec<FileReason>,
}

/// One reason, without the path being complete. `None` if it's not a reason, but something else about the file.
fn parse_reason(line: &str) -> Option<FileReason> {
    static REFERENCE: OnceLock<Regex> = OnceLock::new();
    let reference = REFERENCE.get_or_init(|| {
        Regex::new(
            r"^(Imported|Referenced|Type library referenced|Library referenced) via (.+?) from file '(.+?)'(?: with packageId '[^']*')?( to import '.*)?$",
        )
        .unwrap()
    });
    let reason = |kind, text: Option<&str>| {
        Some(FileReason {
            kind,
            from: None,
            text: text.map(str::to_string),
        })
    };
    if let Some(captures) = reference.captures(line) {
        let kind = match &captures[1] {
            _ if captures.get(4).is_some() => ReasonKind::AutomaticImport,
            "Imported" => ReasonKind::Import,
            "Referenced" => ReasonKind::Reference,
            "Type library referenced" => ReasonKind::TypeReference,
            _ => ReasonKind::LibReference,
        };
        return Some(FileReason {
            kind,
            from: Some(captures[3].to_string()),
            text: Some(captures[2].trim_matches(['"', '\'', '`']).to_string()),
        });
    }
    let quoted = || line.split('\'').nth(1);
    let starts = |start: &str| line.starts_with(start);
    if starts("Matched by ") {
        reason(ReasonKind::Include, quoted())
    } else if starts("Part of 'files' list") {
        reason(ReasonKind::Files, None)
    } else if starts("Library '") {
        reason(ReasonKind::Lib, quoted())
    } else if starts("Default library") {
        reason(ReasonKind::DefaultLib, quoted())
    } else if starts("Entry point of type library") {
        reason(ReasonKind::Types, quoted())
    } else if starts("Entry point for implicit type library") {
        reason(ReasonKind::AutomaticTypes, quoted())
    } else if starts("Root file specified")
        || starts("Source from referenced project")
        || starts("Supplemental virtual file")
    {
        reason(ReasonKind::Other, None)
    } else {
        None
    }
}

/// These lines come after the reasons
fn is_about_file(line: &str) -> bool {
    ["File is ", "File redirects to file "]
        .iter()
        .any(|start| line.starts_with(start))
}

/// Takes what `--explainFiles` printed out of what the compiler printed. Returns the rest of it too, because there can be
/// tens of thousands of these lines.
///
/// The paths are how the compiler shows them: relative to the directory that it runs in.
fn split_output(stdout: &str) -> (Vec<ExplainedFile>, String) {
    const INDENT: &str = "   ";
    // the lines that say more about an error can have the same indentation
    let explanation = |line: &str| {
        let line = line.strip_prefix(INDENT)?;
        if line.starts_with(' ') {
            return None;
        }
        let reason = parse_reason(line);
        (reason.is_some() || is_about_file(line)).then_some(reason)
    };
    let mut files: Vec<ExplainedFile> = Vec::new();
    let mut rest = String::with_capacity(stdout.len().min(1 << 16));
    let mut lines = stdout.lines().peekable();
    while let Some(line) = lines.next() {
        let is_file = !line.is_empty()
            && !line.starts_with(' ')
            && lines.peek().is_some_and(|next| explanation(next).is_some());
        if !is_file {
            rest += line;
            rest.push('\n');
            continue;
        }
        let mut reasons = Vec::new();
        while let Some(reason) = lines.peek().and_then(|next| explanation(next)) {
            reasons.extend(reason);
            lines.next();
        }
        files.push(ExplainedFile {
            path: line.to_string(),
            reasons,
        });
    }
    (files, rest)
}

/// Like `Path::join`, but it also takes out the `..`, and it's always with slashes, like the paths in a trace.
fn absolute(directory: &str, path: &str) -> String {
    let path = path.replace('\\', "/");
    let is_absolute = path.starts_with('/') || path.get(1..3) == Some(":/");
    if is_absolute {
        return path;
    }
    let mut parts: Vec<&str> = directory.trim_end_matches('/').split('/').collect();
    for part in path.split('/') {
        match part {
            "." | "" => {}
            ".." if parts.len() > 1 => {
                parts.pop();
            }
            part => parts.push(part),
        }
    }
    parts.join("/")
}

fn with_slashes(path: &Path) -> String {
    let path = path.to_string_lossy();
    // what `canonicalize` puts in front of it on Windows
    path.strip_prefix(r"\\?\")
        .unwrap_or(&path)
        .replace('\\', "/")
}

/// To compare paths with each other. Not all file systems care about the case.
fn key(path: &str) -> String {
    if cfg!(any(windows, target_os = "macos")) {
        path.to_lowercase()
    } else {
        path.to_string()
    }
}

/// The files in what the compiler printed, and the rest of what it printed
pub fn take_file_reasons(stdout: &str, directory: &Path) -> (Vec<ExplainedFile>, String) {
    let (mut files, rest) = split_output(stdout);
    // The compiler can have gotten there through a symlink, and then it depends on the platform what it makes of that.
    // These are the same files either way, so it's whichever one has them.
    let given = with_slashes(directory);
    let real = directory.canonicalize().map(|path| with_slashes(&path));
    let exists = |directory: &str| {
        files
            .iter()
            .rev()
            .take(20)
            .filter(|file| Path::new(&absolute(directory, &file.path)).exists())
            .count()
    };
    let directory = match real {
        Ok(real) if real != given && exists(&real) > exists(&given) => real,
        _ => given,
    };
    for file in &mut files {
        file.path = absolute(&directory, &file.path);
        for from in file
            .reasons
            .iter_mut()
            .filter_map(|reason| reason.from.as_mut())
        {
            *from = absolute(&directory, from);
        }
    }
    (files, rest)
}

/// If the trace is about other files, because it was replaced for example, then this doesn't belong to it.
fn belongs_to(files: &[ExplainedFile], trace: &[TraceEvent]) -> bool {
    let known: HashSet<String> = files.iter().map(|file| key(&file.path)).collect();
    trace
        .iter()
        .filter_map(|event| match event {
            TraceEvent::CheckSourceFile { args, .. } => Some(&args.path),
            _ => None,
        })
        .all(|path| known.contains(&key(path)))
}

/// `None` if it's not known: it's from a version of TypeSlayer that didn't ask, or somebody uploaded a trace.
pub fn read_file_reasons(outputs_dir: &Path, trace: &[TraceEvent]) -> Option<Vec<ExplainedFile>> {
    let json = std::fs::read(outputs_dir.join(FILE_REASONS_FILENAME)).ok()?;
    let files: Vec<ExplainedFile> = serde_json::from_slice(&json).ok()?;
    (!files.is_empty() && belongs_to(&files, trace)).then_some(files)
}

/// One step on the way to a file
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Step {
    pub path: String,
    /// Why this one is there: because of the step before it, or because of the tsconfig if it's the first one
    pub kind: ReasonKind,
    pub text: Option<String>,
    /// Where that's written, in the file of the step before it
    pub line: Option<usize>,
    /// Every way to the file goes through this one
    pub is_only_way: bool,
}

/// How the files of a program lead to each other
#[derive(Debug, Clone)]
pub struct FileGraph {
    files: Vec<ExplainedFile>,
    indexes: HashMap<String, usize>,
    imports: Vec<Vec<u32>>,
    /// the ones that are there because of the tsconfig
    starts: Vec<u32>,
    tree: DominatorTree,
}

impl FileGraph {
    pub fn new(files: Vec<ExplainedFile>) -> Self {
        let mut indexes = HashMap::with_capacity(files.len());
        for (index, file) in files.iter().enumerate() {
            indexes.entry(key(&file.path)).or_insert(index);
        }
        let mut imports = vec![Vec::new(); files.len()];
        let mut starts = Vec::new();
        for (index, file) in files.iter().enumerate() {
            for reason in &file.reasons {
                match &reason.from {
                    Some(from) => {
                        if let Some(from) = indexes.get(&key(from)) {
                            imports[*from].push(index as u32);
                        }
                    }
                    None if starts.last() == Some(&(index as u32)) => {}
                    None => starts.push(index as u32),
                }
            }
        }
        for targets in &mut imports {
            targets.sort_unstable();
            targets.dedup();
        }
        let tree = DominatorTree::new(&imports, &starts);
        Self {
            files,
            indexes,
            imports,
            starts,
            tree,
        }
    }

    pub fn files(&self) -> &[ExplainedFile] {
        &self.files
    }

    pub fn find(&self, path: &str) -> Option<usize> {
        self.indexes.get(&key(path)).copied()
    }

    /// What this file asks for by itself
    pub fn imports_of(&self, index: usize) -> impl ExactSizeIterator<Item = usize> {
        self.imports[index].iter().map(|index| *index as usize)
    }

    /// The files that wouldn't be there without this one, for every file. Counts the file as well.
    pub fn totals<T: Copy + std::ops::AddAssign>(&self, weights: &[T]) -> Vec<T> {
        self.tree.totals(weights)
    }

    /// Everything that wouldn't be there without these, and these themselves
    pub fn without(&self, gone: impl Fn(usize) -> bool) -> Vec<usize> {
        let left = reachable(&self.imports, &self.starts, |index| gone(index as usize));
        // an import that isn't a file of its own can keep something there that nothing leads to
        let before = reachable(&self.imports, &self.starts, |_| false);
        (0..self.files.len())
            .filter(|index| before[*index] && !left[*index])
            .collect()
    }

    /// The ones that the tsconfig asks for
    pub fn starts(&self) -> impl Iterator<Item = usize> {
        self.starts.iter().map(|index| *index as usize)
    }

    /// How many imports each file is away from the tsconfig
    pub fn distances(&self) -> Vec<usize> {
        let mut distances = vec![usize::MAX; self.files.len()];
        let mut queue: VecDeque<usize> = self.starts().collect();
        for start in &queue {
            distances[*start] = 0;
        }
        while let Some(index) = queue.pop_front() {
            for next in self.imports_of(index) {
                if distances[next] == usize::MAX {
                    distances[next] = distances[index] + 1;
                    queue.push_back(next);
                }
            }
        }
        distances
    }

    /// A shortest way from the tsconfig to a file
    pub fn way_to(&self, target: usize, sources: &mut SourceFiles) -> Vec<Step> {
        let mut came_from: Vec<Option<usize>> = vec![None; self.files.len()];
        let mut is_found = vec![false; self.files.len()];
        let mut queue = VecDeque::new();
        for start in &self.starts {
            is_found[*start as usize] = true;
            queue.push_back(*start as usize);
        }
        while let Some(index) = queue.pop_front() {
            if index == target {
                break;
            }
            for next in self.imports_of(index) {
                if !std::mem::replace(&mut is_found[next], true) {
                    came_from[next] = Some(index);
                    queue.push_back(next);
                }
            }
        }

        let mut way = vec![target];
        while let Some(previous) = came_from[way[way.len() - 1]] {
            way.push(previous);
        }
        way.reverse();

        let needed: HashSet<usize> = self.tree.ancestors(target).collect();
        let mut previous: Option<usize> = None;
        way.into_iter()
            .map(|index| {
                let file = &self.files[index];
                let from = previous.replace(index).map(|from| &self.files[from].path);
                let reason = file.reasons.iter().find(|reason| {
                    reason.from.as_ref().map(|from| key(from)) == from.map(|from| key(from))
                });
                Step {
                    path: file.path.clone(),
                    kind: reason.map_or(ReasonKind::Other, |reason| reason.kind),
                    text: reason.and_then(|reason| reason.text.clone()),
                    line: reason.and_then(|reason| place_of(reason, sources)?.line.into()),
                    is_only_way: index == target || needed.contains(&index),
                }
            })
            .collect()
    }
}

/// Where the import is. The compiler only says which file it's in.
pub fn place_of(reason: &FileReason, sources: &mut SourceFiles) -> Option<Place> {
    let path = reason.from.clone()?;
    let text = reason.text.as_ref()?;
    // the same words can be somewhere else as well, but not between quotes
    let line = match reason.kind {
        ReasonKind::AutomaticImport => None,
        _ => ['"', '\'', '`']
            .iter()
            .filter_map(|quote| sources.line_with(&path, &format!("{quote}{text}{quote}")))
            .min(),
    }?;
    Some(Place { path, line })
}

#[cfg(test)]
pub mod tests {
    use super::*;
    use crate::utils::tests::TempDir;

    const OUTPUT: &str = r#"src/a.ts(1,7): error TS2322: Type 'string' is not assignable to type 'number'.
  The types don't fit.
    Nested once more.
../lib/lib.es5.d.ts
   Library referenced via 'es5' from file '../lib/lib.es2015.d.ts'
../lib/lib.es2015.d.ts
   Library 'lib.es2015.d.ts' specified in compilerOptions
   Default library for target 'es2025'
src/b's.ts
   Imported via "./b's" from file 'src/index.ts'
   Imported via './b\'s' from file 'src/a.ts'
   Matched by include pattern 'src/**/*' in 'tsconfig.json'
   File is ECMAScript module because 'package.json' has field "type" with value "module"
node_modules/hell/index.d.ts
   Imported via "hell" from file 'src/b's.ts' with packageId 'hell/index.d.ts@6.6.6'
   Type library referenced via 'hell' from file 'src/a.ts' with packageId 'hell/index.d.ts@6.6.6'
   Imported via "hell/jsx-runtime" from file 'src/a.ts' with packageId 'hell@6.6.6' to import 'jsx' and 'jsxs' factory functions
   Referenced via './hell.d.ts' from file 'src/a.ts'
   Entry point of type library 'hell' specified in compilerOptions with packageId 'hell@6.6.6'
   Entry point for implicit type library 'hell'
   File redirects to file 'node_modules/other/index.d.ts'
src/index.ts
   Part of 'files' list in tsconfig.json
   Matched by default include pattern '**/*'
   Root file specified for compilation

Files:                         5
"#;

    #[test]
    fn takes_the_files_out_of_what_the_compiler_printed() {
        let (files, rest) = take_file_reasons(OUTPUT, Path::new("/repo/app"));
        assert_eq!(
            rest.lines().collect::<Vec<_>>(),
            [
                "src/a.ts(1,7): error TS2322: Type 'string' is not assignable to type 'number'.",
                "  The types don't fit.",
                "    Nested once more.",
                "",
                "Files:                         5",
            ]
        );
        let paths: Vec<&str> = files.iter().map(|file| file.path.as_str()).collect();
        assert_eq!(
            paths,
            [
                "/repo/lib/lib.es5.d.ts",
                "/repo/lib/lib.es2015.d.ts",
                "/repo/app/src/b's.ts",
                "/repo/app/node_modules/hell/index.d.ts",
                "/repo/app/src/index.ts"
            ]
        );
        let reasons = |index: usize| -> Vec<(ReasonKind, Option<&str>, Option<&str>)> {
            files[index]
                .reasons
                .iter()
                .map(|reason| (reason.kind, reason.from.as_deref(), reason.text.as_deref()))
                .collect()
        };
        use ReasonKind::*;
        assert_eq!(
            reasons(0),
            [(LibReference, Some("/repo/lib/lib.es2015.d.ts"), Some("es5"))]
        );
        assert_eq!(
            reasons(1),
            [
                (Lib, None, Some("lib.es2015.d.ts")),
                (DefaultLib, None, Some("es2025"))
            ]
        );
        let (a, b) = (Some("/repo/app/src/a.ts"), Some("/repo/app/src/b's.ts"));
        assert_eq!(
            reasons(2),
            [
                (Import, Some("/repo/app/src/index.ts"), Some("./b's")),
                (Import, a, Some(r"./b\'s")),
                (Include, None, Some("src/**/*")),
            ]
        );
        assert_eq!(
            reasons(3),
            [
                (Import, b, Some("hell")),
                (TypeReference, a, Some("hell")),
                (AutomaticImport, a, Some("hell/jsx-runtime")),
                (Reference, a, Some("./hell.d.ts")),
                (Types, None, Some("hell")),
                (AutomaticTypes, None, Some("hell")),
            ]
        );
        assert_eq!(
            reasons(4),
            [
                (Files, None, None),
                (Include, None, Some("**/*")),
                (Other, None, None)
            ]
        );
    }

    #[test]
    fn makes_paths_absolute() {
        assert_eq!(absolute("/a/b", "../c/./d.ts"), "/a/c/d.ts");
        assert_eq!(absolute("/", "a.ts"), "/a.ts");
        assert_eq!(absolute("C:/a", "../b.ts"), "C:/b.ts");
        assert_eq!(absolute("C:/a", "D:/b.ts"), "D:/b.ts");
        assert_eq!(absolute("/a", "/b.ts"), "/b.ts");
    }

    /// index → report → charts → themes → demon, and report → other
    pub fn graph(directory: &Path) -> FileGraph {
        let path = |name: &str| format!("{}/{name}", with_slashes(directory));
        let file = |name: &str, reasons: &[(&str, &str)]| ExplainedFile {
            path: path(name),
            reasons: reasons
                .iter()
                .map(|(from, text)| FileReason {
                    kind: if from.is_empty() {
                        ReasonKind::Include
                    } else {
                        ReasonKind::Import
                    },
                    from: (!from.is_empty()).then(|| path(from)),
                    text: Some(text.to_string()),
                })
                .collect(),
        };
        const CHARTS: &str = "node_modules/charts/index.d.ts";
        const THEMES: &str = "node_modules/charts/themes.d.ts";
        FileGraph::new(vec![
            file("node_modules/demon/index.d.ts", &[(THEMES, "demon")]),
            file(THEMES, &[(CHARTS, "./themes")]),
            file(
                CHARTS,
                &[("src/report.ts", "charts"), ("src/other.ts", "charts")],
            ),
            file("src/other.ts", &[("src/report.ts", "./other")]),
            file(
                "src/report.ts",
                &[("", "src/index.ts"), ("src/index.ts", "./report")],
            ),
            file("src/index.ts", &[("", "src/index.ts")]),
        ])
    }

    #[test]
    fn finds_the_way_to_a_file_and_what_is_only_there_because_of_it() {
        let dir = TempDir::new();
        std::fs::create_dir_all(dir.path().join("src")).unwrap();
        std::fs::write(
            dir.path().join("src/report.ts"),
            "// charts\nimport './other';\nimport { all } from 'charts';\n",
        )
        .unwrap();
        let graph = graph(dir.path());
        let demon = graph.find(&graph.files()[0].path).unwrap();
        let way = graph.way_to(demon, &mut SourceFiles::default());
        let shown: Vec<_> = way
            .iter()
            .map(|step| {
                let name = step
                    .path
                    .rsplit_once("node_modules/")
                    .or(step.path.rsplit_once("src/"));
                (
                    name.unwrap().1,
                    step.text.as_deref().unwrap(),
                    step.line,
                    step.is_only_way,
                )
            })
            .collect();
        assert_eq!(
            shown,
            [
                ("report.ts", "src/index.ts", None, true),
                ("charts/index.d.ts", "charts", Some(3), true),
                ("charts/themes.d.ts", "./themes", None, true),
                ("demon/index.d.ts", "demon", None, true),
            ]
        );
        assert_eq!(graph.totals(&[1; 6]), [1, 2, 3, 1, 5, 1]);
        assert_eq!(graph.without(|index| index == 1), [0, 1]);
        assert_eq!(
            graph.without(|index| graph.files()[index].path.contains("/charts/")),
            [0, 1, 2]
        );
        assert!(graph.without(|_| false).is_empty());
        assert_eq!(graph.starts().collect::<Vec<_>>(), [4, 5]);
        assert_eq!(graph.distances()[4], 0);
        assert_eq!(graph.distances()[demon], 3);
    }
}
