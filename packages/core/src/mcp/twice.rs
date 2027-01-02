//! A package of a monorepo that's checked as source code, although its declarations are there as well. All it takes is one import
//! with a path into `src`, and then the compiler has every type of it twice.

use super::insights::{FileCost, place_of};
use crate::{
    source_files::{Place, SourceFiles},
    validate::types_json::TypesJsonSchema,
};
use regex::Regex;
use serde::Serialize;
use std::{
    cmp::Reverse,
    collections::{BTreeMap, HashMap, HashSet},
    path::{Component, Path, PathBuf},
    sync::LazyLock,
};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Twice {
    /// the one with the source code
    pub path: String,
    /// and the one with its declarations
    pub built: String,
    /// how many files are there as both
    pub files: usize,
    /// types that are declared in the source code. What they make from other packages comes on top.
    pub types: usize,
    /// of all types, or of the time. From 0 to 1
    pub share: f64,
    /// what imports the source code from elsewhere
    pub imports: Vec<Place>,
}

/// With fewer than that it's rather a file with the same name
const MIN_FILES: usize = 10;
const MAX_IMPORTS: usize = 10;
/// like `dist/types`
const MAX_DEPTH: usize = 2;

static IMPORT: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r#"(?:\bfrom|\bimport|\brequire)\s*\(?\s*["']([^"'\n]+)["']"#)
        .expect("the regex to be valid")
});

fn without_extension(path: &str) -> Option<(&str, bool)> {
    for extension in [".d.ts", ".d.mts", ".d.cts"] {
        if let Some(path) = path.strip_suffix(extension) {
            return Some((path, true));
        }
    }
    [".ts", ".tsx", ".mts", ".cts"]
        .iter()
        .find_map(|extension| path.strip_suffix(extension))
        .map(|path| (path, false))
}

/// `/a/../b` is `/b`
fn normal(path: &Path) -> PathBuf {
    let mut normal = PathBuf::new();
    for component in path.components() {
        match component {
            Component::ParentDir => {
                normal.pop();
            }
            Component::CurDir => {}
            component => normal.push(component),
        }
    }
    normal
}

/// `paths` are all files of the program. With several checkers, the trace has each of them several times.
pub fn find_twice(
    paths: &[&str],
    files: &[FileCost],
    types: &TypesJsonSchema,
    sources: &mut SourceFiles,
) -> Vec<Twice> {
    let mut seen = HashSet::new();
    let own: Vec<&str> = paths
        .iter()
        .filter(|path| !path.contains("/node_modules/") && seen.insert(**path))
        .copied()
        .collect();
    let mut code: HashMap<&str, HashSet<&str>> = HashMap::new();
    for path in &own {
        if let Some((path, false)) = without_extension(path)
            && let Some((package, file)) = path.rsplit_once("/src/")
        {
            code.entry(package).or_default().insert(file);
        }
    }

    // where the package is, and the folder with its declarations
    let mut pairs: BTreeMap<(&str, &str), usize> = BTreeMap::new();
    for path in &own {
        let Some((path, true)) = without_extension(path) else {
            continue;
        };
        for (at, _) in path.match_indices('/').skip(1) {
            let Some(files) = code.get(&path[..at]) else {
                continue;
            };
            let mut start = at + 1;
            for _ in 0..=MAX_DEPTH {
                let file = &path[start..];
                if files.contains(file) {
                    let built = &path[..start - 1];
                    if !built[at..].starts_with("/src") {
                        *pairs.entry((&path[..at], built)).or_default() += 1;
                    }
                    break;
                }
                let Some(next) = file.find('/') else { break };
                start += next + 1;
            }
        }
    }

    let total: f64 = files.iter().map(|file| file.ms).sum();
    let mut twice: Vec<Twice> = Vec::new();
    for ((package, built), count) in pairs {
        // one package can have several folders with declarations, and it's still the same source code
        if count < MIN_FILES || twice.iter().any(|t| t.path == format!("{package}/src")) {
            continue;
        }
        let path = format!("{package}/src");
        let inside = format!("{path}/");
        let declared = types
            .iter()
            .filter(|t| place_of(t).is_some_and(|place| place.path.starts_with(&inside)))
            .count();
        let ms: f64 = files
            .iter()
            .filter(|file| file.path.starts_with(&inside))
            .map(|file| file.ms)
            .sum();
        twice.push(Twice {
            imports: find_imports(package, &own, sources),
            built: built.to_string(),
            files: count,
            types: declared,
            share: (declared as f64 / types.len().max(1) as f64).max(ms / total.max(1.0)),
            path,
        });
    }
    twice.sort_by_key(|twice| Reverse((twice.types, twice.files)));
    twice
}

/// The imports of the source code of `package` by everything else
fn find_imports(package: &str, files: &[&str], sources: &mut SourceFiles) -> Vec<Place> {
    let src = Path::new(package).join("src");
    let name = std::fs::read_to_string(Path::new(package).join("package.json"))
        .ok()
        .and_then(|text| serde_json::from_str::<serde_json::Value>(&text).ok())
        .and_then(|json| Some(format!("{}/src", json.get("name")?.as_str()?)));
    let inside = format!("{package}/");
    let mut imports = Vec::new();
    for path in files.iter().filter(|path| !path.starts_with(&inside)) {
        let Some(text) = sources.get(path) else {
            continue;
        };
        for found in IMPORT.captures_iter(text) {
            let import = &found[1];
            let is_source = if import.starts_with('.') {
                import.contains("/src")
                    && Path::new(path)
                        .parent()
                        .is_some_and(|folder| normal(&folder.join(import)).starts_with(&src))
            } else {
                name.as_ref().is_some_and(|name| {
                    import
                        .strip_prefix(name.as_str())
                        .is_some_and(|rest| rest.is_empty() || rest.starts_with('/'))
                })
            };
            if is_source {
                let start = found.get(1).map_or(0, |import| import.start());
                imports.push(Place {
                    path: path.to_string(),
                    line: text[..start].matches('\n').count() + 1,
                });
                break;
            }
        }
        if imports.len() == MAX_IMPORTS {
            break;
        }
    }
    imports
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{utils::tests::TempDir, validate::types_json::parse_types_json};
    use serde_json::json;

    #[test]
    fn finds_a_package_that_is_there_as_source_code_and_as_declarations() {
        let dir = TempDir::new();
        let root = dir.path().to_string_lossy().into_owned();
        let write = |name: &str, text: &str| {
            let path = dir.path().join(name);
            std::fs::create_dir_all(path.parent().unwrap()).unwrap();
            std::fs::write(&path, text).unwrap();
            format!("{root}/{name}")
        };
        write("libs/sdk/package.json", r#"{ "name": "@acme/sdk" }"#);
        let mut paths = vec![
            write("app/a.ts", "import { A } from '@acme/sdk/models/a';\n"),
            write(
                "app/b.ts",
                "import fs from 'fs';\nimport {\n  B,\n} from '@acme/sdk/src/models/b';\n",
            ),
            write("app/c.ts", "import '../libs/sdk/src/index';\n"),
            write("app/d.ts", "import '@acme/sdk/srcs';\n"),
        ];
        for i in 0..12 {
            paths.push(format!("{root}/libs/sdk/src/models/m{i}.ts"));
            paths.push(format!("{root}/libs/sdk/dist/types/models/m{i}.d.ts"));
            // this one only has declarations
            paths.push(format!("{root}/libs/other/dist/m{i}.d.ts"));
            paths.push(format!("{root}/node_modules/x/src/m{i}.ts"));
            paths.push(format!("{root}/node_modules/x/dist/m{i}.d.ts"));
            // and these are both written by hand
            paths.push(format!("{root}/libs/hand/src/m{i}.ts"));
            paths.push(format!("{root}/libs/hand/src/types/m{i}.d.ts"));
        }
        let once = paths.iter().map(String::as_str);
        let paths: Vec<&str> = once.clone().chain(once).collect();
        let types = parse_types_json(
            "types.json".into(),
            json!([
                { "id": 1, "recursionId": 0, "flags": ["Object"], "firstDeclaration": {
                    "path": format!("{root}/libs/sdk/src/models/m1.ts"),
                    "start": { "line": 1, "character": 1 }, "end": { "line": 2, "character": 1 } } },
                { "id": 2, "recursionId": 1, "flags": ["Object"] },
            ])
            .to_string()
            .as_bytes(),
        )
        .unwrap();

        let found = find_twice(&paths, &[], &types, &mut SourceFiles::default());

        assert_eq!(found.len(), 1, "{found:?}");
        let [twice] = &found[..] else { unreachable!() };
        assert_eq!(twice.path, format!("{root}/libs/sdk/src"));
        assert_eq!(twice.built, format!("{root}/libs/sdk/dist/types"));
        assert_eq!((twice.files, twice.types), (12, 1));
        assert_eq!(twice.imports.len(), 2);
        let imports: Vec<(&str, usize)> = twice
            .imports
            .iter()
            .map(|place| (place.path.rsplit('/').next().unwrap(), place.line))
            .collect();
        assert_eq!(imports, [("b.ts", 4), ("c.ts", 1)]);
    }
}
