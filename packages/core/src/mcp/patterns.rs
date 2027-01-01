//! Causes that no single type or line of code shows, because they're a lot of small things, or one thing that isn't about
//! types at all: unions that are made again and again, calls that are slow together, and data that's checked like code.

use super::{
    insights::{FileCost, HotCode, Span},
    report::{is_standard_library, package_of},
};
use crate::{
    source_files::{Place, SourceFiles},
    validate::types_json::{Flag, TypesJsonSchema},
};
use regex::Regex;
use serde::Serialize;
use std::{
    cmp::Reverse,
    collections::{BTreeMap, HashMap, HashSet},
    sync::LazyLock,
};

/// The same unions of types from one file, made again and again. It's normal for that to be less than 1% of all types.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RemadeUnions {
    /// where the types in them are declared
    pub path: String,
    pub package: Option<String>,
    /// how many types there wouldn't be if every union was made once
    pub types: usize,
    /// of all types. From 0 to 1
    pub share: f64,
    pub different: usize,
    /// what's spread in the project, and has a type that's written down. The ones that are spread most often are first.
    pub spreads: Vec<Spread>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Spread {
    pub name: String,
    #[serde(flatten)]
    pub place: Place,
    /// what it's annotated with
    pub type_name: String,
    pub times: usize,
}

/// A function that's called in a lot of places, and every one of them takes a while
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SlowCalls {
    /// like it's written in the code: `api.get`
    pub name: String,
    pub ms: f64,
    /// of the time. From 0 to 1
    pub share: f64,
    /// how many of the places are in the trace. There can be more, if a call takes less than 10ms.
    pub places: usize,
    /// one of the slowest
    pub example: Place,
    /// where it's declared, if that's clear from the name and the imports
    pub declared: Option<Place>,
    pub advice: Option<&'static str>,
}

/// A large literal. Nobody needs the types of everything in there.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Data {
    #[serde(flatten)]
    pub place: Place,
    pub lines: usize,
    pub ms: f64,
    /// of the time. From 0 to 1
    pub share: f64,
}

/// Below this it can be what every project has
const REMADE: f64 = 0.02;
/// These are small, and quick to make. When they were a third of all types, they took about 5% of the time.
pub const TIME_OF_REMADE: f64 = 0.15;
/// From this many times on, it's not one place in the code anymore
const TIMES_REMADE: usize = 20;
const MAX_SPREADS: usize = 8;

pub fn find_remade_unions(
    types: &TypesJsonSchema,
    files: &[FileCost],
    sources: &mut SourceFiles,
) -> Vec<RemadeUnions> {
    let mut same: HashMap<&[usize], usize> = HashMap::new();
    for t in types {
        if t.first_declaration.is_none()
            && let Some(members) = &t.union_types
        {
            *same.entry(members).or_default() += 1;
        }
    }
    let mut by_path: HashMap<&str, (usize, usize)> = HashMap::new();
    for (members, times) in same {
        if times < TIMES_REMADE {
            continue;
        }
        let path = members.iter().find_map(|id| {
            let t = types.get(*id)?;
            let path = t.first_declaration.as_ref()?.path.as_str();
            let counts = !is_standard_library(path) && !t.flags.contains(&Flag::TypeParameter);
            counts.then_some(path)
        });
        if let Some(path) = path {
            let (made, different) = by_path.entry(path).or_default();
            *made += times - 1;
            *different += 1;
        }
    }
    let count = types.len().saturating_sub(1).max(1) as f64;
    let mut remade: Vec<RemadeUnions> = by_path
        .into_iter()
        .map(|(path, (types, different))| RemadeUnions {
            path: path.to_string(),
            package: package_of(path).map(str::to_string),
            types,
            share: types as f64 / count,
            different,
            spreads: Vec::new(),
        })
        // a few unions that are made often are something else than all the properties of a type
        .filter(|remade| remade.share >= REMADE && remade.different >= 30)
        .collect();
    remade.sort_by(|a, b| b.types.cmp(&a.types).then(a.path.cmp(&b.path)));
    if !remade.is_empty() {
        let spreads = find_spreads(files, sources);
        for remade in &mut remade {
            remade.spreads.clone_from(&spreads);
        }
    }
    remade
}

/// `const card: Css = {`, and `function card(): Css {` or the same as a method
static ANNOTATED: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(
        r"(?m)(?:\b(?:const|let)\s+(?<value>[\w$]+)\s*:\s*(?<type>[\w$.]+)(?:<[^=\n]*>)?\s*=\s*\{|\bfunction\s+(?<function>[\w$]+)\s*(?:<[^>\n]*>)?\((?:[^()]|\([^()]*\))*\)\s*:\s*(?<returns>[\w$.]+)(?:<[^{\n]*>)?\s*\{)",
    )
    .expect("the regex to be valid")
});
static SPREAD: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"[{,(]\s*\.\.\.\(?\s*(?:[\w$]+\.)*(?<name>[\w$]+)").expect("the regex to be valid")
});

/// What's spread and has a written type. The type checker knows what a name is, and this only compares names. So two
/// things with the same name count as one.
fn find_spreads(files: &[FileCost], sources: &mut SourceFiles) -> Vec<Spread> {
    let mut times: HashMap<String, usize> = HashMap::new();
    let mut annotated: BTreeMap<String, (String, Place)> = BTreeMap::new();
    for file in files.iter().filter(|file| package_of(&file.path).is_none()) {
        let Some(text) = sources.get(&file.path) else {
            continue;
        };
        if !text.contains("...") && !text.contains("export") {
            continue;
        }
        for found in SPREAD.captures_iter(text) {
            *times.entry(found["name"].to_string()).or_default() += 1;
        }
        let mut found_here: Vec<(String, String, usize)> = Vec::new();
        for found in ANNOTATED.captures_iter(text) {
            let name = found.name("value").or_else(|| found.name("function"));
            let type_name = found.name("type").or_else(|| found.name("returns"));
            if let (Some(name), Some(type_name)) = (name, type_name) {
                found_here.push((
                    name.as_str().to_string(),
                    type_name.as_str().to_string(),
                    name.start(),
                ));
            }
        }
        for (name, type_name, position) in found_here {
            let line = sources.line_of(&file.path, position).unwrap_or(0);
            let place = Place {
                path: file.path.clone(),
                line,
            };
            annotated.entry(name).or_insert((type_name, place));
        }
    }
    // the one large type that's spread the most, and not every annotation in the project
    let mut by_type: BTreeMap<&str, usize> = BTreeMap::new();
    for (name, (type_name, _)) in &annotated {
        *by_type.entry(type_name).or_default() += times.get(name).copied().unwrap_or_default();
    }
    let Some(most) = by_type
        .into_iter()
        .filter(|(_, times)| *times > 0)
        .max_by_key(|(_, times)| *times)
        .map(|(type_name, _)| type_name.to_string())
    else {
        return Vec::new();
    };
    let mut spreads: Vec<Spread> = annotated
        .into_iter()
        .filter(|(_, (type_name, _))| *type_name == most)
        .filter_map(|(name, (type_name, place))| {
            Some(Spread {
                times: times.get(&name).copied()?,
                name,
                place,
                type_name,
            })
        })
        .collect();
    spreads.sort_by(|a, b| b.times.cmp(&a.times).then(a.name.cmp(&b.name)));
    spreads.truncate(MAX_SPREADS);
    spreads
}

/// The compiler writes an event if it takes 10ms, or if it's going on at a moment that's a multiple of 10ms. So a shorter
/// one stands for all the others that were in between, and together that's right.
const SAMPLED_EVERY_MS: f64 = 10.0;
/// Fewer places are in the list of the slowest code already
const MANY_PLACES: usize = 8;
const SLOW_TOGETHER: f64 = 0.02;

static CALL: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(
        r"^(?:await\s+|new\s+|void\s+)*(?<name>[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*)\s*(?:<[^()=]*>)?\(",
    )
    .expect("the regex to be valid")
});

/// Calls of the same function that take long together. `spans` has parents before their children.
pub fn find_slow_calls(
    spans: &[Span],
    files: &[FileCost],
    sources: &mut SourceFiles,
) -> Vec<SlowCalls> {
    /// how long it took, and where it is
    type Call<'a> = (f64, &'a str, usize);
    let total: f64 = files.iter().map(|file| file.ms).sum();
    let took =
        |calls: &[Call]| -> f64 { calls.iter().map(|(ms, ..)| ms.max(SAMPLED_EVERY_MS)).sum() };
    let places = |calls: &[Call]| {
        let places: HashSet<_> = calls.iter().map(|(_, path, start)| (path, start)).collect();
        places.len()
    };
    let adds_up =
        |calls: &[Call]| places(calls) >= MANY_PLACES && took(calls) >= total * SLOW_TOGETHER;
    let mut by_name: HashMap<String, Vec<Call>> = HashMap::new();
    let mut names: HashMap<(&str, usize, usize), Option<String>> = HashMap::new();
    let mut outer: Option<&Span> = None;
    for span in spans {
        if outer.is_some_and(|outer| outer.contains(span)) {
            continue;
        }
        let Some((path, start, end)) = span.code() else {
            continue;
        };
        if package_of(path).is_some() {
            continue;
        }
        let name = names
            .entry((path, start, end))
            .or_insert_with(|| called_name(sources.get(path)?, start, end));
        let Some(name) = name else {
            continue;
        };
        // everything inside of it counts for this one
        outer = Some(span);
        by_name
            .entry(name.clone())
            .or_default()
            .push((span.ms(), path, start));
    }
    let mut slow: Vec<SlowCalls> = Vec::new();
    for (name, calls) in by_name.into_iter().filter(|(_, calls)| adds_up(calls)) {
        // a project can have a lot of functions with the same name, like `setup`
        let mut by_origin: HashMap<String, Vec<Call>> = HashMap::new();
        let mut origins: HashMap<&str, String> = HashMap::new();
        for call in calls {
            let origin = origins.entry(call.1).or_insert_with(|| {
                sources
                    .get(call.1)
                    .and_then(|text| origin_of(&name, call.1, text))
                    .unwrap_or_default()
            });
            by_origin.entry(origin.clone()).or_default().push(call);
        }
        // where it isn't imported, it's the global one, like `expect`. That's the same as the one that others import.
        if !name.contains('.')
            && let Some(global) = by_origin.remove("")
        {
            let largest = by_origin
                .values_mut()
                .max_by(|a, b| took(a).total_cmp(&took(b)));
            match largest {
                Some(largest) => largest.extend(global),
                None => {
                    by_origin.insert(String::new(), global);
                }
            }
        }
        for calls in by_origin.into_values().filter(|calls| adds_up(calls)) {
            let Some((_, path, start)) = calls.iter().max_by(|a, b| a.0.total_cmp(&b.0)) else {
                continue;
            };
            slow.push(SlowCalls {
                example: Place {
                    line: sources.line_at(path, *start).unwrap_or(0),
                    path: path.to_string(),
                },
                share: took(&calls) / total.max(1.0),
                ms: took(&calls),
                places: places(&calls),
                declared: None,
                advice: None,
                name: name.clone(),
            });
        }
    }
    slow.sort_by(|a, b| b.ms.total_cmp(&a.ms).then(a.name.cmp(&b.name)));
    slow.truncate(5);
    for calls in &mut slow {
        calls.declared = find_declaration(&calls.name, &calls.example.path, files, sources);
        calls.advice = calls
            .declared
            .as_ref()
            .and_then(|place| advice_for(place, sources));
    }
    slow
}

/// The name of what's called, if this is a call. Not if there's a function in it: then the time is about what's in there.
fn called_name(text: &str, start: usize, end: usize) -> Option<String> {
    let code = text.get(start..end)?.trim_start();
    if code.contains("=>") || code.contains("function") {
        return None;
    }
    Some(CALL.captures(code)?["name"].to_string())
}

fn find_declaration(
    name: &str,
    used_in: &str,
    files: &[FileCost],
    sources: &mut SourceFiles,
) -> Option<Place> {
    // a method could belong to anything, so that's only for calls like `api.get()`
    let method = if name.contains('.') {
        r"|^\s+(?:(?:public|private|protected|static|async|override)\s+)*{0}\s*(?:<[^;\n]*)?\([^;]*\{\s*$|^\s+(?:(?:public|private|protected|static|readonly)\s+)*{0}\s*(?::[^=\n]*)?=\s*(?:async\s*)?(?:<|\(|function\b)"
    } else {
        ""
    };
    let name = name.rsplit('.').next()?;
    let declares = Regex::new(
        &[
            r"(?m)(?:\bfunction\s*\*?\s+{0}\s*[<(]",
            r"|\b(?:const|let)\s+{0}\s*(?::[^=\n]*)?=\s*(?:async\s*)?(?:<|\(|function\b)",
            // made by another function
            r"|^export\s+(?:const|let)\s+{0}\s*[:=]",
            method,
            ")",
        ]
        .concat()
        .replace("{0}", &regex::escape(name)),
    )
    .ok()?;
    let mut found: Vec<(&str, usize)> = Vec::new();
    for file in files.iter().filter(|file| package_of(&file.path).is_none()) {
        let Some(text) = sources.get(&file.path) else {
            continue;
        };
        if !text.contains(name) {
            continue;
        }
        if let Some(first) = declares.find(text) {
            let indent = first.as_str().len() - first.as_str().trim_start().len();
            found.push((&file.path, first.start() + indent));
        }
    }
    // one that's only called the same, while this one is from a package
    if let Some(imported) = imported_from(name, sources.get(used_in)?)
        && !imported.starts_with('.')
        && files.iter().any(|file| {
            package_of(&file.path).is_some_and(|package| {
                imported == package || imported.starts_with(&format!("{package}/"))
            })
        })
    {
        return None;
    }
    if found.len() > 1 {
        let imported = imported_from(name, sources.get(used_in)?);
        found.retain(|(path, _)| match &imported {
            Some(imported) => is_module(path, imported),
            None => *path == used_in,
        });
    }
    let [(path, position)] = found[..] else {
        return None;
    };
    let path = path.to_string();
    let line = sources.line_of(&path, position)?;
    Some(Place { path, line })
}

/// The file or package that a name is from, only by its last part: the same file is imported in different ways. `None` if it's
/// global, or if it's in a variable.
fn origin_of(name: &str, path: &str, text: &str) -> Option<String> {
    let (root, is_method) = match name.split_once('.') {
        Some((root, _)) => (root, true),
        None => (name, false),
    };
    let last = |path: &str| {
        let name = path.rsplit('/').next().unwrap_or(path);
        name.split('.').next().unwrap_or(name).to_string()
    };
    if let Some(import) = imported_from(root, text) {
        return Some(last(&import));
    }
    let is_declared_here = !is_method
        && Regex::new(&format!(
            r"\b(?:function\s*\*?|const|let)\s+{}\b",
            regex::escape(root)
        ))
        .is_ok_and(|declares| declares.is_match(text));
    is_declared_here.then(|| last(path))
}

/// What's in the quotes of the import that has this name
fn imported_from(name: &str, text: &str) -> Option<String> {
    let import = Regex::new(&format!(
        r#"\bimport\s[^;'"]*\b{}\b[^;'"]*\bfrom\s*['"]([^'"]+)['"]"#,
        regex::escape(name)
    ))
    .ok()?;
    Some(import.captures(text)?[1].to_string())
}

/// If this could be the file of an import. That can be relative or an alias, so it's only about how they end.
fn is_module(path: &str, import: &str) -> bool {
    let without_extension = |path: &str| {
        let (directory, name) = path.rsplit_once('/').unwrap_or(("", path));
        let name = name.split('.').next().unwrap_or_default();
        format!("{directory}/{name}")
    };
    let path = without_extension(path);
    let import = import.trim_start_matches(['.', '/', '@', '~', '#']);
    let import = without_extension(&format!("/{import}"));
    path.ends_with(&import) || path.ends_with(&format!("{import}/index"))
}

/// What to do about it, if the signature has something that was measured to be slow when it's generic
fn advice_for(place: &Place, sources: &mut SourceFiles) -> Option<&'static str> {
    const LINES: usize = 12;
    let text = sources.get(&place.path)?;
    let lines = text.lines().skip(place.line.checked_sub(1)?).take(LINES);
    let signature = lines.collect::<Vec<_>>().join("\n");
    if signature.contains("Extract<") || signature.contains("Exclude<") {
        return Some(
            "It uses `Extract` or `Exclude`, and that goes over every member of the union for each call. A lookup is made once: `type ByType = { [E in Events as E[\"type\"]]: E }`, and then `ByType[K]`.",
        );
    }
    if signature.contains("ReturnType<typeof") || signature.contains("Parameters<typeof") {
        return Some(
            "It uses `ReturnType<typeof …>` or `Parameters<typeof …>`. If that's with a type parameter, then it can't be worked out, and all of it is compared every time. Write the type down as an `interface`, or as a mapped type with an entry for every key, and look it up there.",
        );
    }
    None
}

const MANY_LINES: usize = 500;
const COSTLY_DATA: f64 = 0.02;

static STARTS_LITERAL: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?:[=:(]|\bdefault|\breturn|^)\s*[\[{]").expect("the regex to be valid")
});

/// Large literals with nothing but data in them
pub fn find_data(code: &[HotCode], files: &[FileCost], sources: &mut SourceFiles) -> Vec<Data> {
    let total: f64 = files.iter().map(|file| file.ms).sum();
    let of_file: HashMap<&str, f64> = files.iter().map(|f| (f.path.as_str(), f.ms)).collect();
    let mut data: Vec<Data> = Vec::new();
    for code in code {
        let share = code.ms / total.max(1.0);
        if share < COSTLY_DATA {
            break;
        }
        let Place { path, line } = &code.place;
        let lines = (code.end_line + 1).saturating_sub(*line);
        if lines < MANY_LINES || package_of(path).is_some() {
            continue;
        }
        let Some(text) = sources.get(path) else {
            continue;
        };
        let mut content = text.lines().skip(line.saturating_sub(1)).take(lines);
        let starts = content.next().is_some_and(|l| STARTS_LITERAL.is_match(l));
        let with_code = content
            .filter(|line| {
                ["=>", "function", "`", ");"]
                    .iter()
                    .any(|c| line.contains(c))
            })
            .count();
        // a component or a test is long too
        if !starts || with_code * 100 > lines {
            continue;
        }
        let ms = code.ms.min(*of_file.get(path.as_str()).unwrap_or(&code.ms));
        data.push(Data {
            place: code.place.clone(),
            lines,
            ms,
            share: ms / total.max(1.0),
        });
    }
    data.sort_by_key(|data| Reverse(data.ms as usize));
    data.truncate(5);
    data
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{
        mcp::insights::Insights,
        utils::tests::TempDir,
        validate::{
            trace_json::{TraceEvent, parse_trace_json},
            types_json::parse_types_json,
        },
    };
    use serde_json::{Value, json};
    use std::fmt::Write;

    fn write(dir: &TempDir, name: &str, text: &str) -> String {
        let path = dir.path().join(name);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(&path, text).unwrap();
        // that's how the compiler writes them, also on Windows
        path.to_string_lossy().replace('\\', "/")
    }

    fn insights(events: Vec<Value>, types: Vec<Value>) -> Insights {
        let trace: Vec<TraceEvent> = parse_trace_json(
            "trace.json".into(),
            Value::Array(events).to_string().as_bytes(),
        )
        .unwrap();
        let types = parse_types_json(
            "types.json".into(),
            Value::Array(types).to_string().as_bytes(),
        )
        .unwrap();
        Insights::new(&trace, &types).unwrap()
    }

    fn file(path: &str, ts: f64, dur: f64) -> [Value; 2] {
        [("B", ts), ("E", ts + dur)].map(|(ph, ts)| {
            json!({ "name": "checkSourceFile", "cat": "check", "ph": ph, "pid": 1, "tid": 2, "ts": ts, "args": { "checkerId": 0, "path": path } })
        })
    }

    fn check(path: &str, ts: f64, dur: f64, pos: usize, end: usize) -> Value {
        json!({ "name": "checkExpression", "cat": "check", "ph": "X", "pid": 1, "tid": 2, "ts": ts, "dur": dur, "args": { "checkerId": 0, "kind": 1, "pos": pos, "end": end, "path": path } })
    }

    fn unions(path: &str, different: usize, times: usize) -> Vec<Value> {
        let location = json!({ "path": path, "start": { "line": 1, "character": 1 }, "end": { "line": 1, "character": 9 } });
        let mut types: Vec<Value> = (1..=different)
            .map(|id| json!({ "id": id, "symbolName": "Value", "flags": ["Object"], "firstDeclaration": location }))
            .collect();
        for index in 0..different * times {
            types.push(json!({ "id": types.len() + 1, "flags": ["Union"], "unionTypes": [index % different + 1, different] }));
        }
        types
    }

    #[test]
    fn finds_what_is_spread_when_unions_are_made_again() {
        let dir = TempDir::new();
        let css = write(
            &dir,
            "node_modules/css/index.d.ts",
            "export interface Value {}\n",
        );
        let styles = write(
            &dir,
            "styles.ts",
            "import type { Css } from 'css';\nexport const muted: Css = {\n  color: 'gray',\n};\nexport function stack(gap = f(1)): Css {\n  return { gap };\n}\nexport const unused: Css = {};\nexport const small = { a: 1 } satisfies Css;\nconst other: Options = {};\n",
        );
        let page = write(
            &dir,
            "page.ts",
            "const a = { ...muted, ...stack(), b: 1 };\nconst b = { ...styles.muted, ...small };\nconst c = { ...other };\n",
        );
        let events: Vec<Value> = [
            file(&styles, 0.0, 1_000_000.0),
            file(&page, 2_000_000.0, 1_000_000.0),
        ]
        .concat();
        let found = insights(events.clone(), unions(&css, 40, 30)).remade;
        let [remade] = &found[..] else {
            panic!("{found:?}");
        };
        assert_eq!(remade.package.as_deref(), Some("css"));
        assert_eq!((remade.types, remade.different), (40 * 29, 40));
        let spreads: Vec<_> = remade
            .spreads
            .iter()
            .map(|s| (s.name.as_str(), s.type_name.as_str(), s.place.line, s.times))
            .collect();
        assert_eq!(spreads, [("muted", "Css", 2, 2), ("stack", "Css", 5, 1)]);

        // one union that's made often is something else, and so is making each of them twice
        for (different, times) in [(1, 1_000), (400, 2)] {
            assert!(
                insights(events.clone(), unions(&css, different, times))
                    .remade
                    .is_empty()
            );
        }
    }

    #[test]
    fn adds_up_the_calls_of_a_slow_function() {
        let dir = TempDir::new();
        let declared = write(
            &dir,
            "events.ts",
            "type Events = A | B;\nexport function on<K extends string>(\n  event: Extract<Events, { type: K }>,\n) {}\n",
        );
        let mut source = String::new();
        let mut events: Vec<Value> = Vec::new();
        for index in 0..12 {
            let start = source.len();
            write!(source, "on({{ type: {index} }});").unwrap();
            // half of them are only there because they were sampled
            let took = if index % 2 == 0 { 20_000.0 } else { 1_000.0 };
            events.push((start, source.len(), took).into_event(index));
            source.push('\n');
        }
        // it's about what's in the function, and not about the call
        for index in 12..30 {
            let start = source.len();
            source.push_str("test(() => {});");
            events.push((start, source.len(), 50_000.0).into_event(index));
            source.push('\n');
        }
        let used = write(&dir, "used.ts", &source);
        for event in &mut events {
            event["args"]["path"] = json!(used);
        }
        events.extend(file(&used, 0.0, 5_000_000.0));
        events.extend(file(&declared, 6_000_000.0, 1_000.0));

        let found = insights(events, vec![]).slow_calls;
        let [calls] = &found[..] else {
            panic!("{found:?}");
        };
        assert_eq!((calls.name.as_str(), calls.places), ("on", 12));
        // 6 that took 20ms, and 6 that stand for 10ms each
        assert!((calls.ms - 180.0).abs() < 0.001, "{}", calls.ms);
        let place = calls.declared.as_ref().unwrap();
        assert_eq!((place.path.as_str(), place.line), (declared.as_str(), 2));
        assert!(calls.advice.unwrap().contains("`Extract`"));
    }

    #[test]
    fn finds_where_a_function_is_declared() {
        let dir = TempDir::new();
        let text = "const local = () => {\n  get();\n};\nexport const get = guard(client.GET);\nclass Api {\n  get<T>(\n    path: string) {\n  }\n  async send(a: T) {\n  }\n  static make = <T>(\n    a: T) => a;\n}\n";
        let path = write(&dir, "a.ts", text);
        let files = [FileCost {
            path: path.clone(),
            ms: 1.0,
        }];
        let mut sources = SourceFiles::default();
        for (name, line) in [
            ("get", Some(4)),
            ("local", Some(1)),
            ("api.send", Some(9)),
            ("Api.make", Some(11)),
            ("send", None),
            ("expect", None),
        ] {
            let place = find_declaration(name, &path, &files, &mut sources);
            assert_eq!(place.map(|place| place.line), line, "{name}");
        }

        // with two of them, the import decides
        let other = write(&dir, "lib/other.ts", "export function get() {}\n");
        let user = write(
            &dir,
            "user.ts",
            "import { x } from './a';\nimport { post, get } from '@/lib/other';\n",
        );
        let files = [&path, &other, &user].map(|path| FileCost {
            path: path.clone(),
            ms: 1.0,
        });
        let place = find_declaration("get", &user, &files, &mut sources);
        assert_eq!(place.map(|place| place.path), Some(other));
    }

    #[test]
    fn keeps_functions_with_the_same_name_apart() {
        let imported = "import { setup, types } from '../lib/machine.ts';\nsetup();\n";
        let other = "import { setup } from 'xstate';\nsetup();\n";
        let own = "async function setup() {}\nsetup();\n";
        for (name, path, text, origin) in [
            ("setup", "/p/a/b.ts", imported, Some("machine")),
            ("setup", "/p/lib/machine.ts", own, Some("machine")),
            ("setup", "/p/a.test.ts", own, Some("a")),
            ("setup", "/p/c.ts", other, Some("xstate")),
            ("types.a", "/p/a/b.ts", imported, Some("machine")),
            ("expect", "/p/c.ts", other, None),
            ("app.get", "/p/d.ts", "const app = create();", None),
        ] {
            let found = origin_of(name, path, text);
            assert_eq!(found.as_deref(), origin, "{name} in {path}");
        }

        // the only one in the project isn't the one that's called
        let dir = TempDir::new();
        let helper = write(&dir, "helper.ts", "export function setup() {}\n");
        let user = write(&dir, "user.ts", other);
        let library = write(&dir, "node_modules/xstate/index.d.ts", "");
        let files = [&helper, &user, &library].map(|path| FileCost {
            path: path.clone(),
            ms: 1.0,
        });
        let place = find_declaration("setup", &user, &files, &mut SourceFiles::default());
        assert!(place.is_none(), "{place:?}");
    }

    trait IntoEvent {
        fn into_event(self, index: usize) -> Value;
    }
    impl IntoEvent for (usize, usize, f64) {
        fn into_event(self, index: usize) -> Value {
            check("", index as f64 * 100_000.0, self.2, self.0, self.1)
        }
    }

    #[test]
    fn tells_data_from_code() {
        let dir = TempDir::new();
        let rows = "  { name: 'imp', health: 60 },\n".repeat(600);
        let data = format!("export const demons = [\n{rows}];\n");
        let handlers = "  () => {\n    run();\n  },\n".repeat(200);
        let code = format!("export const handlers = [\n{handlers}];\n");
        let short = "export const few = [\n  1,\n];\n".to_string();
        let mut events: Vec<Value> = Vec::new();
        let mut paths = Vec::new();
        for (index, text) in [data, code, short].iter().enumerate() {
            let path = write(&dir, &format!("{index}.ts"), text);
            let ts = index as f64 * 2_000_000.0;
            let start = text.find('[').unwrap();
            events.push(check(&path, ts + 1.0, 900_000.0, start, text.len() - 2));
            events.extend(file(&path, ts, 1_000_000.0));
            paths.push(path);
        }
        let found = insights(events, vec![]).data;
        let [data] = &found[..] else {
            panic!("{found:?}");
        };
        assert_eq!((&data.place.path, data.place.line), (&paths[0], 1));
        assert_eq!((data.lines, data.ms), (602, 900.0));
    }

    #[test]
    fn knows_what_is_called() {
        let name = |code: &str| called_name(code, 0, code.len());
        for (code, expected) in [
            ("get(1)", "get"),
            ("await api.get<User>('/a')", "api.get"),
            ("\n  // why\n  get(1)", ""),
            ("new Map([])", "Map"),
            ("a + get(1)", ""),
            ("items.map(x => x)", ""),
        ] {
            assert_eq!(name(code).as_deref().unwrap_or(""), expected, "{code}");
        }
    }
}
