//! Why a project is slow, for the app. It's the same as what the report for agents starts with.

use super::{
    causes::{
        Cause, about_each_with_each, about_first_use, about_versions, find_causes, is_cheap,
        largest, lighter_version, share_of,
    },
    insights::{Insights, Origin},
    mapped::MappedType,
    patterns::{Data, RemadeUnions, SlowCalls},
    report::{Paths, QUICK, package_of},
    twice::Twice,
};
use crate::{
    source_files::{Place, SourceFiles},
    validate::{trace_json::TraceEvent, types_json::TypesJsonSchema},
};
use serde::Serialize;
use std::path::PathBuf;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Why {
    /// What to start with, the largest first
    pub largest: Vec<Cause>,
    /// whether one of them is large, and not only hard to change. If not, then the types are most likely in good shape.
    pub is_worth_a_look: bool,
    /// Then there isn't much to gain, also if something has a large share
    pub is_quick: bool,
    pub origins: Vec<OriginOfTypes>,
    pub magnets: Vec<MagnetOfTypes>,
    /// The large unions and intersections that take a noticeable part of the time, by id. Most of them don't.
    pub costly: Vec<usize>,
    pub remade: Vec<RemadeUnions>,
    pub slow_calls: Vec<SlowCalls>,
    pub data: Vec<Data>,
    pub twice: Vec<Twice>,
    pub mapped: Vec<MappedType>,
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
    pub advice: Option<String>,
    pub mentions: Vec<Mention>,
}

#[derive(Serialize)]
pub struct Mention {
    #[serde(flatten)]
    pub place: Place,
    pub code: Option<String>,
}

/// `slower_by`: how many times as long it takes with the version of TypeScript that the project has
pub fn why(trace: &[TraceEvent], types: &TypesJsonSchema, slower_by: f64) -> Result<Why, String> {
    let insights = Insights::new(trace, types)?;
    let total_ms: f64 = insights.files.iter().map(|file| file.ms).sum();
    let mut sources = SourceFiles::default();
    // the app shows the places next to the text, and has a page for each of them with everything else
    let paths = Paths(PathBuf::new());
    let causes = find_causes(&insights, types, &|| None, &paths, &mut sources);
    let magnets = insights
        .magnets
        .into_iter()
        .filter_map(|magnet| {
            let share = share_of(&magnet, &insights.origins, insights.type_count, total_ms)?;
            Some(MagnetOfTypes {
                id: magnet.id,
                package: package_of(&magnet.place.path).map(str::to_string),
                advice: lighter_version(&magnet)
                    .map(str::to_string)
                    .or_else(|| about_each_with_each(&magnet))
                    .or_else(|| about_versions(&magnet))
                    .or_else(|| about_first_use(&magnet)),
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
    Ok(Why {
        is_quick: total_ms * slower_by < QUICK * 1_000.0,
        is_worth_a_look: causes.iter().any(Cause::is_worth_a_look),
        largest: largest(&causes).into_iter().cloned().collect(),
        magnets,
        costly: insights
            .unions
            .iter()
            .chain(&insights.intersections)
            .filter(|large| !is_cheap(large.ms, total_ms))
            .map(|large| large.id)
            .collect(),
        remade: insights.remade,
        slow_calls: insights.slow_calls,
        data: insights.data,
        twice: insights.twice,
        mapped: insights.mapped,
        origins: insights
            .origins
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
    })
}
