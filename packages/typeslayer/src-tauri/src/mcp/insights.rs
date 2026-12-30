//! Turns the outputs of the compiler into what someone needs to know to fix a problem: which code is slow, and which
//! declarations are the reason for it.
//!
//! Those are often not the same. A trace shows where the compiler was when it spent the time, which is where a type is
//! used. What makes it slow is how the type is written, and that shows in the number of types that a declaration made.

use crate::{
    analyze_trace::{
        DepthLimitKind, DuplicatedPackage, duplicate_node_modules::get_duplicate_node_modules,
        node_module_paths::get_node_module_paths,
    },
    treemap::build_treemap_from_trace,
    validate::{
        trace_json::{EventPhase, TraceEvent},
        types_json::{Flag, ResolvedType, TypesJsonSchema},
        utils::Location,
    },
};
use std::{
    collections::{BTreeMap, HashMap, HashSet},
    path::Path,
};

/// How much of the time of a node has to be spent in one of its children, to say that it's really about that child
const DOMINATES: f64 = 0.75;
const LARGE_UNION: usize = 500;
const LARGE_INTERSECTION: usize = 10;
/// Nobody writes a type of this many bytes by hand
const HUGE_LITERAL: usize = 10_000;

#[derive(Debug, Clone, PartialEq)]
pub struct Place {
    pub path: String,
    /// starts at 1
    pub line: usize,
}

#[derive(Debug, Clone)]
pub struct FileCost {
    pub path: String,
    pub ms: f64,
}

/// A piece of code that took long to check
#[derive(Debug, Clone)]
pub struct HotCode {
    pub place: Place,
    pub end_line: usize,
    pub ms: f64,
    /// the slowest comparison of types that it took
    pub comparison: Option<(usize, usize, f64)>,
}

/// All the types that came from one declaration
#[derive(Debug, Clone)]
pub struct Declaration {
    pub name: String,
    pub place: Place,
    pub types: usize,
}

#[derive(Debug, Clone)]
pub struct LargeType {
    pub id: usize,
    pub members: usize,
}

/// A string literal type with a very long text
#[derive(Debug, Clone)]
pub struct HugeLiteral {
    pub id: usize,
    pub bytes: usize,
    /// `None` if it was made out of others
    pub place: Option<Place>,
}

#[derive(Debug, Clone)]
pub struct Comparison {
    pub source: usize,
    pub target: usize,
    pub ms: f64,
    pub count: usize,
}

#[derive(Debug, Clone)]
pub struct DepthLimit {
    pub kind: DepthLimitKind,
    pub count: usize,
    pub type_ids: Vec<usize>,
}

/// What the types without a name of their own are a part of, by where they're declared
#[derive(Debug, Clone, Default)]
pub struct Names(HashMap<(String, usize), String>);

impl Names {
    pub fn at(&self, path: &str, line: usize) -> Option<&str> {
        self.0.get(&(path.to_string(), line)).map(String::as_str)
    }
}

#[derive(Debug, Clone, Default)]
pub struct Insights {
    /// slowest first, and so is everything else
    pub files: Vec<FileCost>,
    pub code: Vec<HotCode>,
    pub comparisons: Vec<Comparison>,
    pub declarations: Vec<Declaration>,
    pub unions: Vec<LargeType>,
    pub intersections: Vec<LargeType>,
    pub huge_literals: Vec<HugeLiteral>,
    pub depth_limits: Vec<DepthLimit>,
    pub duplicate_packages: Vec<DuplicatedPackage>,
    pub type_count: usize,
    pub names: Names,
}

impl Insights {
    pub fn new(trace: &[TraceEvent], types: &TypesJsonSchema) -> Result<Self, String> {
        let files: Vec<FileCost> = build_treemap_from_trace(trace)?
            .into_iter()
            .map(|node| FileCost {
                path: node.path.unwrap_or(node.name),
                ms: node.value / 1000.0,
            })
            .collect();
        let duplicate_packages = get_duplicate_node_modules(&get_node_module_paths(trace))?;

        let (declarations, names) = find_declarations(types);

        let mut sources = SourceFiles::default();
        Ok(Self {
            huge_literals: find_huge_literals(types, &files, &mut sources),
            files,
            code: find_hot_code(trace, &mut sources),
            comparisons: find_comparisons(trace, types),
            declarations,
            names,
            unions: find_large(types, LARGE_UNION, |t| t.union_types.as_ref()),
            intersections: find_large(types, LARGE_INTERSECTION, |t| t.intersection_types.as_ref()),
            depth_limits: find_depth_limits(trace),
            duplicate_packages,
            // there's an empty one in front, because the ids start at 1
            type_count: types.len().saturating_sub(1),
        })
    }
}

struct SourceFile {
    text: String,
    /// where every line but the first one starts
    line_starts: Vec<usize>,
}

/// The text of source files, to go from the positions in a trace to lines
#[derive(Default)]
pub struct SourceFiles(HashMap<String, Option<SourceFile>>);

impl SourceFiles {
    fn file(&mut self, path: &str) -> Option<&SourceFile> {
        if !self.0.contains_key(path) {
            let file = std::fs::read(path).ok().map(|bytes| {
                let text = String::from_utf8_lossy(&bytes).into_owned();
                let line_starts = text.match_indices('\n').map(|(i, _)| i + 1).collect();
                SourceFile { text, line_starts }
            });
            self.0.insert(path.to_string(), file);
        }
        self.0.get(path)?.as_ref()
    }

    fn get(&mut self, path: &str) -> Option<&str> {
        self.file(path).map(|file| file.text.as_str())
    }

    /// `position` is a number of UTF-8 bytes. It's where the previous token ended, so there can be comments first.
    pub fn line_at(&mut self, path: &str, position: usize) -> Option<usize> {
        let text = self.get(path)?;
        let start = skip_trivia(text, position)?;
        self.line_of(path, start)
    }

    pub fn line_of(&mut self, path: &str, position: usize) -> Option<usize> {
        let file = self.file(path)?;
        if position > file.text.len() {
            return None;
        }
        Some(file.line_starts.partition_point(|start| *start <= position) + 1)
    }

    /// The code on a line, shortened to something that's nice to read
    pub fn line(&mut self, place: &Place) -> Option<String> {
        const MAX: usize = 140;
        let line = self
            .get(&place.path)?
            .lines()
            .nth(place.line.checked_sub(1)?)?;
        let line = line.trim();
        if line.is_empty() {
            return None;
        }
        Some(match line.char_indices().nth(MAX) {
            Some((end, _)) => format!("{}…", &line[..end]),
            None => line.to_string(),
        })
    }
}

fn skip_trivia(text: &str, position: usize) -> Option<usize> {
    let mut position = position;
    loop {
        let rest = text.get(position..)?;
        let trimmed = rest.trim_start();
        position += rest.len() - trimmed.len();
        let comment = if trimmed.starts_with("//") {
            trimmed.find('\n')
        } else if trimmed.starts_with("/*") {
            trimmed.find("*/").map(|end| end + 2)
        } else {
            None
        };
        match comment {
            Some(length) => position += length,
            None => return Some(position),
        }
    }
}

struct Span<'a> {
    event: &'a TraceEvent,
    thread: (u64, u64),
    start: f64,
    end: f64,
}

impl Span<'_> {
    fn ms(&self) -> f64 {
        (self.end - self.start) / 1000.0
    }

    fn contains(&self, other: &Span) -> bool {
        self.thread == other.thread && self.start <= other.start && self.end >= other.end
    }

    /// The file, and where it starts and ends in there
    fn code(&self) -> Option<(&str, usize, usize)> {
        match self.event {
            TraceEvent::CheckExpression { args, .. }
            | TraceEvent::CheckVariableDeclaration { args, .. }
            | TraceEvent::CheckDeferredNode { args, .. } => {
                Some((args.path.as_str(), args.pos as usize, args.end as usize))
            }
            _ => None,
        }
    }

    fn comparison(&self) -> Option<(usize, usize)> {
        match self.event {
            TraceEvent::StructuredTypeRelatedTo { args, .. } => {
                Some((args.source_id as usize, args.target_id as usize))
            }
            _ => None,
        }
    }
}

/// The spans that are recorded as a whole, with parents before their children
fn complete_spans(trace: &[TraceEvent]) -> Vec<Span<'_>> {
    let mut spans: Vec<Span> = trace
        .iter()
        .filter(|event| *event.ph() == EventPhase::Complete)
        .filter_map(|event| {
            let common = event.common();
            Some(Span {
                event,
                thread: (common.pid, common.tid),
                start: common.ts,
                end: common.ts + event.dur()?,
            })
        })
        .collect();
    // They're written when they end, so a parent comes after its children. That's what decides if the times are equal.
    spans.reverse();
    spans.sort_by(|a, b| {
        a.thread
            .cmp(&b.thread)
            .then(a.start.total_cmp(&b.start))
            .then(b.end.total_cmp(&a.end))
    });
    spans
}

fn find_hot_code(trace: &[TraceEvent], sources: &mut SourceFiles) -> Vec<HotCode> {
    let spans: Vec<Span> = complete_spans(trace)
        .into_iter()
        .filter(|span| span.code().is_some() || span.comparison().is_some())
        .collect();

    let mut by_place: BTreeMap<(String, usize), HotCode> = BTreeMap::new();
    let mut index = 0;
    while index < spans.len() {
        let outermost = &spans[index];
        let end = index
            + 1
            + spans[index + 1..]
                .iter()
                .take_while(|span| outermost.contains(span))
                .count();
        let descendants = &spans[index + 1..end];
        index = end;
        if outermost.code().is_none() {
            continue;
        }

        // go down to the smallest piece of code that still explains the time
        let mut hot = outermost;
        for span in descendants {
            if span.code().is_some() && hot.contains(span) && span.ms() >= hot.ms() * DOMINATES {
                hot = span;
            }
        }
        let comparison = descendants
            .iter()
            .filter(|span| hot.contains(span))
            .filter_map(|span| span.comparison().map(|(a, b)| (a, b, span.ms())))
            .max_by(|a, b| a.2.total_cmp(&b.2));

        let Some((path, position, end)) = hot.code() else {
            continue;
        };
        let line = sources.line_at(path, position).unwrap_or(0);
        let end_line = sources.line_of(path, end).unwrap_or(line).max(line);
        let entry = by_place
            .entry((path.to_string(), line))
            .or_insert_with(|| HotCode {
                place: Place {
                    path: path.to_string(),
                    line,
                },
                end_line,
                ms: 0.0,
                comparison: None,
            });
        entry.end_line = entry.end_line.max(end_line);
        entry.ms += outermost.ms();
        if comparison.map_or(0.0, |c| c.2) > entry.comparison.map_or(0.0, |c| c.2) {
            entry.comparison = comparison;
        }
    }

    let mut code: Vec<HotCode> = by_place.into_values().collect();
    code.sort_by(|a, b| b.ms.total_cmp(&a.ms));
    code
}

/// What to group a type by: the same declaration can have thousands of types
fn declaration_key(types: &TypesJsonSchema, id: usize) -> (String, usize) {
    match types.get(id) {
        Some(t) => match place_of(t) {
            Some(place) => (place.path, place.line),
            None => (describe(types, &Names::default(), id), 0),
        },
        None => (String::new(), id),
    }
}

fn find_comparisons(trace: &[TraceEvent], types: &TypesJsonSchema) -> Vec<Comparison> {
    let spans = complete_spans(trace);
    let mut groups: HashMap<_, Comparison> = HashMap::new();
    let mut outer: Option<&Span> = None;
    for span in &spans {
        let Some((source, target)) = span.comparison() else {
            continue;
        };
        // comparisons are nested in each other, and the outermost one has the time of all of them
        if outer.is_some_and(|outer| outer.contains(span)) {
            continue;
        }
        outer = Some(span);
        let key = (
            declaration_key(types, source),
            declaration_key(types, target),
        );
        let group = groups.entry(key).or_insert(Comparison {
            source,
            target,
            ms: 0.0,
            count: 0,
        });
        group.ms += span.ms();
        group.count += 1;
    }
    let mut comparisons: Vec<Comparison> = groups.into_values().collect();
    comparisons.sort_by(|a, b| b.ms.total_cmp(&a.ms));
    comparisons
}

fn is_type_parameter(t: &ResolvedType) -> bool {
    t.flags.contains(&Flag::TypeParameter)
}

/// Names that the compiler makes up itself, like `__type` for an object type without a name
fn has_own_name(t: &ResolvedType) -> bool {
    !is_type_parameter(t)
        && t.symbol_name
            .as_ref()
            .is_some_and(|name| !name.starts_with("__"))
}

/// The first and last line of a declaration, and its name
type Owner<'a> = ((usize, usize), &'a str);

fn find_declarations(types: &TypesJsonSchema) -> (Vec<Declaration>, Names) {
    // The parts of a type don't have a name, but they're in between the first and last line of something that does
    let mut named: HashMap<&str, Vec<Owner>> = HashMap::new();
    for t in types.iter().filter(|t| has_own_name(t)) {
        if let (Some(location), Some(name)) = (&t.first_declaration, &t.symbol_name) {
            named
                .entry(&location.path)
                .or_default()
                .push((lines_of(location), name));
        }
    }
    for names in named.values_mut() {
        names.sort_by_key(|((from, to), name)| (*from, std::cmp::Reverse(*to), *name));
        names.dedup();
    }

    let mut owners: HashMap<(&str, usize, usize), Option<Owner>> = HashMap::new();
    let mut names = Names::default();
    let mut groups: HashMap<(&str, usize, usize), Declaration> = HashMap::new();
    for t in types {
        let Some(location) = &t.first_declaration else {
            continue;
        };
        let (start, end) = lines_of(location);
        // the closest one around it
        let owner = *owners
            .entry((&location.path, start, end))
            .or_insert_with(|| {
                let names = named.get(location.path.as_str())?;
                let starts_before = names.partition_point(|((from, _), _)| *from <= start);
                names[..starts_before]
                    .iter()
                    .rev()
                    .find(|((_, to), _)| *to >= end)
                    .copied()
            });
        if let Some((_, owner)) = owner
            && !has_own_name(t)
        {
            names
                .0
                .entry((location.path.clone(), start))
                .or_insert_with(|| owner.to_string());
        }
        let ((start, end), name) = owner.unwrap_or(((start, end), "<anonymous>"));
        groups
            .entry((&location.path, start, end))
            .or_insert_with(|| Declaration {
                name: name.to_string(),
                place: Place {
                    path: location.path.clone(),
                    line: start,
                },
                types: 0,
            })
            .types += 1;
    }
    let mut declarations: Vec<Declaration> = groups.into_values().collect();
    declarations.sort_by(|a, b| {
        b.types
            .cmp(&a.types)
            .then_with(|| a.place.path.cmp(&b.place.path))
            .then(a.place.line.cmp(&b.place.line))
    });
    (declarations, names)
}

fn lines_of(location: &Location) -> (usize, usize) {
    (location.start.line, location.end.line)
}

fn find_large(
    types: &TypesJsonSchema,
    minimum: usize,
    members: impl Fn(&ResolvedType) -> Option<&Vec<usize>>,
) -> Vec<LargeType> {
    let mut large: Vec<&ResolvedType> = types
        .iter()
        .filter(|t| members(t).is_some_and(|m| m.len() >= minimum))
        .collect();
    // the ones with a name go first, those say the most
    let size = |t: &ResolvedType| members(t).map_or(0, Vec::len);
    large.sort_by_key(|t| (place_of(t).is_none(), std::cmp::Reverse(size(t)), t.id));

    // Every place that uses one can have a version of its own, with `undefined` added for example.
    let mut places: HashSet<(String, usize)> = HashSet::new();
    let mut sizes: Vec<usize> = Vec::new();
    large.retain(|t| match place_of(t) {
        Some(place) => {
            sizes.push(size(t));
            places.insert((place.path, place.line))
        }
        None => {
            let is_new = !sizes.iter().any(|known| known.abs_diff(size(t)) <= 2);
            sizes.push(size(t));
            is_new
        }
    });
    large
        .into_iter()
        .map(|t| LargeType {
            id: t.id,
            members: size(t),
        })
        .collect()
}

fn find_huge_literals(
    types: &TypesJsonSchema,
    files: &[FileCost],
    sources: &mut SourceFiles,
) -> Vec<HugeLiteral> {
    let mut literals: Vec<(usize, &str)> = types
        .iter()
        .filter(|t| t.flags.contains(&Flag::StringLiteral))
        .filter_map(|t| Some((t.id, t.display.as_deref()?)))
        .filter(|(_, text)| text.len() >= HUGE_LITERAL)
        .collect();
    // the same text can have two types: one that widens to `string`, and one that doesn't
    literals.sort_by_key(|(id, text)| (std::cmp::Reverse(text.len()), *text, *id));
    literals.dedup_by_key(|(_, text)| *text);

    literals
        .into_iter()
        .map(|(id, text)| HugeLiteral {
            id,
            bytes: text.len(),
            // The compiler doesn't say where a literal is. This part of it looks the same in the code.
            place: text
                .get(1..)
                .unwrap_or_default()
                .split(['\\', '"', '\'', '`'])
                .find(|part| part.len() >= 40)
                .map(|part| {
                    part.char_indices()
                        .nth(200)
                        .map_or(part, |(i, _)| &part[..i])
                })
                .and_then(|part| {
                    files.iter().find_map(|file| {
                        let position = sources.get(&file.path)?.find(part)?;
                        let line = sources.line_of(&file.path, position)?;
                        let path = file.path.clone();
                        Some(Place { path, line })
                    })
                }),
        })
        .collect()
}

fn find_depth_limits(trace: &[TraceEvent]) -> Vec<DepthLimit> {
    let mut limits: Vec<DepthLimit> = Vec::new();
    for event in trace {
        let (kind, ids) = match event {
            TraceEvent::CheckCrossProductUnionDepthLimit { .. } => {
                (DepthLimitKind::CheckCrossProductUnion, vec![])
            }
            TraceEvent::CheckTypeRelatedToDepthLimit { args, .. } => (
                DepthLimitKind::CheckTypeRelatedTo,
                vec![args.source_id, args.target_id],
            ),
            TraceEvent::GetTypeAtFlowNodeDepthLimit { .. } => {
                (DepthLimitKind::GetTypeAtFlowNode, vec![])
            }
            TraceEvent::InstantiateTypeDepthLimit { args, .. } => {
                (DepthLimitKind::InstantiateType, vec![args.type_id])
            }
            TraceEvent::RecursiveTypeRelatedToDepthLimit { args, .. } => (
                DepthLimitKind::RecursiveTypeRelatedTo,
                vec![args.source_id, args.target_id],
            ),
            TraceEvent::RemoveSubtypesDepthLimit { .. } => (DepthLimitKind::RemoveSubtypes, vec![]),
            TraceEvent::TraceUnionsOrIntersectionsTooLargeDepthLimit { args, .. } => (
                DepthLimitKind::TraceUnionsOrIntersectionsTooLarge,
                vec![args.source_id, args.target_id],
            ),
            TraceEvent::TypeRelatedToDiscriminatedTypeDepthLimit { args, .. } => (
                DepthLimitKind::TypeRelatedToDiscriminatedType,
                vec![args.source_id, args.target_id],
            ),
            _ => continue,
        };
        let limit = match limits.iter_mut().find(|limit| limit.kind == kind) {
            Some(limit) => limit,
            None => {
                limits.push(DepthLimit {
                    kind,
                    count: 0,
                    type_ids: vec![],
                });
                limits.last_mut().expect("one to have just been added")
            }
        };
        limit.count += 1;
        for id in ids {
            let id = id as usize;
            if !limit.type_ids.contains(&id) && limit.type_ids.len() < 6 {
                limit.type_ids.push(id);
            }
        }
    }
    limits.sort_by_key(|limit| std::cmp::Reverse(limit.count));
    limits
}

pub fn place_of(t: &ResolvedType) -> Option<Place> {
    let location = t
        .first_declaration
        .as_ref()
        .or(t.reference_location.as_ref())
        .or(t.destructuring_pattern.as_ref())?;
    Some(Place {
        path: location.path.clone(),
        line: location.start.line,
    })
}

/// Something that looks like the type did in the code, as far as that's still known
pub fn describe(types: &TypesJsonSchema, names: &Names, id: usize) -> String {
    const MAX: usize = 160;
    let text = describe_nested(types, names, id, 3);
    match text.char_indices().nth(MAX) {
        Some((end, _)) => format!("{}…", &text[..end]),
        None => text,
    }
}

fn describe_nested(types: &TypesJsonSchema, names: &Names, id: usize, depth: usize) -> String {
    const MAX_MEMBERS: usize = 3;
    let Some(t) = types.get(id) else {
        return "?".to_string();
    };
    if depth == 0 {
        return "…".to_string();
    }
    let list = |ids: &[usize], separator: &str| {
        let mut parts: Vec<String> = ids
            .iter()
            .take(MAX_MEMBERS)
            .map(|id| describe_nested(types, names, *id, depth - 1))
            .collect();
        if ids.len() > MAX_MEMBERS {
            parts.push(format!("… {} more", ids.len() - MAX_MEMBERS));
        }
        parts.join(separator)
    };

    if t.is_tuple == Some(true)
        && let Some(elements) = &t.type_arguments
    {
        return format!("[{}]", list(elements, ", "));
    }
    if has_own_name(t) {
        let name = t.symbol_name.clone().unwrap_or_default();
        let arguments = t
            .alias_type_arguments
            .as_ref()
            .or(t.type_arguments.as_ref());
        return match arguments {
            Some(arguments) if !arguments.is_empty() => {
                format!("{name}<{}>", list(arguments, ", "))
            }
            _ => name,
        };
    }
    if let Some(members) = &t.union_types {
        return list(members, " | ");
    }
    if let Some(members) = &t.intersection_types {
        return list(members, " & ");
    }
    if let Some(of) = t.keyof_type {
        return format!("keyof {}", describe_nested(types, names, of, depth - 1));
    }
    if let (Some(object), Some(index)) = (t.indexed_access_object_type, t.indexed_access_index_type)
    {
        return format!(
            "{}[{}]",
            describe_nested(types, names, object, depth - 1),
            describe_nested(types, names, index, depth - 1)
        );
    }
    if let (Some(check), Some(extends)) = (t.conditional_check_type, t.conditional_extends_type) {
        return format!(
            "{} extends {} ? …",
            describe_nested(types, names, check, depth - 1),
            describe_nested(types, names, extends, depth - 1)
        );
    }
    match (&t.symbol_name, &t.display) {
        (_, Some(display)) if !display.is_empty() => display.clone(),
        (Some(name), _) if is_type_parameter(t) => name.clone(),
        _ => match (t.intrinsic_name, place_of(t)) {
            (Some(name), _) => name.to_string(),
            (None, Some(place)) => {
                if let Some(owner) = names.0.get(&(place.path.clone(), place.line)) {
                    return format!("{{…}} in {owner}");
                }
                let file = Path::new(&place.path)
                    .file_name()
                    .map(|name| name.to_string_lossy().into_owned())
                    .unwrap_or_default();
                format!("{{…}} ({file}:{})", place.line)
            }
            (None, None) => "{…}".to_string(),
        },
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{
        utils::tests::TempDir,
        validate::{trace_json::parse_trace_json, types_json::parse_types_json},
    };
    use serde_json::{Value, json};

    fn trace(events: Value) -> Vec<TraceEvent> {
        parse_trace_json("trace.json".into(), events.to_string().as_bytes()).unwrap()
    }

    fn types(types: Value) -> TypesJsonSchema {
        parse_types_json("types.json".into(), types.to_string().as_bytes()).unwrap()
    }

    fn check(name: &str, ts: f64, dur: f64, path: &str, pos: usize) -> Value {
        json!({ "name": name, "cat": "check", "ph": "X", "pid": 1, "tid": 2, "ts": ts, "dur": dur, "args": { "checkerId": 0, "kind": 1, "pos": pos, "end": pos + 1, "path": path } })
    }

    fn compare(ts: f64, dur: f64, source: usize, target: usize) -> Value {
        json!({ "name": "structuredTypeRelatedTo", "cat": "checkTypes", "ph": "X", "pid": 1, "tid": 2, "ts": ts, "dur": dur, "args": { "checkerId": 0, "sourceId": source, "targetId": target } })
    }

    fn at(path: &str, start: usize, end: usize) -> Value {
        json!({ "path": path, "start": { "line": start, "character": 1 }, "end": { "line": end, "character": 9 } })
    }

    #[test]
    fn finds_the_smallest_code_that_explains_the_time() {
        let dir = TempDir::new();
        let path = dir.path().join("a.ts");
        // not everything is one byte
        let source = "// ünïcode 😀\nexport const a = {\n  // the slow part\n  b: slow(),\n  c: 1,\n};\nexport const d = 1;\n";
        std::fs::write(&path, source).unwrap();
        let path = path.to_string_lossy();
        let position = |text: &str| source.find(text).unwrap();

        // the children are written first
        let insights = Insights::new(
            &trace(json!([
                compare(20_000.0, 70_000.0, 1, 2),
                check(
                    "checkExpression",
                    10_000.0,
                    90_000.0,
                    &path,
                    position("  // the slow")
                ),
                check(
                    "checkVariableDeclaration",
                    0.0,
                    100_000.0,
                    &path,
                    position(" a = {")
                ),
                check(
                    "checkVariableDeclaration",
                    200_000.0,
                    20_000.0,
                    &path,
                    position(" d = 1")
                ),
            ])),
            &types(json!([])),
        )
        .unwrap();

        let code: Vec<_> = insights.code.iter().map(|c| (c.place.line, c.ms)).collect();
        assert_eq!(code, [(4, 100.0), (7, 20.0)]);
        assert_eq!(insights.code[0].comparison, Some((1, 2, 70.0)));
        assert_eq!(
            SourceFiles::default()
                .line(&insights.code[0].place)
                .as_deref(),
            Some("b: slow(),")
        );
    }

    #[test]
    fn counts_the_parts_of_a_type_as_the_type_that_they_are_in() {
        let types = types(json!([
            { "id": 1, "symbolName": "Deep", "firstDeclaration": at("/a.ts", 1, 4), "flags": ["Conditional"] },
            { "id": 2, "symbolName": "__type", "firstDeclaration": at("/a.ts", 2, 3), "flags": ["Object"] },
            { "id": 3, "symbolName": "K", "firstDeclaration": at("/a.ts", 2, 2), "flags": ["TypeParameter"] },
            { "id": 4, "symbolName": "Other", "firstDeclaration": at("/a.ts", 6, 6), "flags": ["Object"] },
            { "id": 5, "symbolName": "__type", "firstDeclaration": at("/b.ts", 2, 3), "flags": ["Object"] },
        ]));
        let (declarations, names) = find_declarations(&types);
        assert_eq!(describe(&types, &names, 2), "{…} in Deep");
        assert_eq!(describe(&types, &names, 5), "{…} (b.ts:2)");
        let declarations: Vec<_> = declarations
            .into_iter()
            .map(|d| (d.name, d.place.line, d.types))
            .collect();
        assert_eq!(
            declarations,
            [
                ("Deep".to_string(), 1, 3),
                ("Other".to_string(), 6, 1),
                ("<anonymous>".to_string(), 2, 1)
            ]
        );
    }

    #[test]
    fn groups_comparisons_by_declaration() {
        let types = types(json!([
            { "id": 1, "symbolName": "A", "firstDeclaration": at("/a.ts", 1, 1), "flags": ["Object"] },
            { "id": 2, "symbolName": "A", "firstDeclaration": at("/a.ts", 1, 1), "flags": ["Object"] },
            { "id": 3, "symbolName": "B", "firstDeclaration": at("/a.ts", 2, 2), "flags": ["Object"] },
        ]));
        let comparisons = find_comparisons(
            &trace(json!([
                compare(5.0, 1_000.0, 2, 3),
                compare(0.0, 10_000.0, 1, 3),
                compare(20_000.0, 30_000.0, 2, 3),
            ])),
            &types,
        );
        assert_eq!(comparisons.len(), 1);
        assert_eq!((comparisons[0].ms, comparisons[0].count), (40.0, 2));
    }

    #[test]
    fn describes_types_like_they_are_written() {
        let types = types(json!([
            { "id": 1, "flags": ["StringLiteral"], "display": "\"a\"" },
            { "id": 2, "flags": ["Union"], "unionTypes": [1, 1, 1, 1, 1] },
            { "id": 3, "symbolName": "Box", "flags": ["Object"], "typeArguments": [2] },
            { "id": 4, "symbolName": "__type", "firstDeclaration": at("/src/a.ts", 7, 9), "flags": ["Object"] },
            { "id": 5, "flags": ["Index"], "keyofType": 4 },
            { "id": 6, "flags": ["Object"], "isTuple": true, "typeArguments": [1, 5] },
            // refers to itself
            { "id": 7, "symbolName": "Loop", "flags": ["Object"], "typeArguments": [7] },
        ]));
        for (id, expected) in [
            (2, "\"a\" | \"a\" | \"a\" | … 2 more"),
            (3, "Box<\"a\" | \"a\" | \"a\" | … 2 more>"),
            (4, "{…} (a.ts:7)"),
            (5, "keyof {…} (a.ts:7)"),
            (6, "[\"a\", keyof {…} (a.ts:7)]"),
            (7, "Loop<Loop<Loop<…>>>"),
            (99, "?"),
        ] {
            assert_eq!(describe(&types, &Names::default(), id), expected);
        }
    }
}
