//! Why a project is slow, for the app. It's the same as what the report for agents starts with.

use super::{
    insights::{
        LargeType, Magnet, Origin, file_costs, find_code, find_costs, find_declarations,
        find_hot_code, find_large_types, find_magnets, find_origins, find_slow_comparisons,
    },
    patterns::{Data, RemadeUnions, SlowCalls, find_data, find_remade_unions, find_slow_calls},
    report::{lighter_version, package_of},
};
use crate::{
    source_files::{Place, SourceFiles},
    validate::{trace_json::TraceEvent, types_json::TypesJsonSchema},
};
use serde::Serialize;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Why {
    pub origins: Vec<OriginOfTypes>,
    pub magnets: Vec<MagnetOfTypes>,
    /// The large unions and intersections that take a noticeable part of the time, by id. Most of them don't.
    pub costly: Vec<usize>,
    pub remade: Vec<RemadeUnions>,
    pub slow_calls: Vec<SlowCalls>,
    pub data: Vec<Data>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OriginOfTypes {
    pub kind: &'static str,
    /// of a package
    pub name: Option<String>,
    pub types: usize,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MagnetOfTypes {
    pub id: usize,
    pub name: String,
    pub package: Option<String>,
    #[serde(flatten)]
    pub place: Place,
    /// how many different types are compared with it
    pub sources: usize,
    pub ms: f64,
    /// of all types, or of the time if it's not from a package. From 0 to 1
    pub share: f64,
    pub advice: Option<&'static str>,
    pub mentions: Vec<Mention>,
}

#[derive(Serialize)]
pub struct Mention {
    #[serde(flatten)]
    pub place: Place,
    pub code: Option<String>,
}

/// From here on it's worth saying first
pub const MATTERS: f64 = 0.1;

/// How much of the work it's responsible for, as far as anyone can tell. `None` if it's too little to talk about
pub fn share_of(
    magnet: &Magnet,
    origins: &[(Origin, usize)],
    type_count: usize,
    total_ms: f64,
) -> Option<f64> {
    let share = match package_of(&magnet.place.path) {
        Some(package) => types_from(package, origins) as f64 / type_count.max(1) as f64,
        None => magnet.ms / total_ms.max(1.0),
    };
    // Only the comparisons that took a while are in a trace. If even those are nothing, then it's just a type that's used a lot.
    let matters = !is_cheap(magnet.ms * 2.0, total_ms);
    matters.then_some(share)
}

pub fn types_from(package: &str, origins: &[(Origin, usize)]) -> usize {
    origins
        .iter()
        .find(|(origin, _)| matches!(origin, Origin::Package(name) if name == package))
        .map_or(0, |(_, types)| *types)
}

/// What comparing with it costs, for a large type. It's rarely as much as the size makes you expect.
pub fn is_cheap(ms: f64, total: f64) -> bool {
    ms < total * 0.01
}

pub fn why(trace: &[TraceEvent], types: &TypesJsonSchema) -> Result<Why, String> {
    let files = file_costs(trace)?;
    let total_ms: f64 = files.iter().map(|file| file.ms).sum();
    let spans = find_slow_comparisons(trace);
    let origins = find_origins(types);
    let (declarations, _) = find_declarations(types);
    let mut sources = SourceFiles::default();
    let magnets = find_magnets(&spans, types, &declarations, &files, &mut sources)
        .into_iter()
        .filter_map(|magnet| {
            let share = share_of(&magnet, &origins, types.len(), total_ms)?;
            Some(MagnetOfTypes {
                id: magnet.id,
                package: package_of(&magnet.place.path).map(str::to_string),
                advice: lighter_version(&magnet),
                mentions: magnet
                    .mentions
                    .into_iter()
                    .map(|place| Mention {
                        code: sources.line(&place),
                        place,
                    })
                    .collect(),
                name: magnet.name,
                place: magnet.place,
                sources: magnet.sources,
                ms: magnet.ms,
                share,
            })
        })
        .collect();
    let (mut unions, mut intersections) = find_large_types(types);
    find_costs(&mut unions, &spans);
    find_costs(&mut intersections, &spans);
    let is_costly = |large: &LargeType| !is_cheap(large.ms, total_ms);
    let code = find_hot_code(trace, &mut sources);
    Ok(Why {
        remade: find_remade_unions(types, &files, &mut sources),
        slow_calls: find_slow_calls(&find_code(trace), &files, &mut sources),
        data: find_data(&code, &files, &mut sources),
        origins: origins
            .into_iter()
            .map(|(origin, types)| {
                let (kind, name) = match origin {
                    Origin::Package(name) => ("package", Some(name)),
                    Origin::Project => ("project", None),
                    Origin::TypeScript => ("typescript", None),
                    Origin::Nowhere => ("nowhere", None),
                };
                OriginOfTypes { kind, name, types }
            })
            .collect(),
        magnets,
        costly: unions
            .iter()
            .chain(&intersections)
            .filter(|large| is_costly(large))
            .map(|large| large.id)
            .collect(),
    })
}
