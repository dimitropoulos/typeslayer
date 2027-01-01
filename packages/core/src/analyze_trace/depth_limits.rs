use crate::analyze_trace::types::DepthLimitHit;
use indexmap::IndexMap;
use serde::{Deserialize, Serialize};
use strum::VariantArray;
use strum_macros::VariantArray;
use ts_rs::TS;

#[derive(Eq, Hash, PartialEq, Clone, Copy, Debug, Deserialize, Serialize, VariantArray, TS)]
#[ts(export)]
pub enum DepthLimitKind {
    #[serde(rename = "checkCrossProductUnion_DepthLimit")]
    CheckCrossProductUnion,
    #[serde(rename = "checkTypeRelatedTo_DepthLimit")]
    CheckTypeRelatedTo,
    #[serde(rename = "getTypeAtFlowNode_DepthLimit")]
    GetTypeAtFlowNode,
    #[serde(rename = "instantiateType_DepthLimit")]
    InstantiateType,
    #[serde(rename = "recursiveTypeRelatedTo_DepthLimit")]
    RecursiveTypeRelatedTo,
    #[serde(rename = "removeSubtypes_DepthLimit")]
    RemoveSubtypes,
    #[serde(rename = "traceUnionsOrIntersectionsTooLarge_DepthLimit")]
    TraceUnionsOrIntersectionsTooLarge,
    #[serde(rename = "typeRelatedToDiscriminatedType_DepthLimit")]
    TypeRelatedToDiscriminatedType,
}

impl DepthLimitKind {
    pub fn new_counts_map() -> IndexMap<DepthLimitKind, usize> {
        DepthLimitKind::VARIANTS
            .iter()
            .map(|&kind| (kind, 0usize))
            .collect()
    }

    pub fn all() -> &'static [Self] {
        Self::VARIANTS
    }

    /// The first one is what the compiler does with every recursive type: it assumes that they're the same from some depth on.
    /// A project that uses something like Zod has hundreds of those. For the other one it doesn't stop, it's only slow.
    pub fn is_normal(self) -> bool {
        matches!(
            self,
            Self::RecursiveTypeRelatedTo | Self::TraceUnionsOrIntersectionsTooLarge
        )
    }

    pub fn event_name(self) -> String {
        serde_plain::to_string(&self).unwrap_or_default()
    }

    pub fn from_event_name(name: &str) -> Option<Self> {
        serde_plain::from_str(name).ok()
    }

    /// The argument that says how far over the limit it went. Two of them are multiplied.
    fn arguments(self) -> &'static [&'static str] {
        match self {
            Self::CheckCrossProductUnion => &["size"],
            Self::CheckTypeRelatedTo | Self::GetTypeAtFlowNode | Self::RecursiveTypeRelatedTo => {
                &["depth"]
            }
            Self::InstantiateType => &["instantiationDepth"],
            Self::RemoveSubtypes => &["estimatedCount"],
            Self::TraceUnionsOrIntersectionsTooLarge => &["sourceSize", "targetSize"],
            Self::TypeRelatedToDiscriminatedType => &["numCombinations"],
        }
    }
}

/// Every kind has an entry, also if it wasn't hit. The worst ones go first.
pub fn group_by_kind(
    hits: Vec<(DepthLimitKind, DepthLimitHit)>,
) -> IndexMap<DepthLimitKind, Vec<DepthLimitHit>> {
    let mut sized: IndexMap<DepthLimitKind, Vec<(f64, DepthLimitHit)>> = DepthLimitKind::VARIANTS
        .iter()
        .map(|&kind| (kind, Vec::new()))
        .collect();
    for (kind, hit) in hits {
        let event = serde_json::to_value(&hit.event).unwrap_or_default();
        let size = kind
            .arguments()
            .iter()
            .map(|name| event["args"][name].as_f64().unwrap_or(0.0))
            .product();
        sized.entry(kind).or_default().push((size, hit));
    }
    sized
        .into_iter()
        .map(|(kind, mut hits)| {
            hits.sort_by(|a, b| b.0.total_cmp(&a.0));
            (kind, hits.into_iter().map(|(_, hit)| hit).collect())
        })
        .collect()
}
