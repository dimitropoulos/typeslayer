//! TypeScript type checks with several "checkers" in parallel, and `--generateTrace` writes a `types_<checkerId>.json` for
//! every one of them. Each of those numbers its types from 1, so a type id only means something along with the checker
//! it's from.
//!
//! The rest of TypeSlayer works with one `types.json`, where the id of a type is its position in the file, so this
//! turns the former into the latter. With more than one checker that means renumbering the types, and
//! everything in `trace.json` that refers to them.

use super::{
    json_array::{Item, JsonArray},
    trace_json::{TRACE_JSON_FILENAME, TraceEvent, parse_trace_json},
    types_json::{TYPES_JSON_FILENAME, TypesJsonSchema, parse_types_json},
};
use regex::Regex;
use serde::Deserialize;
use serde_json::{Map, Value};
use std::{
    collections::BTreeMap,
    fs,
    io::{self, BufReader, Read, Seek, SeekFrom, Write},
    path::{Path, PathBuf},
    sync::OnceLock,
    thread,
    time::{Duration, Instant},
};

const LEGEND_JSON_FILENAME: &str = "legend.json";

/// How long to wait for another program to let go of a file
const MAX_FILE_WAIT: Duration = Duration::from_secs(5);

/// On Windows a file can't be replaced or removed while something else has it open, and a virus scanner or the search
/// index does that with files that were just written. They're done soon, so try it again.
fn when_not_in_use<T>(mut change: impl FnMut() -> io::Result<T>) -> io::Result<T> {
    let deadline = Instant::now() + MAX_FILE_WAIT;
    loop {
        match change() {
            Err(e) if is_in_use(&e) && Instant::now() < deadline => {
                thread::sleep(Duration::from_millis(50));
            }
            result => return result,
        }
    }
}

fn is_in_use(error: &io::Error) -> bool {
    const ACCESS_DENIED: i32 = 5;
    const SHARING_VIOLATION: i32 = 32;
    const LOCK_VIOLATION: i32 = 33;
    cfg!(windows)
        && matches!(
            error.raw_os_error(),
            Some(ACCESS_DENIED | SHARING_VIOLATION | LOCK_VIOLATION)
        )
}

#[derive(Debug)]
pub struct Outputs {
    pub types_json: Vec<u8>,
    pub trace_json: Vec<u8>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct LegendEntry {
    checker_id: u64,
}

/// The checker that wrote a file, going by its name. `None` if it's not a `types_<checkerId>.json`.
pub fn checker_id_from_filename(filename: &str) -> Option<u64> {
    static REGEX: OnceLock<Regex> = OnceLock::new();
    REGEX
        .get_or_init(|| Regex::new(r"^types_(\d+)\.json$").unwrap())
        .captures(filename)?
        .get(1)?
        .as_str()
        .parse()
        .ok()
}

fn find_all_types_files(dir: &Path) -> Result<BTreeMap<u64, PathBuf>, String> {
    let entries = fs::read_dir(dir).map_err(|e| format!("Could not read dir {dir:?}: {e}"))?;
    let mut files = BTreeMap::new();
    for entry in entries {
        let entry = entry.map_err(|e| format!("Could not read dir {dir:?}: {e}"))?;
        if let Some(checker_id) = entry
            .file_name()
            .to_str()
            .and_then(checker_id_from_filename)
        {
            files.insert(checker_id, entry.path());
        }
    }
    Ok(files)
}

/// The `types_<checkerId>.json` files of the last run.
fn find_types_files(dir: &Path) -> Result<BTreeMap<u64, PathBuf>, String> {
    let mut files = find_all_types_files(dir)?;

    // The compiler doesn't clean up, so there can be leftovers of an earlier run that had more checkers.
    // The legend is rewritten every time. It also lists checkers that had nothing to write, though.
    if let Ok(legend) = fs::read(dir.join(LEGEND_JSON_FILENAME))
        && let Ok(legend) = serde_json::from_slice::<Vec<LegendEntry>>(&legend)
    {
        files.retain(|id, _| legend.iter().any(|entry| entry.checker_id == *id));
    }

    Ok(files)
}

/// Whether there's something in the directory for [`read_compiler_outputs`] to read
pub fn has_compiler_outputs(dir: &Path) -> bool {
    find_types_files(dir).is_ok_and(|files| !files.is_empty())
}

fn no_types_files(dir: &Path) -> String {
    format!("There are no types_<checkerId>.json files in {dir:?}")
}

/// Remove what the compiler left behind in a directory that TypeSlayer owns.
pub fn remove_compiler_outputs(dir: &Path) -> Result<(), String> {
    if !dir.exists() {
        return Ok(());
    }
    let mut paths: Vec<PathBuf> = find_all_types_files(dir)?.into_values().collect();
    let legend = dir.join(LEGEND_JSON_FILENAME);
    if legend.exists() {
        paths.push(legend);
    }
    for path in paths {
        when_not_in_use(|| fs::remove_file(&path))
            .map_err(|e| format!("Failed to remove {path:?}: {e}"))?;
    }
    Ok(())
}

/// Whether this is the end of the last thing that the compiler does with a project.
///
/// It writes the types after that, and to write them out it has to work some of them out for the first time. That ends up in
/// the trace too, like limits that it only hits there, but it has nothing to do with checking the project.
pub fn is_end_of_compile(event: &[u8]) -> bool {
    #[derive(Deserialize)]
    struct Event<'a> {
        name: &'a str,
        ph: &'a str,
        args: Option<Args>,
    }
    #[derive(Deserialize)]
    struct Args {
        path: Option<serde::de::IgnoredAny>,
    }
    // The one of a single file has a path. A name with something escaped in it isn't one of these.
    serde_json::from_slice::<Event>(event).is_ok_and(|event| {
        event.name == "emit" && event.ph == "E" && event.args.is_none_or(|args| args.path.is_none())
    })
}

/// Where the trace should have stopped, if there's more in it
fn find_end_of_compile(trace: impl Read) -> Result<Option<u64>, String> {
    let mut events = JsonArray::new(trace);
    let mut end = None;
    loop {
        let item = events
            .next_item()
            .map_err(|e| format!("{TRACE_JSON_FILENAME} {e}"))?;
        match item {
            Item::Object(..) if end.is_some() => return Ok(end),
            Item::Object(start, event) if is_end_of_compile(event) => {
                end = Some(start + event.len() as u64);
            }
            Item::Object(..) => {}
            Item::End | Item::CutOff => return Ok(None),
        }
    }
}

const END_OF_TRACE: &[u8] = b"\n]\n";

/// Read the outputs of the compiler as if they were written by a single checker. Doesn't change any files.
pub fn read_compiler_outputs(dir: &Path) -> Result<Outputs, String> {
    let read = |path: &Path| fs::read(path).map_err(|e| format!("Failed to read {path:?}: {e}"));

    let types_files = find_types_files(dir)?;
    let mut trace_json = read(&dir.join(TRACE_JSON_FILENAME))?;
    if let Some(end) = find_end_of_compile(&trace_json[..])? {
        trace_json.truncate(end as usize);
        trace_json.extend(END_OF_TRACE);
    }

    let mut paths = types_files.values();
    match (paths.next(), paths.next()) {
        (None, _) => Err(no_types_files(dir)),
        (Some(only), None) => Ok(Outputs {
            types_json: read(only)?,
            trace_json,
        }),
        _ => {
            let mut types_by_checker = BTreeMap::new();
            for (checker_id, path) in &types_files {
                let types: Vec<Map<String, Value>> = serde_json::from_slice(&read(path)?)
                    .map_err(|e| format!("Failed to parse {path:?}: {e}"))?;
                types_by_checker.insert(*checker_id, types);
            }
            let trace: Vec<Value> = serde_json::from_slice(&trace_json)
                .map_err(|e| format!("Failed to parse {TRACE_JSON_FILENAME}: {e}"))?;

            let (types, trace) = merge_checkers(types_by_checker, trace)?;
            Ok(Outputs {
                types_json: to_json_lines(&types)?,
                trace_json: to_json_lines(&trace)?,
            })
        }
    }
}

/// [`read_compiler_outputs`], along with what it parses to
pub async fn load_compiler_outputs(
    dir: PathBuf,
) -> Result<(Outputs, TypesJsonSchema, Vec<TraceEvent>), String> {
    tokio::task::spawn_blocking(move || {
        let outputs = read_compiler_outputs(&dir)?;
        let types = parse_types_json(dir.join(TYPES_JSON_FILENAME), &outputs.types_json[..])?;
        let trace = parse_trace_json(dir.join(TRACE_JSON_FILENAME), &outputs.trace_json[..])?;
        Ok((outputs, types, trace))
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Replace the outputs of the compiler by a single `types.json` and `trace.json`, in a directory that TypeSlayer owns.
pub fn normalize_compiler_outputs(dir: &Path) -> Result<(), String> {
    let write = |filename: &str, contents: &[u8]| {
        let path = dir.join(filename);
        when_not_in_use(|| fs::write(&path, contents))
            .map_err(|e| format!("Failed to write {path:?}: {e}"))
    };

    let types_files = find_types_files(dir)?;
    match types_files.len() {
        0 => return Err(no_types_files(dir)),
        1 => {
            // these files can get huge, so they're never in memory if there's nothing to merge
            let trace_path = dir.join(TRACE_JSON_FILENAME);
            let end = fs::File::open(&trace_path)
                .map_err(|e| format!("Failed to read {trace_path:?}: {e}"))
                .and_then(|file| find_end_of_compile(BufReader::new(file)))?;
            if let Some(end) = end {
                when_not_in_use(|| {
                    // not `append`: Windows doesn't shorten a file that's only open for that
                    let mut file = fs::OpenOptions::new().write(true).open(&trace_path)?;
                    file.set_len(end)?;
                    file.seek(SeekFrom::End(0))?;
                    file.write_all(END_OF_TRACE)
                })
                .map_err(|e| format!("Failed to write {trace_path:?}: {e}"))?;
            }
            for path in types_files.values() {
                when_not_in_use(|| fs::rename(path, dir.join(TYPES_JSON_FILENAME)))
                    .map_err(|e| format!("Failed to rename {path:?}: {e}"))?;
            }
        }
        _ => {
            let outputs = read_compiler_outputs(dir)?;
            write(TYPES_JSON_FILENAME, &outputs.types_json)?;
            write(TRACE_JSON_FILENAME, &outputs.trace_json)?;
        }
    }

    remove_compiler_outputs(dir)
}

/// One item per line, which is how the compiler formats these files too.
fn to_json_lines<T: serde::Serialize>(items: &[T]) -> Result<Vec<u8>, String> {
    let mut json = b"[".to_vec();
    for (i, item) in items.iter().enumerate() {
        if i > 0 {
            json.extend(b",\n");
        }
        serde_json::to_writer(&mut json, item).map_err(|e| format!("Failed to serialize: {e}"))?;
    }
    json.extend(b"]\n");
    Ok(json)
}

/// The fields of a type that refer to other types
const TYPE_ID_FIELDS: &[&str] = &[
    "id",
    "typeArguments",
    "unionTypes",
    "intersectionTypes",
    "aliasTypeArguments",
    "instantiatedType",
    "substitutionBaseType",
    "constraintType",
    "indexedAccessObjectType",
    "indexedAccessIndexType",
    "conditionalCheckType",
    "conditionalExtendsType",
    "conditionalTrueType",
    "conditionalFalseType",
    "keyofType",
    "aliasType",
    "evolvingArrayElementType",
    "evolvingArrayFinalType",
    "reverseMappedSourceType",
    "reverseMappedMappedType",
    "reverseMappedConstraintType",
];

/// The args of a trace event that refer to types
const TRACE_TYPE_ID_ARGS: &[&str] = &["id", "parent", "typeId", "sourceId", "targetId"];

fn shift_ids(value: &mut Value, offset: u64) {
    match value {
        Value::Array(values) => values.iter_mut().for_each(|value| shift_ids(value, offset)),
        // leaves the -1 that conditional types use for "not resolved" alone
        _ => {
            if let Some(id) = value.as_u64().filter(|id| *id > 0) {
                *value = Value::from(id + offset);
            }
        }
    }
}

fn shift_fields(object: &mut Map<String, Value>, fields: &[&str], offset: u64) {
    for field in fields {
        if let Some(value) = object.get_mut(*field) {
            shift_ids(value, offset);
        }
    }
}

fn merge_checkers(
    types_by_checker: BTreeMap<u64, Vec<Map<String, Value>>>,
    mut trace: Vec<Value>,
) -> Result<(Vec<Map<String, Value>>, Vec<Value>), String> {
    let mut merged: Vec<Map<String, Value>> = Vec::new();
    let mut offsets: BTreeMap<u64, u64> = BTreeMap::new();
    let mut recursion_offset = 0;

    for (checker_id, types) in types_by_checker {
        let offset = merged.len() as u64;
        offsets.insert(checker_id, offset);

        let mut max_recursion_id = None;
        for (index, mut resolved_type) in types.into_iter().enumerate() {
            let id = resolved_type.get("id").and_then(Value::as_u64);
            if id != Some(index as u64 + 1) {
                return Err(format!(
                    "types_{checker_id}.json has a type with id {id:?} at position {}",
                    index + 1
                ));
            }

            shift_fields(&mut resolved_type, TYPE_ID_FIELDS, offset);
            if let Some(recursion_id) = resolved_type.get_mut("recursionId")
                && let Some(id) = recursion_id.as_u64()
            {
                max_recursion_id = max_recursion_id.max(Some(id));
                *recursion_id = Value::from(id + recursion_offset);
            }
            merged.push(resolved_type);
        }
        recursion_offset += max_recursion_id.map_or(0, |id| id + 1);
    }

    for event in &mut trace {
        let Some(args) = event.get_mut("args").and_then(Value::as_object_mut) else {
            continue;
        };
        if let Some(offset) = args
            .get("checkerId")
            .and_then(Value::as_u64)
            .and_then(|checker_id| offsets.get(&checker_id))
        {
            shift_fields(args, TRACE_TYPE_ID_ARGS, *offset);
        }
    }

    Ok((merged, trace))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::utils::tests::TempDir;
    use serde_json::json;

    fn write(dir: &TempDir, filename: &str, value: Value) {
        fs::write(dir.path().join(filename), value.to_string()).unwrap();
    }

    fn read(dir: &TempDir, filename: &str) -> Value {
        serde_json::from_slice(&fs::read(dir.path().join(filename)).unwrap()).unwrap()
    }

    fn filenames(dir: &TempDir) -> Vec<String> {
        let mut names: Vec<_> = fs::read_dir(dir.path())
            .unwrap()
            .map(|entry| entry.unwrap().file_name().into_string().unwrap())
            .collect();
        names.sort();
        names
    }

    fn compare_types(checker_id: u64, source_id: u64, target_id: u64) -> Value {
        json!({
            "name": "structuredTypeRelatedTo", "cat": "checkTypes", "ph": "X", "pid": 1, "tid": checker_id + 2, "ts": 1, "dur": 2,
            "args": { "checkerId": checker_id, "sourceId": source_id, "targetId": target_id },
        })
    }

    fn two_checkers() -> TempDir {
        let dir = TempDir::new();
        write(
            &dir,
            "types_0.json",
            json!([
                { "id": 1, "intrinsicName": "any", "recursionId": 0, "flags": ["Any"] },
                { "id": 2, "recursionId": 1, "unionTypes": [1, 2], "flags": ["Union"] },
            ]),
        );
        write(
            &dir,
            "types_2.json",
            json!([
                { "id": 1, "intrinsicName": "any", "recursionId": 0, "flags": ["Any"] },
                { "id": 2, "recursionId": 1, "conditionalCheckType": 1, "conditionalTrueType": 3, "conditionalFalseType": -1, "flags": ["Conditional"] },
                { "id": 3, "recursionId": 2, "typeArguments": [1, 2], "flags": ["Object"] },
            ]),
        );
        write(
            &dir,
            "legend.json",
            // checker 1 didn't have anything to check, so it didn't write a file
            json!([{ "checkerId": 0 }, { "checkerId": 1 }, { "checkerId": 2 }]),
        );
        write(
            &dir,
            "trace.json",
            json!([
                { "name": "processRootFiles", "cat": "program", "ph": "X", "pid": 1, "tid": 1, "ts": 0, "dur": 1, "args": { "count": 1 } },
                compare_types(0, 1, 2),
                compare_types(2, 1, 3),
            ]),
        );
        dir
    }

    #[test]
    fn merges_checkers_into_one_id_space() {
        let dir = two_checkers();
        normalize_compiler_outputs(dir.path()).unwrap();

        assert_eq!(filenames(&dir), ["trace.json", "types.json"]);
        assert_eq!(
            read(&dir, "types.json"),
            json!([
                { "id": 1, "intrinsicName": "any", "recursionId": 0, "flags": ["Any"] },
                { "id": 2, "recursionId": 1, "unionTypes": [1, 2], "flags": ["Union"] },
                { "id": 3, "intrinsicName": "any", "recursionId": 2, "flags": ["Any"] },
                { "id": 4, "recursionId": 3, "conditionalCheckType": 3, "conditionalTrueType": 5, "conditionalFalseType": -1, "flags": ["Conditional"] },
                { "id": 5, "recursionId": 4, "typeArguments": [3, 4], "flags": ["Object"] },
            ])
        );
        let trace = read(&dir, "trace.json");
        assert_eq!(trace[0]["args"], json!({ "count": 1 }));
        assert_eq!(trace[1], compare_types(0, 1, 2));
        assert_eq!(trace[2], compare_types(2, 3, 5));

        // the result has to be valid, and types have to be where their id says they are
        let read_bytes = |name| fs::read(dir.path().join(name)).unwrap();
        let types = parse_types_json("types.json".into(), &read_bytes("types.json")[..]).unwrap();
        assert!(types.iter().enumerate().all(|(index, t)| t.id == index));
        parse_trace_json("trace.json".into(), &read_bytes("trace.json")[..]).unwrap();

        // those aren't the outputs of the compiler anymore
        assert!(!has_compiler_outputs(dir.path()));
        normalize_compiler_outputs(dir.path()).unwrap_err();
        assert_eq!(read(&dir, "trace.json"), trace);
    }

    #[test]
    fn reading_leaves_the_files_alone() {
        let dir = two_checkers();
        assert!(has_compiler_outputs(dir.path()));
        let outputs = read_compiler_outputs(dir.path()).unwrap();
        let types: Vec<Value> = serde_json::from_slice(&outputs.types_json).unwrap();
        assert_eq!(types.len(), 5);
        assert_eq!(
            filenames(&dir),
            ["legend.json", "trace.json", "types_0.json", "types_2.json"]
        );
    }

    #[test]
    fn leaves_out_what_happens_while_the_types_are_written() {
        let emit = |ph: &str, args: Value| json!({ "name": "emit", "cat": "emit", "ph": ph, "pid": 1, "tid": 1, "ts": 5, "args": args });
        let limit = json!({ "name": "instantiateType_DepthLimit", "cat": "checkTypes", "ph": "I", "s": "g", "pid": 1, "tid": 2, "ts": 9, "args": { "checkerId": 0, "typeId": 1, "instantiationDepth": 100, "instantiationCount": 5 } });
        for checkers in [
            json!([{ "checkerId": 0 }]),
            json!([{ "checkerId": 0 }, { "checkerId": 2 }]),
        ] {
            let dir = two_checkers();
            let mut trace = vec![
                limit.clone(),
                emit("B", Value::Null),
                emit("B", json!({ "path": "/a.ts" })),
                emit("E", json!({ "path": "/a.ts" })),
                emit("E", Value::Null),
            ];
            let expected = json!(trace);
            trace.extend([compare_types(0, 1, 2), limit.clone()]);
            write(&dir, "trace.json", json!(trace));
            write(&dir, "legend.json", checkers);
            normalize_compiler_outputs(dir.path()).unwrap();
            assert_eq!(read(&dir, "trace.json"), expected);
        }
    }

    #[test]
    fn ignores_leftovers_of_a_run_with_more_checkers() {
        let dir = two_checkers();
        write(&dir, "legend.json", json!([{ "checkerId": 0 }]));
        normalize_compiler_outputs(dir.path()).unwrap();

        assert_eq!(filenames(&dir), ["trace.json", "types.json"]);
        assert_eq!(read(&dir, "types.json").as_array().unwrap().len(), 2);
    }

    #[cfg(windows)]
    #[test]
    fn waits_for_files_that_are_in_use() {
        use std::os::windows::fs::OpenOptionsExt;
        const FILE_SHARE_READ: u32 = 1;

        let dir = two_checkers();
        write(&dir, "legend.json", json!([{ "checkerId": 0 }]));
        write(&dir, "types.json", json!(["from an earlier run"]));
        let open = |name: &str| {
            fs::OpenOptions::new()
                .read(true)
                .share_mode(FILE_SHARE_READ)
                .open(dir.path().join(name))
                .unwrap()
        };
        let files = [open("types.json"), open("legend.json")];
        // this is what goes wrong without waiting
        let error = fs::rename(
            dir.path().join("types_0.json"),
            dir.path().join("types.json"),
        );
        assert!(is_in_use(&error.unwrap_err()));

        let scanner = thread::spawn(move || {
            thread::sleep(Duration::from_millis(300));
            drop(files);
        });
        normalize_compiler_outputs(dir.path()).unwrap();
        scanner.join().unwrap();
        assert_eq!(filenames(&dir), ["trace.json", "types.json"]);
        assert_eq!(read(&dir, "types.json").as_array().unwrap().len(), 2);
    }

    #[test]
    fn rejects_types_that_are_not_where_their_id_says() {
        let dir = two_checkers();
        write(&dir, "types_2.json", json!([{ "id": 2, "flags": ["Any"] }]));
        let error = read_compiler_outputs(dir.path()).unwrap_err();
        assert!(error.contains("types_2.json"), "{error}");
    }

    #[test]
    fn recognizes_types_files() {
        assert_eq!(checker_id_from_filename("types_0.json"), Some(0));
        assert_eq!(checker_id_from_filename("types_12.json"), Some(12));
        assert_eq!(checker_id_from_filename("types.json"), None);
        assert_eq!(checker_id_from_filename("my-types_0.json"), None);
        assert_eq!(checker_id_from_filename("types_0.json.bak"), None);
    }
}
