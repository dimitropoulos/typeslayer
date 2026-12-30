use crate::{
    mcp::report::{is_standard_library, package_of},
    validate::{
        json_array::{Item, JsonArray},
        types_json::TYPES_JSON_FILENAME,
    },
};
use serde::Deserialize;
use std::{
    collections::{BTreeMap, HashMap},
    fs::File,
    path::Path,
};

/// All that's needed of a type here. There can be millions of them.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Declared<'a> {
    #[serde(borrow)]
    first_declaration: Option<Declaration<'a>>,
}

#[derive(Deserialize)]
struct Declaration<'a> {
    #[serde(borrow)]
    path: std::borrow::Cow<'a, str>,
}

/// The packages and the compiler's own files are only a means to an end: what's in a file of the project is why they're used.
fn is_own(path: &str) -> bool {
    !is_standard_library(path) && package_of(path).is_none()
}

/// How many types the compiler made for what's declared in every file. It's one number for all of a package.
///
/// Most unions and literals aren't declared anywhere. The compiler makes types in the order that it needs them, and they're
/// in the file in that order. So those count for the file of the project that it was busy with, which is the one that the
/// last type before it is from.
///
/// Unlike how long things take, this is the same every time.
pub fn count_types_by_origin(
    dir: &Path,
    real_paths: &HashMap<String, String>,
) -> Result<BTreeMap<String, u64>, String> {
    let failed = |e: String| format!("{TYPES_JSON_FILENAME} {e}");
    let file = File::open(dir.join(TYPES_JSON_FILENAME))
        .map_err(|e| failed(format!("could not be read: {e}")))?;
    let mut counts: HashMap<String, u64> = HashMap::new();
    let mut busy_with: Option<String> = None;
    let mut array = JsonArray::new(file);
    while let Item::Object(_, item) = array.next_item().map_err(failed)? {
        let declared: Declared = serde_json::from_slice(item)
            .map_err(|e| failed(format!("has a type that could not be parsed: {e}")))?;
        let path = match (&declared.first_declaration, &busy_with) {
            (Some(declaration), _) => declaration.path.as_ref(),
            (None, Some(path)) => path,
            // what the compiler starts with, like `string`
            (None, None) => continue,
        };
        match counts.get_mut(path) {
            Some(count) => *count += 1,
            None => {
                counts.insert(path.to_string(), 1);
            }
        }
        if let Some(declaration) = declared.first_declaration
            && busy_with.as_deref() != Some(&*declaration.path)
            && is_own(&declaration.path)
        {
            busy_with = Some(declaration.path.into_owned());
        }
    }

    let mut origins = BTreeMap::new();
    for (path, count) in counts {
        let origin = if is_standard_library(&path) {
            "TypeScript's own library".to_string()
        } else if let Some(package) = package_of(&path) {
            package.to_string()
        } else {
            real_paths.get(&path).cloned().unwrap_or(path)
        };
        *origins.entry(origin).or_default() += count;
    }
    Ok(origins)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::utils::tests::TempDir;

    #[test]
    fn counts_by_file_and_by_package() {
        let dir = TempDir::new();
        let declared = |path: &str| serde_json::json!({ "id": 1, "flags": ["Object"], "firstDeclaration": { "path": path, "start": { "line": 1, "character": 1 } } });
        let union = serde_json::json!({ "id": 6, "flags": ["Union"] });
        let types = serde_json::json!([
            union,
            declared("/a/src/main.ts"),
            declared("/a/src/main.ts"),
            declared("/a/node_modules/zod/index.d.ts"),
            declared("/a/node_modules/zod/v4/core.d.ts"),
            declared("/a/node_modules/@typescript/typescript-linux-x64/lib/lib.dom.d.ts"),
            union,
        ]);
        std::fs::write(dir.path().join(TYPES_JSON_FILENAME), types.to_string()).unwrap();
        let real_paths =
            HashMap::from([("/a/src/main.ts".to_string(), "/A/src/Main.ts".to_string())]);
        assert_eq!(
            count_types_by_origin(dir.path(), &real_paths).unwrap(),
            BTreeMap::from([
                ("/A/src/Main.ts".to_string(), 3),
                ("TypeScript's own library".to_string(), 1),
                ("zod".to_string(), 2),
            ])
        );
    }
}
