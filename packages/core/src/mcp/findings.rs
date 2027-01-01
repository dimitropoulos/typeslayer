//! The Findings of the app: for everything that a type can be the largest or the most used at, which ones are

use super::{
    bench::Run,
    insights::place_of,
    report::{
        Paths, count, describe_origin, describe_with_place, duration, percent, size, source_line,
    },
    slices::{self, Slice},
};
use crate::source_file_stats::{SourceFileStats, source_file_stats};
use crate::source_files::{Place, SourceFiles};
use crate::{
    analyze_trace::{AnalyzeTraceOptions, DepthLimitKind, HotSpot, find_hot_spots},
    type_graph::LinkKind,
    validate::{
        trace_json::TraceEvent,
        types_json::{Flag, ResolvedType, TypesJsonSchema},
    },
};
use indexmap::IndexMap;
use std::{
    collections::{BTreeMap, HashMap},
    fmt::Write,
};
use strum::VariantArray;

/// What's kept of each category. There can be as many as there are types, and the rest is what `query` is for.
const MAX_ENTRIES: usize = 1_000;
const DEFAULT_LIMIT: usize = 25;
const MAX_LIMIT: usize = 200;

/// What decides the order
enum RankedBy {
    /// has the most of these
    Has(LinkKind),
    /// is one of these for the most other types
    Is(LinkKind),
    HotSpots,
    Limit(DepthLimitKind),
    DuplicatePackages,
    SourceFiles,
    TypeKinds,
    Relations,
    LargestText,
    LoadBearing,
    Origins,
}

struct Category {
    /// the same one as in the app
    id: &'static str,
    title: &'static str,
    unit: &'static str,
    description: &'static str,
    ranked_by: RankedBy,
}

const fn category(
    id: &'static str,
    title: &'static str,
    unit: &'static str,
    description: &'static str,
    ranked_by: RankedBy,
) -> Category {
    Category {
        id,
        title,
        unit,
        description,
        ranked_by,
    }
}

const TYPE_METRICS: &str = "Type metrics (which types are made of the most others)";
const RELATIONS: &str = "Type relations (which types are used the most by others)";
const PERFORMANCE: &str = "Performance";
const LIMITS: &str = "Limits of the compiler that were hit";
const BUNDLE: &str = "Bundle";
const TRIVIA: &str = "Trivia";

/// In the order of the app
static CATEGORIES: &[(&str, &[Category])] = &[
    (
        TYPE_METRICS,
        &[
            category(
                "source_unionTypes",
                "Union",
                "union members",
                "The unions with the most members. Comparing with a union can take a comparison with each of them.",
                RankedBy::Has(LinkKind::UnionTypes),
            ),
            category(
                "source_intersectionTypes",
                "Intersection",
                "intersection members",
                "The intersections of the most types. An `interface` that `extends` them is cheaper.",
                RankedBy::Has(LinkKind::IntersectionTypes),
            ),
            category(
                "source_typeArguments",
                "Type Arguments",
                "type arguments",
                "The types with the most type arguments. For a tuple those are its elements.",
                RankedBy::Has(LinkKind::TypeArguments),
            ),
            category(
                "source_aliasTypeArguments",
                "Generic Argument",
                "generic arguments",
                "The type aliases with the most generic arguments.",
                RankedBy::Has(LinkKind::AliasTypeArguments),
            ),
        ],
    ),
    (
        RELATIONS,
        &[
            category(
                "types_loadBearing",
                "Load-Bearing Types",
                "types hang on it",
                "The types that the most others are built with, directly or through other types. None of those could be what they are without it, so a change to one of these is a change to all of them. `inspect` shows what they are.",
                RankedBy::LoadBearing,
            ),
            category(
                "target_unionTypes",
                "Union Member",
                "unions",
                "The types that are in the most unions.",
                RankedBy::Is(LinkKind::UnionTypes),
            ),
            category(
                "target_intersectionTypes",
                "Intersection Member",
                "intersections",
                "The types that are in the most intersections.",
                RankedBy::Is(LinkKind::IntersectionTypes),
            ),
            category(
                "target_typeArguments",
                "Type Argument",
                "uses as a type argument",
                "The types that are used the most as a type argument.",
                RankedBy::Is(LinkKind::TypeArguments),
            ),
            category(
                "target_instantiatedType",
                "Instantiated By",
                "instantiations",
                "The generic types that were filled in the most, with different type arguments every time. Each of those is a type of its own, so this is often what makes a project slow.",
                RankedBy::Is(LinkKind::InstantiatedType),
            ),
            category(
                "target_aliasTypeArguments",
                "Generic Arguments",
                "uses as a generic argument",
                "The types that are used the most as the argument of a generic type alias.",
                RankedBy::Is(LinkKind::AliasTypeArguments),
            ),
            category(
                "target_conditionalCheckType",
                "Conditional Check Condition",
                "conditional checks",
                "The `T` in `T extends U ? A : B`: the types that were checked by the most conditional types.",
                RankedBy::Is(LinkKind::ConditionalCheckType),
            ),
            category(
                "target_conditionalExtendsType",
                "Conditional Extends",
                "extends uses",
                "The `U` in `T extends U ? A : B`: the types that the most conditional types checked for.",
                RankedBy::Is(LinkKind::ConditionalExtendsType),
            ),
            category(
                "target_conditionalFalseType",
                "Conditional False Branch",
                "false-branch uses",
                "The `B` in `T extends U ? A : B`.",
                RankedBy::Is(LinkKind::ConditionalFalseType),
            ),
            category(
                "target_conditionalTrueType",
                "Conditional True Branch",
                "true-branch uses",
                "The `A` in `T extends U ? A : B`.",
                RankedBy::Is(LinkKind::ConditionalTrueType),
            ),
            category(
                "target_indexedAccessObjectType",
                "Object Indexed Access By",
                "indexed accesses",
                "The `T` in `T[K]`.",
                RankedBy::Is(LinkKind::IndexedAccessObjectType),
            ),
            category(
                "target_indexedAccessIndexType",
                "Tuple Indexed Access By",
                "indexed accesses",
                "The `K` in `T[K]`.",
                RankedBy::Is(LinkKind::IndexedAccessIndexType),
            ),
            category(
                "target_keyofType",
                "Keyof Uses",
                "keyof uses",
                "The `T` in `keyof T`.",
                RankedBy::Is(LinkKind::KeyofType),
            ),
            category(
                "target_reverseMappedSourceType",
                "Reverse-Map Source",
                "reverse mappings",
                "The types that something was inferred from the most, through a mapped type.",
                RankedBy::Is(LinkKind::ReverseMappedSourceType),
            ),
            category(
                "target_reverseMappedMappedType",
                "Reverse-Map Mapped By",
                "reverse mappings",
                "The mapped types that were inferred through the most.",
                RankedBy::Is(LinkKind::ReverseMappedMappedType),
            ),
            category(
                "target_reverseMappedConstraintType",
                "Reverse-Map Constraints",
                "reverse mappings",
                "The constraints of mapped types that were inferred through the most.",
                RankedBy::Is(LinkKind::ReverseMappedConstraintType),
            ),
            category(
                "target_substitutionBaseType",
                "Substitution Bases",
                "substitution uses",
                "The type parameters that the compiler narrowed the most in the true branch of a conditional type.",
                RankedBy::Is(LinkKind::SubstitutionBaseType),
            ),
            category(
                "target_constraintType",
                "Generic Constraints",
                "constraint uses",
                "The `U` in `<T extends U>`.",
                RankedBy::Is(LinkKind::ConstraintType),
            ),
            category(
                "target_evolvingArrayElementType",
                "Evolving Array Element",
                "array element uses",
                "What's in the arrays that start as `[]` without a type, and get one from what's added to them.",
                RankedBy::Is(LinkKind::EvolvingArrayElementType),
            ),
            category(
                "target_evolvingArrayFinalType",
                "Evolving Array Final",
                "array final uses",
                "What the arrays that start as `[]` without a type end up as.",
                RankedBy::Is(LinkKind::EvolvingArrayFinalType),
            ),
            category(
                "target_aliasType",
                "Aliased As",
                "alias uses",
                "The types that have an alias the most.",
                RankedBy::Is(LinkKind::AliasType),
            ),
        ],
    ),
    (
        PERFORMANCE,
        &[category(
            "perf_hotSpots",
            "Hot Spots",
            "",
            "What took more than half a second to check, or most of the time of what it's a part of. The report of `benchmark` also has what's faster than that.",
            RankedBy::HotSpots,
        )],
    ),
    (
        LIMITS,
        &[
            category(
                "instantiateType_DepthLimit",
                "Type Instantiation",
                "",
                "More than 100 levels of generic types in each other, or 5,000,000 instantiations for a single statement or expression. Gives the error TS2589.",
                RankedBy::Limit(DepthLimitKind::InstantiateType),
            ),
            category(
                "recursiveTypeRelatedTo_DepthLimit",
                "Recursive Relations",
                "",
                "More than 100 levels deep in comparing two types. Doesn't give an error.",
                RankedBy::Limit(DepthLimitKind::RecursiveTypeRelatedTo),
            ),
            category(
                "typeRelatedToDiscriminatedType_DepthLimit",
                "Discrimination",
                "",
                "More than 25 combinations of discriminating properties to compare an object with a union. The compiler then says that they don't match. Doesn't give an error of its own.",
                RankedBy::Limit(DepthLimitKind::TypeRelatedToDiscriminatedType),
            ),
            category(
                "checkCrossProductUnion_DepthLimit",
                "Cross-Product Union",
                "",
                "More than 100,000 combinations of unions, in a template literal or an intersection. Gives the error TS2590.",
                RankedBy::Limit(DepthLimitKind::CheckCrossProductUnion),
            ),
            category(
                "checkTypeRelatedTo_DepthLimit",
                "Type Relation Depth",
                "",
                "Comparing two types took too many steps. Gives the error TS2859.",
                RankedBy::Limit(DepthLimitKind::CheckTypeRelatedTo),
            ),
            category(
                "getTypeAtFlowNode_DepthLimit",
                "Flow Node Type",
                "",
                "More than 2,000 steps to find out what type a variable has at some point in the code. Gives the error TS2563.",
                RankedBy::Limit(DepthLimitKind::GetTypeAtFlowNode),
            ),
            category(
                "removeSubtypes_DepthLimit",
                "Remove Subtypes",
                "",
                "A union was too large to simplify. Gives the error TS2590.",
                RankedBy::Limit(DepthLimitKind::RemoveSubtypes),
            ),
            category(
                "traceUnionsOrIntersectionsTooLarge_DepthLimit",
                "Union/Intersection Size",
                "",
                "Two unions or intersections that are both very large were compared. Doesn't give an error.",
                RankedBy::Limit(DepthLimitKind::TraceUnionsOrIntersectionsTooLarge),
            ),
        ],
    ),
    (
        BUNDLE,
        &[
            category(
                "types_origins",
                "Type Origins",
                "types",
                "Which packages declare the types that the compiler makes. Making them is most of the work, so a package with a large share is a good place to start: find out which line of the project asks for that much of it. The report of `benchmark` says so if it's known.",
                RankedBy::Origins,
            ),
            category(
                "bundle_duplicatePackages",
                "Duplicate Packages",
                "copies",
                "Packages that there's more than one copy of.",
                RankedBy::DuplicatePackages,
            ),
        ],
    ),
    (
        TRIVIA,
        &[
            category(
                "trivia_sourceFiles",
                "Source Files",
                "types",
                "Where the files that were compiled are from, and how many types are declared in them. Everything that's imported counts, also if only a small part of it is used.",
                RankedBy::SourceFiles,
            ),
            category(
                "trivia_typeKinds",
                "Type Kinds",
                "types",
                "How many types there are of each kind.",
                RankedBy::TypeKinds,
            ),
            category(
                "trivia_relations",
                "Type Relations",
                "relations",
                "How often types refer to each other in each way.",
                RankedBy::Relations,
            ),
            category(
                "trivia_largestDisplay",
                "Largest Display Values",
                "",
                "The types that are the longest when they're written out. That's not always bad. A type that's exported without an annotation is written out like this in the `.d.ts` file.",
                RankedBy::LargestText,
            ),
        ],
    ),
];

enum What {
    Type(usize),
    Limit {
        types: Vec<usize>,
        numbers: Vec<(String, i64)>,
        /// what the compiler was checking
        place: Option<Place>,
    },
    HotSpot(HotSpot),
    Text(String),
}

struct Entry {
    /// 0 if it's not about a number
    value: usize,
    what: What,
}

#[derive(Default)]
struct Ranking {
    /// how many there are, also those that aren't kept
    total: usize,
    entries: Vec<Entry>,
    /// the ones that are declared in the project itself
    own: Vec<Entry>,
}

/// What was found in every category, by its id
pub struct Findings(HashMap<&'static str, Ranking>);

impl std::fmt::Debug for Findings {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("Findings").finish_non_exhaustive()
    }
}

fn is_own(path: &str) -> bool {
    !path.contains("node_modules/")
}

fn is_own_type(types: &TypesJsonSchema, id: usize) -> bool {
    types
        .get(id)
        .and_then(place_of)
        .is_some_and(|place| is_own(&place.path))
}

fn rank_types(types: &TypesJsonSchema, mut values: Vec<(usize, usize)>) -> Ranking {
    values.sort_unstable_by_key(|(id, value)| (std::cmp::Reverse(*value), *id));
    let to_entry = |(id, value): &(usize, usize)| Entry {
        value: *value,
        what: What::Type(*id),
    };
    Ranking {
        total: values.len(),
        entries: values.iter().take(MAX_ENTRIES).map(to_entry).collect(),
        own: values
            .iter()
            .filter(|(id, _)| is_own_type(types, *id))
            .take(MAX_ENTRIES)
            .map(to_entry)
            .collect(),
    }
}

fn members_of<'a>(t: &'a ResolvedType, kind: &LinkKind) -> Option<&'a Vec<usize>> {
    match kind {
        LinkKind::UnionTypes => t.union_types.as_ref(),
        LinkKind::IntersectionTypes => t.intersection_types.as_ref(),
        LinkKind::TypeArguments => t.type_arguments.as_ref(),
        LinkKind::AliasTypeArguments => t.alias_type_arguments.as_ref(),
        _ => None,
    }
}

fn limit_kind(event: &TraceEvent) -> Option<DepthLimitKind> {
    DepthLimitKind::VARIANTS
        .iter()
        .find(|kind| serde_plain::to_string(*kind).is_ok_and(|name| name == event.name()))
        .copied()
}

/// The arguments of an event, apart from which checker it was
fn arguments_of(event: &TraceEvent) -> Vec<(String, i64)> {
    let event = serde_json::to_value(event).unwrap_or_default();
    let Some(arguments) = event["args"].as_object() else {
        return Vec::new();
    };
    arguments
        .iter()
        .filter(|(name, _)| *name != "checkerId")
        .filter_map(|(name, value)| Some((name.clone(), value.as_i64()?)))
        .collect()
}

fn find_limits(slices: &[Slice]) -> HashMap<DepthLimitKind, Vec<Entry>> {
    let mut sources = SourceFiles::default();
    let mut limits: HashMap<DepthLimitKind, Vec<Entry>> = HashMap::new();
    for (index, slice) in slices.iter().enumerate() {
        if !slice.event.name().ends_with("_DepthLimit") {
            continue;
        }
        let Some(kind) = limit_kind(&slice.event) else {
            continue;
        };
        let (types, numbers): (Vec<_>, Vec<_>) = arguments_of(&slice.event)
            .into_iter()
            .partition(|(name, _)| name.ends_with("Id"));
        limits.entry(kind).or_default().push(Entry {
            // whatever it's called, it's how far over the limit it went
            value: numbers.iter().map(|(_, n)| *n).max().unwrap_or(0).max(0) as usize,
            what: What::Limit {
                types: types.into_iter().map(|(_, id)| id as usize).collect(),
                numbers,
                place: slices::code_around(slices, index, &mut sources),
            },
        });
    }
    for entries in limits.values_mut() {
        entries.sort_by_key(|entry| std::cmp::Reverse(entry.value));
    }
    limits
}

/// Everyone in a category, or else the first of each of them
pub fn findings(
    run: &Run,
    category: Option<&str>,
    own_code_only: bool,
    offset: Option<usize>,
    limit: Option<usize>,
    paths: &Paths,
) -> Result<String, String> {
    let findings = run
        .findings
        .get_or_init(|| Findings::new(run))
        .as_ref()
        .map_err(String::clone)?;
    match category.filter(|category| !category.trim().is_empty()) {
        Some(category) => findings.category(
            run,
            category,
            own_code_only,
            offset.unwrap_or(0),
            limit,
            paths,
        ),
        None => Ok(findings.overview(run, paths)),
    }
}

/// The packages by how many types they declare
fn origins_of(files: &[SourceFileStats]) -> Vec<(usize, String)> {
    #[derive(Default)]
    struct Origin {
        files: u64,
        types: usize,
        check_time: f64,
    }
    let mut origins: IndexMap<String, Origin> = IndexMap::new();
    for file in files {
        let name = match &file.package {
            _ if file.is_standard_library => "TypeScript's own lib".to_string(),
            Some(package) => format!("`{package}`"),
            None => "the project's own code".to_string(),
        };
        let origin = origins.entry(name).or_default();
        origin.files += 1;
        origin.types += file.types;
        origin.check_time += file.check_time.unwrap_or_default();
    }
    let mut origins: Vec<_> = origins
        .into_iter()
        .map(|(name, origin)| {
            let mut text = format!(
                "{name}, {} {}",
                count(origin.files),
                if origin.files == 1 { "file" } else { "files" }
            );
            if origin.check_time > 0.0 {
                let _ = write!(
                    text,
                    ", {} to check them",
                    duration(origin.check_time / 1000.0)
                );
            }
            (origin.types, text)
        })
        .collect();
    origins.sort_by_key(|(types, _)| std::cmp::Reverse(*types));
    origins
}

impl Findings {
    pub fn new(run: &Run) -> Result<Self, String> {
        let types = &run.types;
        let trace = slices::read_trace(run)?;
        let mut limits = find_limits(&slices::build(&trace)?);
        let hot_spots = find_hot_spots(&trace, &AnalyzeTraceOptions::default())?;
        let source_files = source_file_stats(&trace, types, None)?.files;
        drop(trace);

        let mut uses: HashMap<LinkKind, HashMap<usize, usize>> = HashMap::new();
        for relation in types.iter().flat_map(ResolvedType::get_relationships) {
            *uses
                .entry(relation.kind)
                .or_default()
                .entry(relation.target)
                .or_default() += 1;
        }

        let texts = |values: Vec<(usize, String)>| Ranking {
            total: values.len(),
            entries: values
                .into_iter()
                .map(|(value, text)| Entry {
                    value,
                    what: What::Text(text),
                })
                .collect(),
            own: Vec::new(),
        };
        let mut rankings = HashMap::new();
        for category in CATEGORIES.iter().flat_map(|(_, categories)| *categories) {
            let ranking = match &category.ranked_by {
                RankedBy::Has(kind) => {
                    let values = types
                        .iter()
                        .filter_map(|t| Some((t.id, members_of(t, kind)?.len())))
                        .filter(|(_, value)| *value > 0)
                        .collect();
                    rank_types(types, values)
                }
                RankedBy::Is(kind) => {
                    let values = uses.get(kind).into_iter().flatten();
                    rank_types(types, values.map(|(id, value)| (*id, *value)).collect())
                }
                RankedBy::LargestText => {
                    let values = types
                        .iter()
                        .skip(1)
                        .filter_map(|t| Some((t.id, t.display.as_ref()?.len())))
                        .collect();
                    rank_types(types, values)
                }
                RankedBy::LoadBearing => {
                    let (ranking, _) = run.type_users().ranking(usize::MAX);
                    let values = ranking.iter().map(|entry| (entry.id, entry.hanging));
                    rank_types(types, values.collect())
                }
                RankedBy::HotSpots => Ranking {
                    total: hot_spots.len(),
                    entries: hot_spots
                        .iter()
                        .map(|hot_spot| Entry {
                            value: 0,
                            what: What::HotSpot(hot_spot.clone()),
                        })
                        .collect(),
                    own: Vec::new(),
                },
                RankedBy::Limit(kind) => {
                    let mut entries = limits.remove(kind).unwrap_or_default();
                    let total = entries.len();
                    entries.truncate(MAX_ENTRIES);
                    Ranking {
                        total,
                        entries,
                        own: Vec::new(),
                    }
                }
                RankedBy::Origins => {
                    let origins = run.insights.origins.iter();
                    texts(
                        origins
                            .map(|(origin, n)| (*n, describe_origin(origin)))
                            .collect(),
                    )
                }
                RankedBy::DuplicatePackages => {
                    let mut packages: Vec<_> = run
                        .insights
                        .duplicate_packages
                        .iter()
                        .map(|package| {
                            let copies: Vec<String> = package
                                .instances
                                .iter()
                                .map(|copy| format!("{} in {}", copy.version, copy.path))
                                .collect();
                            let text = format!("`{}`: {}", package.name, copies.join(", "));
                            (copies.len(), text)
                        })
                        .collect();
                    packages.sort_by_key(|(copies, _)| std::cmp::Reverse(*copies));
                    texts(packages)
                }
                RankedBy::SourceFiles => texts(origins_of(&source_files)),
                RankedBy::TypeKinds => {
                    let mut kinds: IndexMap<&[Flag], usize> = IndexMap::new();
                    for t in types.iter().skip(1) {
                        *kinds.entry(&t.flags).or_default() += 1;
                    }
                    kinds.sort_by(|_, a, _, b| b.cmp(a));
                    let total = types.len().saturating_sub(1) as f64;
                    let share = |n: usize| percent(n as f64, total);
                    let kinds = kinds.into_iter();
                    texts(
                        kinds
                            .map(|(flags, n)| (n, format!("{} ({})", kind_of(flags), share(n))))
                            .collect(),
                    )
                }
                RankedBy::Relations => {
                    let mut relations: Vec<(usize, String)> = uses
                        .iter()
                        .map(|(kind, targets)| {
                            let name = serde_plain::to_string(kind).unwrap_or_default();
                            let text = format!(
                                "`{name}`, to {} different types",
                                count(targets.len() as u64)
                            );
                            (targets.values().sum(), text)
                        })
                        .collect();
                    relations.sort_by(|a, b| b.cmp(a));
                    texts(relations)
                }
            };
            rankings.insert(category.id, ranking);
        }
        Ok(Self(rankings))
    }

    /// The best of every category
    pub fn overview(&self, run: &Run, paths: &Paths) -> String {
        let mut out = format!(
            "# Findings of benchmark {}\n\nThe first one of every category, and the first one from the project's own code if that's another. Being the first isn't a problem by itself: every project has one. Look for the ones that are far ahead of the rest. Use `category` to see everyone in one of them.\n",
            run.number
        );
        for (section, categories) in CATEGORIES {
            let _ = writeln!(out, "\n## {section}\n");
            let mut empty = Vec::new();
            for category in *categories {
                let ranking = &self.0[category.id];
                let Some(entry) = ranking.entries.first() else {
                    empty.push(format!("`{}`", category.id));
                    continue;
                };
                let _ = write!(
                    out,
                    "- `{}` ({}): {}",
                    category.id,
                    count(ranking.total as u64),
                    show(category, entry, run, paths)
                );
                if let (What::Type(id), Some(own)) = (&entry.what, ranking.own.first())
                    && !is_own_type(&run.types, *id)
                {
                    let _ = write!(out, "\n  - own code: {}", show(category, own, run, paths));
                }
                out.push('\n');
            }
            if !empty.is_empty() {
                let _ = writeln!(out, "- None: {}", empty.join(", "));
            }
        }
        out
    }

    /// Everyone in one category
    pub fn category(
        &self,
        run: &Run,
        name: &str,
        own_code_only: bool,
        offset: usize,
        limit: Option<usize>,
        paths: &Paths,
    ) -> Result<String, String> {
        let category = find_category(name)?;
        let ranking = &self.0[category.id];
        let has_own = !ranking.own.is_empty()
            || matches!(
                category.ranked_by,
                RankedBy::Has(_) | RankedBy::Is(_) | RankedBy::LargestText | RankedBy::LoadBearing
            );
        let is_filtered = own_code_only && has_own;
        let entries = if is_filtered {
            &ranking.own
        } else {
            &ranking.entries
        };
        let mut out = format!(
            "# {} (`{}`) in benchmark {}\n\n{}\n\n",
            category.title, category.id, run.number, category.description
        );
        if entries.is_empty() {
            out += match category.ranked_by {
                RankedBy::Limit(_) => "This limit wasn't hit. That's a good thing!",
                RankedBy::DuplicatePackages => "There are none. That's a good thing!",
                RankedBy::HotSpots => {
                    "No file takes much longer than the others. A lot of small things can still add up: see the causes in the report of `benchmark`, and `treemap` for where the time goes."
                }
                _ if is_filtered && ranking.total > 0 => {
                    "There are none in the project's own code, only in dependencies, or without a location. Leave out `own_code_only` to see those."
                }
                _ => "There are none.",
            };
            out.push('\n');
            return Ok(out);
        }

        // The same declaration can have thousands of versions that look the same. Those are one line.
        let mut lines: Vec<(usize, String, usize)> = Vec::new();
        let mut seen: HashMap<(usize, String), usize> = HashMap::new();
        for entry in entries {
            let line = show(category, entry, run, paths);
            let without_id = line.split(" [id ").next().unwrap_or(&line).to_string();
            match seen.get(&(entry.value, without_id.clone())) {
                Some(index) if matches!(entry.what, What::Type(_)) => lines[*index].2 += 1,
                _ => {
                    seen.insert((entry.value, without_id), lines.len());
                    lines.push((entry.value, line, 1));
                }
            }
        }

        let _ = writeln!(
            out,
            "{} in total{}.\n",
            count(ranking.total as u64),
            if is_filtered {
                ", these are only from the project's own code"
            } else {
                ""
            }
        );
        let limit = limit.unwrap_or(DEFAULT_LIMIT).clamp(1, MAX_LIMIT);
        for (index, (_, line, versions)) in lines.iter().enumerate().skip(offset).take(limit) {
            let _ = write!(out, "{}. {line}", index + 1);
            if *versions > 1 {
                let _ = write!(out, " and {} more like it", count(*versions as u64 - 1));
            }
            out.push('\n');
        }
        let next = offset.saturating_add(limit);
        if offset >= lines.len() {
            let _ = writeln!(out, "There are only {} lines.", lines.len());
        } else if next < lines.len() {
            let _ = writeln!(
                out,
                "\n{} more lines: use `offset: {next}` for the next ones.",
                count((lines.len() - next) as u64)
            );
        } else if entries.len() == MAX_ENTRIES {
            let _ = writeln!(
                out,
                "\nThat's the top {}. Use `query` for the rest.",
                count(MAX_ENTRIES as u64)
            );
        }
        Ok(out)
    }
}

pub fn kind_of(flags: &[Flag]) -> String {
    let flags: Vec<String> = flags.iter().map(|flag| format!("{flag:?}")).collect();
    flags.join(", ")
}

/// By its id or its title, and it doesn't have to be exact
fn find_category(name: &str) -> Result<&'static Category, String> {
    let simplify = |text: &str| -> String {
        text.chars()
            .filter(char::is_ascii_alphanumeric)
            .map(|c| c.to_ascii_lowercase())
            .collect()
    };
    let name = name.trim().trim_matches('`');
    let wanted = simplify(name);
    let all = || CATEGORIES.iter().flat_map(|(_, categories)| *categories);
    all()
        .find(|category| simplify(category.id) == wanted)
        .or_else(|| all().find(|category| simplify(category.title) == wanted))
        .ok_or_else(|| {
            let ids: Vec<&str> = all().map(|category| category.id).collect();
            format!(
                "There's no category `{name}`. These are the ones that there are: {}",
                ids.join(", ")
            )
        })
}

fn show(category: &Category, entry: &Entry, run: &Run, paths: &Paths) -> String {
    let value = count(entry.value as u64);
    match &entry.what {
        What::Type(id) => {
            let described = describe_with_place(&run.types, &run.insights.names, *id, paths);
            match category.ranked_by {
                RankedBy::LargestText => format!("{}: {described}", size(entry.value)),
                // the name of an alias isn't always known, and then it's only the `T` of it
                RankedBy::LoadBearing => format!(
                    "{value} {}: {described}{}",
                    category.unit,
                    place_of(&run.types[*id]).map_or(String::new(), |place| {
                        source_line(&mut SourceFiles::default(), &place)
                    })
                ),
                _ => format!("{value} {}: {described}", category.unit),
            }
        }
        What::Text(text) => format!("{value} {}: {text}", category.unit),
        What::Limit {
            types,
            numbers,
            place,
        } => {
            let mut parts = Vec::new();
            if let Some(place) = place {
                parts.push(format!("while checking {}", paths.place(place)));
            }
            for (name, number) in numbers {
                parts.push(format!("{name} {}", count((*number).max(0) as u64)));
            }
            for id in types {
                parts.push(describe_with_place(
                    &run.types,
                    &run.insights.names,
                    *id,
                    paths,
                ));
            }
            parts.join(", ")
        }
        What::HotSpot(hot_spot) => {
            let mut text = format!(
                "{} {}",
                duration(hot_spot.duration / 1000.0),
                describe_hot_spot(hot_spot, run, paths)
            );
            // only what's in it that also is a hot spot
            let mut by_text: BTreeMap<String, f64> = BTreeMap::new();
            for child in &hot_spot.children {
                *by_text
                    .entry(describe_hot_spot(child, run, paths))
                    .or_default() += child.duration / 1000.0;
            }
            let mut children: Vec<_> = by_text.into_iter().collect();
            children.sort_by(|a, b| b.1.total_cmp(&a.1));
            for (child, ms) in children.iter().take(5) {
                let _ = write!(text, "\n   - {} {child}", duration(*ms));
            }
            text
        }
    }
}

fn describe_hot_spot(hot_spot: &HotSpot, run: &Run, paths: &Paths) -> String {
    match (&hot_spot.path, &hot_spot.types) {
        (Some(path), _) => {
            let path = paths.show(&path.to_string_lossy());
            match hot_spot.description.starts_with("Check file") {
                true => path,
                false => format!("{} in {path}", hot_spot.description),
            }
        }
        (None, Some(types)) => {
            let types: Vec<String> = types
                .iter()
                .map(|id| describe_with_place(&run.types, &run.insights.names, *id as usize, paths))
                .collect();
            let what = match types.len() {
                1 => "Variance of",
                _ => "Comparing",
            };
            format!("{what} {}", types.join(" with "))
        }
        _ => hot_spot.description.clone(),
    }
}

#[cfg(test)]
pub mod tests {
    use super::*;
    use crate::type_graph::{NodeStatKind, TypeGraph};
    use std::collections::BTreeSet;

    /// The app gets its numbers from the type graph
    pub fn assert_same_as_in_the_app(run: &Run) {
        let findings = Findings::new(run).unwrap();
        let graph = TypeGraph::from_types(&run.types, 10);
        let mut compared = 0;
        for category in CATEGORIES.iter().flat_map(|(_, categories)| *categories) {
            let (total, best) = match &category.ranked_by {
                RankedBy::Has(kind) => {
                    let kind = match kind {
                        LinkKind::UnionTypes => NodeStatKind::UnionTypes,
                        LinkKind::IntersectionTypes => NodeStatKind::IntersectionTypes,
                        LinkKind::TypeArguments => NodeStatKind::TypeArguments,
                        _ => NodeStatKind::AliasTypeArguments,
                    };
                    let data = &graph.node_data_by_kind[&kind];
                    (
                        data.count,
                        data.nodes.iter().map(|node| node.value).collect(),
                    )
                }
                RankedBy::Is(kind) => {
                    let data = &graph.link_kind_data_by_kind[kind].by_target;
                    let uses = data.target_to_sources.values();
                    (data.count, uses.take(10).map(Vec::len).collect())
                }
                RankedBy::TypeKinds => {
                    let kinds = graph.type_kinds.values();
                    (kinds.len(), kinds.take(10).copied().collect())
                }
                _ => continue,
            };
            let best: Vec<usize> = best;
            let ranking = &findings.0[category.id];
            let entries = ranking.entries.iter().take(10).map(|entry| entry.value);
            assert_eq!(ranking.total, total, "{}", category.id);
            assert_eq!(entries.collect::<Vec<_>>(), best, "{}", category.id);
            compared += 1;
        }
        assert_eq!(compared, 25);
    }

    /// If the app gets another one, then this has to get it too.
    #[test]
    fn has_every_category_of_the_app() {
        let path = concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../typeslayer/src/pages/findings/categories.tsx"
        );
        let app = std::fs::read_to_string(path).unwrap();
        let (_, app) = app.split_once("export const categories = {").unwrap();
        let (app, _) = app.split_once("\n} as const").unwrap();
        let in_app: BTreeSet<&str> = app
            .lines()
            .filter_map(|line| line.strip_prefix("  ")?.strip_suffix(": {"))
            .filter(|id| !id.starts_with(' '))
            // a measurement of its own, and here that's the tool `checkers`
            .filter(|id| *id != "perf_checkers")
            .collect();
        let here: BTreeSet<&str> = CATEGORIES
            .iter()
            .flat_map(|(_, categories)| categories.iter().map(|category| category.id))
            .collect();
        assert_eq!(here, in_app);
        assert!(here.len() > 30);
    }

    #[test]
    fn groups_files_by_where_they_are_from() {
        let file = |package: Option<&str>, types, check_time| SourceFileStats {
            package: package.map(str::to_string),
            types,
            check_time,
            ..Default::default()
        };
        let lib = SourceFileStats {
            is_standard_library: true,
            types: 4,
            ..file(Some("@typescript/typescript-linux-x64"), 4, None)
        };
        let origins = origins_of(&[
            lib,
            file(Some("zod"), 2, None),
            file(None, 3, Some(1_500.0)),
            file(None, 5, Some(2_500.0)),
        ]);
        let origins: Vec<_> = origins
            .iter()
            .map(|(types, text)| (*types, text.as_str()))
            .collect();
        assert_eq!(
            origins,
            [
                (8, "the project's own code, 2 files, 4ms to check them"),
                (4, "TypeScript's own lib, 1 file"),
                (2, "`zod`, 1 file"),
            ]
        );
    }

    #[test]
    fn finds_a_category() {
        for name in ["source_unionTypes", "Union", "`source_uniontypes`"] {
            assert_eq!(find_category(name).ok().unwrap().id, "source_unionTypes");
        }
        let error = find_category("fastest").err().unwrap();
        assert!(error.contains("trivia_largestDisplay"), "{error}");
    }
}
