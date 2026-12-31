use crate::{
    analyze_trace::types::{HotSpot, RelatedType},
    source_files::SourceFiles,
    validate::{
        json_array::{Item, JsonArray},
        types_json::{ResolvedType, TYPES_JSON_FILENAME},
    },
};
use std::{
    collections::{BTreeMap, BTreeSet, HashMap},
    fs::File,
    io::{Read, Seek, SeekFrom},
    path::{Path, PathBuf},
};

/// How far to go from a type that's in a hot spot to what it's made of. Everything is related to almost everything else
/// through types like `Window`, so without a limit this would be most of the file.
const MAX_DEPTH: usize = 2;
/// Of every checker, for a union with thousands of members
const MAX_TYPES: usize = 1_000;
/// A type that's written out can be megabytes
const MAX_DISPLAY: usize = 4_000;

/// The types that are in the hot spots, and the ones that those are made of
pub fn find_related_types(
    dir: &Path,
    hot_spots: &[HotSpot],
    real_paths: &HashMap<String, String>,
) -> Result<Vec<RelatedType>, String> {
    let mut ids_by_checker = BTreeMap::new();
    collect_ids(hot_spots, &mut ids_by_checker);

    let mut related = Vec::new();
    let mut sources = SourceFiles::default();
    for (checker_id, ids) in ids_by_checker {
        for mut resolved_type in read_types(&types_file(dir, checker_id), ids)? {
            // the compiler writes these in lowercase
            let locations = [
                &mut resolved_type.first_declaration,
                &mut resolved_type.reference_location,
                &mut resolved_type.destructuring_pattern,
            ];
            for location in locations.into_iter().flatten() {
                if let Some(path) = real_paths.get(&location.path) {
                    location.path.clone_from(path);
                }
            }
            resolved_type.restore_lines(&mut sources);
            if let Some(display) = &mut resolved_type.display
                && let Some((end, _)) = display.char_indices().nth(MAX_DISPLAY)
            {
                display.truncate(end);
                display.push('…');
            }
            related.push(RelatedType {
                checker_id,
                resolved_type,
            });
        }
    }
    Ok(related)
}

/// It's just one if TypeSlayer has put the types of all checkers together
fn types_file(dir: &Path, checker_id: u64) -> PathBuf {
    let of_checker = dir.join(format!("types_{checker_id}.json"));
    if of_checker.exists() {
        of_checker
    } else {
        dir.join(TYPES_JSON_FILENAME)
    }
}

fn collect_ids(hot_spots: &[HotSpot], ids: &mut BTreeMap<u64, BTreeSet<usize>>) {
    for hot_spot in hot_spots {
        if let (Some(checker_id), Some(types)) = (hot_spot.checker_id, &hot_spot.types) {
            let types = types.iter().filter_map(|id| usize::try_from(*id).ok());
            ids.entry(checker_id).or_default().extend(types);
        }
        collect_ids(&hot_spot.children, ids);
    }
}

/// Only these types and what they're made of, because the file can be too large to have all of it in memory.
fn read_types(path: &Path, ids: BTreeSet<usize>) -> Result<Vec<ResolvedType>, String> {
    let name = path
        .file_name()
        .unwrap_or_default()
        .to_string_lossy()
        .into_owned();
    let failed = |e: String| format!("{name} {e}");
    let mut file = File::open(path).map_err(|e| failed(format!("could not be read: {e}")))?;

    // where every type is, by its position in the file. That's what an id is, and they start at 1.
    let mut places: Vec<(u64, usize)> = Vec::new();
    let mut array = JsonArray::new(&file);
    while let Item::Object(offset, item) = array.next_item().map_err(failed)? {
        places.push((offset, item.len()));
    }

    let mut found: BTreeMap<usize, ResolvedType> = BTreeMap::new();
    let mut next = ids;
    for _ in 0..=MAX_DEPTH {
        let mut after = BTreeSet::new();
        for id in next {
            if found.len() == MAX_TYPES {
                break;
            }
            if found.contains_key(&id) {
                continue;
            }
            let Some((offset, length)) = id.checked_sub(1).and_then(|index| places.get(index))
            else {
                continue;
            };
            let mut json = vec![0; *length];
            file.seek(SeekFrom::Start(*offset))
                .and_then(|_| file.read_exact(&mut json))
                .map_err(|e| failed(format!("could not be read: {e}")))?;
            let resolved_type: ResolvedType = serde_json::from_slice(&json)
                .map_err(|e| failed(format!("has a type that could not be parsed: {e}")))?;
            after.extend(
                resolved_type
                    .get_relationships()
                    .into_iter()
                    .map(|relation| relation.target),
            );
            found.insert(id, resolved_type);
        }
        next = after;
    }
    Ok(found.into_values().collect())
}
