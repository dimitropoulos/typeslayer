//! What hangs on a type: all the others that are built with it, directly or through other types. None of those could be what
//! they are without it.
//!
//! The other lists only count what refers to a type directly. A small type can be the reason for thousands of others that
//! way without being at the top of any of those.
//!
//! All types of one declaration count as one here: a generic type can have thousands of versions, and it's the declaration
//! that someone can change.

use crate::{
    dominators::DominatorTree,
    mcp::insights::{Declaration, group_by_declaration},
    source_files::{Place, SourceFiles},
    validate::{
        types_json::{Flag, TypesJsonSchema},
        utils::TypeId,
    },
};
use regex::Regex;
use serde::Serialize;
use std::{collections::HashMap, sync::LazyLock};

/// It only takes a moment for all projects that this was tried with, but in theory it's quadratic.
const MAX_VISITS: usize = 1_000_000_000;

/// All types of a declaration, or one that isn't declared anywhere
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LoadBearing {
    /// The first type of it, to look it up with
    pub id: TypeId,
    /// `None` if it isn't declared anywhere
    pub name: Option<String>,
    pub path: Option<String>,
    pub line: Option<usize>,
    /// How many types it is by itself: all of its versions, and the parts that are written in it
    pub own: usize,
    /// How many others are built with it
    pub hanging: usize,
    /// What a type parameter belongs to, because the name of that alone says nothing: `NonNullable` for its `T`
    pub owner: Option<String>,
}

/// What's declared on a line, if a type parameter can be a part of it
fn declared_in(line: &str) -> Option<&str> {
    static DECLARATION: LazyLock<Regex> = LazyLock::new(|| {
        Regex::new(r"\b(?:type|interface|class|function)\s+([\w$]+)\s*<").expect("a valid pattern")
    });
    Some(DECLARATION.captures(line)?.get(1)?.as_str())
}

/// A part of what hangs on a type. Every type is in there once, so the parts add up.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Branch {
    pub id: TypeId,
    pub name: Option<String>,
    pub path: Option<String>,
    pub line: Option<usize>,
    /// How many types of this declaration are built with the one that it's about
    pub own: usize,
    /// How many others are only built with that one because of these
    pub hanging: usize,
    /// The largest of those
    pub branches: Vec<Branch>,
    /// What's left out of `branches`: how many declarations, and how many types those are with what hangs on them
    pub others: Others,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Others {
    pub branches: usize,
    pub types: usize,
}

#[derive(Debug)]
pub struct TypeUsers {
    declarations: Vec<Declaration>,
    /// by the id of a type
    by_type: Vec<Option<u32>>,
    /// by declaration
    types_of: Vec<Vec<u32>>,
    /// by the id of a type: which ones are made of it
    users: Vec<Vec<u32>>,
}

/// To find everything that hangs on something, many times
struct Walk {
    seen: Vec<u32>,
    round: u32,
    stack: Vec<u32>,
}

impl Walk {
    fn new(types: usize) -> Self {
        Self {
            seen: vec![0; types],
            round: 0,
            stack: Vec::new(),
        }
    }

    /// Calls `found` with each of them once, but not with the `starts`
    fn run(&mut self, users: &[Vec<u32>], starts: &[u32], mut found: impl FnMut(u32)) {
        self.round += 1;
        for start in starts {
            self.seen[*start as usize] = self.round;
        }
        self.stack.extend(starts);
        while let Some(id) = self.stack.pop() {
            for user in &users[id as usize] {
                if self.seen[*user as usize] != self.round {
                    self.seen[*user as usize] = self.round;
                    self.stack.push(*user);
                    found(*user);
                }
            }
        }
    }
}

impl TypeUsers {
    pub fn new(types: &TypesJsonSchema) -> Self {
        let declared = group_by_declaration(types);
        let mut types_of = vec![Vec::new(); declared.declarations.len()];
        let mut users = vec![Vec::new(); types.len()];
        for (id, t) in types.iter().enumerate() {
            if let Some(declaration) = declared.by_type[id] {
                types_of[declaration as usize].push(id as u32);
            }
            for relation in t.get_relationships() {
                if let Some(users) = users.get_mut(relation.target)
                    && users.last() != Some(&(id as u32))
                {
                    users.push(id as u32);
                }
            }
        }
        Self {
            declarations: declared.declarations,
            by_type: declared.by_type,
            types_of,
            users,
        }
    }

    fn describe(&self, declaration: usize, hanging: usize) -> LoadBearing {
        let Declaration {
            name,
            place: Place { path, line },
            ..
        } = &self.declarations[declaration];
        let types = &self.types_of[declaration];
        LoadBearing {
            id: types[0] as TypeId,
            name: Some(name.clone()),
            path: Some(path.clone()),
            line: Some(*line),
            own: types.len(),
            hanging,
            owner: None,
        }
    }

    /// Finds out what the type parameters belong to. It has to look into the files for that.
    pub fn find_owners(ranking: &mut [LoadBearing], types: &TypesJsonSchema) {
        let mut sources = SourceFiles::default();
        for entry in ranking {
            let is_parameter = types
                .get(entry.id)
                .is_some_and(|t| t.flags.contains(&Flag::TypeParameter));
            if let (true, Some(path), Some(line)) = (is_parameter, &entry.path, entry.line) {
                let place = Place {
                    path: path.clone(),
                    line,
                };
                entry.owner = sources
                    .line(&place)
                    .and_then(|line| declared_in(&line).map(str::to_string));
            }
        }
    }

    /// The declarations that the most others hang on, and how many there are that anything hangs on
    pub fn ranking(&self, limit: usize) -> (Vec<LoadBearing>, usize) {
        let mut order: Vec<usize> = (0..self.declarations.len()).collect();
        // so that it's the least interesting ones that are left out, if there are too many
        order.sort_by_cached_key(|declaration| {
            let types = &self.types_of[*declaration];
            let direct: usize = types.iter().map(|id| self.users[*id as usize].len()).sum();
            std::cmp::Reverse(direct)
        });
        let mut walk = Walk::new(self.users.len());
        let mut visits = 0;
        let mut found: Vec<(usize, usize)> = Vec::new();
        for declaration in order {
            let mut hanging = 0;
            walk.run(&self.users, &self.types_of[declaration], |_| hanging += 1);
            if hanging > 0 {
                found.push((declaration, hanging));
            }
            visits += hanging;
            if visits > MAX_VISITS {
                break;
            }
        }
        found.sort_unstable_by_key(|(declaration, hanging)| {
            (std::cmp::Reverse(*hanging), *declaration)
        });
        let count = found.len();
        found.truncate(limit);
        let ranking = found
            .into_iter()
            .map(|(declaration, hanging)| self.describe(declaration, hanging))
            .collect();
        (ranking, count)
    }

    /// The types of the same declaration, or only this one if it isn't declared anywhere
    fn versions_of(&self, id: TypeId) -> Vec<u32> {
        match self.by_type.get(id) {
            Some(Some(declaration)) => self.types_of[*declaration as usize].clone(),
            Some(None) if id > 0 => vec![id as u32],
            _ => Vec::new(),
        }
    }

    /// Everything that hangs on the declaration of a type, as a tree: `depth` levels of it, with the largest `limit` of each
    pub fn tree(&self, id: TypeId, depth: usize, limit: usize) -> Option<Branch> {
        let starts = self.versions_of(id);
        if starts.is_empty() {
            return None;
        }
        // only this part of the graph
        let mut found: Vec<u32> = Vec::new();
        Walk::new(self.users.len()).run(&self.users, &starts, |id| found.push(id));
        found.sort_unstable();
        let numbers: HashMap<u32, u32> = found
            .iter()
            .enumerate()
            .map(|(number, id)| (*id, number as u32))
            .collect();
        let known = |ids: &[u32]| -> Vec<u32> {
            ids.iter()
                .filter_map(|id| numbers.get(id).copied())
                .collect()
        };
        let edges: Vec<Vec<u32>> = found
            .iter()
            .map(|id| known(&self.users[*id as usize]))
            .collect();
        let direct: Vec<u32> = starts
            .iter()
            .flat_map(|id| known(&self.users[*id as usize]))
            .collect();
        let tree = DominatorTree::new(&edges, &direct);
        let part = Part {
            users: self,
            totals: tree.totals(&vec![1_usize; found.len()]),
            tree,
            found,
            limit,
        };
        // without a parent there's more than one way to it, or it's a direct one
        let top = (0..part.found.len()).filter(|number| part.tree.parent(*number).is_none());
        let (branches, others) = part.branches(top.collect(), depth);
        Some(part.branch(starts[0], starts.len(), part.found.len(), branches, others))
    }
}

/// What hangs on one declaration. Everything in here is a number: the place in `found`.
struct Part<'a> {
    users: &'a TypeUsers,
    found: Vec<u32>,
    tree: DominatorTree,
    totals: Vec<usize>,
    limit: usize,
}

impl Part<'_> {
    fn branch(
        &self,
        id: u32,
        own: usize,
        hanging: usize,
        branches: Vec<Branch>,
        others: Others,
    ) -> Branch {
        let declaration = self.users.by_type[id as usize]
            .map(|declaration| &self.users.declarations[declaration as usize]);
        Branch {
            id: id as TypeId,
            name: declaration.map(|declaration| declaration.name.clone()),
            path: declaration.map(|declaration| declaration.place.path.clone()),
            line: declaration.map(|declaration| declaration.place.line),
            own,
            hanging,
            branches,
            others,
        }
    }

    /// Puts the types of the same declaration together
    fn branches(&self, numbers: Vec<usize>, depth: usize) -> (Vec<Branch>, Others) {
        let mut groups: HashMap<Result<u32, u32>, (usize, Vec<usize>)> = HashMap::new();
        for number in numbers {
            let id = self.found[number];
            // the ones without a declaration are on their own
            let key = self.users.by_type[id as usize].ok_or(id);
            let (total, numbers) = groups.entry(key).or_default();
            *total += self.totals[number];
            numbers.push(number);
        }
        let mut groups: Vec<(usize, Vec<usize>)> = groups.into_values().collect();
        groups.sort_unstable_by_key(|(total, numbers)| (std::cmp::Reverse(*total), numbers[0]));
        let left_out = groups.split_off(if depth == 0 {
            0
        } else {
            groups.len().min(self.limit)
        });
        let others = Others {
            branches: left_out.len(),
            types: left_out.iter().map(|(total, _)| total).sum(),
        };
        let branches = groups
            .into_iter()
            .map(|(total, numbers)| {
                let below = numbers
                    .iter()
                    .flat_map(|number| self.tree.children(*number));
                let (branches, others) = self.branches(below.collect(), depth - 1);
                let own = numbers.len();
                self.branch(self.found[numbers[0]], own, total - own, branches, others)
            })
            .collect();
        (branches, others)
    }
}

#[cfg(test)]
pub mod tests {
    use super::*;
    use crate::validate::types_json::parse_types_json;
    use serde_json::json;

    pub fn types() -> TypesJsonSchema {
        let declared = |line: usize, end: usize| json!({ "path": "/repo/a.ts", "start": { "line": line, "character": 1 }, "end": { "line": end, "character": 9 } });
        let json = json!([
            { "id": 1, "intrinsicName": "string", "recursionId": 0, "flags": ["String"] },
            // interface Loot
            { "id": 2, "symbolName": "Loot", "recursionId": 1, "firstDeclaration": declared(1, 1), "flags": ["Object"] },
            // type Box<T>, and two versions of it
            { "id": 3, "symbolName": "Box", "recursionId": 2, "firstDeclaration": declared(2, 4), "flags": ["Object"] },
            { "id": 4, "symbolName": "Box", "recursionId": 2, "instantiatedType": 3, "typeArguments": [2], "firstDeclaration": declared(2, 4), "flags": ["Object"] },
            { "id": 5, "symbolName": "Box", "recursionId": 2, "instantiatedType": 3, "typeArguments": [1], "firstDeclaration": declared(2, 4), "flags": ["Object"] },
            // Box<Loot> | string, and an array of that
            { "id": 6, "unionTypes": [1, 4], "recursionId": 3, "flags": ["Union"], "display": "string | Box<Loot>" },
            { "id": 7, "symbolName": "Array", "recursionId": 4, "typeArguments": [6], "firstDeclaration": declared(9, 9), "flags": ["Object"] },
            // Loot | Box<string>
            { "id": 8, "unionTypes": [2, 5], "recursionId": 5, "flags": ["Union"], "display": "Loot | Box<string>" },
        ]);
        parse_types_json("types.json".into(), json.to_string().as_bytes()).unwrap()
    }

    #[test]
    fn finds_what_hangs_on_a_declaration() {
        let users = TypeUsers::new(&types());
        let (ranking, count) = users.ranking(10);
        let shown: Vec<_> = ranking
            .iter()
            .map(|entry| (entry.name.as_deref().unwrap(), entry.own, entry.hanging))
            .collect();
        // 4, 6, 7 and 8 have a `Loot` in them. 5 is another version of `Box`, and that doesn't.
        assert_eq!(shown, [("Loot", 1, 4), ("Box", 3, 3)]);
        assert_eq!(count, 2, "nothing hangs on the array");
        assert_eq!(users.ranking(1).0.len(), 1);
    }

    #[test]
    fn finds_what_a_type_parameter_belongs_to() {
        for (line, owner) in [
            ("type NonNullable<T> = T & {};", Some("NonNullable")),
            ("export interface Box<in out T> {", Some("Box")),
            ("  map<U>(callback: (value: T) => U): U[];", None),
            ("  T extends object,", None),
        ] {
            assert_eq!(declared_in(line), owner, "{line}");
        }
    }

    #[test]
    fn makes_a_tree_of_it_that_adds_up() {
        let users = TypeUsers::new(&types());
        let tree = users.tree(2, 5, 10).unwrap();
        assert_eq!(
            (tree.name.as_deref(), tree.own, tree.hanging),
            (Some("Loot"), 1, 4)
        );
        let [boxes, union] = tree.branches.as_slice() else {
            panic!("{tree:#?}");
        };
        assert_eq!(
            (boxes.name.as_deref(), boxes.own, boxes.hanging),
            (Some("Box"), 1, 2)
        );
        assert_eq!(
            (union.id, union.name.as_deref(), union.own, union.hanging),
            (8, None, 1, 0)
        );
        assert_eq!(boxes.branches[0].id, 6);
        assert_eq!(boxes.branches[0].branches[0].id, 7);

        // the versions of a generic type are one
        let tree = users.tree(5, 5, 10).unwrap();
        assert_eq!((tree.id, tree.own, tree.hanging), (3, 3, 3));

        let tree = users.tree(2, 1, 1).unwrap();
        assert_eq!(
            tree.others,
            Others {
                branches: 1,
                types: 1
            }
        );
        assert_eq!(
            tree.branches[0].others,
            Others {
                branches: 1,
                types: 2
            }
        );
        assert!(users.tree(7, 5, 10).unwrap().branches.is_empty());
        assert_eq!(users.tree(0, 5, 10), None);
        assert_eq!(users.tree(99, 5, 10), None);
    }
}
