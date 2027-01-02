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
    collections::{BTreeMap, BTreeSet, HashMap, HashSet},
    fmt::Write,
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
    /// like it's written in the code: `api.get`. If it's called on a lot of things, then it's `*.get`.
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
    /// how many others have that name, if it isn't clear which one it is. With none, it's most likely from a dependency
    pub candidates: usize,
    pub advice: Option<String>,
}

/// What a program is made of, apart from the code that's checked
#[derive(Debug, Default)]
pub struct Program<'a> {
    packages: HashSet<&'a str>,
    /// The ones that aren't from a package: what other projects in a monorepo were built to. Nobody checks those again, so they
    /// have no time of their own.
    declarations: Vec<&'a str>,
}

impl<'a> Program<'a> {
    pub fn new(files: impl IntoIterator<Item = &'a str>) -> Self {
        let mut program = Self::default();
        for path in files {
            if let Some(package) = package_of(path) {
                program.packages.insert(package);
            } else if [".d.ts", ".d.mts", ".d.cts"]
                .iter()
                .any(|end| path.ends_with(end))
                && !is_standard_library(path)
            {
                program.declarations.push(path);
            }
        }
        program
    }

    fn has_package(&self, import: &str) -> bool {
        self.packages.iter().any(|package| {
            import
                .strip_prefix(package)
                .is_some_and(|rest| rest.is_empty() || rest.starts_with('/'))
        })
    }
}

/// A large literal. Nobody needs the types of everything in there.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Data {
    #[serde(flatten)]
    pub place: Place,
    pub lines: usize,
    /// All of it is on one long line, and nobody writes that by hand. There can be code in it too.
    pub is_generated: bool,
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
pub const SAMPLED_EVERY_MS: f64 = 10.0;
/// Fewer places are in the list of the slowest code already
const MANY_PLACES: usize = 8;
const SLOW_TOGETHER: f64 = 0.02;

static CALL: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(
        r"^(?:await\s+|new\s+|void\s+)*(?<name>[A-Za-z_$][\w$]*(?:\s*\.\s*[A-Za-z_$][\w$]*)*)\s*(?:<[^()=]*>)?\(",
    )
    .expect("the regex to be valid")
});

/// A component of React, or an element like `<div>`. It's checked like a call of a function with its attributes.
static ELEMENT: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"^<(?<name>[A-Za-z_$][\w$-]*(?:\.[A-Za-z_$][\w$]*)*)[\s/>]")
        .expect("the regex to be valid")
});

/// If it's the name of something like `<Button>`, and not of `<div>`
fn is_component(name: &str) -> bool {
    name.starts_with('<') && (name.contains('.') || name[1..].starts_with(char::is_uppercase))
}

/// Calls of the same function that take long together. `spans` has parents before their children.
pub fn find_slow_calls(
    spans: &[Span],
    files: &[FileCost],
    program: &Program,
    sources: &mut SourceFiles,
) -> Vec<SlowCalls> {
    /// how long it took, and where it is
    type Call<'a> = (f64, &'a str, usize);
    let total: f64 = files.iter().map(|file| file.ms).sum();
    let took = |calls: &[Call]| -> f64 { calls.iter().map(|(ms, ..)| ms).sum() };
    let places = |calls: &[Call]| {
        let places: HashSet<_> = calls.iter().map(|(_, path, start)| (path, start)).collect();
        places.len()
    };
    let adds_up =
        |calls: &[Call]| places(calls) >= MANY_PLACES && took(calls) >= total * SLOW_TOGETHER;
    let mut by_name: HashMap<String, Vec<Call>> = HashMap::new();
    let mut names: HashMap<(&str, usize, usize), Option<String>> = HashMap::new();
    // `Promise.all([find(a), find(b)])` isn't slow if it's about what's in there, so every call only has its own time
    let mut calls: Vec<(String, &Span, Call)> = Vec::new();
    let mut open: Vec<usize> = Vec::new();
    for span in spans {
        while open
            .last()
            .is_some_and(|last| !calls[*last].1.contains(span))
        {
            open.pop();
        }
        let Some((path, start, end)) = span.code() else {
            continue;
        };
        if package_of(path).is_some() {
            continue;
        }
        let name = names.entry((path, start, end)).or_insert_with(|| {
            let code = sources.get(path)?.get(start..end)?.trim_start();
            match path.ends_with(".tsx") || path.ends_with(".jsx") {
                true => element_name(code).or_else(|| called_name(code)),
                false => called_name(code),
            }
        });
        let Some(name) = name else {
            continue;
        };
        let ms = span.ms().max(SAMPLED_EVERY_MS);
        if let Some(outer) = open.last() {
            let (_, _, (left, ..)) = &mut calls[*outer];
            *left = (*left - ms).max(0.0);
        }
        open.push(calls.len());
        calls.push((name.clone(), span, (ms, path, start)));
    }
    for (name, _, call) in calls {
        if call.0 > 0.0 && (!name.starts_with('<') || is_component(&name)) {
            by_name.entry(name).or_default().push(call);
        }
    }
    for (method, names) in same_methods(by_name.keys()) {
        let together: Vec<Call> = names
            .iter()
            .flat_map(|name| by_name[name].clone())
            .collect();
        if adds_up(&together) {
            by_name.retain(|name, _| !names.contains(name));
            by_name.insert(format!("{ANY_RECEIVER}{method}"), together);
        }
    }
    let mut slow: Vec<SlowCalls> = Vec::new();
    for (name, calls) in by_name.into_iter().filter(|(_, calls)| adds_up(calls)) {
        // a project can have a lot of functions with the same name, like `setup`
        let mut by_origin: HashMap<String, Vec<Call>> = HashMap::new();
        let mut origins: HashMap<&str, String> = HashMap::new();
        for call in calls {
            let origin = origins.entry(call.1).or_insert_with(|| {
                if name.starts_with(ANY_RECEIVER) {
                    return String::new();
                }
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
                candidates: 0,
                advice: None,
                name: name.clone(),
            });
        }
    }
    slow.sort_by(|a, b| b.ms.total_cmp(&a.ms).then(a.name.cmp(&b.name)));
    slow.truncate(5);
    for calls in &mut slow {
        match find_declaration(&calls.name, &calls.example.path, files, program, sources) {
            Ok(place) => calls.declared = Some(place),
            Err(candidates) => calls.candidates = candidates,
        }
        calls.advice = calls
            .declared
            .as_ref()
            .and_then(|place| advice_for(place, files, sources));
        let overloads = calls
            .declared
            .as_ref()
            .map_or(0, |place| count_overloads(&calls.name, place, sources));
        if overloads > 1 {
            let advice = calls.advice.get_or_insert_default();
            if !advice.is_empty() {
                advice.push(' ');
            }
            let _ = write!(
                advice,
                "It has {overloads} overloads, and the compiler tries them one after the other, so one that doesn't fit costs time too. To find out which one does, leave one of them out at a time for a benchmark. Then see what its type parameters are inferred from: one that's meant to come from one argument, but is also used in the type of a callback, makes the compiler work out that callback for nothing. `NoInfer<T>` in there stops that. Also put the one that most calls need first, if the others can't match those too."
            );
        }
    }
    slow
}

/// For a method that's called on a lot of things, like `*.findAll`
const ANY_RECEIVER: &str = "*.";

/// Names like `User.findAll` and `Document.findAll`, by the method. The library is the same, and so is what makes it slow.
fn same_methods<'a>(names: impl Iterator<Item = &'a String>) -> Vec<(String, Vec<String>)> {
    /// with two it can be a coincidence
    const RECEIVERS: usize = 3;
    /// Short ones are often called the same and have nothing to do with each other, like `get` and `parse`
    const LONG: usize = 6;
    const BUILT_IN: [&str; 22] = [
        "addEventListener",
        "charAt",
        "charCodeAt",
        "concat",
        "defineProperty",
        "endsWith",
        "entries",
        "filter",
        "findIndex",
        "flatMap",
        "forEach",
        "hasOwnProperty",
        "includes",
        "indexOf",
        "localeCompare",
        "reduce",
        "replace",
        "replaceAll",
        "startsWith",
        "substring",
        "toLowerCase",
        "toString",
    ];
    let mut by_method: BTreeMap<&str, Vec<String>> = BTreeMap::new();
    for name in names {
        if let Some((_, method)) = name.rsplit_once('.')
            && !name.starts_with('<')
            && method.len() >= LONG
            && !BUILT_IN.contains(&method)
        {
            by_method.entry(method).or_default().push(name.clone());
        }
    }
    by_method
        .into_iter()
        .filter(|(_, names)| names.len() >= RECEIVERS)
        .map(|(method, names)| (method.to_string(), names))
        .collect()
}

/// `<Button>` if this is an element. What's in there and takes long has its own time, so then it's only about the attributes.
fn element_name(code: &str) -> Option<String> {
    let element = ELEMENT.captures(code)?;
    // `<T extends object>(value: T) => …`
    let is_generic = code[element[0].len()..]
        .trim_start()
        .starts_with("extends ");
    (!is_generic).then(|| format!("<{}>", &element["name"]))
}

/// The name of what's called, if this is a call. Not if there's a function in it: then the time is about what's in there.
fn called_name(code: &str) -> Option<String> {
    if code.contains("=>") || code.contains("function") {
        return None;
    }
    // a long chain has every call on its own line
    Some(CALL.captures(code)?["name"].split_whitespace().collect())
}

/// Where a function or a method is declared, or how many it could be
fn find_declaration(
    called: &str,
    used_in: &str,
    files: &[FileCost],
    program: &Program,
    sources: &mut SourceFiles,
) -> Result<Place, usize> {
    let called = called.trim_matches(['<', '>']);
    let name = called.rsplit('.').next().unwrap_or(called);
    let is_method = called.contains('.');
    let root = called.split('.').next().unwrap_or(called);
    let imported = imported_from(root, sources.get(used_in).unwrap_or_default());
    // one in the project that's only called the same isn't it
    if imported
        .as_deref()
        .is_some_and(|import| !import.starts_with('.') && program.has_package(import))
    {
        return Err(0);
    }
    let compile = |patterns: &[&str]| {
        let pattern = format!("(?m)(?:{})", patterns.join("|"));
        Regex::new(&pattern.replace("{0}", &regex::escape(name))).expect("a valid pattern")
    };
    let function = r"\bfunction\s*\*?\s+{0}\s*[<(]";
    let variable = r"\b(?:const|let)\s+{0}\s*(?::[^=\n]*)?=\s*(?:async\s*)?(?:<|\(|function\b)";
    // made by another function
    let made = r"^export\s+(?:const|let)\s+{0}\s*[:=]";
    // a method could belong to anything, so that's only for calls like `api.get()`
    let method =
        r"^\s+(?:(?:public|private|protected|static|async|override)\s+)*{0}\s*(?:<[^;\n]*)?\(";
    let property = r"^\s+(?:(?:public|private|protected|static|readonly)\s+)*{0}\s*(?::[^=\n]*)?=\s*(?:async\s*)?(?:<|\(|function\b)";
    let all = [function, variable, made, method, property];
    let declares = compile(if is_method { &all } else { &all[..3] });
    let exports = compile(&[
        r"^\s*(?:export|declare)\s[^=;{(]*\b{0}\b",
        r"^export\s*(?:type\s*)?\{[^}]*\b{0}\b",
    ]);
    let in_declarations = compile(&[
        r"^(?:export\s+)?(?:declare\s+)?(?:function|const|let)\s+{0}\b",
        r"^\s+(?:(?:static|readonly|abstract)\s+)*{0}\s*(?:\?\s*)?(?::\s*)?[(<]",
    ]);
    // that's only a function if its type is one
    let in_properties = compile(&[r"^\s+(?:(?:static|readonly|abstract)\s+)*{0}\s*:"]);

    let handed_out = compile(&[r"[{,]\s*{0}\s*[,}]"]);

    let mut search = |paths: &mut dyn Iterator<Item = &str>, declares: &Regex| {
        let mut found: Vec<(String, usize)> = Vec::new();
        for path in paths {
            let Some(text) = sources.get(path).filter(|text| text.contains(name)) else {
                continue;
            };
            // what another file keeps for itself can't be called from here
            if !is_method && path != used_in && !exports.is_match(text) {
                continue;
            }
            // what a file keeps for itself isn't a method, only if it's handed out like `return { get, post }`
            let is_handed_out = !is_method || handed_out.is_match(text);
            let declared = declares.find_iter(text).find(|found| {
                let is_call = found.as_str().ends_with('(') && !has_body(&text[found.end()..]);
                !is_call && (is_handed_out || !is_helper(text, found.start()))
            });
            if let Some(first) = declared {
                let indent = first.as_str().len() - first.as_str().trim_start().len();
                found.push((path.to_string(), first.start() + indent));
            }
        }
        found
    };
    let mut code = files
        .iter()
        .map(|file| file.path.as_str())
        .filter(|path| package_of(path).is_none());
    let mut found = search(&mut code, &declares);
    // an interface in the project can have a method with the same name as a class that's only there as declarations
    if found.is_empty() || is_method {
        let mut declarations = program.declarations.iter().copied();
        let functions = search(&mut declarations, &in_declarations);
        if functions.is_empty() {
            let mut declarations = program.declarations.iter().copied();
            found.extend(search(&mut declarations, &in_properties));
        }
        found.extend(functions);
        // a file with declarations can be one of those that were checked too
        found.sort();
        found.dedup_by(|a, b| a.0 == b.0);
    }
    let candidates = found.len();
    if candidates > 1 {
        let is_it = |path: &str| match &imported {
            Some(imported) => is_module(path, imported),
            None => path == used_in,
        };
        if found.iter().any(|(path, _)| is_it(path)) {
            found.retain(|(path, _)| is_it(path));
        } else {
            // `editor.create()` is most likely in `Editor.ts`
            found.retain(|(path, _)| is_method && file_stem(path).eq_ignore_ascii_case(root));
        }
    }
    let [(path, position)] = &found[..] else {
        return Err(candidates);
    };
    Ok(Place {
        line: sources.line_of(path, *position).ok_or(candidates)?,
        path: path.clone(),
    })
}

/// The name of a file up to the first dot, like `Editor` of `lib/Editor.d.ts`
fn file_stem(path: &str) -> &str {
    let name = path.rsplit('/').next().unwrap_or(path);
    name.split('.').next().unwrap_or(name)
}

/// If it's a declaration and not a call, by what comes after its parameters
fn has_body(after_parenthesis: &str) -> bool {
    let mut depth = 1;
    let end = after_parenthesis.char_indices().find(|(_, c)| {
        depth += match c {
            '(' => 1,
            ')' => -1,
            _ => 0,
        };
        depth == 0
    });
    end.is_some_and(|(end, _)| {
        after_parenthesis[end + 1..]
            .trim_start()
            .starts_with(['{', ':', '='])
    })
}

/// If a function or variable is declared there, without `export`
fn is_helper(text: &str, position: usize) -> bool {
    static HELPER: LazyLock<Regex> =
        LazyLock::new(|| Regex::new(r"^\s*(?:async\s+)?(?:const|let|function)\b").unwrap());
    let line = text[..position].rfind('\n').map_or(0, |end| end + 1);
    HELPER.is_match(&text[line..])
}

/// The file or package that a name is from, only by its last part: the same file is imported in different ways. `None` if it's
/// global, or if it's in a variable.
fn origin_of(name: &str, path: &str, text: &str) -> Option<String> {
    let name = name.trim_matches(['<', '>']);
    let (root, is_method) = match name.split_once('.') {
        Some((root, _)) => (root, true),
        None => (name, false),
    };
    let last = |path: &str| file_stem(path).to_string();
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
pub fn imported_from(name: &str, text: &str) -> Option<String> {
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

/// How many times a function is declared in its file. The last one can be the function itself, and that's not an overload.
fn count_overloads(called: &str, place: &Place, sources: &mut SourceFiles) -> usize {
    let name = called.trim_matches(['<', '>']);
    if name.contains('.') {
        return 0;
    }
    let Ok(declared) = Regex::new(&format!(
        r"(?m)^(?:export\s+)?(?:default\s+)?(?:declare\s+)?(?:async\s+)?function\s*\*?\s+{}\s*[<(]",
        regex::escape(name)
    )) else {
        return 0;
    };
    let text = sources.get(&place.path).unwrap_or_default();
    let found = declared.find_iter(text).count();
    let is_declaration = [".d.ts", ".d.mts", ".d.cts"]
        .iter()
        .any(|end| place.path.ends_with(end));
    found - usize::from(found > 0 && !is_declaration)
}

/// What to do about it, if the signature has something that was measured to be slow when it's generic
fn advice_for(place: &Place, files: &[FileCost], sources: &mut SourceFiles) -> Option<String> {
    const LINES: usize = 12;
    let text = sources.get(&place.path)?;
    let lines = text.lines().skip(place.line.checked_sub(1)?).take(LINES);
    let signature = lines.collect::<Vec<_>>().join("\n");
    if signature.contains("Extract<") || signature.contains("Exclude<") {
        return Some(
            "It uses `Extract` or `Exclude`, and that goes over every member of the union for each call. A lookup is made once: `type ByType = { [E in Events as E[\"type\"]]: E }`, and then `ByType[K]`.".to_string(),
        );
    }
    if signature.contains("ReturnType<typeof") || signature.contains("Parameters<typeof") {
        return Some(
            "It uses `ReturnType<typeof …>` or `Parameters<typeof …>`. If that's with a type parameter, then it can't be worked out, and all of it is compared every time. Write the type down as an `interface`, or as a mapped type with an entry for every key, and look it up there.".to_string(),
        );
    }
    // only the signature itself, and not what comes after it
    let signature = statement(&signature);
    let (name, shapes) = tries_shapes(signature, &place.path, files, sources)?;
    Some(format!(
        "It works out `{name}` for every call, and that tries up to {shapes} shapes, one after the other. Comparing with a generic interface makes new types each time. So try the shape that most calls have first, and only with the properties that are needed, like `T extends {{ _output: infer O }}`. Then compare the results for unusual types too, because two shapes can give different ones."
    ))
}

/// Up to the semicolon that ends it, and not one that's in an object type
fn statement(text: &str) -> &str {
    let mut depth = 0;
    let end = text.char_indices().find(|(_, c)| {
        depth += match c {
            '{' | '(' | '[' => 1,
            '}' | ')' | ']' => -1,
            _ => 0,
        };
        depth < 0 || (depth == 0 && *c == ';')
    });
    &text[..end.map_or(text.len(), |(end, _)| end)]
}

/// A conditional type in the signature that infers from one shape after the other, and how many those are
fn tries_shapes(
    signature: &str,
    path: &str,
    files: &[FileCost],
    sources: &mut SourceFiles,
) -> Option<(String, usize)> {
    static USED: LazyLock<Regex> =
        LazyLock::new(|| Regex::new(r"\b([A-Za-z_$][\w$]*)<").expect("the regex to be valid"));
    static SHAPE: LazyLock<Regex> =
        LazyLock::new(|| Regex::new(r"\bextends\s[^?]*\binfer\b").expect("the regex to be valid"));
    let names: BTreeSet<&str> = USED
        .captures_iter(signature)
        .filter_map(|used| Some(used.get(1)?.as_str()))
        .collect();
    let code = files.iter().map(|file| file.path.as_str());
    let paths: Vec<&str> = std::iter::once(path)
        .chain(code.filter(|path| package_of(path).is_none()))
        .collect();
    let most = names.into_iter().filter_map(|name| {
        let declares = format!("type {name}<");
        let body = paths.iter().find_map(|path| {
            let text = sources.get(path)?;
            Some(statement(&text[text.find(&declares)?..]).to_string())
        })?;
        // only what it tries for the same type
        let parameter = body[declares.len()..].split([' ', ',', '>']).next()?;
        let shapes = SHAPE
            .find_iter(&body)
            .filter(|shape| body[..shape.start()].trim_end().ends_with(parameter))
            .count();
        (shapes >= 2).then(|| (name.to_string(), shapes))
    });
    most.max_by_key(|(_, shapes)| *shapes)
}

const MANY_LINES: usize = 500;
/// in bytes
const LONG_LINE: usize = 20_000;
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
        if (lines < MANY_LINES && lines != 1) || package_of(path).is_some() {
            continue;
        }
        let Some(text) = sources.get(path) else {
            continue;
        };
        let mut content = text.lines().skip(line.saturating_sub(1)).take(lines);
        let first = content.next().unwrap_or_default();
        let is_generated = lines == 1 && first.len() >= LONG_LINE;
        if lines < MANY_LINES && !is_generated {
            continue;
        }
        let starts = STARTS_LITERAL.is_match(first);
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
            is_generated,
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
        assert!(calls.advice.as_ref().unwrap().contains("`Extract`"));
    }

    #[test]
    fn adds_up_a_method_of_different_things() {
        let names = [
            "User.findAll",
            "Document.findAll",
            "this.db.findAll",
            "a.get",
            "b.get",
            "c.get",
            "a.forEach",
            "b.forEach",
            "c.forEach",
            "a.create",
            "b.create",
            "findAll",
        ]
        .map(String::from);
        let found = same_methods(names.iter());
        let [(method, names)] = &found[..] else {
            panic!("{found:?}");
        };
        assert_eq!((method.as_str(), names.len()), ("findAll", 3));
    }

    #[test]
    fn a_component_is_called_too() {
        let element = |code| element_name(code);
        assert_eq!(element("<div>a</div>").as_deref(), Some("<div>"));
        assert_eq!(element("<A.B x />").as_deref(), Some("<A.B>"));
        assert_eq!(element("<T extends object>(value: T) => value"), None);
        assert_eq!(element("<T,>(value: T) => value"), None);
        assert!(is_component("<Field>") && is_component("<a.b>") && !is_component("<div>"));

        let dir = TempDir::new();
        let declared = write(
            &dir,
            "field.tsx",
            "export function Field<T>(props: Any<T>): Element;\nexport function Field<T>(props: Leaf<T>): Element;\nexport function Field<T>(props: Props<T>): Element;\nexport function Field(props: any) {}\n",
        );
        let mut source = String::new();
        let mut events: Vec<Value> = Vec::new();
        for index in 0..10 {
            let (div, outer) = (source.len(), "<div>".len());
            source.push_str("<div><Field render={() => 1} /></div>");
            let end = source.len() - "</div>".len();
            // most of it is about the component that's in there
            events.push((div, source.len(), 90_000.0).into_event(index));
            events.push((div + outer, end, 70_000.0).into_event(index));
            source.push('\n');
        }
        let used = write(&dir, "used.tsx", &source);
        for event in &mut events {
            event["args"]["path"] = json!(used);
        }
        events.extend(file(&used, 0.0, 5_000_000.0));
        events.extend(file(&declared, 6_000_000.0, 1_000.0));
        let found = insights(events, vec![]).slow_calls;
        let [calls] = &found[..] else {
            panic!("{found:?}");
        };
        assert_eq!((calls.name.as_str(), calls.places), ("<Field>", 10));
        assert!((calls.ms - 700.0).abs() < 0.001, "{}", calls.ms);
        let place = calls.declared.as_ref().unwrap();
        assert_eq!((place.path.as_str(), place.line), (declared.as_str(), 1));
        let advice = calls.advice.as_ref().unwrap();
        assert!(advice.contains("It has 3 overloads"), "{advice}");
    }

    #[test]
    fn a_call_is_not_slow_because_of_what_is_in_it() {
        let dir = TempDir::new();
        let mut source = String::new();
        let mut events: Vec<Value> = Vec::new();
        for index in 0..10 {
            let start = source.len();
            source.push_str("Promise.all([find({ a })]);");
            let inner = start + "Promise.all([".len();
            events.push((start, source.len(), 30_000.0).into_event(index * 2));
            let mut find = (inner, source.len() - 3, 28_000.0).into_event(index * 2);
            find["ts"] = json!(find["ts"].as_f64().unwrap() + 1_000.0);
            events.push(find);
            source.push('\n');
        }
        let used = write(&dir, "used.ts", &source);
        for event in &mut events {
            event["args"]["path"] = json!(used);
        }
        events.extend(file(&used, 0.0, 1_000_000.0));
        let found = insights(events, vec![]).slow_calls;
        let names: Vec<_> = found
            .iter()
            .map(|calls| (calls.name.as_str(), calls.ms.round()))
            .collect();
        assert_eq!(names, [("find", 280.0), ("Promise.all", 20.0)]);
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
        let program = Program::default();
        for (name, line) in [
            ("get", Some(4)),
            ("local", Some(1)),
            ("api.send", Some(9)),
            ("Api.make", Some(11)),
            ("send", None),
            ("expect", None),
        ] {
            let place = find_declaration(name, &path, &files, &program, &mut sources).ok();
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
        let place = find_declaration("get", &user, &files, &program, &mut sources).ok();
        assert_eq!(place.map(|place| place.path), Some(other));

        // what another file keeps for itself isn't what's called here
        let own = write(&dir, "own.ts", "const expect = (a: Node) => {};\n");
        let test = write(&dir, "a.test.ts", "expect(1);\neditor.create({});\n");
        let files = [&own, &test].map(|path| FileCost {
            path: path.clone(),
            ms: 1.0,
        });
        let place = find_declaration("expect", &test, &files, &program, &mut sources).ok();
        assert!(place.is_none(), "{place:?}");

        // a helper inside of a function isn't a method of something else, except if it's handed out
        for (end, line) in [("", None), ("  return { findAll };\n", Some(2))] {
            let text =
                format!("const plugin = () => {{\n  const findAll = (a: A) => {{}};\n{end}}};\n");
            let helper = write(&dir, "plugin.ts", &text);
            let files = [&helper, &test].map(|path| FileCost {
                path: path.clone(),
                ms: 1.0,
            });
            let mut sources = SourceFiles::default();
            let place =
                find_declaration("User.findAll", &test, &files, &program, &mut sources).ok();
            assert_eq!(place.map(|place| place.line), line, "{text}");
        }

        // another project in the monorepo, that's only there as declarations
        let editor = write(
            &dir,
            "packages/editor/build/Editor.d.ts",
            "export declare class Editor {\n    create<T>(shape: T): this;\n}\n",
        );
        let helper = write(
            &dir,
            "b.test.ts",
            "function create() {}\nit(() => {\n\tcreate()\n\tif (x) {\n\t}\n})\n",
        );
        let tool = write(
            &dir,
            "tool.ts",
            "interface Tool {\n  create(id: Id): void\n}\n",
        );
        let files = [&own, &test, &helper, &tool].map(|path| FileCost {
            path: path.clone(),
            ms: 1.0,
        });
        let program = Program::new([editor.as_str(), test.as_str()]);
        let place = find_declaration("editor.create", &test, &files, &program, &mut sources).ok();
        assert_eq!(
            place.map(|place| (place.path, place.line)),
            Some((editor.clone(), 2))
        );
        // that one could be any of them
        let place = find_declaration("made().create", &test, &files, &program, &mut sources);
        assert_eq!(place.err(), Some(2));
    }

    #[test]
    fn a_signature_that_tries_one_shape_after_the_other_is_named() {
        let dir = TempDir::new();
        let declared = |infers: &str| {
            format!(
                "type inferSchema<T extends Schema> = {infers};\ninterface Options {{\n  input: unknown;\n}}\ninterface Builder {{\n  input<$S extends Schema>(schema: $S): Builder<inferSchema<$S>>;\n}}\n"
            )
        };
        let many = "T extends Standard<infer I> ? {\n  in: I;\n} : T extends Parser<infer I> ? { in: I } : T extends Known<any> ? never : T extends (value: infer I) => unknown ? { in: I } : never";
        let one = "T extends A<infer I> ? I : never";
        let user = write(&dir, "app.ts", "const a = procedure.input(schema);\n");
        for (infers, shapes, is_checked) in [
            (many, Some("up to 3 shapes"), false),
            (many, Some("up to 3 shapes"), true),
            (one, None, false),
        ] {
            let library = write(&dir, "packages/server/dist/index.d.mts", &declared(infers));
            let checked = [&user, &library]
                .into_iter()
                .take(1 + usize::from(is_checked));
            let files: Vec<FileCost> = checked
                .map(|path| FileCost {
                    path: path.clone(),
                    ms: 1.0,
                })
                .collect();
            let program = Program::new([library.as_str(), user.as_str()]);
            let mut sources = SourceFiles::default();
            let place = find_declaration("procedure.input", &user, &files, &program, &mut sources)
                .expect("the method, and not the property with the same name");
            let before = declared(infers);
            let line = before[..before.find("input<").unwrap()].lines().count();
            assert_eq!((place.path.as_str(), place.line), (library.as_str(), line));
            let advice = advice_for(&place, &files, &mut sources);
            match shapes {
                Some(shapes) => {
                    let advice = advice.expect("something to do");
                    assert!(advice.contains("`inferSchema`"), "{advice}");
                    assert!(advice.contains(shapes), "{advice}");
                }
                None => assert_eq!(advice, None),
            }
        }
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
        let files = [&helper, &user].map(|path| FileCost {
            path: path.clone(),
            ms: 1.0,
        });
        // it has no time, because nobody checks the declarations of a package with `skipLibCheck`
        let program = Program::new([&helper, &user, &library].map(String::as_str));
        let place = find_declaration(
            "setup",
            &user,
            &files,
            &program,
            &mut SourceFiles::default(),
        )
        .ok();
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
    fn finds_a_generated_literal_on_one_line() {
        let dir = TempDir::new();
        let models = r#"[import("./a"), { "A": { id: { type: () => String } } }], "#.repeat(600);
        let paths = [
            write(
                &dir,
                "metadata.ts",
                &format!(
                    "export default async () => {{\n  return {{ models: [{models}] }};\n}};\n"
                ),
            ),
            write(&dir, "short.ts", "export const short = { a: 1 };\n"),
        ];
        let mut events = Vec::new();
        for (i, path) in paths.iter().enumerate() {
            let ts = i as f64 * 1e6;
            events.extend([
                json!({ "name": "checkSourceFile", "cat": "check", "ph": "B", "pid": 1, "tid": 2, "ts": ts, "args": { "checkerId": 0, "path": path } }),
                json!({ "name": "checkSourceFile", "cat": "check", "ph": "E", "pid": 1, "tid": 2, "ts": ts + 9e5, "args": { "checkerId": 0, "path": path } }),
                json!({ "name": "checkExpression", "cat": "check", "ph": "X", "pid": 1, "tid": 2, "ts": ts + 1.0, "dur": 8e5, "args": { "checkerId": 0, "kind": 1, "pos": if i == 0 { 31 } else { 0 }, "end": if i == 0 { 31 + models.len() } else { 20 }, "path": path } }),
            ]);
        }
        let found = insights(events, vec![]).data;
        assert_eq!(found.len(), 1, "{found:?}");
        assert!(found[0].is_generated);
        assert_eq!((&found[0].place.path, found[0].place.line), (&paths[0], 2));
    }

    #[test]
    fn knows_what_is_called() {
        let name = |code: &str| called_name(code);
        for (code, expected) in [
            ("get(1)", "get"),
            ("await api.get<User>('/a')", "api.get"),
            ("\n  // why\n  get(1)", ""),
            ("new Map([])", "Map"),
            (
                "api\n  .enhanceEndpoints({\n  })\n  .inject()",
                "api.enhanceEndpoints",
            ),
            ("a + get(1)", ""),
            ("items.map(x => x)", ""),
        ] {
            assert_eq!(name(code).as_deref().unwrap_or(""), expected, "{code}");
        }
    }
}
