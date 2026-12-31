mod collector;
pub mod constants;
mod depth_limits;
pub mod duplicate_node_modules;
mod emitted_imports;
mod file_statistics;
mod hotspots;
pub mod node_module_paths;
mod related_types;
mod spans;
mod type_origins;
mod types;

pub use depth_limits::DepthLimitKind;
pub use file_statistics::FileStatistics;
pub use spans::create_spans;
pub use types::*;

use crate::{
    source_files::SourceFiles,
    validate::trace_json::{TRACE_JSON_FILENAME, TraceEvent},
};
use collector::Collector;
use constants::ANALYZE_TRACE_FILENAME;
use depth_limits::group_by_kind;
use duplicate_node_modules::get_duplicate_node_modules;
use hotspots::get_hotspots;
use related_types::find_related_types;
use spans::create_span_tree;
use std::{
    collections::{BTreeMap, HashMap},
    fs,
    fs::File,
    io,
    path::Path,
};
use type_origins::count_types_by_origin;

fn validate_options(options: &AnalyzeTraceOptions) -> Result<(), String> {
    if options.force_millis < options.skip_millis {
        return Err("forceMillis cannot be less than skipMillis".to_string());
    }
    Ok(())
}

/// Finds out what's slow, from the files that `--generateTrace` leaves in a directory. Doesn't change anything in it.
pub fn analyze(dir: &Path, options: &AnalyzeTraceOptions) -> Result<AnalyzeTraceResult, String> {
    analyze_files(dir, options).map(|(result, _)| result)
}

/// [`analyze`], and how many types there are from every file and package
pub fn analyze_with_origins(
    dir: &Path,
    options: &AnalyzeTraceOptions,
) -> Result<(AnalyzeTraceResult, BTreeMap<String, u64>), String> {
    let (result, real_paths) = analyze_files(dir, options)?;
    let origins = count_types_by_origin(dir, &real_paths)?;
    Ok((result, origins))
}

/// With the paths of all files by how the compiler writes them for the types, which is in lowercase
fn analyze_files(
    dir: &Path,
    options: &AnalyzeTraceOptions,
) -> Result<(AnalyzeTraceResult, HashMap<String, String>), String> {
    validate_options(options)?;
    if !dir.is_dir() {
        return Err(format!("{} is not a directory", dir.display()));
    }
    let trace = File::open(dir.join(TRACE_JSON_FILENAME)).map_err(|e| match e.kind() {
        io::ErrorKind::NotFound if has_several_projects(dir) => format!(
            "{} has the traces of several projects, which older versions of TypeScript make for `tsc --build`. TypeSlayer needs the trace of a single one, made by TypeScript 7.1 or newer: `tsc --project <tsconfig> --generateTrace <directory>`.",
            dir.display()
        ),
        io::ErrorKind::NotFound => format!(
            "{TRACE_JSON_FILENAME} must exist in {}. first run --generateTrace",
            dir.display()
        ),
        _ => format!("Failed to open {TRACE_JSON_FILENAME}: {e}"),
    })?;

    let mut sources = SourceFiles::default();
    let collected = Collector::read(trace, options, &mut sources)?;

    let mut warnings = Vec::new();
    if collected.is_cut_off {
        warnings.push(format!(
            "{TRACE_JSON_FILENAME} isn't complete, so the compiler probably crashed or was stopped. This is about what it did before that."
        ));
    }
    if !collected.unknown.is_empty() {
        let names: Vec<String> = collected
            .unknown
            .iter()
            .map(|(name, count)| format!("{name} ({count})"))
            .collect();
        warnings.push(format!(
            "This version of TypeSlayer doesn't know some of the events, so they were left out: {}",
            names.join(", ")
        ));
    }

    let unterminated_events = collected
        .spans
        .unclosed_stack
        .iter()
        .rev()
        .cloned()
        .collect();
    let unmatched_end_events = collected.spans.unmatched_end_events.clone();
    let elapsed = collected.spans.last_span_end - collected.spans.first_span_start;
    let hot_spots = get_hotspots(
        create_span_tree(collected.spans, options),
        options.import_expression_threshold,
        &mut sources,
    );
    let real_paths: HashMap<String, String> = collected
        .file_durations
        .keys()
        .map(|path| (path.to_lowercase(), path.clone()))
        .collect();
    let types = if options.expand_types {
        find_related_types(dir, &hot_spots, &real_paths).unwrap_or_else(|e| {
            warnings.push(format!("The types of the hot spots are missing: {e}"));
            Vec::new()
        })
    } else {
        Vec::new()
    };
    let node_module_paths = collected.node_modules.build();

    let result = AnalyzeTraceResult {
        depth_limits: group_by_kind(collected.depth_limits),
        file_statistics: FileStatistics::new(&collected.file_durations),
        elapsed: Some(elapsed.max(0.0)),
        duplicate_packages: get_duplicate_node_modules(&node_module_paths),
        hot_spots,
        types,
        unterminated_events,
        unmatched_end_events,
        warnings,
        node_module_paths,
    };
    Ok((result, real_paths))
}

/// `trace.1.json` and so on
fn has_several_projects(dir: &Path) -> bool {
    fs::read_dir(dir).is_ok_and(|entries| {
        entries.flatten().any(|entry| {
            let name = entry.file_name();
            let name = name.to_string_lossy();
            name.starts_with("trace.") && name.ends_with(".json")
        })
    })
}

/// [`analyze`] for the outputs of TypeSlayer itself, which is also where it writes the result.
pub fn analyze_trace(
    trace_dir: &str,
    options: Option<AnalyzeTraceOptions>,
) -> Result<AnalyzeTraceResult, String> {
    let options = options.unwrap_or(AnalyzeTraceOptions {
        // whoever uses these outputs has all types already
        expand_types: false,
        ..AnalyzeTraceOptions::default()
    });
    let dir = Path::new(trace_dir);
    let result = analyze(dir, &options)?;
    let json = serde_json::to_string_pretty(&result)
        .map_err(|e| format!("Failed to serialize result: {e}"))?;
    fs::write(dir.join(ANALYZE_TRACE_FILENAME), json)
        .map_err(|e| format!("Failed to write {ANALYZE_TRACE_FILENAME}: {e}"))?;
    Ok(result)
}

/// Only the hot spots, for when the rest isn't needed
pub fn find_hot_spots(
    trace: &[TraceEvent],
    options: &AnalyzeTraceOptions,
) -> Result<Vec<HotSpot>, String> {
    validate_options(options)?;
    Ok(get_hotspots(
        create_span_tree(create_spans(trace), options),
        options.import_expression_threshold,
        &mut SourceFiles::default(),
    ))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{
        treemap::build_treemap_from_trace,
        type_graph::TypeGraph,
        utils::tests::TempDir,
        validate::{
            compiler_outputs::normalize_compiler_outputs,
            trace_json::parse_trace_json,
            types_json::{TYPES_JSON_FILENAME, parse_types_json},
        },
    };
    use serde_json::{Value, json};
    use std::{io::BufReader, path::PathBuf};

    /// Goes through everything that TypeSlayer does with the outputs of the compiler, for every supported version of it
    #[test]
    fn works_with_the_outputs_of_every_supported_version() {
        let traces = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../testbed/traces");
        let mut versions = 0;
        for entry in fs::read_dir(traces).unwrap() {
            let version = entry.unwrap().path();
            if !version.is_dir() {
                continue;
            }
            versions += 1;

            let dir = TempDir::new();
            for file in fs::read_dir(&version).unwrap() {
                let file = file.unwrap();
                fs::copy(file.path(), dir.path().join(file.file_name())).unwrap();
            }
            normalize_compiler_outputs(dir.path()).unwrap();

            let open = |filename: &str| {
                let path = dir.path().join(filename);
                let file = File::open(&path).unwrap();
                (path, BufReader::new(file))
            };
            let (path, reader) = open(TYPES_JSON_FILENAME);
            let types =
                parse_types_json(path, reader).unwrap_or_else(|e| panic!("{version:?} {e}"));
            assert!(types.iter().enumerate().all(|(index, t)| t.id == index));
            let (path, reader) = open(TRACE_JSON_FILENAME);
            let trace =
                parse_trace_json(path, reader).unwrap_or_else(|e| panic!("{version:?} {e}"));

            let result = analyze_trace(&dir.path().to_string_lossy(), None)
                .unwrap_or_else(|e| panic!("{version:?} {e}"));
            assert!(result.unterminated_events.is_empty(), "{version:?}");
            assert!(
                result
                    .depth_limits
                    .values()
                    .any(|events| !events.is_empty())
            );
            assert!(result.file_statistics.total_files > 0);

            let treemap = build_treemap_from_trace(&trace).unwrap();
            assert!(!treemap.is_empty());
            assert!(treemap.iter().all(|node| node.value > 0.0), "{version:?}");

            TypeGraph::from_types(&types, 100);
        }
        assert!(versions > 0);
    }

    const SECOND: f64 = 1_000_000.0;

    /// A trace where checking `slow.ts` takes a second
    struct Trace {
        dir: TempDir,
        events: Vec<Value>,
        source: String,
        types: Value,
    }

    impl Trace {
        fn new() -> Self {
            let dir = TempDir::new();
            let source = dir.path().join("Slow.ts").to_string_lossy().into_owned();
            let text = "const a = 1;\n\n// a comment\n  const é = 1, b = slow();\n";
            fs::write(&source, text).unwrap();
            let location = json!({ "line": 4, "character": 17 });
            let types = json!([
                { "id": 1, "flags": ["Union"], "unionTypes": [2, 3], "firstDeclaration": { "path": source.to_lowercase(), "start": location, "end": location } },
                { "id": 2, "flags": ["Object"], "symbolName": "Member" },
                { "id": 3, "flags": ["StringLiteral"], "display": "x".repeat(10_000) },
                { "id": 4, "flags": ["Object"], "symbolName": "Unrelated" },
            ]);
            let mut trace = Self {
                dir,
                events: vec![],
                source: source.clone(),
                types,
            };
            for (ph, ts) in [("B", 0.0), ("E", 10.0)] {
                trace.add(ph, "createSourceFile", ts, json!({ "path": source }));
            }
            let args = json!({ "checkerId": 0, "path": source });
            trace.add("B", "checkSourceFile", 10.0, args);
            trace
        }

        fn add(&mut self, ph: &str, name: &str, ts: f64, args: Value) -> &mut Value {
            self.events.push(json!({
                "pid": 1, "tid": 2, "ph": ph, "cat": "check", "ts": ts, "name": name, "args": args
            }));
            self.events.last_mut().unwrap()
        }

        fn took(&mut self, name: &str, ts: f64, dur: f64, args: Value) {
            self.add("X", name, ts, args)["dur"] = json!(dur);
        }

        /// A piece of the source
        fn code(&self, text: &str) -> Value {
            let pos = fs::read_to_string(&self.source)
                .unwrap()
                .find(text)
                .unwrap();
            json!({ "checkerId": 0, "kind": 1, "pos": pos, "end": pos + text.len(), "path": self.source })
        }

        fn end(&mut self) {
            let args = json!({ "checkerId": 0, "path": self.source });
            self.add("E", "checkSourceFile", SECOND, args);
        }

        fn write(&self) {
            let write = |name: &str, contents: &Value| {
                fs::write(self.dir.path().join(name), contents.to_string()).unwrap();
            };
            write("trace.json", &json!(self.events));
            write("types_0.json", &self.types);
        }

        fn analyze(&self) -> AnalyzeTraceResult {
            self.write();
            let result = analyze(self.dir.path(), &AnalyzeTraceOptions::default()).unwrap();
            // it's also read again, by the app
            let json = serde_json::to_string(&result).unwrap();
            let read: AnalyzeTraceResult = serde_json::from_str(&json).unwrap();
            assert_eq!(serde_json::to_string(&read).unwrap(), json);
            result
        }
    }

    #[test]
    fn says_where_the_hot_spots_are_and_what_their_types_are() {
        let mut trace = Trace::new();
        let comparison = json!({ "checkerId": 0, "sourceId": 1, "targetId": 2 });
        trace.took("structuredTypeRelatedTo", 20.0, 0.8 * SECOND, comparison);
        let code = trace.code("\n\n// a comment\n  const é = 1, b = slow()");
        trace.took("checkDeferredNode", 20.0, 0.9 * SECOND, code);
        trace.end();
        let result = trace.analyze();

        assert_eq!(result.warnings, Vec::<String>::new());
        let elapsed = result.elapsed.unwrap();
        assert!((0.9 * SECOND..=SECOND).contains(&elapsed), "{elapsed}");
        let file = &result.hot_spots[0];
        assert_eq!(file.path.as_deref(), Some(Path::new(&trace.source)));
        let code = &file.children[0];
        assert_eq!(code.description, "checkDeferredNode");
        assert_eq!((code.start_line, code.start_char), (Some(4), Some(3)));
        assert_eq!((code.end_line, code.end_char), (Some(4), Some(26)));
        assert_eq!(code.start_offset, None);
        let comparison = &code.children[0];
        assert_eq!(comparison.types, Some(vec![1, 2]));
        assert_eq!(comparison.checker_id, Some(0));

        let types: Vec<usize> = result.types.iter().map(|t| t.resolved_type.id).collect();
        assert_eq!(types, [1, 2, 3]);
        let declared_in = result.types[0].resolved_type.get_path();
        assert_eq!(declared_in.as_ref(), Some(&trace.source));
        let display = result.types[2].resolved_type.display.as_ref().unwrap();
        assert!(display.len() < 5_000);
    }

    #[test]
    fn gives_the_offset_without_the_source() {
        let mut trace = Trace::new();
        let code = trace.code("b = slow()");
        trace.took("checkExpression", 20.0, 0.9 * SECOND, code.clone());
        trace.end();
        fs::remove_file(&trace.source).unwrap();
        let hot_spot = &trace.analyze().hot_spots[0].children[0];
        assert_eq!(hot_spot.start_line, None);
        assert_eq!(json!(hot_spot.start_offset), code["pos"]);
        assert_eq!(json!(hot_spot.end_offset), code["end"]);
    }

    #[test]
    fn leaves_out_what_is_too_short() {
        let mut trace = Trace::new();
        let comparison = json!({ "checkerId": 0, "sourceId": 1, "targetId": 2 });
        // both are most of what they're in
        trace.took("structuredTypeRelatedTo", 20.0, 90_000.0, comparison);
        let code = trace.code("b = slow()");
        trace.took("checkExpression", 20.0, 110_000.0, code);
        let args = json!({ "checkerId": 0, "path": trace.source });
        trace.add("E", "checkSourceFile", 120_000.0, args);
        let file = &trace.analyze().hot_spots[0];
        assert_eq!(file.children[0].description, "checkExpression");
        assert!(file.children[0].children.is_empty());
    }

    #[test]
    fn says_where_a_limit_was_hit() {
        let mut trace = Trace::new();
        for (ts, size) in [(30.0, 1_000_000), (50.0, 2_000_000)] {
            let args = json!({ "checkerId": 0, "size": size });
            trace.add("I", "checkCrossProductUnion_DepthLimit", ts, args)["s"] = json!("g");
            if ts == 30.0 {
                // the smallest one goes first, and it's not about what is after it
                for text in ["b = slow()", "const é = 1, b = slow()"] {
                    let code = trace.code(text);
                    trace.took("checkExpression", 20.0, 20.0, code);
                }
            }
        }
        // it began right after the second one, before the clock moved on
        let library = json!({ "checkerId": 0, "path": "/lib/lib.dom.d.ts", "pos": 1, "end": 5 });
        trace.took("checkExpression", 50.0, 1.0, library);
        trace.end();
        let result = trace.analyze();
        assert_eq!(result.depth_limits.len(), 8);
        let hits = &result.depth_limits[&DepthLimitKind::CheckCrossProductUnion];
        let places: Vec<_> = hits
            .iter()
            .map(|hit| (hit.path.as_ref(), hit.start_line, hit.start_char))
            .collect();
        // the worst one goes first
        assert_eq!(
            places,
            [
                (Some(&trace.source), None, None),
                (Some(&trace.source), Some(4), Some(16))
            ]
        );
    }

    #[test]
    fn makes_the_best_of_a_damaged_trace() {
        let mut trace = Trace::new();
        let code = trace.code("b = slow()");
        trace.took("checkExpression", 20.0, 0.9 * SECOND, code);
        trace.add("I", "somethingNew_DepthLimit", 30.0, json!({ "size": 1 }));
        trace.add("E", "bindSourceFile", 40.0, json!({ "path": trace.source }));
        trace.write();
        fs::remove_file(trace.dir.path().join("types_0.json")).unwrap();
        let path = trace.dir.path().join("trace.json");
        let json = fs::read_to_string(&path).unwrap();
        fs::write(&path, json.trim_end_matches(']')).unwrap();

        let result = analyze(trace.dir.path(), &AnalyzeTraceOptions::default()).unwrap();
        assert_eq!(result.unmatched_end_events.len(), 1);
        assert_eq!(result.unterminated_events.len(), 1);
        assert_eq!(result.hot_spots[0].children.len(), 1);
        let warnings = result.warnings.join("\n");
        assert!(warnings.contains("isn't complete"), "{warnings}");
        assert!(
            warnings.contains("somethingNew_DepthLimit (1)"),
            "{warnings}"
        );
    }

    #[test]
    fn finds_repeated_imports_in_declaration_files() {
        let mut trace = Trace::new();
        trace.end();
        let declarations = trace.dir.path().join("slow.d.ts");
        fs::write(&declarations, "import('./lib.js').A;\n".repeat(10)).unwrap();
        for (path, ts) in [
            (declarations, 2.0 * SECOND),
            (trace.dir.path().join("gone.d.ts"), 3.0 * SECOND),
        ] {
            for (ph, ts) in [("B", ts), ("E", ts + 0.9 * SECOND)] {
                let args = json!({ "declarationFilePath": path });
                trace.add(ph, "emitDeclarationFileOrBundle", ts, args);
            }
        }
        let result = trace.analyze();
        assert_eq!(result.hot_spots.len(), 2);
        let emitted: Vec<_> = result
            .hot_spots
            .iter()
            .flat_map(|hot_spot| &hot_spot.emitted_imports)
            .collect();
        let expected = EmittedImport {
            name: "./lib.js".to_string(),
            count: 10,
        };
        assert_eq!(emitted, [&expected]);
    }

    #[test]
    fn finds_duplicate_packages_and_counts_files_once() {
        let mut trace = Trace::new();
        trace.end();
        for (directory, package_json) in [
            ("node_modules/a", r#"{ "version": "1.0.0" }"#),
            ("node_modules/b/node_modules/a", "{ // not JSON"),
        ] {
            let directory = trace.dir.path().join(directory);
            fs::create_dir_all(&directory).unwrap();
            fs::write(directory.join("package.json"), package_json).unwrap();
            let path = directory
                .join("index.d.ts")
                .to_string_lossy()
                .replace('\\', "/");
            for name in ["createSourceFile", "bindSourceFile"] {
                for (ph, ts) in [("B", 0.0), ("E", 5.0)] {
                    trace.add(ph, name, ts, json!({ "path": path }));
                }
            }
        }
        let result = trace.analyze();
        assert_eq!(result.file_statistics.total_files, 3);
        assert_eq!(result.duplicate_packages.len(), 1);
        let versions: Vec<_> = result.duplicate_packages[0]
            .instances
            .iter()
            .map(|instance| instance.version.as_str())
            .collect();
        assert_eq!(versions, ["1.0.0", "unknown"]);
    }

    #[test]
    fn explains_which_traces_it_cannot_use() {
        let options = AnalyzeTraceOptions::default();
        let error = |dir: &TempDir| analyze(dir.path(), &options).unwrap_err();

        let dir = TempDir::new();
        assert!(error(&dir).contains("first run --generateTrace"));
        fs::write(dir.path().join("trace.1.json"), "[]").unwrap();
        assert!(error(&dir).contains("several projects"));
        let old = json!([{ "pid": 1, "tid": 1, "ph": "B", "cat": "check", "ts": 1, "name": "checkSourceFile", "args": { "path": "/a.ts" } }]);
        fs::write(dir.path().join("trace.json"), old.to_string()).unwrap();
        assert!(error(&dir).contains("TypeScript 6 or older"));
        fs::write(dir.path().join("trace.json"), "{}").unwrap();
        assert!(error(&dir).contains("not an array"));
    }
}
