//! What's known about every file that was compiled: how long it is, how many types it declares, and how long it took to check

use crate::{
    mcp::report::{is_standard_library, package_of},
    treemap::build_treemap_from_trace,
    validate::{trace_json::TraceEvent, types_json::ResolvedType, utils::TypeId},
};
use indexmap::IndexMap;
use serde::Serialize;
use std::{collections::HashMap, fs::File, io::Read, path::Path, thread};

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
}

/// In `types.json` the paths are always in lowercase, and in the trace they never are.
fn key(path: &str) -> String {
    path.to_lowercase()
}

/// Everything but the lines, because those take a while
pub fn source_file_stats(
    trace: &[TraceEvent],
    types: &[ResolvedType],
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
        } = source_file_stats(&trace(), &types()).unwrap();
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
