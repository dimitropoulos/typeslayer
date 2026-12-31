use indexmap::IndexMap;
use serde::ser::Error as _;
use serde::{Deserialize, Serialize, Serializer};
use serde_json::value::RawValue;
use std::hash::Hash;
use strum::VariantArray;
use strum_macros::VariantArray;
use ts_rs::TS;

use crate::validate::types_json::{Flag, TypesJsonSchema};
use crate::validate::utils::TypeId;

pub const TYPE_GRAPH_FILENAME: &str = "type-graph.json";

#[derive(Eq, PartialEq, Hash, Debug, Clone, Serialize, Deserialize, VariantArray, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub enum LinkKind {
    UnionTypes,
    IntersectionTypes,
    TypeArguments,
    InstantiatedType,
    AliasTypeArguments,
    ConditionalCheckType,
    ConditionalExtendsType,
    ConditionalFalseType,
    ConditionalTrueType,
    IndexedAccessObjectType,
    IndexedAccessIndexType,
    KeyofType,
    ReverseMappedSourceType,
    ReverseMappedMappedType,
    ReverseMappedConstraintType,
    SubstitutionBaseType,
    ConstraintType,
    EvolvingArrayElementType,
    EvolvingArrayFinalType,
    AliasType,
}

impl LinkKind {
    pub fn new_link_kind_data_by_kind() -> IndexMap<LinkKind, LinkKindData> {
        LinkKind::VARIANTS
            .iter()
            .map(|kind| (kind.clone(), LinkKindData::default()))
            .collect()
    }
}

/// source is the type that contains the data for the link (originally, in the ResolvedType)
/// so for example, if you have a union type:
/// - the source is the id of the union type itself
/// - each target id is one of the types that are members of the union
/// - kind is LinkKind::Union
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GraphLinkWithKind {
    pub source: TypeId,
    pub target: TypeId,
    pub kind: LinkKind,
}

// fn serialize_compact_typeids<S>(vec: &Vec<usize>, serializer: S) -> Result<S::Ok, S::Error>
// where
//     S: Serializer,
// {
//     // Make a compact JSON array like "[1,2,3]"
//     let s = serde_json::to_string(vec).map_err(S::Error::custom)?;
//     // Wrap it as raw JSON so pretty-printing won't reformat it
//     let raw = RawValue::from_string(s).map_err(S::Error::custom)?;
//     raw.serialize(serializer)
// }

/// takes an IndexMap<TypeId, Vec<TypeId>>
/// returns [(TypeId, Vec<TypeId>)] but with no spaces, and only newlines for each entry
fn serialize_compact_typeid_to_typeids<S>(
    map: &IndexMap<TypeId, Vec<TypeId>>,
    serializer: S,
) -> Result<S::Ok, S::Error>
where
    S: Serializer,
{
    // Convert to a vector of tuples for serialization
    let vec: Vec<(TypeId, &Vec<TypeId>)> = map.iter().map(|(k, v)| (*k, v)).collect();
    // Serialize the vector using the compact serializer for Vec<TypeId>
    let s = serde_json::to_string(&vec)
        .map_err(S::Error::custom)?
        .replace("[[", "[\n[") // and newline for first entry
        .replace("],", "],\n"); // Add newlines between entries
    let raw = RawValue::from_string(s).map_err(S::Error::custom)?;
    raw.serialize(serializer)
}

fn deserialize_indexmap_typeid_to_typeids<'de, D>(
    deserializer: D,
) -> Result<IndexMap<TypeId, Vec<TypeId>>, D::Error>
where
    D: serde::Deserializer<'de>,
{
    // Deserialize into a vector of tuples first
    let vec: Vec<(TypeId, Vec<TypeId>)> = serde::Deserialize::deserialize(deserializer)?;
    // Convert the vector into an IndexMap
    let map: IndexMap<TypeId, Vec<TypeId>> = IndexMap::from_iter(vec);
    Ok(map)
}

pub fn serialize_indexmap_vec_flag_key<S>(
    map: &IndexMap<Vec<Flag>, usize>,
    serializer: S,
) -> Result<S::Ok, S::Error>
where
    S: Serializer,
{
    let vec: Vec<(&Vec<Flag>, &usize)> = map.iter().collect();
    let s = serde_json::to_string(&vec)
        .map_err(S::Error::custom)?
        .replace("],[", "],\n[")
        .replace("[[[", "[\n[[");
    let raw = RawValue::from_string(s).map_err(S::Error::custom)?;
    raw.serialize(serializer)
}

pub fn deserialize_indexmap_vec_flag_key<'de, D>(
    deserializer: D,
) -> Result<IndexMap<Vec<Flag>, usize>, D::Error>
where
    D: serde::Deserializer<'de>,
{
    let vec: Vec<(Vec<Flag>, usize)> = serde::Deserialize::deserialize(deserializer)?;
    Ok(IndexMap::from_iter(vec))
}

/// this is sortof a reverse link representation because it's organized by the target
/// consider that for a resolved type, you easily have access to what it's children relationships are via resolved_type.get_relationships()
/// but if you want to go the other direction, that's what this is for
#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct ByTarget {
    /// Largest source count across entries
    pub max: usize,
    /// number of total types are related to by any other type in this way
    pub count: usize,
    /// Record<TargetId, SourceId[]>
    /// sorted by source_ids count descending
    #[serde(
        serialize_with = "serialize_compact_typeid_to_typeids",
        deserialize_with = "deserialize_indexmap_typeid_to_typeids"
    )]
    pub target_to_sources: IndexMap<TypeId, Vec<TypeId>>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct BySource {
    /// Largest target count across entries
    pub max: usize,
    /// number of total types that are targeted by links of this kind
    pub count: usize,
    /// Record<SourceId, TargetId[]>
    /// sorted by target_ids count descending
    #[serde(
        serialize_with = "serialize_compact_typeid_to_typeids",
        deserialize_with = "deserialize_indexmap_typeid_to_typeids"
    )]
    pub source_to_targets: IndexMap<TypeId, Vec<TypeId>>,
}

/// Stats for a specific link kind: ordered list of (target_id, [source_ids])
/// Ordered by number of sources (most connected first)
#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct LinkKindData {
    /// sorted by source_ids count descending
    pub by_target: ByTarget,

    /// sorted by target_ids count descending
    pub by_source: BySource,

    // the total number of links of this kind in the graph
    pub link_count: usize,
}

#[derive(Eq, PartialEq, Hash, Debug, Clone, Serialize, Deserialize, VariantArray)]
#[serde(rename_all = "camelCase")]
pub enum NodeStatKind {
    TypeArguments,
    UnionTypes,
    IntersectionTypes,
    AliasTypeArguments,
}

/// this exists to summarize the info so we can use it in the findings
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GraphStatNode {
    pub id: TypeId,
    pub name: String,
    pub value: usize, // how much of this stat this node has.  so for example if the stat is union, this value shows how many unions this type contains under it
    #[serde(skip_serializing_if = "Option::is_none")]
    pub path: Option<String>, // necessary for showing in the UI before clicking
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct NodeStatKindData {
    pub count: usize,
    pub max: usize,
    pub nodes: Vec<GraphStatNode>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct TypeGraph {
    pub node_count: usize,
    pub node_data_by_kind: IndexMap<NodeStatKind, NodeStatKindData>,
    pub link_count: usize,
    pub link_kind_data_by_kind: IndexMap<LinkKind, LinkKindData>,
    pub path_map: IndexMap<TypeId, String>,
    #[serde(
        serialize_with = "serialize_indexmap_vec_flag_key",
        deserialize_with = "deserialize_indexmap_vec_flag_key"
    )]
    pub type_kinds: IndexMap<Vec<Flag>, usize>,
}

impl TypeGraph {
    pub fn from_types(types: &TypesJsonSchema, node_limit: i32) -> Self {
        let mut type_graph = TypeGraph::default();
        type_graph.path_map = TypeGraph::build_path_map(types);
        type_graph.node_count = type_graph.calculate_node_count(types);
        type_graph.link_kind_data_by_kind = type_graph.calculate_link_kind_data_by_kind(types);
        type_graph.link_count = type_graph.calculate_link_count();
        type_graph.node_data_by_kind = type_graph.calculate_node_data_by_kind(types, node_limit);
        type_graph.type_kinds = type_graph.calculate_type_kinds(types);
        type_graph
    }

    /// Build a map from type id -> optional path (mimics extractPath)
    fn build_path_map(types: &TypesJsonSchema) -> IndexMap<TypeId, String> {
        let mut path_map = IndexMap::new();
        for resolved_type in types.iter() {
            let path = resolved_type.get_path();
            if let Some(path) = path {
                // only store if there's a path
                path_map.insert(resolved_type.id, path);
            }
        }
        path_map.sort_keys();
        path_map
    }

    fn calculate_node_count(&mut self, types: &TypesJsonSchema) -> usize {
        // TypeIds start at 1, but we add an index at 0 so it always lines up
        if types.is_empty() { 0 } else { types.len() - 1 }
    }

    fn calculate_link_count(&self) -> usize {
        self.link_kind_data_by_kind
            .values()
            .map(|link_stat| link_stat.link_count)
            .sum()
    }

    /// total number of links in the graph
    pub fn calculate_links_total(&self) -> usize {
        self.link_kind_data_by_kind
            .values()
            .map(|link_stat| link_stat.link_count)
            .sum()
    }

    fn calculate_link_kind_data_by_kind(
        &mut self,
        types: &TypesJsonSchema,
    ) -> IndexMap<LinkKind, LinkKindData> {
        let mut link_kind_data_by_kind = LinkKind::new_link_kind_data_by_kind();

        for resolved_type in types {
            let relationships = resolved_type.get_relationships();
            for relation in relationships {
                let link_kind_data = link_kind_data_by_kind
                    .get_mut(&relation.kind)
                    .expect("LinkKind should exist in map");

                // Update ParentLinkData (target -> sources)
                let parent_data = &mut link_kind_data.by_target;
                let sources = parent_data
                    .target_to_sources
                    .entry(relation.target)
                    .or_default();
                sources.push(relation.source);

                // Update ChildLinkData (source -> targets)
                let child_data = &mut link_kind_data.by_source;
                let targets = child_data
                    .source_to_targets
                    .entry(relation.source)
                    .or_default();
                targets.push(relation.target);
            }
        }

        // sort each LinkKindData's links by number of sources descending and set max/count
        for link_kind_data in link_kind_data_by_kind.values_mut() {
            // ParentLinkData
            let parent_data = &mut link_kind_data.by_target;
            let mut parent_entries: Vec<(TypeId, Vec<TypeId>)> = parent_data
                .target_to_sources
                .iter()
                .map(|(k, v)| (*k, v.clone()))
                .collect();
            parent_entries.sort_by(|a, b| b.1.len().cmp(&a.1.len()));
            parent_data.target_to_sources = IndexMap::from_iter(parent_entries.into_iter());
            parent_data.count = parent_data.target_to_sources.len();
            parent_data.max = parent_data
                .target_to_sources
                .values()
                .map(|v| v.len())
                .max()
                .unwrap_or(0);

            // ChildLinkData
            let child_data = &mut link_kind_data.by_source;
            let mut child_entries: Vec<(TypeId, Vec<TypeId>)> = child_data
                .source_to_targets
                .iter()
                .map(|(k, v)| (*k, v.clone()))
                .collect();
            child_entries.sort_by(|a, b| b.1.len().cmp(&a.1.len()));
            child_data.source_to_targets = IndexMap::from_iter(child_entries.into_iter());
            child_data.count = child_data.source_to_targets.len();
            child_data.max = child_data
                .source_to_targets
                .values()
                .map(|v| v.len())
                .max()
                .unwrap_or(0);

            let total_according_to_parents: usize = link_kind_data
                .by_target
                .target_to_sources
                .values()
                .map(|v| v.len())
                .sum();

            let total_according_to_children: usize = link_kind_data
                .by_source
                .source_to_targets
                .values()
                .map(|v| v.len())
                .sum();

            assert_eq!(
                total_according_to_parents, total_according_to_children,
                "Link counts from parents and children do not match, but they totally should",
            );

            link_kind_data.link_count = total_according_to_children
        }

        link_kind_data_by_kind
    }

    fn calculate_node_data_by_kind(
        &mut self,
        types: &TypesJsonSchema,
        node_limit: i32,
    ) -> IndexMap<NodeStatKind, NodeStatKindData> {
        // Helper to compute counts per node for a given accessor
        fn collect_counts<F>(types: &TypesJsonSchema, accessor: F) -> Vec<(TypeId, String, usize)>
        where
            F: Fn(&crate::validate::types_json::ResolvedType) -> Option<&Vec<TypeId>>,
        {
            let mut entries: Vec<(TypeId, String, usize)> = Vec::new();
            for t in types.iter() {
                let count = accessor(t).map(|v| v.len()).unwrap_or(0);
                if count > 0 {
                    entries.push((t.id, t.human_readable_name(), count));
                }
            }
            // Sort descending by count
            entries.sort_by(|a, b| b.2.cmp(&a.2));
            entries
        }

        let type_arguments = collect_counts(types, |t| t.type_arguments.as_ref());
        let union_types = collect_counts(types, |t| t.union_types.as_ref());
        let intersection_types = collect_counts(types, |t| t.intersection_types.as_ref());
        let alias_type_arguments = collect_counts(types, |t| t.alias_type_arguments.as_ref());

        let build_category = |mut v: Vec<(TypeId, String, usize)>| -> NodeStatKindData {
            let max = v.first().map(|e| e.2).unwrap_or(0);
            let count = v.len();
            if count > node_limit as usize {
                v.truncate(node_limit as usize);
            }
            // Attach path info from path_map
            let nodes_with_path = v
                .into_iter()
                .map(|(id, name, value)| GraphStatNode {
                    id,
                    name,
                    value,
                    path: self.path_map.get(&id).cloned(),
                })
                .collect();

            NodeStatKindData {
                count,
                max,
                nodes: nodes_with_path,
            }
        };

        NodeStatKind::VARIANTS
            .iter()
            .map(|kind| {
                (
                    kind.clone(),
                    match kind {
                        NodeStatKind::TypeArguments => build_category(type_arguments.clone()),
                        NodeStatKind::UnionTypes => build_category(union_types.clone()),
                        NodeStatKind::IntersectionTypes => {
                            build_category(intersection_types.clone())
                        }
                        NodeStatKind::AliasTypeArguments => {
                            build_category(alias_type_arguments.clone())
                        }
                    },
                )
            })
            .collect()
    }

    pub fn calculate_type_kinds(&self, types: &TypesJsonSchema) -> IndexMap<Vec<Flag>, usize> {
        let mut type_kinds_map: IndexMap<Vec<Flag>, usize> = IndexMap::new();
        for t in types.iter().skip(1) {
            *type_kinds_map.entry(t.flags.clone()).or_insert(0) += 1;
        }
        let mut type_kinds_vec: Vec<(Vec<Flag>, usize)> = type_kinds_map.into_iter().collect();
        type_kinds_vec.sort_by(|a, b| b.1.cmp(&a.1));
        IndexMap::from_iter(type_kinds_vec)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::validate::types_json::parse_types_json;
    use serde_json::json;

    fn types() -> TypesJsonSchema {
        let types = json!([
            { "id": 1, "flags": ["Any"], "intrinsicName": "any" },
            { "id": 2, "flags": ["Object"], "symbolName": "Imp", "firstDeclaration": { "path": "/p/imp.ts", "start": { "line": 1, "character": 1 }, "end": { "line": 1, "character": 5 } } },
            { "id": 3, "flags": ["Union"], "symbolName": "Demon", "unionTypes": [1, 2] },
            { "id": 4, "flags": ["Union"], "unionTypes": [1, 2, 3] },
            { "id": 5, "flags": ["Object"], "instantiatedType": 2, "typeArguments": [3] },
        ]);
        parse_types_json("types.json".into(), types.to_string().as_bytes()).unwrap()
    }

    #[test]
    fn has_every_relation_from_both_ends() {
        let graph = TypeGraph::from_types(&types(), 100);
        assert_eq!((graph.node_count, graph.link_count), (5, 7));

        let unions = &graph.link_kind_data_by_kind[&LinkKind::UnionTypes];
        assert_eq!((unions.by_target.max, unions.by_target.count), (2, 3));
        assert_eq!(unions.by_target.target_to_sources[&2], [3, 4]);
        // the largest one is first
        assert_eq!((unions.by_source.max, unions.by_source.count), (3, 2));
        assert_eq!(unions.by_source.source_to_targets[0], [1, 2, 3]);

        // every kind is there, also if there's nothing of it
        assert_eq!(graph.link_kind_data_by_kind.len(), LinkKind::VARIANTS.len());
        assert_eq!(graph.path_map.get(&2).unwrap(), "/p/imp.ts");
    }

    #[test]
    fn the_limit_is_only_about_the_list() {
        let graph = TypeGraph::from_types(&types(), 1);
        let unions = &graph.node_data_by_kind[&NodeStatKind::UnionTypes];
        assert_eq!((unions.count, unions.max), (2, 3));
        let ids: Vec<_> = unions.nodes.iter().map(|node| node.id).collect();
        assert_eq!(ids, [4]);
    }

    #[test]
    fn counts_the_kinds_of_types() {
        let kinds = TypeGraph::from_types(&types(), 100).type_kinds;
        let kinds: Vec<_> = kinds.into_iter().collect();
        assert_eq!(kinds.len(), 3);
        assert_eq!(kinds.iter().map(|(_, count)| count).sum::<usize>(), 5);
        assert_eq!(kinds.last().unwrap(), &(vec![Flag::Any], 1));
    }

    #[test]
    fn reads_the_file_that_it_writes() {
        // it's in its own compact format
        let graph = TypeGraph::from_types(&types(), 100);
        let json = serde_json::to_string_pretty(&graph).unwrap();
        let again: TypeGraph = serde_json::from_str(&json).unwrap();
        assert_eq!(serde_json::to_string_pretty(&again).unwrap(), json);
        assert_eq!(again.type_kinds, graph.type_kinds);

        let empty = TypeGraph::from_types(&Vec::new(), 100);
        let json = serde_json::to_string(&empty).unwrap();
        assert_eq!(
            serde_json::from_str::<TypeGraph>(&json).unwrap().link_count,
            0
        );
    }
}
