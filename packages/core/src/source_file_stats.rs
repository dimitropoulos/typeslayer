//! What's known about every file that was compiled: how long it is, how many types it declares, and how long it took to check

use crate::{
    file_reasons::{FileGraph, ReasonKind, Step, place_of},
    mcp::report::{is_standard_library, package_of},
    source_files::SourceFiles,
    treemap::build_treemap_from_trace,
    validate::{trace_json::TraceEvent, types_json::ResolvedType, utils::TypeId},
};
use indexmap::IndexMap;
use serde::Serialize;
use std::{
    collections::{HashMap, HashSet},
    fs::File,
    io::Read,
    path::Path,
    thread,
};

#[derive(Debug, Clone, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SourceFileStats {
    pub path: String,
    /// The one it's from, unless it's the project's own
    pub package: Option<String>,
    /// It comes with TypeScript, like `lib.dom.d.ts`
    pub is_standard_library: bool,
    /// Not known if the file isn't on this computer (anymore)
    pub lines: Option<usize>,
    /// How many are declared in it
    pub types: usize,
    /// In microseconds. The compiler doesn't check all files, for example because of `skipLibCheck`.
    pub check_time: Option<f64>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SourceFilesStats {
    /// In the order in which they were parsed
    pub files: Vec<SourceFileStats>,
    /// Many types aren't declared anywhere, for example most unions
    pub types_without_file: usize,
    /// Not known if the trace is from somewhere else, or from an older version
    pub graph: Option<ImportGraph>,
}

/// How the files lead to each other. Everything in here is the index of a file.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportGraph {
    /// What the tsconfig asks for
    pub starts: Vec<usize>,
    /// What every file asks for
    pub imports: Vec<Vec<usize>>,
    /// How many others are only there because of it
    pub brings_along: Vec<usize>,
}

impl ImportGraph {
    fn new(graph: &FileGraph, files: &[SourceFileStats]) -> Self {
        // they aren't in the same order
        let mut indexes = vec![None; graph.files().len()];
        for (index, file) in files.iter().enumerate() {
            if let Some(found) = graph.find(&file.path) {
                indexes[found] = Some(index);
            }
        }
        let totals = graph.totals(&vec![1_usize; indexes.len()]);
        let mut imports = vec![Vec::new(); files.len()];
        let mut brings_along = vec![0; files.len()];
        for (found, index) in indexes.iter().enumerate() {
            if let Some(index) = *index {
                imports[index] = graph
                    .imports_of(found)
                    .filter_map(|to| indexes[to])
                    .collect();
                brings_along[index] = totals[found].saturating_sub(1);
            }
        }
        Self {
            starts: graph.starts().filter_map(|start| indexes[start]).collect(),
            imports,
            brings_along,
        }
    }
}

/// Why a file is there, or why a few of them are, like the ones of a package
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WhyFiles {
    /// The shortest way from the tsconfig to one of them
    pub way: Vec<Step>,
    /// Everything else that asks for them, from the closest to the tsconfig to the furthest away
    pub importers: Vec<Importer>,
    /// The others that wouldn't be there without them
    pub brings_along: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Importer {
    pub path: String,
    pub line: Option<usize>,
    pub kind: ReasonKind,
    pub text: Option<String>,
}

/// Nothing if none of them is known
pub fn why_files(graph: &FileGraph, paths: &[String]) -> Option<WhyFiles> {
    let targets: HashSet<usize> = paths.iter().filter_map(|path| graph.find(path)).collect();
    let distances = graph.distances();
    let closest = targets
        .iter()
        .min_by_key(|index| (distances[**index], **index))?;
    let mut sources = SourceFiles::default();

    let mut importers = Vec::new();
    for reason in targets
        .iter()
        .flat_map(|index| &graph.files()[*index].reasons)
    {
        let Some(from) = &reason.from else { continue };
        let index = graph.find(from);
        if index.is_some_and(|index| targets.contains(&index)) {
            continue;
        }
        let importer = Importer {
            path: from.clone(),
            line: place_of(reason, &mut sources).map(|place| place.line),
            kind: reason.kind,
            text: reason.text.clone(),
        };
        importers.push((index.map_or(usize::MAX, |index| distances[index]), importer));
    }
    importers.sort_by(|(a_distance, a), (b_distance, b)| {
        (a_distance, &a.path, a.line, &a.text).cmp(&(b_distance, &b.path, b.line, &b.text))
    });
    let mut importers: Vec<_> = importers
        .into_iter()
        .map(|(_, importer)| importer)
        .collect();
    importers.dedup();

    Some(WhyFiles {
        way: graph.way_to(*closest, &mut sources),
        importers,
        brings_along: graph
            .without(|index| targets.contains(&index))
            .into_iter()
            .filter(|index| !targets.contains(index))
            .map(|index| graph.files()[index].path.clone())
            .collect(),
    })
}

/// In `types.json` the paths are always in lowercase, and in the trace they never are.
fn key(path: &str) -> String {
    path.to_lowercase()
}

/// Everything but the lines, because those take a while
pub fn source_file_stats(
    trace: &[TraceEvent],
    types: &[ResolvedType],
    graph: Option<&FileGraph>,
) -> Result<SourceFilesStats, String> {
    let mut files: IndexMap<&str, SourceFileStats> = IndexMap::new();
    for event in trace {
        if let TraceEvent::CreateSourceFile { args, .. } = event {
            files
                .entry(args.path.as_str())
                .or_insert_with(|| SourceFileStats {
                    path: args.path.clone(),
                    package: package_of(&args.path).map(str::to_string),
                    is_standard_library: is_standard_library(&args.path),
                    ..Default::default()
                });
        }
    }

    for node in build_treemap_from_trace(trace)? {
        if let Some(file) = node.path.as_deref().and_then(|path| files.get_mut(path)) {
            file.check_time = Some(node.value);
        }
    }

    let mut indexes: HashMap<String, usize> = HashMap::with_capacity(files.len());
    for (index, path) in files.keys().enumerate() {
        indexes.entry(key(path)).or_insert(index);
    }
    let mut files: Vec<SourceFileStats> = files.into_values().collect();
    let mut types_without_file = 0;
    for declared in types {
        match declared
            .first_declaration
            .as_ref()
            .and_then(|location| indexes.get(&key(&location.path)))
        {
            Some(index) => files[*index].types += 1,
            None => types_without_file += 1,
        }
    }

    Ok(SourceFilesStats {
        graph: graph.map(|graph| ImportGraph::new(graph, &files)),
        files,
        types_without_file,
    })
}

/// What's only interesting about a single file
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SourceFileDetails {
    /// The types that are declared in it and the lines they're on, from the first one to the last one
    pub types: Vec<(TypeId, usize)>,
    /// When the compiler started to check it, in microseconds
    pub check_start: Option<f64>,
}

pub fn source_file_details(
    trace: &[TraceEvent],
    types: &[ResolvedType],
    path: &str,
) -> SourceFileDetails {
    let check_start = trace.iter().find_map(|event| match event {
        TraceEvent::CheckSourceFile { args, common, .. } if args.path == path => Some(common.ts),
        _ => None,
    });
    let path = key(path);
    let mut types: Vec<_> = types
        .iter()
        .filter_map(|declared| {
            let location = declared.first_declaration.as_ref()?;
            (key(&location.path) == path).then_some((declared.id, location.start.line))
        })
        .collect();
    types.sort_by_key(|(_, line)| *line);
    SourceFileDetails { types, check_start }
}

/// Reads all of the files, a few at once
pub fn count_lines(files: &mut [SourceFileStats]) {
    let threads = thread::available_parallelism().map_or(4, |count| count.get().min(8));
    let size = files.len().div_ceil(threads).max(1);
    thread::scope(|scope| {
        for part in files.chunks_mut(size) {
            scope.spawn(|| {
                let mut buffer = vec![0; 64 * 1024];
                for file in part {
                    file.lines = lines_of(Path::new(&file.path), &mut buffer);
                }
            });
        }
    });
}

fn lines_of(path: &Path, buffer: &mut [u8]) -> Option<usize> {
    let mut file = File::open(path).ok()?;
    let mut lines = 0;
    let mut last = b'\n';
    loop {
        match file.read(buffer).ok()? {
            0 => break,
            count => {
                lines += buffer[..count]
                    .iter()
                    .filter(|byte| **byte == b'\n')
                    .count();
                last = buffer[count - 1];
            }
        }
    }
    // the last line doesn't always have an end
    Some(lines + usize::from(last != b'\n'))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::utils::tests::TempDir;
    use serde_json::json;

    const OWN: &str = "/repo/src/App.ts";
    const LIBRARY: &str = "/repo/node_modules/@typescript/linux-x64/lib/lib.dom.d.ts";
    const PACKAGE: &str = "/repo/node_modules/.pnpm/@a+b@1.0.0/node_modules/@a/b/index.d.ts";

    fn trace() -> Vec<TraceEvent> {
        let event = |ph: &str, name: &str, cat: &str, path: &str, ts: f64| json!({ "pid": 1, "tid": 1, "ph": ph, "cat": cat, "ts": ts, "name": name, "args": { "path": path, "checkerId": 0 } });
        serde_json::from_value(json!([
            event("B", "createSourceFile", "parse", LIBRARY, 1.0),
            event("E", "createSourceFile", "parse", LIBRARY, 2.0),
            event("B", "createSourceFile", "parse", PACKAGE, 3.0),
            event("E", "createSourceFile", "parse", PACKAGE, 4.0),
            event("B", "createSourceFile", "parse", OWN, 5.0),
            event("E", "createSourceFile", "parse", OWN, 6.0),
            event("B", "checkSourceFile", "check", OWN, 10.0),
            event("E", "checkSourceFile", "check", OWN, 80.0),
        ]))
        .unwrap()
    }

    fn types() -> Vec<ResolvedType> {
        let at = |path: &str, line: usize| json!({ "path": path.to_lowercase(), "start": { "line": line, "character": 1 }, "end": { "line": line, "character": 5 } });
        serde_json::from_value(json!([
            { "id": 1, "flags": ["Any"] },
            { "id": 2, "flags": ["Object"], "firstDeclaration": at(OWN, 9) },
            { "id": 3, "flags": ["Object"], "firstDeclaration": at(LIBRARY, 1) },
            { "id": 4, "flags": ["Object"], "firstDeclaration": at(OWN, 2) },
            { "id": 5, "flags": ["Object"], "firstDeclaration": at("/elsewhere.ts", 2) },
        ]))
        .unwrap()
    }

    #[test]
    fn knows_where_files_are_from_and_what_is_in_them() {
        let SourceFilesStats {
            files,
            types_without_file,
            graph,
        } = source_file_stats(&trace(), &types(), None).unwrap();
        assert_eq!(graph, None);
        assert_eq!(types_without_file, 2);
        assert_eq!(
            files,
            [
                SourceFileStats {
                    path: LIBRARY.to_string(),
                    package: Some("@typescript/linux-x64".to_string()),
                    is_standard_library: true,
                    types: 1,
                    ..Default::default()
                },
                SourceFileStats {
                    path: PACKAGE.to_string(),
                    package: Some("@a/b".to_string()),
                    ..Default::default()
                },
                SourceFileStats {
                    path: OWN.to_string(),
                    types: 2,
                    check_time: Some(70.0),
                    ..Default::default()
                },
            ]
        );
    }

    #[test]
    fn says_why_files_are_there() {
        let reason = |from: Option<&str>, text: &str| json!({ "kind": if from.is_some() { "import" } else { "include" }, "from": from, "text": text });
        let other = "/repo/node_modules/other/index.d.ts";
        let files = json!([
            { "path": other, "reasons": [reason(Some(PACKAGE), "other")] },
            { "path": PACKAGE, "reasons": [reason(Some(OWN), "@a/b"), reason(Some(other), "@a/b")] },
            { "path": OWN, "reasons": [reason(None, "src")] },
        ]);
        let graph = FileGraph::new(serde_json::from_value(files).unwrap());

        let stats = source_file_stats(&trace(), &types(), Some(&graph)).unwrap();
        // the library isn't in the graph, and the other package isn't in the trace
        assert_eq!(
            stats.graph,
            Some(ImportGraph {
                starts: vec![2],
                imports: vec![vec![], vec![], vec![1]],
                brings_along: vec![0, 1, 2],
            })
        );

        let why = why_files(&graph, &[PACKAGE.to_string()]).unwrap();
        let way: Vec<_> = why.way.iter().map(|step| step.path.as_str()).collect();
        assert_eq!(way, [OWN, PACKAGE]);
        let importers: Vec<_> = why
            .importers
            .iter()
            .map(|importer| importer.path.as_str())
            .collect();
        assert_eq!(importers, [OWN, other]);
        assert_eq!(why.brings_along, [other]);

        let both = why_files(&graph, &[other.to_string(), PACKAGE.to_string()]).unwrap();
        assert_eq!(
            both.importers.len(),
            1,
            "they don't count if they import each other"
        );
        assert!(both.brings_along.is_empty());
        assert_eq!(why_files(&graph, &["/nope.ts".to_string()]), None);
    }

    #[test]
    fn lists_types_by_line() {
        let details = |path: &str| source_file_details(&trace(), &types(), path);
        assert_eq!(
            details(OWN),
            SourceFileDetails {
                types: vec![(4, 2), (2, 9)],
                check_start: Some(10.0),
            }
        );
        assert_eq!(
            details(PACKAGE),
            SourceFileDetails {
                types: vec![],
                check_start: None,
            }
        );
    }

    #[test]
    fn counts_lines() {
        let dir = TempDir::new();
        let texts = ["", "a", "a\n", "a\nb", "a\r\nb\r\n\r\n"];
        let mut files: Vec<_> = texts
            .iter()
            .enumerate()
            .map(|(index, text)| {
                let path = dir.path().join(format!("{index}.ts"));
                std::fs::write(&path, text).unwrap();
                SourceFileStats {
                    path: path.to_string_lossy().into_owned(),
                    ..Default::default()
                }
            })
            .collect();
        files.push(SourceFileStats {
            path: dir.path().join("gone.ts").to_string_lossy().into_owned(),
            ..Default::default()
        });
        count_lines(&mut files);
        let lines: Vec<_> = files.iter().map(|file| file.lines).collect();
        assert_eq!(lines, [Some(0), Some(1), Some(1), Some(2), Some(3), None]);
        count_lines(&mut []);
    }
}
