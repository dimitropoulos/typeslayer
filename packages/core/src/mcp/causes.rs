//! What makes a project slow, with what it costs. The report for agents and the app both start with the largest ones.

use super::{
    insights::{Declaration, HotCode, Insights, LargeType, Magnet, Origin, place_of},
    mapped::MappedType,
    patterns::{SlowCalls, TIME_OF_REMADE, imported_from},
    report::{
        Paths, count, describe_with_place, duration, explain_limit, is_standard_library,
        package_of, percent, source_line,
    },
};
use crate::{
    analyze_trace::DepthLimitKind,
    file_reasons::FileGraph,
    source_files::{Place, SourceFiles},
    validate::types_json::{Flag, TypesJsonSchema},
};
use serde::Serialize;
use std::{
    collections::{BTreeMap, HashSet},
    fmt::Write,
};

/// For a few libraries it's known what to ask for instead
pub fn lighter_version(magnet: &Magnet) -> Option<&'static str> {
    let package = package_of(&magnet.place.path)?;
    match (package, magnet.name.as_str()) {
        ("zod", "ZodType" | "_ZodType" | "ZodObject" | "ZodTypeAny")
            if magnet.place.path.contains("/v4/") =>
        {
            Some(
                "Zod has a small base type that's made for this: accept `z.core.$ZodType` where it says `ZodType` now, and get the result with `z.output<T>` (or `z.input<T>`) and not with `T extends ZodType<infer Output>`. A `$ZodType` has no methods, so parse with `z.parse(schema, value)`. Everybody who passes a schema can keep doing what they do. In a project with 1.7 million types, two lines of this removed 44% of them.",
            )
        }
        _ => None,
    }
}

/// From here on it's worth telling someone. In real projects, most of what was worth fixing took between 2% and 10%.
pub const WORTH_A_LOOK: f64 = 0.02;
/// Less than this could be anything
const NOISE: f64 = 0.005;
/// The same for a tiny project, where a large part isn't much
const MIN_MS: f64 = 20.0;
/// How much it counts when the compiler gave up on a type: that's a lot of work, and the result can be wrong
const GAVE_UP: f64 = 0.1;
/// A longer piece of code is the sum of many things, and not one that's slow
const MAX_LINES: usize = 500;
/// One file that makes this many of all types is more than just a large file
const MANY_TYPES: f64 = 0.05;
/// In a tiny project that's any file
const MIN_MADE: usize = 10_000;

/// What it costs, as far as the compiler's own outputs say. From 0 to 1.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(tag = "of", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum Cost {
    Time {
        share: f64,
        ms: f64,
    },
    /// It isn't known how long it takes to make them. Most often that's less than their share.
    Types {
        share: f64,
        types: usize,
    },
    /// Nothing counts these by type, so it's an estimate. Most often that's less of the time than their share.
    Properties {
        share: f64,
        properties: usize,
    },
    /// how often the compiler gave up
    Unknown {
        times: usize,
        /// The share of the time of the files where that happened. It can't be more. `None` if it isn't known where
        at_most: Option<f64>,
    },
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum CauseKind {
    Magnet,
    Remade,
    Data,
    Calls,
    Code,
    Limit,
    Declarations,
    Union,
    Intersection,
    Dependencies,
    Duplicates,
    Twice,
    Mapped,
    File,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Cause {
    pub kind: CauseKind,
    pub cost: Cost,
    /// What it is, in a few words, without the cost and the place. It goes on after a colon.
    pub what: String,
    /// where to start, if there's one place for that
    pub place: Option<Place>,
    /// To put the largest first. Mostly that's the share that it costs.
    #[serde(skip)]
    weight: f64,
    /// everything about it, for an agent
    #[serde(skip)]
    pub text: String,
}

impl Cause {
    /// Most likely it's from a dependency
    pub fn is_hard_to_change(&self) -> bool {
        self.kind == CauseKind::Calls && self.place.is_none()
    }

    /// whether it's large, and something can be done about it
    pub fn is_worth_a_look(&self) -> bool {
        self.is_large() && !self.is_hard_to_change()
    }

    fn is_large(&self) -> bool {
        self.weight >= WORTH_A_LOOK && !self.is_noise()
    }

    fn is_noise(&self) -> bool {
        self.weight < NOISE || matches!(self.cost, Cost::Time { ms, .. } if ms < MIN_MS)
    }
}

/// What to start with: the three largest. `causes` has the largest first.
///
/// The ones that are too small to be worth a look are only in there if all of them are. That doesn't prove that there's nothing
/// to find, so it's still better to know which ones are the largest.
///
/// Calls of what isn't declared in the project are rarely easy to change, like `expect`. They're in there too if they cost as
/// much, but they don't take the place of one of the three.
pub fn largest(causes: &[Cause]) -> Vec<&Cause> {
    let (mut easy, mut hard) = (0, 0);
    let causes = causes.iter().filter(|cause| !cause.is_noise());
    let are_small = !causes.clone().any(Cause::is_worth_a_look);
    causes
        .filter(|cause| cause.is_large() || (are_small && !cause.is_hard_to_change()))
        .filter(|cause| {
            let (count, maximum) = if cause.is_hard_to_change() {
                (&mut hard, 2)
            } else {
                (&mut easy, 3)
            };
            *count += 1;
            *count <= maximum
        })
        .collect()
}

/// How much of the work it's responsible for, as far as anyone can tell. `None` if it's too little to talk about
pub fn share_of(
    magnet: &Magnet,
    origins: &[(Origin, usize)],
    type_count: usize,
    total_ms: f64,
) -> Option<f64> {
    let of_time = magnet.ms / total_ms.max(1.0);
    let share = match package_of(&magnet.place.path) {
        Some(package) => {
            of_time.max(types_from(package, origins) as f64 / type_count.max(1) as f64)
        }
        None => of_time,
    };
    // Only the comparisons that took a while are in a trace. If even those are nothing, then it's just a type that's used a lot.
    let matters = !is_cheap(magnet.ms * 2.0, total_ms);
    matters.then_some(share)
}

/// If something is looked for by comparing everything
pub fn about_each_with_each(magnet: &Magnet) -> Option<String> {
    magnet.is_each_with_each.then(|| format!(
        "The same types are compared with one `{0}` after the other. So most likely a type goes through a whole list for every member of a list, to find the one that fits, and twice as many of them take four times as long. To fix it: look for a mapped type or a condition over `keyof` of everything that has a type parameter for what it looks for, like `{{ [K in keyof All as All[K] extends {0}<Name> ? K : never]: … }}`. Make one type without that parameter, with everything by its name: `type ByName<All> = {{ [K in keyof All as All[K] extends {0}<infer Name> ? Name : never]: All[K] }}`. Then use `ByName<All>[Name]`. That's only worked out once.",
        magnet.name
    ))
}

/// If the work may only move
pub fn about_first_use(magnet: &Magnet) -> Option<String> {
    magnet.has_own_target.then(|| format!(
        "Each of them is compared with its own version of `{0}`, and only once. So this can also be just the first place that needs all of their properties, and then the work only moves. To find out, put something small in place of `{0}` there for one benchmark, and don't change anything if the total stays the same.",
        magnet.name
    ))
}

/// If the same type is asked for in more than one way
pub fn about_versions(magnet: &Magnet) -> Option<String> {
    let (last, others) = magnet.versions.split_last()?;
    let others: Vec<String> = others.iter().map(|name| format!("`{name}`")).collect();
    Some(format!(
        "It's there in {} versions that are meant to be the same: {} and `{last}`. To the compiler those are different types, so it does the whole comparison again for each of them. That happens if one line has fewer type arguments than another, and the rest have defaults. Try this first, because it's easy: write all of them out, so that it's the same everywhere, also in the constraints. Then the compiler finds the result that it already has.",
        magnet.versions.len(),
        others.join(", "),
    ))
}

/// The end of a path, like `sdk/src`
fn last_parts(path: &str, count: usize) -> &str {
    path.rmatch_indices('/')
        .nth(count - 1)
        .map_or(path, |(at, _)| &path[at + 1..])
}

/// The check of a validation library was 13% faster without 24% of its properties
const TIME_OF_PROPERTIES: f64 = 0.5;

/// `T extends A ? B : C`, when it isn't known what `T` is
fn is_open_condition(types: &TypesJsonSchema, id: usize) -> bool {
    types
        .get(id)
        .is_some_and(|t| t.flags.contains(&Flag::Conditional))
}

/// If a type is compared with a part of itself that isn't the first one
fn is_late_member(types: &TypesJsonSchema, source: usize, target: usize) -> bool {
    // a reference that was resolved later is the same type with another id
    let is_target = |member: usize| {
        member == target
            || types
                .get(member)
                .zip(types.get(target))
                .is_some_and(|(member, target)| {
                    member.instantiated_type.is_some()
                        && member.instantiated_type == target.instantiated_type
                        && member.type_arguments == target.type_arguments
                })
    };
    types
        .get(source)
        .and_then(|source| source.intersection_types.as_ref())
        .and_then(|members| members.iter().position(|member| is_target(*member)))
        .is_some_and(|position| position > 0)
}

fn types_from(package: &str, origins: &[(Origin, usize)]) -> usize {
    origins
        .iter()
        .find(|(origin, _)| matches!(origin, Origin::Package(name) if name == package))
        .map_or(0, |(_, types)| *types)
}

/// What comparing with it costs, for a large type. It's rarely as much as the size makes you expect.
pub fn is_cheap(ms: f64, total: f64) -> bool {
    ms < total * 0.01
}

/// The interfaces that it adds to every array and typed array. Every project has those, and nobody can change them.
fn is_from_node(path: &str) -> bool {
    package_of(path) == Some("@types/node")
}

/// Everything that made checking slower, the largest first. `graph` says why a file is there.
pub fn find_causes<'a>(
    insights: &Insights,
    types: &TypesJsonSchema,
    graph: &dyn Fn() -> Option<&'a FileGraph>,
    paths: &Paths,
    sources: &mut SourceFiles,
) -> Vec<Cause> {
    let type_count = insights.type_count.max(1) as f64;
    let total_ms: f64 = insights.files.iter().map(|file| file.ms).sum();
    let time = |ms: f64| Cost::Time {
        share: ms / total_ms.max(1.0),
        ms,
    };
    let made = |types: usize| Cost::Types {
        share: types as f64 / type_count,
        types,
    };
    let describe = |id: usize| describe_with_place(types, &insights.names, id, paths);
    let mut causes: Vec<Cause> = Vec::new();
    let mut packages_with_magnets: HashSet<&str> = HashSet::new();
    // what only costs that much because the source code of a package is there twice, by the path of that
    let mut because_twice: BTreeMap<&str, f64> = BTreeMap::new();

    for magnet in &insights.magnets {
        let package = package_of(&magnet.place.path);
        let Some(share) = share_of(magnet, &insights.origins, insights.type_count, total_ms) else {
            continue;
        };
        let from_there = package.map_or(0, |package| types_from(package, &insights.origins));
        let mut text = format!(
            "**At least {} different types are compared with `{}`** ({}), and that took about {}. The compiler works out every property and method of both sides, again for each of them{}. Most often that's because of one constraint, parameter or union that asks for all of `{}` and only needs a part of it. To fix it: ask for something smaller, like an `interface` with only what's used, or a base type.",
            count(magnet.sources as u64),
            magnet.name,
            paths.place(&magnet.place),
            duration(magnet.ms),
            package.map_or(String::new(), |package| format!(
                ". {} of all types are from `{package}`",
                percent(from_there as f64, type_count)
            )),
            magnet.name,
        );
        if let Some(advice) = lighter_version(magnet) {
            let _ = write!(text, " {advice}");
        }
        for advice in [
            about_each_with_each(magnet),
            about_versions(magnet),
            about_first_use(magnet),
        ]
        .into_iter()
        .flatten()
        {
            let _ = write!(text, "\n   - {advice}");
        }
        if magnet.mentions.is_empty() {
            let _ = write!(
                text,
                "\n   - No line of the project mentions it, so it's asked for by a dependency. Look at what's passed to that."
            );
        } else {
            text += "\n   These lines ask for it, and the first ones are the most likely:";
            for mention in &magnet.mentions {
                let _ = write!(
                    text,
                    "\n   - {}{}",
                    paths.place(mention),
                    source_line(sources, mention)
                );
            }
        }
        let twice = insights.twice.iter().find(|twice| {
            let inside = format!("{}/", twice.path);
            !magnet.mentions.is_empty()
                && magnet
                    .mentions
                    .iter()
                    .all(|place| place.path.starts_with(&inside))
        });
        if let Some(twice) = twice {
            let _ = write!(
                text,
                "\n   - All of these are in `{}`, and its declarations are in the program too. So see that first: most likely, this is only because of it.",
                paths.show(&twice.path)
            );
            let largest = because_twice.entry(&twice.path).or_default();
            *largest = largest.max(share);
        }
        // The types of a package only count once. After that it's about the comparisons.
        let is_first =
            twice.is_none() && package.is_none_or(|package| packages_with_magnets.insert(package));
        causes.push(Cause {
            kind: CauseKind::Magnet,
            weight: if is_first {
                share
            } else {
                magnet.ms / total_ms.max(1.0)
            },
            // whichever is larger, because both only show a part of it
            cost: match package {
                Some(_) if is_first && share > magnet.ms / total_ms.max(1.0) => made(from_there),
                _ => time(magnet.ms),
            },
            what: match package {
                Some(package) if is_first => format!(
                    "from `{package}`. A lot of different types are compared with its `{}`",
                    magnet.name
                ),
                _ if magnet.is_each_with_each => format!(
                    "comparing everything with every `{}`, so it grows with the square",
                    magnet.name
                ),
                _ => format!("comparing a lot of different types with `{}`", magnet.name),
            },
            place: Some(magnet.mentions.first().unwrap_or(&magnet.place).clone()),
            text,
        });
    }

    for remade in &insights.remade {
        let whose = match &remade.package {
            Some(package) => format!("`{package}`"),
            None => paths.show(&remade.path),
        };
        let share = percent(remade.types as f64, type_count);
        let mut cause = format!(
            "**{share} of all types are unions that existed already.** {} different unions with types of {whose} are made again and again, {} times each. That's what happens when an object is spread whose type has a lot of optional properties: `{{ ...a, ...b }}` makes a new union for every property that `b` could have, and not only for those that are in it. To fix it: let `b` keep the small type of what's really in it. That's `const b = {{ … }} satisfies Css` instead of `const b: Css = {{ … }}`, and the same in what a function returns instead of writing down its return type. These unions are small, so that saves a lot of types and memory, and less time than you'd expect from their number.",
            count(remade.different as u64),
            count((remade.types / remade.different.max(1)) as u64),
        );
        if !remade.spreads.is_empty() {
            cause += "\n   These have a type that's written down, and are spread the most. It's found by name, so see if it's the right one:";
            for spread in &remade.spreads {
                let _ = write!(
                    cause,
                    "\n   - {} `{}: {}` at {}",
                    match spread.times {
                        1 => "once".to_string(),
                        times => format!("{} times", count(times as u64)),
                    },
                    spread.name,
                    spread.type_name,
                    paths.place(&spread.place)
                );
            }
        }
        causes.push(Cause {
            kind: CauseKind::Remade,
            weight: remade.share * TIME_OF_REMADE,
            cost: made(remade.types),
            what: format!(
                "unions{} that existed already, and are made again because objects with a large type are spread",
                match &remade.package {
                    Some(package) => format!(" of `{package}`"),
                    None => String::new(),
                }
            ),
            place: remade.spreads.first().map(|spread| spread.place.clone()),
            text: cause,
        });
    }

    for mapped in &insights.mapped {
        let name = &mapped.name;
        let over = match &mapped.over {
            Some(over) => format!("everything in `{over}`"),
            None => "everything in a large type".to_string(),
        };
        let mut cause = format!(
            "**`{name}` is made {} times, each time with all of its properties.** It's a mapped type ({}{}) that goes over {over}, and the compiler does that again for every different type argument, also if most of the properties are the same every time. That's about {} properties, around {} of everything that it keeps. They aren't in the number of types, so that looks fine. To fix it: make the part that doesn't depend on the type argument once. Put it in an interface without type parameters (`interface Methods extends {name}<Api, any> {{}}`) and use that in the generic type, and only map over the few properties that are really different. With `Omit`, `Pick` and the like: give the result a name as an interface, instead of writing it down everywhere.",
            count(mapped.times as u64),
            paths.place(&mapped.place),
            source_line(sources, &mapped.place),
            count(mapped.properties as u64),
            percent(mapped.share, 1.0),
        );
        if let Some(package) = &mapped.package {
            let _ = write!(
                cause,
                " It's declared in `{package}`, so nothing in this project is wrong, but everyone who uses that package pays for it. See if a newer version is better. If not, then it's worth telling its maintainers, with these numbers."
            );
        }
        causes.push(Cause {
            kind: CauseKind::Mapped,
            weight: mapped.share * TIME_OF_PROPERTIES,
            cost: Cost::Properties {
                share: mapped.share,
                properties: mapped.properties,
            },
            what: format!(
                "`{name}`{} goes over {over} again for every different type, {} times",
                match &mapped.package {
                    Some(package) => format!(" of `{package}`"),
                    None => String::new(),
                },
                count(mapped.times as u64)
            ),
            place: Some(mapped.place.clone()),
            text: cause,
        });
    }

    for data in &insights.data {
        let share = percent(data.ms, total_ms);
        let ms = duration(data.ms);
        let place = paths.place(&data.place);
        let (what, text) = if data.is_generated {
            (
                "generated code, a very large literal on one line".to_string(),
                format!(
                    "**Generated code that's checked like the rest.** {place} is a very large literal on one line, and takes {ms} ({share}). Most likely nobody needs its exact type. To fix it: change what generates it, so that the file starts with `// @ts-nocheck` **and** what's exported has a small type, like `Promise<Record<string, unknown>>`. One of them alone doesn't help: without the type, it's still worked out for whoever imports it, and without the comment, everything in there is still checked. If nobody can change what generates it, put a declaration next to it instead, or leave it out of the tsconfig."
                ),
            )
        } else {
            let lines = count(data.lines as u64);
            (
                format!("data that's checked like code, a literal of {lines} lines"),
                format!(
                    "**Data that's checked like code.** {place} is a literal of {lines} lines, and takes {ms} ({share}). The compiler makes a type for everything in it, and most likely nobody needs those. To fix it: keep the data in a `.js` or `.json` file, and put a declaration next to it that only says what kind of data it is. For `users.js` that's `users.d.ts`, and for `users.json` it's `users.d.json.ts` with the compiler option `allowArbitraryExtensions`. An annotation alone doesn't help much, because then every line is compared with it."
                ),
            )
        };
        causes.push(Cause {
            kind: CauseKind::Data,
            weight: data.share,
            cost: time(data.ms),
            what,
            place: Some(data.place.clone()),
            text,
        });
    }

    for calls in &insights.slow_calls {
        let mapped = mapped_type_behind(calls, &insights.mapped, sources);
        let mut cause = format!(
            "**Calls of `{}` are slow together.** That's {} ({}) in at least {} places, like {}{}. Each of them is too short to be noticed in the slowest code. The trace only has a part of those, so this is an estimate.",
            calls.name,
            duration(calls.ms),
            percent(calls.ms, total_ms),
            count(calls.places as u64),
            paths.place(&calls.example),
            source_line(sources, &calls.example)
        );
        if let Some(place) = &calls.declared {
            let _ = write!(
                cause,
                " To fix it: make the signature cheaper, because every call pays for it.{} It's declared at {}{}",
                if calls.advice.is_some() {
                    ""
                } else {
                    " Also see if it needs the exact type of what's passed in. If it takes something like `Effect<any, any>`, then that type is worked out for nothing, and a helper that returns the plain type from the start saves all of it."
                },
                paths.place(place),
                source_line(sources, place)
            );
        } else if calls.candidates > 0 {
            let _ = write!(
                cause,
                " {} places in the project declare something with that name, so see which one is called there. To fix it: make the signature cheaper, because every call pays for it. Also see if it needs the exact type of what's passed in. If it takes something like `Effect<any, any>`, then that type is worked out for nothing, and a helper that returns the plain type from the start saves all of it.",
                count(calls.candidates as u64)
            );
        } else if let Some(mapped) = mapped {
            let _ = write!(
                cause,
                " Most likely that's because of `{}` of `{}`, and that's another one of these causes. So it's up to that package. See if a newer version is better.",
                mapped.name,
                mapped.package.as_deref().unwrap_or_default()
            );
        } else {
            cause += " TypeSlayer didn't find it in the project, so it's most likely from a dependency, and there's rarely something to do about it.";
        }
        if let Some(advice) = &calls.advice {
            let _ = write!(cause, ". {advice}");
        }
        causes.push(Cause {
            kind: CauseKind::Calls,
            weight: calls.share,
            cost: time(calls.ms),
            what: format!(
                "calls of `{}`, in at least {} places{}",
                calls.name,
                count(calls.places as u64),
                match (&calls.declared, mapped) {
                    (Some(_), _) => String::new(),
                    (None, _) if calls.candidates > 0 =>
                        ". More than one thing in the project has that name, and this is where it's called".to_string(),
                    (None, Some(mapped)) => format!(
                        ". Most likely that's because of `{}`, so it's up to the package it's from",
                        mapped.name
                    ),
                    (None, None) => ". Most likely it's from a dependency, so that's rarely easy to change".to_string(),
                }
            ),
            place: calls
                .declared
                .clone()
                .or_else(|| (calls.candidates > 0).then(|| calls.example.clone())),
            text: cause,
        });
    }

    let unions: Vec<_> = insights
        .unions
        .iter()
        .filter(|union| {
            !is_cheap(union.ms, total_ms)
                && !union
                    .place
                    .as_ref()
                    .is_some_and(|place| is_standard_library(&place.path))
        })
        .collect();
    // the standard library has one of about 900 members, that comes back in variations without a name
    let largest_union = unions.iter().find(|union| union.members >= 1_000);
    let intersections: Vec<_> = insights
        .intersections
        .iter()
        .filter(|intersection| intersection.place.is_some() && !is_cheap(intersection.ms, total_ms))
        .take(4)
        .collect();
    // then the large type is the cause, and the line is only where it's used
    let is_explained = |code: &HotCode| {
        code.comparison.is_some_and(|(source, target, ms)| {
            let is_one = |large: &&LargeType| large.id == source || large.id == target;
            ms >= code.ms * 0.75
                && (intersections.iter().any(|large| is_one(large))
                    || (largest_union.is_some() && unions.iter().any(|large| is_one(large))))
        })
    };
    let prolific_files: Vec<(&str, usize, f64)> = insights
        .made
        .iter()
        .filter(|(path, types)| {
            *types >= MIN_MADE
                && *types as f64 >= type_count * MANY_TYPES
                && package_of(path).is_none()
                && !insights.data.iter().any(|data| data.place.path == *path)
        })
        .filter_map(|(path, types)| {
            let file = insights.files.iter().find(|file| file.path == *path)?;
            (file.ms >= total_ms * WORTH_A_LOOK).then_some((path.as_str(), *types, file.ms))
        })
        .collect();
    // why a piece of code is slow, if the comparison in there says so
    let explain = |cause: &mut String, code: &HotCode| {
        let Some((source, target, ms)) = code.comparison else {
            return;
        };
        let _ = write!(
            cause,
            "\n   - The slowest comparison in there takes {}: is {} assignable to {}?",
            duration(ms),
            describe(source),
            describe(target)
        );
        if is_late_member(types, source, target) {
            *cause += "\n   - What it's compared with is a part of that intersection (`A & B`), but not the first one. The compiler goes through the parts in order, and compares all of the others before it gets there. If you can, then put it first where the intersection is declared: `T & Mock<T>` instead of `Mock<T> & T`. Do that everywhere the same comparison is made, or it only moves.";
        }
        let open = [source, target]
            .into_iter()
            .find(|id| is_open_condition(types, *id));
        if let Some(open) = open.filter(|_| ms >= code.ms * 0.5) {
            let _ = write!(
                cause,
                "\n   - {} can't be worked out there, because it depends on a type parameter. So the compiler looks at everything that it *could* be, and if it's recursive, then that's a lot. To fix it: say what it always is, where it's declared. `type Keys<T> = FindKeys<T> extends infer K extends string ? K : never` is a string, and nothing of `FindKeys` has to be known for that. `Extract<FindKeys<T>, string>` doesn't help. The default of a type parameter (`K extends string = FindKeys<T>`) has the same problem, and that isn't in the slowest code, so look for both.",
                describe(open)
            );
        }
    };
    for (path, made, ms) in &prolific_files {
        let code = insights.code.iter().find(|code| code.place.path == *path);
        let mut cause = format!(
            "**{} makes {} types ({}) while it's checked**, and takes {} ({}). It can be the file itself, or only the first one that needs types that everything else uses too. To find out, put `// @ts-nocheck` at its top for one benchmark. If the total stays the same, then the work only moved. Don't keep it.",
            paths.show(path),
            count(*made as u64),
            percent(*made as f64, type_count),
            duration(*ms),
            percent(*ms, total_ms)
        );
        if let Some(code) = code {
            let _ = write!(
                cause,
                "\n   - Its slowest code takes {} and makes {} types: {}{}. If that's much less than the whole file, then there's another place like it.",
                duration(code.ms),
                count(code.types as u64),
                paths.place(&code.place),
                source_line(sources, &code.place)
            );
            explain(&mut cause, code);
        }
        causes.push(Cause {
            kind: CauseKind::File,
            weight: ms / total_ms.max(1.0),
            cost: time(*ms),
            what: format!(
                "one file that makes {} of all types while it's checked",
                percent(*made as f64, type_count)
            ),
            place: code.map(|code| code.place.clone()).or_else(|| {
                Some(Place {
                    path: path.to_string(),
                    line: 1,
                })
            }),
            text: cause,
        });
    }
    let code: Vec<&HotCode> = insights
        .code
        .iter()
        .filter(|code| {
            code.ms >= total_ms * NOISE
                && code.end_line.saturating_sub(code.place.line) < MAX_LINES
                // those are in the declarations of dependencies
                && package_of(&code.place.path).is_none()
                && !is_explained(code)
                && !prolific_files.iter().any(|(path, _, _)| *path == code.place.path)
                && !insights.data.iter().any(|data| {
                    data.place.path == code.place.path && data.place.line == code.place.line
                })
        })
        .take(3)
        .collect();
    if !code.is_empty() {
        for code in code {
            let lines = code.end_line.saturating_sub(code.place.line) + 1;
            let mut cause = format!(
                "**One piece of code takes {} ({}).** {}{}.{} It can be slow itself, or only be the first one that needs a type that everything else uses too. To find out, put `any` there for one benchmark. If the total stays the same, then the work only moved to the next place that needs the same types: look at how those are declared, or change all of these places together. Don't keep the `any`.",
                duration(code.ms),
                percent(code.ms, total_ms),
                paths.place(&code.place),
                source_line(sources, &code.place),
                match code.types as f64 >= type_count * MANY_TYPES {
                    true => format!(
                        " It makes {} types ({}).",
                        count(code.types as u64),
                        percent(code.types as f64, type_count)
                    ),
                    false => String::new(),
                }
            );
            explain(&mut cause, code);
            causes.push(Cause {
                kind: CauseKind::Code,
                weight: code.ms / total_ms.max(1.0),
                cost: time(code.ms),
                what: match lines {
                    1 => "one line of code".to_string(),
                    lines => format!("one piece of code with {} lines", count(lines as u64)),
                },
                place: Some(code.place.clone()),
                text: cause,
            });
        }
    }

    for limit in &insights.depth_limits {
        // every project with recursive types has these
        if limit.kind.is_normal() {
            continue;
        }
        // that's not something that anyone can fix, and it happens in healthy projects too
        let is_standard = !limit.type_ids.is_empty()
            && limit.type_ids.iter().all(|id| {
                types
                    .get(*id)
                    .and_then(place_of)
                    .is_some_and(|place| is_standard_library(&place.path))
            });
        if is_standard {
            continue;
        }
        let (what, fix) = explain_limit(limit.kind);
        let mut cause = format!(
            "**A limit of the compiler was hit {}**: {what}. {fix}",
            match limit.count {
                1 => "once".to_string(),
                count => format!("{} times", self::count(count as u64)),
            }
        );
        for id in &limit.type_ids {
            let _ = write!(cause, "\n   - {}", describe(*id));
        }
        let inside: f64 = insights
            .files
            .iter()
            .filter(|file| limit.files.iter().any(|(path, _)| *path == file.path))
            .map(|file| file.ms)
            .sum();
        let at_most = (!limit.files.is_empty()).then(|| inside / total_ms.max(1.0));
        if let (Some((first, _)), Some(at_most)) = (limit.files.first(), at_most) {
            let _ = write!(
                cause,
                "\n   It happened while {} {} checked, which takes {} of the time, so it can't cost more than that.",
                match limit.files.len() {
                    1 => paths.show(first),
                    2 => format!("{} and one other file", paths.show(first)),
                    files => format!("{} and {} other files", paths.show(first), files - 1),
                },
                if limit.files.len() == 1 {
                    "was"
                } else {
                    "were"
                },
                percent(at_most, 1.0)
            );
        }
        // With these it only takes another way. Almost every large project has them, and they were never what's slow.
        let is_minor = matches!(
            limit.kind,
            DepthLimitKind::TypeRelatedToDiscriminatedType | DepthLimitKind::RemoveSubtypes
        );
        causes.push(Cause {
            kind: CauseKind::Limit,
            weight: match at_most {
                _ if is_minor => NOISE / 2.0,
                Some(at_most) => GAVE_UP.min(at_most),
                None => GAVE_UP,
            },
            cost: Cost::Unknown {
                times: limit.count,
                at_most,
            },
            what: what.to_string(),
            place: limit
                .type_ids
                .iter()
                .find_map(|id| types.get(*id).and_then(place_of)),
            text: cause,
        });
    }

    let minimum = 300.max(insights.type_count / 50);
    let prolific: Vec<&Declaration> = insights
        .declarations
        .iter()
        .filter(|declaration| {
            declaration.types >= minimum
                && !is_standard_library(&declaration.place.path)
                && !is_from_node(&declaration.place.path)
                // that's what the cause about the data is about already
                && !insights.data.iter().any(|data| data.place.path == declaration.place.path)
        })
        .take(6)
        .collect();
    if !prolific.is_empty() {
        let first = prolific[0];
        let mut cause = "**These declarations make the most types.** Every different set of type arguments makes new ones, and recursive or mapped types make them for every level and every property. To fix it: use them with smaller or fewer different types, stop the recursion earlier, or write the result down as an `interface`, so that it's made once.".to_string();
        for declaration in prolific {
            let _ = write!(
                cause,
                "\n   - {} types ({}): `{}` {}{}",
                count(declaration.types as u64),
                percent(declaration.types as f64, insights.type_count as f64),
                declaration.name,
                paths.place(&declaration.place),
                source_line(sources, &declaration.place)
            );
            if let Some(package) = package_of(&declaration.place.path) {
                let _ = write!(
                    cause,
                    " (from the dependency `{package}`, so change how it's used, or look for a newer version)"
                );
            }
        }
        causes.push(Cause {
            kind: CauseKind::Declarations,
            weight: first.types as f64 / type_count,
            cost: made(first.types),
            what: format!("every different use of `{}` makes new ones", first.name),
            place: Some(first.place.clone()),
            text: cause,
        });
    }

    if let Some(largest) = largest_union {
        let mut cause = "**Large unions.** Comparing with a union can take a comparison with every member, and combining unions multiplies them. Most often they come from template literal types or from `keyof` something big. To fix it: don't spell out every combination (check the parts separately, or accept `string` and check the format in one place), and keep large unions out of props and parameters that are used a lot.".to_string();
        for union in unions.iter().take(4) {
            let place = union.place.as_ref();
            let _ = write!(
                cause,
                "\n   - {} members, {} to compare: `{}` {}[id {}]{}",
                count(union.members as u64),
                duration(union.ms),
                super::insights::describe(types, &insights.names, union.id),
                place.map_or(String::new(), |place| format!("{} ", paths.place(place))),
                union.id,
                place.map_or(String::new(), |place| source_line(sources, place))
            );
        }
        causes.push(Cause {
            kind: CauseKind::Union,
            weight: largest.ms / total_ms.max(1.0),
            cost: time(largest.ms),
            what: format!(
                "comparing with a union of {} members",
                count(largest.members as u64)
            ),
            place: largest.place.clone(),
            text: cause,
        });
    }

    if let Some(slowest) = intersections.first() {
        let mut cause = "**Intersections of many types.** Those are checked member by member, every time again. An `interface` that `extends` the same types is checked once and compared by name, so prefer that where possible.".to_string();
        for intersection in &intersections {
            let _ = write!(
                cause,
                "\n   - {} members: {}",
                intersection.members,
                describe(intersection.id)
            );
        }
        causes.push(Cause {
            kind: CauseKind::Intersection,
            weight: slowest.ms / total_ms.max(1.0),
            cost: time(slowest.ms),
            what: format!(
                "comparing with an intersection of {} types",
                slowest.members
            ),
            place: slowest.place.clone(),
            text: cause,
        });
    }

    let mut by_package: BTreeMap<&str, f64> = BTreeMap::new();
    for file in &insights.files {
        if let Some(package) = package_of(&file.path)
            && !is_standard_library(&file.path)
        {
            *by_package.entry(package).or_default() += file.ms;
        }
    }
    // the same change helps with all of them, so it's one cause
    let all: f64 = by_package.values().sum();
    let mut by_package: Vec<_> = by_package.into_iter().collect();
    by_package.sort_by(|a, b| b.1.total_cmp(&a.1));
    if let Some((package, _)) = by_package.first()
        && all >= total_ms * WORTH_A_LOOK
    {
        let mut cause = format!(
            "**Checking the declarations of dependencies takes {} ({}).** That's about the declarations themselves, and not about how they're used. See if there's a newer version, or if what imports them can do without, or can import something more specific.",
            duration(all),
            percent(all, total_ms)
        );
        for (package, ms) in by_package
            .iter()
            .filter(|(_, ms)| *ms >= all * 0.05)
            .take(5)
        {
            let _ = write!(
                cause,
                "\n   - {} ({}) `{package}`",
                percent(*ms, total_ms),
                duration(*ms)
            );
            if let Some(way) = way_to_package(insights, graph(), package, paths) {
                let _ = write!(cause, ", because of {way}");
            }
        }
        cause += "\n   - The compiler option `skipLibCheck` leaves out exactly this part. What it costs: mistakes inside of `.d.ts` files aren't reported anymore, also in those of the project, and it doesn't help with types that are slow where they're used. So that's for the user to decide.";
        causes.push(Cause {
            kind: CauseKind::Dependencies,
            weight: all / total_ms.max(1.0),
            cost: time(all),
            what: format!("checking the declarations of dependencies, most of all `{package}`"),
            place: None,
            text: cause,
        });
    }

    for twice in &insights.twice {
        let share_of_types = twice.types as f64 / type_count;
        let ms: f64 = insights
            .files
            .iter()
            .filter(|file| file.path.starts_with(&format!("{}/", twice.path)))
            .map(|file| file.ms)
            .sum();
        let source = paths.show(&twice.path);
        let mut text = format!(
            "**`{source}` is checked as source code, and its declarations are there too.** {} of its files are in the program twice: in `{source}`, and built in `{}`. So the compiler makes all of its types two times, and those of everything that they use. That's {} that are declared in the source code ({}) and {} for checking it, and what it makes from other packages comes on top. Most likely that isn't on purpose: one import with a path into `src` is enough. To fix it: import from the package like everyone else does.",
            count(twice.files as u64),
            paths.show(&twice.built),
            match twice.types {
                1 => "1 type".to_string(),
                types => format!("{} types", count(types as u64)),
            },
            percent(twice.types as f64, type_count),
            duration(ms),
        );
        if twice.imports.is_empty() {
            let _ = write!(
                text,
                "\n   - TypeSlayer didn't find the import. Use `files` with `{source}` to see why it's there."
            );
        } else {
            text += "\n   These import the source code:";
            for place in &twice.imports {
                let _ = write!(
                    text,
                    "\n   - {}{}",
                    paths.place(place),
                    source_line(sources, place)
                );
            }
        }
        let share_of_time = ms / total_ms.max(1.0);
        causes.push(Cause {
            kind: CauseKind::Twice,
            weight: because_twice
                .get(twice.path.as_str())
                .map_or(twice.share, |share| share.max(twice.share)),
            cost: if share_of_types > share_of_time {
                made(twice.types)
            } else {
                time(ms)
            },
            // the place is below it, so the name is enough
            what: format!(
                "`{}` is there twice, as source code and as declarations, because it's imported with a path into `src`. That's only its own part, and what it uses comes on top",
                last_parts(&twice.path, 2)
            ),
            place: twice.imports.first().cloned(),
            text,
        });
    }

    if !insights.duplicate_packages.is_empty() {
        let mut cause = "**There's more than one copy of some packages.** Their types are loaded and compared as if they have nothing to do with each other. Deduplicate them if they're large.".to_string();
        for package in insights.duplicate_packages.iter().take(8) {
            let versions: Vec<&str> = package
                .instances
                .iter()
                .map(|i| i.version.as_str())
                .collect();
            let _ = write!(cause, "\n   - `{}`: {}", package.name, versions.join(", "));
        }
        // It's always there in a monorepo. In ten large projects it never took a noticeable part of the time.
        causes.push(Cause {
            kind: CauseKind::Duplicates,
            weight: 0.0,
            cost: time(0.0),
            what: "packages that are there more than once".to_string(),
            place: None,
            text: cause,
        });
    }
    causes.sort_by(|a, b| b.weight.total_cmp(&a.weight));
    causes
}

/// From the last file of the project to the package, like `src/a.ts:1 → sass → immutable`
fn way_to_package(
    insights: &Insights,
    graph: Option<&FileGraph>,
    package: &str,
    paths: &Paths,
) -> Option<String> {
    let graph = graph?;
    let slowest = insights
        .files
        .iter()
        .filter(|file| package_of(&file.path) == Some(package))
        .max_by(|a, b| a.ms.total_cmp(&b.ms))?;
    let way = graph.way_to(graph.find(&slowest.path)?, &mut SourceFiles::default());
    let start = way
        .iter()
        .rposition(|step| package_of(&step.path).is_none())?;
    let line = way.get(start + 1)?.line;
    let mut steps = vec![match line {
        Some(line) => format!("{}:{line}", paths.show(&way[start].path)),
        None => paths.show(&way[start].path),
    }];
    for step in &way[start + 1..] {
        let name = format!("`{}`", package_of(&step.path)?);
        if steps.last() != Some(&name) {
            steps.push(name);
        }
    }
    Some(steps.join(" → "))
}

/// A type of the same package that's made again for every argument, like the one that `expect` of Vitest returns
fn mapped_type_behind<'a>(
    calls: &SlowCalls,
    mapped: &'a [MappedType],
    sources: &mut SourceFiles,
) -> Option<&'a MappedType> {
    let root = calls.name.split('.').next()?;
    let imported = imported_from(root, sources.get(&calls.example.path)?);
    mapped.iter().find(|mapped| {
        match (mapped.package.as_deref(), imported.as_deref()) {
            (Some(package), Some(import)) => {
                // `@vitest/expect` is a part of `vitest`
                package == import || package.starts_with(&format!("@{import}/"))
            }
            // tests often have it without an import
            (Some(_), None) => root == "expect" && mapped.name.contains("Assertion"),
            (None, _) => false,
        }
    })
}

#[cfg(test)]
pub(super) mod tests {
    use super::*;
    use crate::mcp::{insights::FileCost, twice::Twice};
    use crate::validate::{
        trace_json::{TraceEvent, parse_trace_json},
        types_json::parse_types_json,
    };
    use serde_json::{Value, json};
    use std::path::PathBuf;

    const FILE: &str = "/p/a.ts";

    fn file(path: &str, ts: f64, dur: f64) -> [Value; 2] {
        [("B", ts), ("E", ts + dur)].map(|(ph, ts)| {
            json!({ "name": "checkSourceFile", "cat": "check", "ph": ph, "pid": 1, "tid": 2, "ts": ts, "args": { "checkerId": 0, "path": path } })
        })
    }

    #[test]
    fn finds_the_part_of_an_intersection_that_it_is_compared_with() {
        // `Mock<Client<A>> & Client<A>`, and the compiler made `Client<A>` twice
        let types = json!([
            { "id": 1, "flags": ["Object"] },
            { "id": 2, "flags": ["Object"], "instantiatedType": 1, "typeArguments": [1] },
            { "id": 3, "flags": ["Object"] },
            { "id": 4, "flags": ["Intersection"], "intersectionTypes": [3, 2] },
            { "id": 5, "flags": ["Object"], "instantiatedType": 1, "typeArguments": [1] },
            { "id": 6, "flags": ["Object"], "instantiatedType": 1, "typeArguments": [3] },
            { "id": 7, "flags": ["Intersection"], "intersectionTypes": [2, 3] },
        ]);
        let types = parse_types_json("types.json".into(), types.to_string().as_bytes()).unwrap();
        for (source, target, is_late) in [
            (4, 2, true),
            (4, 5, true),
            (4, 6, false),
            (4, 3, false),
            (7, 5, false),
            (2, 5, false),
        ] {
            assert_eq!(
                is_late_member(&types, source, target),
                is_late,
                "{source} {target}"
            );
        }
    }

    /// A project that takes 10 seconds, with pieces of code that take this many percent
    pub fn project(percents: &[f64], mut events: Vec<Value>) -> Vec<Cause> {
        events.extend(file(FILE, 0.0, 10e6));
        for (i, percent) in percents.iter().enumerate() {
            // the file isn't there, so the paths keep them apart
            let path = format!("/p/{i}.ts");
            events.push(json!({ "name": "checkExpression", "cat": "check", "ph": "X", "pid": 1, "tid": 2, "ts": i as f64 * 1e6, "dur": percent * 1e5, "args": { "checkerId": 0, "kind": 1, "pos": 1, "end": 2, "path": path } }));
        }
        let trace: Vec<TraceEvent> = parse_trace_json(
            "trace.json".into(),
            Value::Array(events).to_string().as_bytes(),
        )
        .unwrap();
        let types = parse_types_json("types.json".into(), &b"[]"[..]).unwrap();
        let insights = Insights::new(&trace, &types).unwrap();
        find_causes(
            &insights,
            &types,
            &|| None,
            &Paths(PathBuf::from("/p")),
            &mut SourceFiles::default(),
        )
    }

    fn places(causes: &[Cause]) -> Vec<String> {
        largest(causes)
            .iter()
            .map(|cause| match &cause.place {
                Some(place) => place.path.clone(),
                None => format!("{:?}", cause.kind),
            })
            .collect()
    }

    #[test]
    fn slow_calls_are_linked_to_the_type_behind_them() {
        let dir = crate::utils::tests::TempDir::new();
        let mapped =
            [("VitestAssertion", "@vitest/expect"), ("Other", "other")].map(|(name, package)| {
                MappedType {
                    name: name.to_string(),
                    place: Place {
                        path: format!("/p/node_modules/{package}/index.d.ts"),
                        line: 1,
                    },
                    package: Some(package.to_string()),
                    times: 100,
                    properties: 9_000,
                    share: 0.1,
                    over: None,
                }
            });
        for (name, import, expected) in [
            (
                "expect",
                "import { expect } from 'vitest';",
                Some("VitestAssertion"),
            ),
            ("expect", "", Some("VitestAssertion")),
            ("expect", "import { expect } from './own';", None),
            ("other.get", "import other from 'other';", Some("Other")),
            ("create", "", None),
        ] {
            let path = dir.path().join("a.ts");
            std::fs::write(&path, import).unwrap();
            let calls = SlowCalls {
                name: name.to_string(),
                ms: 1.0,
                share: 0.1,
                places: 9,
                example: Place {
                    path: path.to_string_lossy().into_owned(),
                    line: 1,
                },
                declared: None,
                candidates: 0,
                advice: None,
            };
            let behind = mapped_type_behind(&calls, &mapped, &mut SourceFiles::default());
            assert_eq!(
                behind.map(|mapped| mapped.name.as_str()),
                expected,
                "{import}"
            );
        }
    }

    #[test]
    fn small_causes_count_too() {
        let causes = project(&[3.0, 1.0, 6.0, 2.5, 4.0], vec![]);
        assert_eq!(places(&causes), ["/p/2.ts", "/p/4.ts", "/p/0.ts"]);
        assert_eq!(
            causes[0].cost,
            Cost::Time {
                share: 0.06,
                ms: 600.0
            }
        );
    }

    fn hard(share: f64) -> Cause {
        Cause {
            kind: CauseKind::Calls,
            cost: Cost::Time { share, ms: 500.0 },
            what: "calls of `expect`".to_string(),
            place: None,
            weight: share,
            text: String::new(),
        }
    }

    #[test]
    fn what_is_hard_to_change_takes_no_place_of_the_others() {
        let mut causes = project(&[3.0, 4.0, 5.0, 6.0], vec![]);
        causes.extend([0.07, 0.055, 0.045].map(hard));
        causes.sort_by(|a, b| b.weight.total_cmp(&a.weight));
        assert_eq!(
            places(&causes),
            ["Calls", "/p/3.ts", "Calls", "/p/2.ts", "/p/1.ts"]
        );
    }

    #[test]
    fn what_is_hard_to_change_does_not_hide_the_others() {
        let mut causes = vec![hard(0.08)];
        causes.extend(project(&[1.2], vec![]));
        assert_eq!(places(&causes), ["Calls", "/p/0.ts"]);
        assert!(!causes.iter().any(Cause::is_worth_a_look));
    }

    #[test]
    fn shows_the_largest_ones_also_if_all_are_tiny() {
        let causes = project(&[1.0, 1.9, 0.4], vec![]);
        assert_eq!(places(&causes), ["/p/1.ts", "/p/0.ts"]);
        assert!(!causes.iter().any(Cause::is_worth_a_look));
        // next to one that's worth it, they aren't
        assert_eq!(places(&project(&[1.9, 2.1], vec![])), ["/p/1.ts"]);
        assert!(places(&project(&[0.4], vec![])).is_empty());
    }

    #[test]
    fn what_follows_from_a_package_that_is_there_twice_comes_after_it() {
        let place = |path: &str| Place {
            path: path.to_string(),
            line: 1,
        };
        let magnet = |mentions: Vec<Place>| Magnet {
            id: 1,
            name: "ZodType".to_string(),
            place: place("/p/node_modules/zod/types.d.ts"),
            sources: 65,
            ms: 600.0,
            mentions,
            versions: Vec::new(),
            is_each_with_each: false,
            has_own_target: false,
        };
        let kinds = |mentions: Vec<Place>| -> Vec<CauseKind> {
            let insights = Insights {
                files: vec![FileCost {
                    path: FILE.to_string(),
                    ms: 10_000.0,
                }],
                type_count: 1_000,
                origins: vec![(Origin::Package("zod".to_string()), 410)],
                magnets: vec![magnet(mentions)],
                twice: vec![Twice {
                    path: "/p/sdk/src".to_string(),
                    built: "/p/sdk/dist".to_string(),
                    files: 500,
                    types: 200,
                    share: 0.2,
                    imports: vec![place(FILE)],
                }],
                ..Default::default()
            };
            let causes = find_causes(
                &insights,
                &parse_types_json("types.json".into(), &b"[]"[..]).unwrap(),
                &|| None,
                &Paths(PathBuf::from("/p")),
                &mut SourceFiles::default(),
            );
            largest(&causes).iter().map(|cause| cause.kind).collect()
        };
        assert_eq!(
            kinds(vec![place("/p/sdk/src/a.ts")]),
            [CauseKind::Twice, CauseKind::Magnet]
        );
        assert_eq!(
            kinds(vec![place("/p/sdk/src/a.ts"), place(FILE)]),
            [CauseKind::Magnet, CauseKind::Twice]
        );
    }

    #[test]
    fn only_a_limit_that_is_a_lot_of_work_comes_first() {
        let gave_up = json!({ "name": "instantiateType_DepthLimit", "cat": "checkTypes", "ph": "I", "s": "g", "pid": 1, "tid": 2, "ts": 9, "args": { "checkerId": 0, "typeId": 1, "instantiationDepth": 100, "instantiationCount": 5 } });
        let minor = json!({ "name": "typeRelatedToDiscriminatedType_DepthLimit", "cat": "checkTypes", "ph": "I", "s": "g", "pid": 1, "tid": 2, "ts": 9, "args": { "checkerId": 0, "sourceId": 1, "targetId": 2, "numCombinations": 30 } });
        let causes = project(&[3.0], vec![minor, gave_up]);
        let kinds: Vec<_> = largest(&causes).iter().map(|cause| cause.kind).collect();
        assert_eq!(kinds, [CauseKind::Limit, CauseKind::Code]);
        assert_eq!(
            causes[0].cost,
            Cost::Unknown {
                times: 1,
                at_most: None
            }
        );
        // the other one is still in the list
        assert_eq!(causes.len(), 3);
    }

    #[test]
    fn a_limit_costs_no_more_than_the_files_where_it_was_hit() {
        let deep = |ts: f64| json!({ "name": "instantiateType_DepthLimit", "cat": "checkTypes", "ph": "I", "s": "g", "pid": 1, "tid": 2, "ts": ts, "args": { "checkerId": 0, "typeId": 1, "instantiationDepth": 100, "instantiationCount": 5 } });
        // a test of 300 ms that goes as deep as possible on purpose
        let [start, end] = file("/p/deep.test.ts", 20e6, 0.3e6);
        let causes = project(&[3.0], vec![start, deep(20.1e6), deep(20.2e6), end]);
        let kinds: Vec<_> = causes.iter().map(|cause| cause.kind).collect();
        assert_eq!(kinds, [CauseKind::Code, CauseKind::Limit]);
        let Cost::Unknown {
            times: 2,
            at_most: Some(share),
        } = causes[1].cost
        else {
            panic!("{:?}", causes[1].cost)
        };
        assert!((share - 0.3 / 10.3).abs() < 0.001, "{share}");
        assert!(
            causes[1]
                .text
                .contains("deep.test.ts was checked, which takes 3% of the time")
        );
    }

    #[test]
    fn a_file_that_makes_many_types_is_one_cause() {
        let compared = |ts: f64, id: usize, dur: f64| json!({ "name": "structuredTypeRelatedTo", "cat": "checkTypes", "ph": "X", "pid": 1, "tid": 2, "ts": ts, "dur": dur, "args": { "checkerId": 0, "sourceId": 1, "targetId": id } });
        let path = "/p/graph.ts";
        let [start, end] = file(path, 20e6, 1e6);
        let trace = json!([
            start,
            compared(20.1e6, 3, 0.4e6),
            compared(20.8e6, 18_000, 1.0),
            end
        ]);
        let trace = parse_trace_json("trace.json".into(), trace.to_string().as_bytes()).unwrap();
        let types = json!((1..=20_000)
            .map(|id| json!({ "id": id, "flags": [if id == 3 { "Conditional" } else { "Object" }] }))
            .collect::<Vec<_>>());
        let types = parse_types_json("types.json".into(), types.to_string().as_bytes()).unwrap();
        let insights = Insights::new(&trace, &types).unwrap();
        assert_eq!(insights.made, [(path.to_string(), 18_000)]);

        let code = |ms: f64| HotCode {
            place: Place {
                path: path.to_string(),
                line: 249,
            },
            end_line: 249,
            ms,
            types: 45,
            comparison: Some((1, 3, 400.0)),
        };
        let insights = Insights {
            code: vec![code(410.0)],
            ..insights
        };
        let causes = find_causes(
            &insights,
            &types,
            &|| None,
            &Paths(PathBuf::from("/p")),
            &mut SourceFiles::default(),
        );
        // and its slowest code isn't another one
        let kinds: Vec<_> = causes.iter().map(|cause| cause.kind).collect();
        assert_eq!(kinds, [CauseKind::File]);
        assert_eq!(causes[0].place.as_ref().map(|place| place.line), Some(249));
        assert!(causes[0].text.contains("makes 18,000 types (90%)"));
        assert!(causes[0].text.contains("depends on a type parameter"));
    }

    #[test]
    fn checking_dependencies_is_one_cause() {
        let events = [
            file("/p/node_modules/a/index.d.ts", 20e6, 3e6),
            file("/p/node_modules/b/index.d.ts", 30e6, 2e6),
        ]
        .concat();
        let causes = project(&[], events);
        assert_eq!(places(&causes), ["Dependencies"]);
        assert_eq!(
            causes[0].cost,
            Cost::Time {
                share: 5.0 / 15.0,
                ms: 5_000.0
            }
        );
        assert!(causes[0].what.ends_with("most of all `a`"));
    }
}
