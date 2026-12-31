use std::{collections::HashMap, io::BufReader, path::PathBuf};

use crate::{
    source_files::{SourceFiles, is_mapped},
    type_graph::{GraphLinkWithKind, LinkKind},
};

use super::{
    trace_json::TraceEvent,
    utils::{Location, Position, TypeId},
};
use serde::{Deserialize, Deserializer, Serialize};
use ts_rs::TS;

/// What TypeSlayer calls the types of all checkers together, see [`super::compiler_outputs`].
pub const TYPES_JSON_FILENAME: &str = "types.json";

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Hash, TS)]
#[ts(export)]
pub enum Flag {
    Any,
    Unknown,
    Undefined,
    Null,
    Void,
    String,
    Number,
    BigInt,
    Boolean,
    ESSymbol,
    StringLiteral,
    NumberLiteral,
    BigIntLiteral,
    BooleanLiteral,
    UniqueESSymbol,
    EnumLiteral,
    Enum,
    NonPrimitive,
    Never,
    TypeParameter,
    Object,
    Index,
    TemplateLiteral,
    StringMapping,
    Substitution,
    IndexedAccess,
    Conditional,
    Union,
    Intersection,
    None,
}

/// `intrinsicName` in the JSON
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Hash)]
#[serde(rename_all = "lowercase")]
pub enum IntrinsicName {
    Any,
    Error,
    Unresolved,
    Unknown,
    True,
    False,
    Never,
    Void,
    Symbol,
    BigInt,
    Null,
    Undefined,
    Intrinsic,
    Object,
    Boolean,
    Number,
    String,
}

impl std::fmt::Display for IntrinsicName {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        let s = match self {
            IntrinsicName::Any => "any",
            IntrinsicName::Error => "error",
            IntrinsicName::Unresolved => "unresolved",
            IntrinsicName::Unknown => "unknown",
            IntrinsicName::True => "true",
            IntrinsicName::False => "false",
            IntrinsicName::Never => "never",
            IntrinsicName::Void => "void",
            IntrinsicName::Symbol => "symbol",
            IntrinsicName::BigInt => "bigint",
            IntrinsicName::Null => "null",
            IntrinsicName::Undefined => "undefined",
            IntrinsicName::Intrinsic => "intrinsic",
            IntrinsicName::Object => "object",
            IntrinsicName::Boolean => "boolean",
            IntrinsicName::Number => "number",
            IntrinsicName::String => "string",
        };
        write!(f, "{s}")
    }
}

/// for some unknown reason, _only at the time of serialization_– the
/// JSON `conditionalTrueType` and `conditionalFalseType` fields are serialized as
/// `-1` instead of `null` if one is not found. This is a workaround for that.
fn handle_minus_one<'de, D>(deserializer: D) -> Result<Option<TypeId>, D::Error>
where
    D: Deserializer<'de>,
{
    let val = Option::<i64>::deserialize(deserializer)?;
    match val {
        Some(-1) => Ok(None),
        Some(v) => Ok(Some(v as TypeId)),
        None => Ok(None),
    }
}

/// Rust equivalent of your Zod `resolvedType` schema.
///
/// The `#[serde(rename_all = "camelCase")]` keeps the JSON field
/// names identical to your TS version (e.g. `recursionId`,
/// `isTuple`, `reverseMappedSourceType`, etc.).
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ResolvedType {
    pub id: TypeId,
    pub flags: Vec<Flag>,

    #[serde(skip_serializing_if = "Option::is_none")]
    pub recursion_id: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub intrinsic_name: Option<IntrinsicName>,

    #[serde(skip_serializing_if = "Option::is_none")]
    pub first_declaration: Option<Location>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reference_location: Option<Location>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub destructuring_pattern: Option<Location>,

    // Arrays of type ids
    #[serde(skip_serializing_if = "Option::is_none")]
    pub type_arguments: Option<Vec<TypeId>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub union_types: Option<Vec<TypeId>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub intersection_types: Option<Vec<TypeId>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub alias_type_arguments: Option<Vec<TypeId>>,

    // Single type ids
    #[serde(skip_serializing_if = "Option::is_none")]
    pub instantiated_type: Option<TypeId>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub substitution_base_type: Option<TypeId>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub constraint_type: Option<TypeId>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub indexed_access_object_type: Option<TypeId>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub indexed_access_index_type: Option<TypeId>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub conditional_check_type: Option<TypeId>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub conditional_extends_type: Option<TypeId>,
    #[serde(
        skip_serializing_if = "Option::is_none",
        default,
        deserialize_with = "handle_minus_one"
    )]
    pub conditional_true_type: Option<TypeId>,
    #[serde(
        skip_serializing_if = "Option::is_none",
        default,
        deserialize_with = "handle_minus_one"
    )]
    pub conditional_false_type: Option<TypeId>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub keyof_type: Option<TypeId>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub alias_type: Option<TypeId>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub evolving_array_element_type: Option<TypeId>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub evolving_array_final_type: Option<TypeId>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reverse_mapped_source_type: Option<TypeId>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reverse_mapped_mapped_type: Option<TypeId>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reverse_mapped_constraint_type: Option<TypeId>,

    /// Corresponds to `isTuple?: true` – in practice this will be
    /// either `None` or `Some(true)`, but we keep it as `Option<bool>`
    /// for faithful JSON mapping.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub is_tuple: Option<bool>,

    #[serde(skip_serializing_if = "Option::is_none")]
    pub symbol_name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub display: Option<String>,
}

impl ResolvedType {
    pub fn get_relationships(self: &ResolvedType) -> Vec<GraphLinkWithKind> {
        let mut relations = Vec::new();

        // single relationships
        for (opt_target, kind) in [
            (self.instantiated_type, LinkKind::InstantiatedType),
            (self.substitution_base_type, LinkKind::SubstitutionBaseType),
            (self.constraint_type, LinkKind::ConstraintType),
            (
                self.indexed_access_object_type,
                LinkKind::IndexedAccessObjectType,
            ),
            (
                self.indexed_access_index_type,
                LinkKind::IndexedAccessIndexType,
            ),
            (self.conditional_check_type, LinkKind::ConditionalCheckType),
            (
                self.conditional_extends_type,
                LinkKind::ConditionalExtendsType,
            ),
            (self.conditional_true_type, LinkKind::ConditionalTrueType),
            (self.conditional_false_type, LinkKind::ConditionalFalseType),
            (self.keyof_type, LinkKind::KeyofType),
            (
                self.evolving_array_element_type,
                LinkKind::EvolvingArrayElementType,
            ),
            (
                self.evolving_array_final_type,
                LinkKind::EvolvingArrayFinalType,
            ),
            (
                self.reverse_mapped_source_type,
                LinkKind::ReverseMappedSourceType,
            ),
            (
                self.reverse_mapped_mapped_type,
                LinkKind::ReverseMappedMappedType,
            ),
            (
                self.reverse_mapped_constraint_type,
                LinkKind::ReverseMappedConstraintType,
            ),
            (self.alias_type, LinkKind::AliasType),
        ] {
            if let Some(target) = opt_target {
                relations.push(GraphLinkWithKind {
                    source: self.id,
                    target,
                    kind,
                });
            }
        }

        // array relationships
        for (opt_targets, kind) in [
            (
                self.alias_type_arguments.as_ref(),
                LinkKind::AliasTypeArguments,
            ),
            (
                self.intersection_types.as_ref(),
                LinkKind::IntersectionTypes,
            ),
            (self.union_types.as_ref(), LinkKind::UnionTypes),
            (self.type_arguments.as_ref(), LinkKind::TypeArguments),
        ] {
            if let Some(targets) = opt_targets {
                for &target in targets {
                    relations.push(GraphLinkWithKind {
                        source: self.id,
                        target,
                        kind: kind.clone(),
                    });
                }
            }
        }

        relations
    }

    /// In a file that the compiler reads with a content mapper, the lines are the ones of what the mapper made of it. If the
    /// name isn't enough to find the real one, it's 0: somewhere in there.
    pub fn restore_lines(&mut self, sources: &mut SourceFiles) {
        let name = self.symbol_name.as_deref();
        for (location, name) in [
            (&mut self.first_declaration, name),
            (&mut self.reference_location, None),
            (&mut self.destructuring_pattern, None),
        ] {
            let Some(location) = location.as_mut().filter(|l| is_mapped(&l.path)) else {
                continue;
            };
            let (line, character) = name
                .and_then(|name| sources.declaration_of(&location.path, name))
                .unwrap_or((0, 0));
            let position = Position {
                line,
                character: character as i64,
            };
            location.start = position.clone();
            location.end = position;
        }
    }

    pub fn get_path(self: &ResolvedType) -> Option<String> {
        self.first_declaration
            .as_ref()
            .map(|l| l.path.clone())
            .or_else(|| self.reference_location.as_ref().map(|l| l.path.clone()))
            .or_else(|| self.destructuring_pattern.as_ref().map(|l| l.path.clone()))
    }

    /// Return a human-readable type name similar to frontend's getHumanReadableName
    pub fn human_readable_name(self: &ResolvedType) -> String {
        let is_literal = self.flags.iter().any(|f| {
            matches!(
                f,
                Flag::StringLiteral
                    | Flag::NumberLiteral
                    | Flag::BooleanLiteral
                    | Flag::BigIntLiteral
            )
        });
        if is_literal
            && let Some(d) = &self.display
            && !d.is_empty()
        {
            return d.clone();
        }

        if let Some(s) = &self.symbol_name {
            return s.clone();
        }
        if let Some(i) = &self.intrinsic_name {
            return format!("{i}");
        }
        "<anonymous>".to_string()
    }
}

/// `typesJsonSchema` – an array of `ResolvedType`
pub type TypesJsonSchema = Vec<ResolvedType>;

pub fn parse_types_json(
    path: PathBuf,
    json_reader: impl std::io::Read,
) -> Result<TypesJsonSchema, String> {
    let mut parsed: TypesJsonSchema = serde_json::from_reader(json_reader)
        .map_err(|e| format!("Failed to parse {path:?}: {e}"))?;

    parsed.insert(
        0,
        ResolvedType {
            id: 0,
            flags: vec![],
            recursion_id: None,
            intrinsic_name: None,
            first_declaration: None,
            reference_location: None,
            destructuring_pattern: None,
            type_arguments: None,
            union_types: None,
            intersection_types: None,
            alias_type_arguments: None,
            instantiated_type: None,
            substitution_base_type: None,
            constraint_type: None,
            indexed_access_object_type: None,
            indexed_access_index_type: None,
            conditional_check_type: None,
            conditional_extends_type: None,
            conditional_true_type: None,
            conditional_false_type: None,
            keyof_type: None,
            alias_type: None,
            evolving_array_element_type: None,
            evolving_array_final_type: None,
            reverse_mapped_source_type: None,
            reverse_mapped_mapped_type: None,
            reverse_mapped_constraint_type: None,
            is_tuple: None,
            symbol_name: None,
            display: None,
        },
    );

    Ok(parsed)
}

/// The compiler writes every path in here in lowercase, which doesn't work on file systems that are case-sensitive. The
/// trace has the real ones. The lines in files like `.vue` aren't right either, see [`ResolvedType::restore_lines`].
pub fn restore_paths(types: &mut TypesJsonSchema, trace: &[TraceEvent]) {
    let real: HashMap<String, &str> = trace
        .iter()
        .filter_map(|event| match event {
            TraceEvent::CreateSourceFile { args, .. } => Some(args.path.as_str()),
            _ => None,
        })
        .map(|path| (path.to_lowercase(), path))
        .collect();
    let mut sources = SourceFiles::default();
    for t in types {
        for location in [&mut t.first_declaration, &mut t.reference_location]
            .into_iter()
            .flatten()
        {
            if let Some(path) = real.get(&location.path) {
                location.path = (*path).to_string();
            }
        }
        t.restore_lines(&mut sources);
    }
}

pub async fn load_types_json(path: PathBuf) -> Result<TypesJsonSchema, String> {
    tokio::task::spawn_blocking(move || {
        let json_string =
            std::fs::File::open(&path).map_err(|e| format!("Failed to read {path:?}: {e}"))?;
        parse_types_json(path, BufReader::new(json_string))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::utils::tests::TempDir;
    use serde_json::json;

    #[test]
    fn restores_the_real_paths() {
        let declared_in = |path: &str| {
            let position = json!({ "line": 1, "character": 1 });
            json!({ "id": 1, "flags": [], "firstDeclaration": { "path": path, "start": position, "end": position } })
        };
        let mut types: TypesJsonSchema = serde_json::from_value(json!([
            declared_in("/home/me/src/mybutton.ts"),
            declared_in("/home/me/src/other.ts"),
        ]))
        .unwrap();
        let trace: Vec<TraceEvent> = serde_json::from_value(json!([
            { "pid": 1, "tid": 1, "ts": 1, "ph": "X", "dur": 1, "cat": "parse", "name": "createSourceFile", "args": { "path": "/home/Me/src/MyButton.ts" } }
        ]))
        .unwrap();

        restore_paths(&mut types, &trace);
        assert_eq!(types[0].get_path().unwrap(), "/home/Me/src/MyButton.ts");
        // not known, so it stays the same
        assert_eq!(types[1].get_path().unwrap(), "/home/me/src/other.ts");
    }

    #[test]
    fn finds_the_real_lines_in_mapped_files() {
        let dir = TempDir::new();
        std::fs::create_dir_all(dir.path()).unwrap();
        let file = dir.path().join("counter.vue");
        std::fs::write(
            &file,
            "<template />\n\n<script lang=\"ts\">\n  export interface Props { a: 1 }\n  type Twice = 1;\n  { type Twice = 2 }\n</script>\n",
        )
        .unwrap();
        let position = json!({ "line": 40, "character": 9 });
        let location = json!({ "path": file, "start": position, "end": position });
        let line_of = |name: Option<&str>| {
            let mut t: ResolvedType = serde_json::from_value(
                json!({ "id": 1, "flags": [], "symbolName": name, "firstDeclaration": location }),
            )
            .unwrap();
            t.restore_lines(&mut SourceFiles::default());
            t.first_declaration.unwrap().start.line
        };
        assert_eq!(line_of(Some("Props")), 4);
        // it can be either of them
        assert_eq!(line_of(Some("Twice")), 0);
        assert_eq!(line_of(Some("__type")), 0);
        assert_eq!(line_of(None), 0);
    }
}
