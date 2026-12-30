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

/// How many types the compiler made for what's declared in every file. It's one number for all of a package, and types that
/// aren't declared anywhere are left out, like most unions.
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
    let mut array = JsonArray::new(file);
    while let Item::Object(_, item) = array.next_item().map_err(failed)? {
        let declared: Declared = serde_json::from_slice(item)
            .map_err(|e| failed(format!("has a type that could not be parsed: {e}")))?;
        let Some(declaration) = declared.first_declaration else {
            continue;
        };
        match counts.get_mut(declaration.path.as_ref()) {
            Some(count) => *count += 1,
            None => {
                counts.insert(declaration.path.into_owned(), 1);
            }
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
        let types = serde_json::json!([
            declared("/a/src/main.ts"),
            declared("/a/src/main.ts"),
            declared("/a/node_modules/zod/index.d.ts"),
            declared("/a/node_modules/zod/v4/core.d.ts"),
            declared("/a/node_modules/@typescript/typescript-linux-x64/lib/lib.dom.d.ts"),
            { "id": 6, "flags": ["Union"] },
        ]);
        std::fs::write(dir.path().join(TYPES_JSON_FILENAME), types.to_string()).unwrap();
        let real_paths =
            HashMap::from([("/a/src/main.ts".to_string(), "/A/src/Main.ts".to_string())]);
        assert_eq!(
            count_types_by_origin(dir.path(), &real_paths).unwrap(),
            BTreeMap::from([
                ("/A/src/Main.ts".to_string(), 2),
                ("TypeScript's own library".to_string(), 1),
                ("zod".to_string(), 2),
            ])
        );
    }
}
