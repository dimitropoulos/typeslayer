//! What only exists because of something else.
//!
//! In a graph where everything points to what it needs, A dominates B if every way from the start to B goes through A. So
//! without A, there's no B. It's what "retained size" means in a heap snapshot. Here it's about files that import each other
//! and about types that are made of each other.

/// A node, or [`NONE`]. These are half the size of a `usize`, and there can be millions of types.
type Node = u32;
const NONE: Node = Node::MAX;

/// Every node has at most one parent: the closest one that it can't exist without.
#[derive(Debug, Clone, Default)]
pub struct DominatorTree {
    parents: Vec<Node>,
    children: Vec<Vec<Node>>,
    /// parents come before their children
    order: Vec<Node>,
}

struct Walk {
    /// the nodes in the order in which they were found
    order: Vec<Node>,
    /// where a node is in there
    numbers: Vec<Node>,
    /// by number, and it's a number too
    found_from: Vec<Node>,
}

impl Walk {
    fn add(&mut self, node: Node, from: Node) {
        self.numbers[node as usize] = self.order.len() as Node;
        self.order.push(node);
        self.found_from.push(from);
    }
}

/// Goes through the graph depth first, from an extra node that points to all of the `starts`. That one is number 0.
fn walk(edges: &[Vec<Node>], starts: &[Node]) -> Walk {
    let mut walk = Walk {
        order: vec![NONE],
        numbers: vec![NONE; edges.len()],
        found_from: vec![0],
    };
    let mut stack: Vec<(Node, usize)> = Vec::new();
    for start in starts {
        if walk.numbers[*start as usize] != NONE {
            continue;
        }
        walk.add(*start, 0);
        stack.push((*start, 0));
        while let Some((node, next)) = stack.last_mut() {
            let Some(target) = edges[*node as usize].get(*next).copied() else {
                stack.pop();
                continue;
            };
            *next += 1;
            if walk.numbers[target as usize] == NONE {
                let from = walk.numbers[*node as usize];
                walk.add(target, from);
                stack.push((target, 0));
            }
        }
    }
    walk
}

/// Whether there's a way to each of the nodes, from the `starts` and without the ones that are `skipped`
pub fn reachable(
    edges: &[Vec<Node>],
    starts: &[Node],
    is_skipped: impl Fn(Node) -> bool,
) -> Vec<bool> {
    let mut found = vec![false; edges.len()];
    let mut stack: Vec<Node> = Vec::new();
    let mut visit = |node: Node, stack: &mut Vec<Node>| {
        if !found[node as usize] && !is_skipped(node) {
            found[node as usize] = true;
            stack.push(node);
        }
    };
    for start in starts {
        visit(*start, &mut stack);
    }
    while let Some(node) = stack.pop() {
        for target in &edges[node as usize] {
            visit(*target, &mut stack);
        }
    }
    found
}

/// Nodes in the order in which a walk through all of the graph is done with them
fn finished_order(edges: &[Vec<Node>]) -> Vec<Node> {
    let mut finished = Vec::with_capacity(edges.len());
    let mut is_known = vec![false; edges.len()];
    let mut stack: Vec<(Node, usize)> = Vec::new();
    for start in 0..edges.len() as Node {
        if std::mem::replace(&mut is_known[start as usize], true) {
            continue;
        }
        stack.push((start, 0));
        while let Some((node, next)) = stack.last_mut() {
            match edges[*node as usize].get(*next).copied() {
                Some(target) => {
                    *next += 1;
                    if !std::mem::replace(&mut is_known[target as usize], true) {
                        stack.push((target, 0));
                    }
                }
                None => {
                    finished.push(*node);
                    stack.pop();
                }
            }
        }
    }
    finished
}

/// The `starts`, and what's needed to get to every node: the ones that nothing points to, and one out of every circle that
/// nothing outside of it points to.
fn all_starts(edges: &[Vec<Node>], starts: &[Node]) -> Vec<Node> {
    let mut starts = starts.to_vec();
    let mut found = reachable(edges, &starts, |_| false);
    // whatever points to something is done later than that
    for node in finished_order(edges).into_iter().rev() {
        if found[node as usize] {
            continue;
        }
        starts.push(node);
        let mut stack = vec![node];
        found[node as usize] = true;
        while let Some(node) = stack.pop() {
            for target in &edges[node as usize] {
                if !std::mem::replace(&mut found[*target as usize], true) {
                    stack.push(*target);
                }
            }
        }
    }
    starts
}

/// The number with the lowest semidominator on the way up from `number`. Shortens that way for the next time.
fn lowest(
    number: Node,
    ancestors: &mut [Node],
    labels: &mut [Node],
    semis: &[Node],
    path: &mut Vec<Node>,
) -> Node {
    if ancestors[number as usize] == NONE {
        return number;
    }
    path.clear();
    let mut current = number;
    while ancestors[ancestors[current as usize] as usize] != NONE {
        path.push(current);
        current = ancestors[current as usize];
    }
    while let Some(below) = path.pop() {
        let above = ancestors[below as usize];
        if semis[labels[above as usize] as usize] < semis[labels[below as usize] as usize] {
            labels[below as usize] = labels[above as usize];
        }
        ancestors[below as usize] = ancestors[above as usize];
    }
    labels[number as usize]
}

impl DominatorTree {
    /// `edges` has what every node points to. The `starts` don't need anything else to be there. If there are nodes that
    /// can't be reached from those, then some of them become starts as well.
    ///
    /// This is the Semi-NCA algorithm, by Georgiadis and Tarjan.
    pub fn new(edges: &[Vec<Node>], starts: &[Node]) -> Self {
        let starts = all_starts(edges, starts);
        let Walk {
            order,
            numbers,
            found_from,
        } = walk(edges, &starts);

        // from here on everything is a number: the place in `order`
        let count = order.len();
        let mut sources: Vec<Vec<Node>> = vec![Vec::new(); count];
        for (node, targets) in edges.iter().enumerate() {
            for target in targets {
                sources[numbers[*target as usize] as usize].push(numbers[node]);
            }
        }
        for start in &starts {
            sources[numbers[*start as usize] as usize].push(0);
        }

        let mut semis: Vec<Node> = (0..count as Node).collect();
        let mut labels = semis.clone();
        let mut ancestors = vec![NONE; count];
        let mut path = Vec::new();
        for number in (1..count).rev() {
            for source in std::mem::take(&mut sources[number]) {
                let best = lowest(source, &mut ancestors, &mut labels, &semis, &mut path);
                semis[number] = semis[number].min(semis[best as usize]);
            }
            ancestors[number] = found_from[number];
        }

        let mut dominators = found_from;
        for number in 1..count {
            while dominators[number] > semis[number] {
                dominators[number] = dominators[dominators[number] as usize];
            }
        }

        let mut tree = Self {
            parents: vec![NONE; edges.len()],
            children: vec![Vec::new(); edges.len()],
            order: order[1..].to_vec(),
        };
        for number in 1..count {
            let node = order[number];
            let parent = order[dominators[number] as usize];
            tree.parents[node as usize] = parent;
            if parent != NONE {
                tree.children[parent as usize].push(node);
            }
        }
        tree
    }

    /// The closest one that this can't exist without. `None` if it can.
    pub fn parent(&self, node: usize) -> Option<usize> {
        self.parents
            .get(node)
            .filter(|parent| **parent != NONE)
            .map(|parent| *parent as usize)
    }

    /// All of those, the closest one first
    pub fn ancestors(&self, node: usize) -> impl Iterator<Item = usize> {
        std::iter::successors(self.parent(node), |node| self.parent(*node))
    }

    pub fn children(&self, node: usize) -> impl ExactSizeIterator<Item = usize> {
        self.children
            .get(node)
            .map_or(&[][..], Vec::as_slice)
            .iter()
            .map(|child| *child as usize)
    }

    /// For every node, the sum of its own weight and the weights of everything that wouldn't be there without it
    pub fn totals<T: Copy + std::ops::AddAssign>(&self, weights: &[T]) -> Vec<T> {
        let mut totals = weights.to_vec();
        for node in self.order.iter().rev() {
            if let Some(parent) = self.parent(*node as usize) {
                let total = totals[*node as usize];
                totals[parent] += total;
            }
        }
        totals
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// What it means, without being clever
    fn without(edges: &[Vec<Node>], starts: &[Node], gone: usize) -> Vec<usize> {
        let found = reachable(edges, starts, |node| node as usize == gone);
        (0..edges.len()).filter(|node| !found[*node]).collect()
    }

    fn below(tree: &DominatorTree, node: usize) -> Vec<usize> {
        let mut found = vec![node];
        let mut index = 0;
        while let Some(node) = found.get(index) {
            found.extend(tree.children(*node));
            index += 1;
        }
        found.sort_unstable();
        found
    }

    #[test]
    fn finds_what_is_only_there_because_of_something() {
        // 0 → 1 → 2 → 3, and 0 → 4 → 3
        let edges = vec![vec![1, 4], vec![2], vec![3], vec![], vec![3]];
        let tree = DominatorTree::new(&edges, &[0]);
        assert_eq!(below(&tree, 1), [1, 2]);
        assert_eq!(tree.parent(3), Some(0), "there are two ways to it");
        assert_eq!(tree.parent(0), None);
        assert_eq!(tree.ancestors(2).collect::<Vec<_>>(), [1, 0]);
        assert_eq!(tree.totals(&[1, 1, 1, 1, 1]), [5, 2, 1, 1, 1]);
    }

    #[test]
    fn starts_somewhere_in_a_circle_that_nothing_points_to() {
        // 1 ⇄ 2 → 0, and nobody said where it starts
        let edges = vec![vec![], vec![2], vec![1, 0]];
        let tree = DominatorTree::new(&edges, &[]);
        assert!(tree.ancestors(0).any(|node| node == 2));
        let first: Vec<usize> = (0..3).filter(|node| tree.parent(*node).is_none()).collect();
        assert_eq!(first.len(), 1, "one start is enough: {first:?}");
        assert_ne!(first, [0]);

        assert!(DominatorTree::new(&[], &[]).totals::<usize>(&[]).is_empty());
    }

    #[test]
    fn is_the_same_as_removing_every_node_and_looking_what_is_left() {
        // a random number generator that always does the same
        let mut seed: u64 = 0x5EED;
        let mut random = |max: usize| {
            seed ^= seed << 13;
            seed ^= seed >> 7;
            seed ^= seed << 17;
            (seed % max as u64) as usize
        };
        for _ in 0..400 {
            let count = 1 + random(24);
            let mut edges = vec![Vec::new(); count];
            for _ in 0..random(count * 3) {
                edges[random(count)].push(random(count) as Node);
            }
            let starts = all_starts(&edges, &[random(count) as Node]);
            let tree = DominatorTree::new(&edges, &starts);
            let sizes = tree.totals(&vec![1; count]);
            for node in 0..count {
                let expected = without(&edges, &starts, node);
                assert_eq!(below(&tree, node), expected, "{node} in {edges:?}");
                assert_eq!(sizes[node], expected.len());
            }
        }
    }

    #[test]
    fn can_go_very_deep() {
        let count = 300_000;
        let edges: Vec<Vec<Node>> = (0..count)
            .map(|node| {
                if node + 1 < count {
                    vec![node as Node + 1]
                } else {
                    vec![]
                }
            })
            .collect();
        let sizes = DominatorTree::new(&edges, &[0]).totals(&vec![1_usize; count]);
        assert_eq!((sizes[0], sizes[count - 1]), (count, 1));
    }
}
