//! Turns the outputs of the compiler into what someone needs to know to fix a problem: which code is slow, and which
//! declarations are the reason for it.
//!
//! Those are often not the same. A trace shows where the compiler was when it spent the time, which is where a type is
//! used. What makes it slow is how the type is written, and that shows in the number of types that a declaration made.

use super::{
    made::TypesMade,
    mapped::{MappedType, find_mapped_types},
    patterns::{
        Data, Program, RemadeUnions, SAMPLED_EVERY_MS, SlowCalls, find_data, find_remade_unions,
        find_slow_calls,
    },
    report::{is_standard_library, package_of},
    twice::{Twice, find_twice},
};
use crate::{
    analyze_trace::{
        DepthLimitKind, DuplicatedPackage, duplicate_node_modules::get_duplicate_node_modules,
        node_module_paths::get_node_module_paths,
    },
    source_files::{Place, SourceFiles},
    treemap::build_treemap_from_trace,
    validate::{
        trace_json::{EventPhase, TraceEvent},
        types_json::{Flag, ResolvedType, TypesJsonSchema},
        utils::Location,
    },
};
use regex::Regex;
use std::{
    cmp::Reverse,
    collections::{BTreeMap, HashMap, HashSet, hash_map::Entry},
    path::Path,
};

/// How much of the time of a node has to be spent in one of its children, to say that it's really about that child
const DOMINATES: f64 = 0.75;
const LARGE_UNION: usize = 500;
const LARGE_INTERSECTION: usize = 10;
/// Nobody writes a type of this many bytes by hand
const HUGE_LITERAL: usize = 10_000;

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
    /// how many types were made in there, at least
    pub types: usize,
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
    /// what comparing it with others took
    pub ms: f64,
    /// Where it's written. `None` if that's not known.
    pub place: Option<Place>,
}

/// Where types come from
#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord)]
pub enum Origin {
    Package(String),
    /// the files that aren't from a package
    Project,
    /// the `lib.*.d.ts` files
    TypeScript,
    /// Nothing declares these. Most are unions, and parts of other types with something filled in.
    Nowhere,
}

/// A type that a lot of different types are compared with. All of its members are worked out again for each of those.
#[derive(Debug, Clone)]
pub struct Magnet {
    pub id: usize,
    pub name: String,
    pub place: Place,
    /// how many different types were compared with it, as far as it took long enough to be in the trace
    pub sources: usize,
    /// An estimate. The short ones are only in the trace now and then, and each of those stands for the others.
    pub ms: f64,
    /// the lines of the project that ask for it
    pub mentions: Vec<Place>,
    /// The same type with `any` for (almost) everything, but not for the same type parameters. If there's more than one,
    /// then a type that's compared with all of them is compared that many times.
    pub versions: Vec<String>,
    /// Each of many is compared with each of many others, so twice as many take four times as long
    pub is_each_with_each: bool,
    /// Each of them is compared with another version of it. Then it can be only the first place that needs its properties.
    pub has_own_target: bool,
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
    /// What was checked when it happened, and how often. It can't have cost more than these files. Most hits first
    pub files: Vec<(String, usize)>,
}

/// What the types without a name of their own are a part of, by where they're declared
#[derive(Debug, Clone, Default)]
pub struct Names(HashMap<(String, usize), String>);

impl Names {
    pub fn new(types: &TypesJsonSchema) -> Self {
        find_declarations(types).1
    }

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
    /// how many types are from there
    pub origins: Vec<(Origin, usize)>,
    pub magnets: Vec<Magnet>,
    pub remade: Vec<RemadeUnions>,
    pub slow_calls: Vec<SlowCalls>,
    pub data: Vec<Data>,
    pub twice: Vec<Twice>,
    pub mapped: Vec<MappedType>,
    /// how many types were made while a file was checked, at least
    pub made: Vec<(String, usize)>,
    pub names: Names,
}

impl Insights {
    pub fn new(trace: &[TraceEvent], types: &TypesJsonSchema) -> Result<Self, String> {
        let files = file_costs(trace)?;
        let duplicate_packages = get_duplicate_node_modules(&get_node_module_paths(trace));

        let (declarations, names) = find_declarations(types);

        let mut sources = SourceFiles::default();
        let spans = find_slow_comparisons(trace);
        let (mut unions, mut intersections) = find_large_types(types);
        find_costs(&mut unions, &spans);
        find_places(&mut unions, types, &files, &mut sources);
        find_costs(&mut intersections, &spans);
        let code = find_hot_code(trace, &mut sources);
        let all_files: Vec<&str> = trace
            .iter()
            .filter_map(|event| match event {
                TraceEvent::CreateSourceFile { args, .. } => Some(args.path.as_str()),
                _ => None,
            })
            .collect();
        let program = Program::new(all_files.iter().copied());
        Ok(Self {
            remade: find_remade_unions(types, &files, &mut sources),
            slow_calls: find_slow_calls(&find_code(trace), &files, &program, &mut sources),
            data: find_data(&code, &files, &mut sources),
            twice: find_twice(&all_files, &files, types, &mut sources),
            mapped: find_mapped_types(types, &mut sources),
            made: TypesMade::new(trace).by_file(trace),
            huge_literals: find_huge_literals(types, &files, &mut sources),
            magnets: find_magnets(&spans, types, &declarations, &files, &mut sources),
            origins: find_origins(types),
            files,
            code,
            comparisons: find_comparisons(trace, types),
            declarations,
            names,
            unions,
            intersections,
            depth_limits: find_depth_limits(trace),
            duplicate_packages,
            // there's an empty one in front, because the ids start at 1
            type_count: types.len().saturating_sub(1),
        })
    }
}

pub fn file_costs(trace: &[TraceEvent]) -> Result<Vec<FileCost>, String> {
    Ok(build_treemap_from_trace(trace)?
        .into_iter()
        .map(|node| FileCost {
            path: node.path.unwrap_or(node.name),
            ms: node.value / 1000.0,
        })
        .collect())
}

/// The large unions, and the large intersections
pub fn find_large_types(types: &TypesJsonSchema) -> (Vec<LargeType>, Vec<LargeType>) {
    (
        find_large(types, LARGE_UNION, |t| t.union_types.as_ref()),
        find_large(types, LARGE_INTERSECTION, |t| t.intersection_types.as_ref()),
    )
}

/// The ones that took long enough to be in the trace
pub fn find_slow_comparisons(trace: &[TraceEvent]) -> Vec<Span<'_>> {
    let mut spans = complete_spans(trace);
    spans.retain(|span| span.comparison().is_some());
    spans
}

/// The code that took long enough to be in the trace
pub fn find_code(trace: &[TraceEvent]) -> Vec<Span<'_>> {
    let mut spans = complete_spans(trace);
    spans.retain(|span| span.code().is_some());
    spans
}

pub struct Span<'a> {
    event: &'a TraceEvent,
    thread: (u64, u64),
    start: f64,
    end: f64,
}

impl Span<'_> {
    pub fn ms(&self) -> f64 {
        (self.end - self.start) / 1000.0
    }

    pub fn contains(&self, other: &Span) -> bool {
        self.thread == other.thread && self.start <= other.start && self.end >= other.end
    }

    /// The file, and where it starts and ends in there
    pub fn code(&self) -> Option<(&str, usize, usize)> {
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

pub fn find_hot_code(trace: &[TraceEvent], sources: &mut SourceFiles) -> Vec<HotCode> {
    let spans: Vec<Span> = complete_spans(trace)
        .into_iter()
        .filter(|span| span.code().is_some() || span.comparison().is_some())
        .collect();

    let made = TypesMade::new(trace);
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
                types: 0,
                comparison: None,
            });
        entry.end_line = entry.end_line.max(end_line);
        entry.ms += outermost.ms();
        entry.types += made.between(hot.thread, hot.start, hot.end);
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

/// A whole file is a type too, for `import * as`, and its name is the path in quotes. That's the same as the place.
fn without_path(name: &str) -> String {
    let file = name.trim_matches('"').rsplit('/').next();
    match file {
        Some(file) if name.starts_with('"') => format!("everything in {file}"),
        _ => name.to_string(),
    }
}

/// The first and last line of a declaration, and its name
type Owner<'a> = ((usize, usize), &'a str);

/// Which declaration every type came from
pub struct Declared {
    /// in the order of their first type
    pub declarations: Vec<Declaration>,
    /// by the id of a type. `None` if it isn't declared anywhere, like most unions.
    pub by_type: Vec<Option<u32>>,
    pub names: Names,
}

pub fn group_by_declaration(types: &TypesJsonSchema) -> Declared {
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
        names.sort_by_key(|((from, to), name)| (*from, Reverse(*to), *name));
        names.dedup();
    }

    let mut owners: HashMap<(&str, usize, usize), Option<Owner>> = HashMap::new();
    let mut names = Names::default();
    let mut groups: HashMap<(&str, usize, usize), u32> = HashMap::new();
    let mut declarations: Vec<Declaration> = Vec::new();
    let mut by_type = Vec::with_capacity(types.len());
    for t in types {
        let Some(location) = &t.first_declaration else {
            by_type.push(None);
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
            // a whole file, and then this is its path
            && !owner.starts_with('"')
        {
            names
                .0
                .entry((location.path.clone(), start))
                .or_insert_with(|| owner.to_string());
        }
        let ((start, end), name) = owner.unwrap_or(((start, end), "<anonymous>"));
        let index = *groups
            .entry((&location.path, start, end))
            .or_insert_with(|| {
                declarations.push(Declaration {
                    name: without_path(name),
                    place: Place {
                        path: location.path.clone(),
                        line: start,
                    },
                    types: 0,
                });
                declarations.len() as u32 - 1
            });
        declarations[index as usize].types += 1;
        by_type.push(Some(index));
    }
    Declared {
        declarations,
        by_type,
        names,
    }
}

/// The ones with the most types first
pub fn find_declarations(types: &TypesJsonSchema) -> (Vec<Declaration>, Names) {
    let Declared {
        mut declarations,
        names,
        ..
    } = group_by_declaration(types);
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
    large.sort_by_key(|t| (place_of(t).is_none(), Reverse(size(t)), t.id));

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
            ms: 0.0,
            place: place_of(t),
        })
        .collect()
}

/// The time of everything that compares one of these
pub fn find_costs(large: &mut [LargeType], spans: &[Span]) {
    for one in large {
        let mut outer: Option<&Span> = None;
        for span in spans {
            let is_about_it = span
                .comparison()
                .is_some_and(|(source, target)| source == one.id || target == one.id);
            if is_about_it && !outer.is_some_and(|outer| outer.contains(span)) {
                one.ms += span.ms();
                outer = Some(span);
            }
        }
    }
}

/// The compiler doesn't say where a union of strings is from, but those strings are in the code somewhere.
fn find_places(
    unions: &mut Vec<LargeType>,
    types: &TypesJsonSchema,
    files: &[FileCost],
    sources: &mut SourceFiles,
) {
    let members = |union: &LargeType| {
        types
            .get(union.id)
            .and_then(|t| t.union_types.as_deref())
            .unwrap_or_default()
    };
    // The type parameters that the compiler makes up for a tuple. The union of its elements says the same, and can be read.
    unions.retain(|union| {
        !members(union).iter().take(3).all(|id| {
            types
                .get(*id)
                .is_some_and(|t| is_type_parameter(t) && t.first_declaration.is_none())
        })
    });
    for union in unions.iter_mut().filter(|union| union.place.is_none()) {
        let texts: Vec<&str> = members(union)
            .iter()
            .filter_map(|id| types.get(*id)?.display.as_deref())
            .filter(|text| text.starts_with('"') && (6..200).contains(&text.len()))
            .take(2)
            .map(|text| &text[1..text.len() - 1])
            .collect();
        let [first, second] = texts[..] else { continue };
        union.place = files.iter().find_map(|file| {
            sources.line_with(&file.path, second)?;
            let line = sources.line_with(&file.path, first)?;
            let path = file.path.clone();
            Some(Place { path, line })
        });
    }
}

pub fn find_origins(types: &TypesJsonSchema) -> Vec<(Origin, usize)> {
    let mut by_path: HashMap<Option<&str>, usize> = HashMap::new();
    // there's an empty one in front
    for t in types.iter().skip(1) {
        let location = t.first_declaration.as_ref();
        let location = location
            .or(t.reference_location.as_ref())
            .or(t.destructuring_pattern.as_ref());
        *by_path
            .entry(location.map(|l| l.path.as_str()))
            .or_default() += 1;
    }
    let mut origins: BTreeMap<Origin, usize> = BTreeMap::new();
    for (path, count) in by_path {
        let origin = match path {
            None => Origin::Nowhere,
            Some(path) if is_standard_library(path) => Origin::TypeScript,
            Some(path) => package_of(path).map_or(Origin::Project, |package| {
                Origin::Package(package.to_string())
            }),
        };
        *origins.entry(origin).or_default() += count;
    }
    let mut origins: Vec<_> = origins.into_iter().collect();
    origins.sort_by_key(|(_, count)| Reverse(*count));
    origins
}

/// A few of them is nothing special
const MANY_SOURCES: usize = 15;
const MAX_MENTIONS: usize = 12;

pub fn find_magnets(
    spans: &[Span],
    types: &TypesJsonSchema,
    declarations: &[Declaration],
    files: &[FileCost],
    sources: &mut SourceFiles,
) -> Vec<Magnet> {
    let made_by: HashMap<(&str, usize), usize> = declarations
        .iter()
        .map(|d| ((d.place.path.as_str(), d.place.line), d.types))
        .collect();
    let is_large = |t: &ResolvedType| {
        let place = t.first_declaration.as_ref();
        place.is_some_and(|location| {
            !is_standard_library(&location.path)
                && has_own_name(t)
                && made_by
                    .get(&(location.path.as_str(), location.start.line))
                    .is_some_and(|types| *types >= MANY_SOURCES)
        })
    };
    // with what each of them was compared
    let mut magnets: HashMap<(&str, usize), (Magnet, HashMap<usize, Vec<usize>>)> = HashMap::new();
    // the types of the project that it's a part of, like `type Input = Schema | string`
    let mut asking: HashMap<(&str, usize), HashMap<(&str, usize), usize>> = HashMap::new();
    let mut outer: Option<&Span> = None;
    for span in spans {
        let Some((source, target)) = span.comparison() else {
            continue;
        };
        if outer.is_some_and(|outer| outer.contains(span)) {
            continue;
        }
        outer = Some(span);
        let Some(target) = types.get(target) else {
            continue;
        };
        // for `undefined | Schema` it's about `Schema`
        let candidates: Vec<&ResolvedType> = match &target.union_types {
            Some(members) => members.iter().filter_map(|id| types.get(*id)).collect(),
            None => vec![target],
        };
        let largest_member = candidates
            .into_iter()
            .filter(|t| is_large(t))
            .max_by_key(|t| {
                let location = t.first_declaration.as_ref();
                location.and_then(|l| made_by.get(&(l.path.as_str(), l.start.line)))
            });
        // or the members are only parts of it, like in `type Query = (Base & A) | (Base & B)`
        let largest = largest_member.or_else(|| Some(target).filter(|t| is_large(t)));
        let Some((t, location)) = largest.and_then(|t| Some((t, t.first_declaration.as_ref()?)))
        else {
            continue;
        };
        let key = (location.path.as_str(), location.start.line);
        let (magnet, compared) = magnets.entry(key).or_insert_with(|| {
            let magnet = Magnet {
                id: t.id,
                name: t.symbol_name.clone().unwrap_or_default(),
                place: Place {
                    path: location.path.clone(),
                    line: location.start.line,
                },
                sources: 0,
                ms: 0.0,
                mentions: Vec::new(),
                versions: Vec::new(),
                is_each_with_each: false,
                has_own_target: false,
            };
            (magnet, HashMap::new())
        });
        magnet.ms += span.ms().max(SAMPLED_EVERY_MS);
        compared.entry(source).or_default().push(target.id);
        if let Some(alias) = target.first_declaration.as_ref()
            && target.union_types.is_some()
            && target.id != t.id
            && package_of(&alias.path).is_none()
        {
            let alias = (alias.path.as_str(), alias.start.line);
            *asking.entry(key).or_default().entry(alias).or_default() += 1;
        }
    }
    let mut magnets: Vec<Magnet> = magnets
        .into_values()
        .map(|(magnet, compared)| Magnet {
            sources: compared.len(),
            is_each_with_each: is_each_with_each(&compared),
            has_own_target: has_own_target(&compared),
            ..magnet
        })
        .filter(|magnet| magnet.sources >= MANY_SOURCES)
        .collect();
    magnets.sort_by(|a, b| b.ms.total_cmp(&a.ms).then(a.name.cmp(&b.name)));
    magnets.truncate(5);
    for magnet in &mut magnets {
        let key = (magnet.place.path.as_str(), magnet.place.line);
        let asking = asking.remove(&key).unwrap_or_default();
        magnet.mentions = find_mentions(&magnet.name, &asking, files, sources);
        magnet.mentions.retain(|place| *place != magnet.place);
        magnet.versions = find_versions(magnet, types);
    }
    magnets
}

fn has_own_target(compared: &HashMap<usize, Vec<usize>>) -> bool {
    let targets: HashSet<usize> = compared.values().flatten().copied().collect();
    targets.len() * 10 >= compared.len() * 9 && !is_each_with_each(compared)
}

/// The trace has only a few of the comparisons. If each type has its own partner, then one that's in there again is there
/// with the same one. If everything is compared with everything, then it's almost always another one.
fn is_each_with_each(compared: &HashMap<usize, Vec<usize>>) -> bool {
    /// less can be a coincidence
    const SEEN_AGAIN: usize = 4;

    let targets: HashSet<usize> = compared.values().flatten().copied().collect();
    let again = compared.values().filter(|targets| targets.len() > 1);
    let (mut seen_again, mut with_others) = (0, 0);
    for targets in again {
        seen_again += 1;
        with_others += usize::from(targets.iter().any(|target| *target != targets[0]));
    }
    targets.len() >= MANY_SOURCES && seen_again >= SEEN_AGAIN && with_others * 5 >= seen_again * 4
}

/// More than this, and it's not about `any`
const MAX_VERSIONS: usize = 6;

/// All of the types that are meant as "any `Name`", like `Name<any, any>` and `Name<any>` with a default for the second one.
/// To the compiler those aren't the same.
fn find_versions(magnet: &Magnet, types: &TypesJsonSchema) -> Vec<String> {
    let simple_name = |id: &usize| {
        let t = types.get(*id)?;
        t.intrinsic_name.as_ref().map(ToString::to_string)
    };
    let mut versions: Vec<String> = types
        .iter()
        .filter(|t| t.symbol_name.as_ref() == Some(&magnet.name))
        .filter(|t| {
            place_of(t).is_some_and(|place| {
                place.line == magnet.place.line && place.path == magnet.place.path
            })
        })
        .filter_map(|t| {
            let arguments = t.alias_type_arguments.as_ref()?;
            let names: Vec<String> = arguments.iter().filter_map(simple_name).collect();
            // what has a default is always at the end
            let any = names.iter().take_while(|name| *name == "any").count();
            (names.len() == arguments.len() && any >= 2 && any * 3 >= names.len() * 2)
                .then(|| format!("{}<{}>", magnet.name, names.join(", ")))
        })
        .collect();
    versions.sort();
    versions.dedup();
    if versions.len() > MAX_VERSIONS || versions.len() < 2 {
        versions.clear();
    }
    versions
}

/// The lines that ask for a type: as a constraint, a parameter, or a part of another type. The ones that are most likely to
/// matter are first, because one constraint can be the reason for thousands of comparisons.
fn find_mentions(
    name: &str,
    asking: &HashMap<(&str, usize), usize>,
    files: &[FileCost],
    sources: &mut SourceFiles,
) -> Vec<Place> {
    let times_in_file = |path: &str| -> usize {
        let in_file = asking.iter().filter(|((other, _), _)| *other == path);
        in_file.map(|(_, times)| times).sum()
    };
    let escaped = regex::escape(name);
    let Ok(mention) = Regex::new(&format!(r"(?:^|[^\w$.]|\.)({escaped})(?:[^\w$]|$)")) else {
        return Vec::new();
    };
    let Ok(declares) = Regex::new(&format!(
        r"(?:\bextends\s+(?:\w+\.)*{escaped}\b|[|&]\s*(?:\w+\.)*{escaped}\b|\b{escaped}\s*(?:<[^=]*>)?\s*[|&])"
    )) else {
        return Vec::new();
    };
    // A condition is worked out for every type that goes in. The constraint of a type parameter is only checked where
    // something is passed to it.
    let Ok(decides) = Regex::new(&format!(
        r"(?:\bExtract<.*[,\s]{escaped}\b|\]\s+extends\s+(?:\w+\.)*{escaped}\b|\bextends\s+(?:\w+\.)*{escaped}\b[^,;{{(]*\?)"
    )) else {
        return Vec::new();
    };
    // how often something was compared with this very line, then with something else in the file
    let mut mentions: Vec<((Reverse<usize>, Reverse<usize>, bool, bool), Place)> = Vec::new();
    for file in files.iter().filter(|file| package_of(&file.path).is_none()) {
        let Some(text) = sources.get(&file.path) else {
            continue;
        };
        if !text.contains(name) {
            continue;
        }
        let in_file = times_in_file(&file.path);
        for (index, line) in text.lines().enumerate() {
            let trimmed = line.trim_start();
            if trimmed.starts_with("import ")
                || ["//", "/*", "*"].iter().any(|c| trimmed.starts_with(c))
                || !mention.is_match(line)
            {
                continue;
            }
            let place = Place {
                path: file.path.clone(),
                line: index + 1,
            };
            let here = asking.get(&(file.path.as_str(), index + 1)).copied();
            let rank = (
                Reverse(here.unwrap_or_default()),
                Reverse(in_file),
                !decides.is_match(line),
                !declares.is_match(line),
            );
            mentions.push((rank, place));
        }
    }
    mentions.sort_by(|a, b| {
        a.0.cmp(&b.0)
            .then_with(|| a.1.path.cmp(&b.1.path))
            .then(a.1.line.cmp(&b.1.line))
    });
    mentions.truncate(MAX_MENTIONS);
    mentions.into_iter().map(|(_, place)| place).collect()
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
    literals.sort_by_key(|(id, text)| (Reverse(text.len()), *text, *id));
    literals.dedup_by_key(|(_, text)| *text);

    let mut found: Vec<HugeLiteral> = literals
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
                        let line = sources.line_with(&file.path, part)?;
                        let path = file.path.clone();
                        Some(Place { path, line })
                    })
                }),
        })
        .collect();
    found.extend(find_shortened_literals(types, files, sources));
    found.sort_by_key(|literal| (Reverse(literal.bytes), literal.id));
    found
}

/// In large projects the compiler shortens what it writes about a type, so how long it is can only be seen in the code.
fn find_shortened_literals(
    types: &TypesJsonSchema,
    files: &[FileCost],
    sources: &mut SourceFiles,
) -> Vec<HugeLiteral> {
    /// it's shortened to 320
    const SHORTENED: usize = 300;
    const START: usize = 40;
    /// That many are more than enough to say that there are too many
    const MAX: usize = 2_000;

    // without everything that can be written in another way in the code
    let key = |text: &str| -> String {
        text.chars()
            .filter(|c| c.is_alphanumeric() && !"nrt".contains(*c))
            .collect()
    };
    let mut ids: HashMap<String, usize> = HashMap::new();
    let mut starts: Vec<String> = Vec::new();
    for t in types {
        let Some(text) = t.display.as_deref() else {
            continue;
        };
        if !t.flags.contains(&Flag::StringLiteral)
            || text.len() < SHORTENED
            || text.len() >= HUGE_LITERAL
            || !text.ends_with("...")
            || ids.len() == MAX
        {
            continue;
        }
        let Some(start) = text.strip_prefix('"').map(how_it_starts::<START>) else {
            continue;
        };
        if let Entry::Vacant(entry) = ids.entry(key(&start)) {
            entry.insert(t.id);
            starts.push(in_code(&start));
        }
    }
    if starts.is_empty() {
        return Vec::new();
    }
    let Ok(literal) = Regex::new(&format!("([\"'`])({})", starts.join("|"))) else {
        return Vec::new();
    };
    let mut found: Vec<HugeLiteral> = Vec::new();
    for file in files {
        let literals: Vec<(usize, usize, usize)> = match sources.get(&file.path) {
            Some(text) if text.len() >= HUGE_LITERAL => literal
                .captures_iter(text)
                .filter_map(|start| {
                    let from = start.get(2)?;
                    let bytes = length_of_literal(&text[from.start()..], &start[1]);
                    let id = *ids.get(&key(from.as_str()))?;
                    (bytes >= HUGE_LITERAL).then_some((id, from.start(), bytes))
                })
                .collect(),
            _ => continue,
        };
        for (id, position, bytes) in literals {
            if found.iter().any(|literal| literal.id == id) {
                continue;
            }
            let line = sources.line_of(&file.path, position);
            found.push(HugeLiteral {
                id,
                bytes,
                place: line.map(|line| Place {
                    path: file.path.clone(),
                    line,
                }),
            });
        }
    }
    found
}

fn how_it_starts<const LENGTH: usize>(text: &str) -> String {
    let start: String = text.chars().take(LENGTH).collect();
    // not in the middle of something like `\n`
    let backslashes = start.len() - start.trim_end_matches('\\').len();
    start[..start.len() - backslashes % 2].to_string()
}

/// A regex for how this can be written in code. The compiler writes everything with double quotes.
fn in_code(start: &str) -> String {
    let mut pattern = String::new();
    let mut characters = start.chars();
    while let Some(character) = characters.next() {
        if character != '\\' {
            pattern += &regex::escape(character.encode_utf8(&mut [0; 4]));
            continue;
        }
        match characters.next() {
            Some('n') => pattern += r"(?:\\n|\r?\n)",
            Some('r') => pattern += r"(?:\\r)?",
            Some('t') => pattern += r"(?:\\t|\t)",
            Some('"') => pattern += r#"\\?""#,
            Some('\\') => pattern += r"\\{1,2}",
            // something rare, like `\u2028`
            _ => pattern += ".{1,2}",
        }
    }
    pattern
}

/// Up to the quote that it ends with
fn length_of_literal(text: &str, quote: &str) -> usize {
    let quote = quote.as_bytes()[0];
    let mut is_escaped = false;
    text.bytes()
        .position(|byte| {
            let ends = byte == quote && !is_escaped;
            is_escaped = byte == b'\\' && !is_escaped;
            ends
        })
        .unwrap_or(0)
}

fn find_depth_limits(trace: &[TraceEvent]) -> Vec<DepthLimit> {
    let mut limits: Vec<DepthLimit> = Vec::new();
    // every checker has its own thread
    let mut checking: HashMap<u64, &str> = HashMap::new();
    for event in trace {
        if let TraceEvent::CheckSourceFile {
            common, ph, args, ..
        } = event
        {
            match ph {
                EventPhase::Begin => checking.insert(common.tid, &args.path),
                _ => checking.remove(&common.tid),
            };
            continue;
        }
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
                    files: vec![],
                });
                limits.last_mut().expect("one to have just been added")
            }
        };
        limit.count += 1;
        if let Some(path) = checking.get(&event.common().tid) {
            match limit.files.iter_mut().find(|(file, _)| file == path) {
                Some((_, hits)) => *hits += 1,
                None => limit.files.push((path.to_string(), 1)),
            }
        }
        for id in ids {
            let id = id as usize;
            if !limit.type_ids.contains(&id) && limit.type_ids.len() < 6 {
                limit.type_ids.push(id);
            }
        }
    }
    limits.sort_by_key(|limit| Reverse(limit.count));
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
    fn measures_literals_that_the_compiler_shortened() {
        let dir = TempDir::new();
        let path = dir.path().join("a.ts");
        let long = "x".repeat(HUGE_LITERAL);
        let source = format!(
            "const a = 1;\nconst css = `\nbody {{ content: \"a\"; margin: 0 }} {long}\\`{long}`;\nconst short = 'abcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuvwxyz{}';\n",
            "y".repeat(400)
        );
        std::fs::write(&path, source).unwrap();
        let path = path.to_string_lossy();
        let shortened = |text: &str| format!("\"{text}{}...", "x".repeat(300));
        let types = types(json!([
            { "id": 1, "flags": ["StringLiteral"], "display": shortened("\\nbody { content: \\\"a\\\"; margin: 0 } ") },
            // the same with another type
            { "id": 2, "flags": ["StringLiteral"], "display": shortened("\\nbody { content: \\\"a\\\"; margin: 0 } ") },
            { "id": 3, "flags": ["StringLiteral"], "display": shortened("abcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuvwxyz") },
        ]));
        let files = [FileCost {
            path: path.to_string(),
            ms: 1.0,
        }];
        let found = find_huge_literals(&types, &files, &mut SourceFiles::default());
        let [literal] = &found[..] else {
            panic!("{found:?}");
        };
        assert_eq!(literal.id, 1);
        assert!(literal.bytes > 2 * HUGE_LITERAL, "{}", literal.bytes);
        // it starts at the end of the second line
        assert_eq!(literal.place.as_ref().unwrap().line, 2);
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
    fn finds_the_line_that_asks_for_a_large_type() {
        let dir = TempDir::new();
        let write = |name: &str, text: &str| {
            let path = dir.path().join(name);
            std::fs::create_dir_all(path.parent().unwrap()).unwrap();
            std::fs::write(&path, text).unwrap();
            path.to_string_lossy().into_owned()
        };
        let library = write(
            "node_modules/lib/index.d.ts",
            "export interface Schema<T> {}\n",
        );
        let other = write(
            "a.ts",
            "import { Schema } from 'lib';\n// not this Schema\nexport function f<T extends Schema<T>>() {}\nconst mySchemas = 1;\n",
        );
        let alias = write(
            "b.ts",
            "import { Schema } from 'lib';\nconst x: Schema<1> = y;\nexport type Input = string | Schema<unknown>;\n",
        );
        let mut all = vec![
            json!({ "id": 1, "symbolName": "Input", "flags": ["Union"], "unionTypes": [2, 3], "firstDeclaration": at(&alias, 3, 3) }),
            json!({ "id": 2, "flags": ["String"], "intrinsicName": "string" }),
        ];
        let mut events = Vec::new();
        for id in 3..40 {
            all.push(json!({ "id": id, "symbolName": "Schema", "flags": ["Object"], "typeArguments": [2], "firstDeclaration": at(&library, 1, 1) }));
            events.push(compare(id as f64 * 1_000.0, 900.0, id, 1));
        }
        for (path, ts) in [(&other, 100_000.0), (&alias, 200_000.0)] {
            for (ph, ts) in [("B", ts), ("E", ts + 10_000.0)] {
                events.push(json!({ "name": "checkSourceFile", "cat": "check", "ph": ph, "pid": 1, "tid": 2, "ts": ts, "args": { "checkerId": 0, "path": path } }));
            }
        }
        let insights =
            Insights::new(&trace(Value::Array(events)), &types(Value::Array(all))).unwrap();

        assert_eq!(
            insights.origins,
            [
                (Origin::Package("lib".to_string()), 37),
                (Origin::Project, 1),
                (Origin::Nowhere, 1),
            ]
        );
        let [magnet] = &insights.magnets[..] else {
            panic!("{:?}", insights.magnets);
        };
        assert_eq!((magnet.name.as_str(), magnet.sources), ("Schema", 37));
        let mentions: Vec<_> = magnet
            .mentions
            .iter()
            .map(|place| (place.path.clone(), place.line))
            .collect();
        // the line that everything is compared with, then the rest of that file
        assert_eq!(mentions, [(alias.clone(), 3), (alias, 2), (other, 3)]);
    }

    #[test]
    fn finds_a_named_union_that_is_asked_for_in_different_ways() {
        let dir = TempDir::new();
        let path = dir.path().join("a.ts");
        std::fs::write(
            &path,
            "export type Query<A, B, C = string> = A | B;\ntype Any = Query<any, any, any>;\nfunction f<D extends Query<any, any>>() {}\ntype Hooks<T> = { [K in keyof T]: Extract<T[K], Query<any, any>> };\n",
        )
        .unwrap();
        let path = path.to_string_lossy();
        let query = |id: usize, arguments: [usize; 3]| json!({ "id": id, "symbolName": "Query", "flags": ["Union"], "unionTypes": [2, 2], "aliasTypeArguments": arguments, "firstDeclaration": at(&path, 1, 1) });
        let mut all = vec![
            json!({ "id": 1, "flags": ["Any"], "intrinsicName": "any" }),
            json!({ "id": 2, "flags": ["String"], "intrinsicName": "string" }),
            query(3, [1, 1, 1]),
            query(4, [1, 1, 2]),
            // that's not any query
            query(5, [2, 1, 1]),
        ];
        let mut events = Vec::new();
        for id in 6..40 {
            all.push(query(id, [id, 2, 2]));
            // half of them are only there because they were sampled
            let took = if id % 2 == 0 { 20_000.0 } else { 1_000.0 };
            events.push(compare(id as f64 * 100_000.0, took, id, 4));
        }
        for (ph, ts) in [("B", 0.0), ("E", 5_000_000.0)] {
            events.push(json!({ "name": "checkSourceFile", "cat": "check", "ph": ph, "pid": 1, "tid": 2, "ts": ts, "args": { "checkerId": 0, "path": path } }));
        }
        let insights =
            Insights::new(&trace(Value::Array(events)), &types(Value::Array(all))).unwrap();
        let [magnet] = &insights.magnets[..] else {
            panic!("{:?}", insights.magnets);
        };
        assert_eq!((magnet.name.as_str(), magnet.sources), ("Query", 34));
        // 17 that took 20ms, and 17 that stand for 10ms each
        assert!((magnet.ms - 510.0).abs() < 0.001, "{}", magnet.ms);
        assert_eq!(
            magnet.versions,
            ["Query<any, any, any>", "Query<any, any, string>"]
        );
        // the condition is first, because it's worked out for everything that goes in
        let lines: Vec<usize> = magnet.mentions.iter().map(|place| place.line).collect();
        assert_eq!(lines, [4, 3, 2]);
    }

    #[test]
    fn tells_a_search_from_pairs() {
        // what each type was compared with
        let compared = |pairs: &dyn Fn(usize) -> (usize, usize)| {
            let mut compared: HashMap<usize, Vec<usize>> = HashMap::new();
            for (source, target) in (0..40).map(pairs) {
                compared.entry(source).or_default().push(target);
            }
            is_each_with_each(&compared)
        };
        assert!(compared(&|i| (i % 25, 100 + i * 7 % 30)));
        // each of them has its own
        assert!(!compared(&|i| (i % 25, 100 + i % 25)));
        // a few that everything is compared with
        assert!(!compared(&|i| (i % 25, 100 + i % 3)));
        // none of them was seen again, so nobody knows
        assert!(!compared(&|i| (i, 100 + i)));

        let pairs = |targets: usize| -> HashMap<usize, Vec<usize>> {
            (0..40).map(|i| (i, vec![100 + i % targets])).collect()
        };
        assert!(has_own_target(&pairs(40)));
        assert!(!has_own_target(&pairs(3)));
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
