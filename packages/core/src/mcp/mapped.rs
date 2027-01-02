//! Mapped types over something large that are made again for every type argument, like `{ [K in keyof Api]: … }` in a generic
//! interface. Each time makes a property for every key. Properties aren't types, so no count of types shows that.

use super::report::{is_standard_library, package_of};
use crate::{
    source_files::{Place, SourceFiles},
    validate::types_json::{ResolvedType, TypesJsonSchema},
};
use regex::Regex;
use serde::Serialize;
use std::{
    collections::{BTreeSet, HashMap, HashSet},
    sync::LazyLock,
};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MappedType {
    pub name: String,
    #[serde(flatten)]
    pub place: Place,
    pub package: Option<String>,
    /// how many times it was made, each time for something else
    pub times: usize,
    /// about how many properties that is, all together
    pub properties: usize,
    /// of all properties and other symbols, estimated. From 0 to 1
    pub share: f64,
    /// what it goes over, like `Chai.Assertion`, if it's always the same
    pub over: Option<String>,
}

/// There are about that many symbols for every type. The compiler only says how many there are with `--extendedDiagnostics`.
const SYMBOLS_PER_TYPE: f64 = 1.5;
/// With less than that, it can't be noticed
const MIN_SHARE: f64 = 0.05;
/// When it's made a few times, then it's just a large type
const MIN_TIMES: usize = 50;

static MAPPED: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?s)\[\s*\w+\s+in\s+(?<over>[^\]]*?)(?:\s+as\s[^\]]*)?\]\s*[-+]?\??\s*:").unwrap()
});
static ALIAS: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?s)\btype\s+(?<name>[\w$]+)\s*(?:<[^=]*?(?:=[^=>]*?)*>)?\s*=[^>]").unwrap()
});
static COMMENT: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?s)/\*.*?\*/").unwrap());
static MEMBER: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(
        r#"^\s*(?:(?:readonly|static|get|public|declare)\s+)*["']?(?<name>[\w$-]+)["']?\s*[?(<:]"#,
    )
    .unwrap()
});

/// Source files without their comments. Everything else is still at the same position.
#[derive(Default)]
struct Code(HashMap<String, (String, Vec<usize>)>);

impl Code {
    fn file(&mut self, path: &str, sources: &mut SourceFiles) -> &(String, Vec<usize>) {
        if !self.0.contains_key(path) {
            let text = sources.get(path).unwrap_or_default();
            let text = COMMENT
                .replace_all(text, |comment: &regex::Captures| {
                    let blank = |byte| if byte == b'\n' { '\n' } else { ' ' };
                    comment[0].bytes().map(blank).collect::<String>()
                })
                .into_owned();
            let starts = std::iter::once(0)
                .chain(text.match_indices('\n').map(|(at, _)| at + 1))
                .collect();
            self.0.insert(path.to_string(), (text, starts));
        }
        &self.0[path]
    }
}

/// From the first `{` to the one that closes it, without both
fn block(text: &str) -> &str {
    let Some(start) = text.find('{') else {
        return "";
    };
    let mut depth = 0;
    for (at, c) in text[start..].char_indices() {
        match c {
            '{' => depth += 1,
            '}' => depth -= 1,
            _ => {}
        }
        if depth == 0 {
            return &text[start + 1..start + at];
        }
    }
    &text[start + 1..]
}

/// The names of the members of an interface
fn members(body: &str) -> BTreeSet<String> {
    let mut names = BTreeSet::new();
    let mut depth = 0;
    let mut start = 0;
    let mut last = ' ';
    for (at, c) in body.char_indices().chain([(body.len(), ';')]) {
        match c {
            '{' | '(' | '[' | '<' => depth += 1,
            '}' | ')' | ']' => depth -= 1,
            '>' if last != '=' => depth -= 1,
            ';' | ',' | '\n' if depth == 0 => {
                if let Some(member) = MEMBER.captures(&body[start..at]) {
                    names.insert(member["name"].to_string());
                    start = at;
                } else if c != '\n' {
                    start = at;
                }
                if at < body.len() && start == at {
                    start += 1;
                }
            }
            _ => {}
        }
        last = c;
    }
    names
}

/// Counts the properties of types by what's in their source code
struct Properties<'a> {
    /// the files where something with that name is declared
    declared: HashMap<&'a str, BTreeSet<&'a str>>,
    by_name: HashMap<(String, String), usize>,
}

impl<'a> Properties<'a> {
    /// `not_in`: a name like `Chai.Assertion` is from somewhere else, also if there's an `Assertion` in the same file
    fn of_name(
        &mut self,
        name: &str,
        used_in: &str,
        code: &mut Code,
        sources: &mut SourceFiles,
    ) -> usize {
        let key = (name.to_string(), used_in.to_string());
        if let Some(count) = self.by_name.get(&key) {
            return *count;
        }
        let mut names = BTreeSet::new();
        self.collect(
            name,
            used_in,
            &mut HashSet::new(),
            &mut names,
            code,
            sources,
        );
        self.by_name.insert(key, names.len());
        names.len()
    }

    fn collect(
        &self,
        name: &str,
        used_in: &str,
        seen: &mut HashSet<String>,
        names: &mut BTreeSet<String>,
        code: &mut Code,
        sources: &mut SourceFiles,
    ) {
        let (namespace, last) = match name.rsplit_once('.') {
            Some((_, last)) => (true, last),
            None => (false, name),
        };
        let Some(files) = self.declared.get(last) else {
            return;
        };
        if !seen.insert(last.to_string()) {
            return;
        }
        // the same name in another package is something else
        let is_near = |path: &str| {
            path == used_in
                || (package_of(path) == package_of(used_in) && package_of(path).is_some())
        };
        let others: Vec<&str> = match namespace {
            true => files
                .iter()
                .filter(|path| !is_near(path))
                .copied()
                .collect(),
            false if files.contains(used_in) => vec![used_in],
            false => Vec::new(),
        };
        let files: Vec<&str> = if others.is_empty() {
            files.iter().copied().collect()
        } else {
            others
        };
        let Ok(declaration) = Regex::new(&format!(
            r"\b(?:interface|class)\s+{}\b(?<heritage>[^{{;]*)\{{",
            regex::escape(last)
        )) else {
            return;
        };
        for path in files {
            let text = code.file(path, sources).0.clone();
            for found in declaration.captures_iter(&text) {
                let end = found.get(0).expect("the whole match").end();
                names.extend(members(block(&text[end - 1..])));
                let heritage = found["heritage"].split("implements").next().unwrap_or("");
                let Some((_, bases)) = heritage.split_once("extends") else {
                    continue;
                };
                for base in top_level_names(bases) {
                    self.collect(&base, path, seen, names, code, sources);
                }
            }
        }
    }

    /// Of a type argument
    fn of_type(
        &mut self,
        id: usize,
        types: &TypesJsonSchema,
        depth: usize,
        code: &mut Code,
        sources: &mut SourceFiles,
    ) -> usize {
        let Some(t) = types.get(id).filter(|_| depth < 4) else {
            return 0;
        };
        if let Some(parts) = &t.intersection_types {
            let parts = parts.iter().take(20);
            return parts
                .map(|part| self.of_type(*part, types, depth + 1, code, sources))
                .sum();
        }
        let (Some(name), Some(declared)) = (&t.symbol_name, &t.first_declaration) else {
            return 0;
        };
        if name != "__type" {
            let count = self.of_name(name, &declared.path, code, sources);
            if count > 0 {
                return count;
            }
        }
        let text = text_of(t, code, sources);
        if text.starts_with('{') && !MAPPED.is_match(&text) {
            return members(block(&text)).len();
        }
        // `Omit<Partial<Props>, "a">` has the properties of `Props`
        match t.alias_type_arguments.as_ref().and_then(|a| a.first()) {
            Some(first) => self.of_type(*first, types, depth + 1, code, sources),
            None => 0,
        }
    }
}

/// `A<B, C>, D.E` has `A` and `D.E`
fn top_level_names(list: &str) -> Vec<String> {
    let mut names = vec![String::new()];
    let mut depth = 0;
    let mut last = ' ';
    for c in list.chars() {
        match c {
            '<' | '(' | '[' => depth += 1,
            '>' if last != '=' => depth -= 1,
            ')' | ']' => depth -= 1,
            ',' if depth == 0 => names.push(String::new()),
            c if depth == 0 && !c.is_whitespace() => {
                names.last_mut().expect("there's always one").push(c);
            }
            _ => {}
        }
        last = c;
    }
    names.retain(|name| !name.is_empty());
    names
}

fn text_of(t: &ResolvedType, code: &mut Code, sources: &mut SourceFiles) -> String {
    let Some(declared) = &t.first_declaration else {
        return String::new();
    };
    let (text, starts) = code.file(&declared.path, sources);
    let at = |line: usize, character: i64| {
        Some(starts.get(line.checked_sub(1)?)? + usize::try_from(character - 1).ok()?)
    };
    let range = at(declared.start.line as usize, declared.start.character)
        .zip(at(declared.end.line as usize, declared.end.character));
    range
        .and_then(|(start, end)| text.get(start..end.min(text.len())))
        .unwrap_or_default()
        .to_string()
}

/// What's known from the source code of a mapped type
struct Declared {
    alias: Option<String>,
    /// like `keyof A`
    over: String,
}

fn declared_mapped(
    t: &ResolvedType,
    code: &mut Code,
    sources: &mut SourceFiles,
) -> Option<Declared> {
    let text = text_of(t, code, sources);
    let first = text
        .trim_start()
        .trim_start_matches("export ")
        .trim_start_matches("declare ");
    if !(first.starts_with('{') || first.starts_with("type ")) {
        return None;
    }
    // only if it's the mapped type itself, and not an object that has one somewhere inside
    let body = text.find('{').map(|at| &text[at..])?;
    let mapped = MAPPED.captures(body)?;
    if !body[1..mapped.get(0)?.start()]
        .trim()
        .trim_start_matches(['+', '-'])
        .trim_end_matches("readonly")
        .trim()
        .is_empty()
    {
        return None;
    }
    let over = mapped["over"].trim().to_string();
    let declared = t.first_declaration.as_ref()?;
    let (all, starts) = code.file(&declared.path, sources);
    let start = starts.get((declared.start.line as usize).checked_sub(1)?)?
        + usize::try_from(declared.start.character - 1).ok()?;
    let until = all.get(..start + text.find('{')? + 1)?;
    let from = until.len().saturating_sub(4000);
    let from = (from..until.len()).find(|at| until.is_char_boundary(*at))?;
    let alias = ALIAS
        .captures_iter(&until[from..])
        .last()
        .map(|alias| alias["name"].to_string());
    Some(Declared { alias, over })
}

/// The ones that make a noticeable part of all properties, the largest first
pub fn find_mapped_types(types: &TypesJsonSchema, sources: &mut SourceFiles) -> Vec<MappedType> {
    type Key<'a> = (&'a str, usize, i64);
    let mut declared: HashMap<&str, BTreeSet<&str>> = HashMap::new();
    let mut groups: HashMap<Key, Vec<&ResolvedType>> = HashMap::new();
    for t in types.iter() {
        let Some(location) = &t.first_declaration else {
            continue;
        };
        if let Some(name) = &t.symbol_name {
            declared.entry(name).or_default().insert(&location.path);
        }
        if t.union_types.is_none()
            && t.intersection_types.is_none()
            && t.instantiated_type.is_none()
        {
            let key = (
                location.path.as_str(),
                location.start.line as usize,
                location.start.character,
            );
            groups.entry(key).or_default().push(t);
        }
    }

    let total = types.len() as f64 * SYMBOLS_PER_TYPE;
    let mut code = Code::default();
    let mut properties = Properties {
        declared,
        by_name: HashMap::new(),
    };
    let mut found = Vec::new();
    for ((path, line, _), group) in groups {
        if group.len() < MIN_TIMES {
            continue;
        }
        let Some(Declared { alias, over }) = declared_mapped(group[0], &mut code, sources) else {
            continue;
        };
        // where its alias is used with a name, like `extends Mapped<Chai.Assertion, T>`
        let used = alias.as_ref().and_then(|alias| {
            let used = Regex::new(&format!(r"\b{}<\s*([\w$.]+)", regex::escape(alias))).ok()?;
            let direct = over.strip_prefix("keyof ").map(str::trim).map(String::from);
            let text = code.file(path, sources).0.clone();
            used.captures_iter(&text)
                .map(|used| used[1].to_string())
                .chain(direct)
                .map(|name| (properties.of_name(&name, path, &mut code, sources), name))
                .max()
                .filter(|(count, _)| *count > 0)
        });
        let mut sum = 0;
        let mut by_arguments = false;
        for t in &group {
            let Some(arguments) = t.alias_type_arguments.as_ref().filter(|a| !a.is_empty()) else {
                continue;
            };
            by_arguments = true;
            let keys = arguments
                .iter()
                .filter_map(|id| types.get(*id)?.union_types.as_ref().map(Vec::len))
                .max()
                .filter(|_| !over.contains("keyof"));
            sum += match keys {
                Some(keys) => keys,
                None => properties.of_type(arguments[0], types, 0, &mut code, sources),
            };
        }
        let mut over = None;
        if !by_arguments && let Some((count, name)) = used {
            sum = count * group.len();
            over = Some(name);
        }
        let share = sum as f64 / total.max(1.0);
        if share < MIN_SHARE {
            continue;
        }
        let name = match group[0].symbol_name.as_deref() {
            Some(name) if name != "__type" => name.to_string(),
            _ => alias.unwrap_or_else(|| "{ [K in …]: … }".to_string()),
        };
        found.push(MappedType {
            name,
            place: Place {
                path: path.to_string(),
                line,
            },
            package: match is_standard_library(path) {
                true => Some("typescript".to_string()),
                false => package_of(path).map(String::from),
            },
            times: group.len(),
            properties: sum,
            share: share.min(1.0),
            over,
        });
    }
    found.sort_by(|a, b| b.properties.cmp(&a.properties).then(a.name.cmp(&b.name)));
    found
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{utils::tests::TempDir, validate::types_json::parse_types_json};
    use serde_json::{Value, json};

    fn location(path: &str, line: usize, start: usize, end: usize) -> Value {
        json!({ "path": path, "start": { "line": line, "character": start }, "end": { "line": line, "character": end } })
    }

    fn find(mut types: Vec<Value>, fill: usize) -> Vec<MappedType> {
        // the rest of a project
        types.extend((types.len()..fill).map(|_| json!({ "flags": ["Object"] })));
        for (i, t) in types.iter_mut().enumerate() {
            t["id"] = json!(i + 1);
        }
        let json = json!(types).to_string();
        let types = parse_types_json("types.json".into(), json.as_bytes()).unwrap();
        find_mapped_types(&types, &mut SourceFiles::default())
    }

    #[test]
    fn finds_what_is_made_again_for_every_type() {
        let dir = TempDir::new();
        let write = |name: &str, text: &str| {
            let path = dir.path().join(name);
            std::fs::create_dir_all(path.parent().unwrap()).unwrap();
            std::fs::write(&path, text).unwrap();
            // like the compiler writes them
            path.to_string_lossy().replace('\\', "/")
        };
        let chain = write(
            "node_modules/chain/index.d.ts",
            "declare namespace Chain {\n  /** { not: a member } */\n  interface Words { to: Api; be: Api }\n  interface Api extends Words {\n    (x: string, y: { z: 1 }): void;\n    not: Api\n    equal<T>(a: T, b: T): void;\n    readonly 'a-b'?: (c: string) => Api;\n  }\n}\n",
        );
        let text = "interface Api<T> extends Mapped<Chain.Api, T> { one: 1; two: 2 }\ntype Mapped<A, T> = { [K in keyof A]: A[K] extends Chain.Api ? Api<T> : A[K] };\ntype Small<A> = { a: { [K in keyof A]: 1 } };\n";
        let path = write("node_modules/expect/index.d.ts", text);
        let line = text.lines().nth(1).unwrap();
        let start = line.find('{').unwrap() + 1;
        let mapped = json!({ "flags": ["Object"], "symbolName": "__type", "firstDeclaration": location(&path, 2, start, line.len()) });
        let mut types = vec![
            json!({ "flags": ["Object"], "symbolName": "Api", "firstDeclaration": location(&chain, 4, 3, 10) }),
            json!({ "flags": ["Object"], "symbolName": "Words", "firstDeclaration": location(&chain, 3, 3, 10) }),
            json!({ "flags": ["Object"], "symbolName": "Api", "firstDeclaration": location(&path, 1, 1, 10) }),
        ];
        types.extend(std::iter::repeat_n(mapped, 100));

        let found = find(types.clone(), 2000);
        assert_eq!(found.len(), 1);
        let MappedType {
            name,
            place,
            package,
            times,
            properties,
            over,
            ..
        } = &found[0];
        assert_eq!((name.as_str(), place.line), ("Mapped", 2));
        assert_eq!(package.as_deref(), Some("expect"));
        assert_eq!(over.as_deref(), Some("Chain.Api"));
        // `to`, `be`, `not`, `equal` and `a-b`, and not those of the other `Api`
        assert_eq!((*times, *properties), (100, 500));

        // it can't be noticed in a large project
        assert!(find(types, 10_000).is_empty());
    }

    #[test]
    fn counts_the_keys_of_type_arguments() {
        let dir = TempDir::new();
        let path = dir.path().join("lib.d.ts");
        let text = "type Pick<T, K extends keyof T> = { [P in K]: T[P] };\ntype Partial<T> = { [P in keyof T]?: T[P] };\ninterface Props { a: 1; b: 2; c: 3 }\n";
        std::fs::write(&path, text).unwrap();
        let path = path.to_string_lossy().replace('\\', "/");
        let picked = json!({ "flags": ["Object"], "symbolName": "Pick", "aliasTypeArguments": [1, 2], "firstDeclaration": location(&path, 1, 1, 54) });
        let partial = json!({ "flags": ["Object"], "symbolName": "Partial", "aliasTypeArguments": [1], "firstDeclaration": location(&path, 2, 1, 45) });
        let mut types = vec![
            json!({ "flags": ["Object"], "symbolName": "Props", "firstDeclaration": location(&path, 3, 1, 10) }),
            json!({ "flags": ["Union"], "unionTypes": [1, 1] }),
        ];
        types.extend(std::iter::repeat_n(picked, 60));
        types.extend(std::iter::repeat_n(partial, 70));
        let found = find(types, 500);
        let found: Vec<_> = found
            .iter()
            .map(|mapped| (mapped.name.as_str(), mapped.properties))
            .collect();
        assert_eq!(found, [("Partial", 210), ("Pick", 120)]);
    }
}
