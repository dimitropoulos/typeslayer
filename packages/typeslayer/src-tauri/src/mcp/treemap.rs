//! The Treemap of the app, in words: how long it took to check every directory and file

use super::{
    bench::Run,
    insights::FileCost,
    report::{Paths, count, duration, percent},
};
use std::{
    collections::{BTreeMap, BinaryHeap},
    fmt::Write,
};

const DEFAULT_LIMIT: usize = 60;
const MAX_LIMIT: usize = 500;
/// Of the whole. What's smaller than this is only shown when there's nothing else.
const MIN_SHARE: f64 = 0.005;

#[derive(Default)]
struct Node {
    ms: f64,
    files: usize,
    children: BTreeMap<String, Node>,
}

impl Node {
    fn add(&mut self, parts: &[&str], ms: f64) {
        self.ms += ms;
        self.files += 1;
        if let [first, rest @ ..] = parts {
            self.children
                .entry(first.to_string())
                .or_default()
                .add(rest, ms);
        }
    }

    /// Directories with nothing but another directory in them are one line
    fn collapse(&mut self) {
        for (mut name, mut node) in std::mem::take(&mut self.children) {
            while node.children.len() == 1 {
                let Some((child_name, child)) = node.children.pop_first() else {
                    break;
                };
                name = format!("{name}/{child_name}");
                node = child;
            }
            node.collapse();
            self.children.insert(name, node);
        }
    }

    fn sorted(&self) -> Vec<(&String, &Node)> {
        let mut children: Vec<_> = self.children.iter().collect();
        children.sort_by(|a, b| b.1.ms.total_cmp(&a.1.ms));
        children
    }
}

/// `limit` is how many lines to show. The ones that took the most time are the ones that get shown.
pub fn treemap(
    run: &Run,
    directory: Option<&str>,
    limit: Option<usize>,
    paths: &Paths,
) -> Result<String, String> {
    let limit = limit.unwrap_or(DEFAULT_LIMIT).clamp(1, MAX_LIMIT);
    let directory = directory
        .map(|directory| paths.show(directory.trim().trim_end_matches(['/', '\\'])))
        .map(|directory| directory.trim_start_matches("./").replace('\\', "/"))
        .filter(|directory| !directory.is_empty() && directory != ".");
    let files: Vec<(String, &FileCost)> = run
        .insights
        .files
        .iter()
        .map(|file| (paths.show(&file.path), file))
        .collect();
    let everything: f64 = files.iter().map(|(_, file)| file.ms).sum();

    let mut root = Node::default();
    for (path, file) in &files {
        let inside = match &directory {
            Some(directory) => match path.strip_prefix(directory.as_str()) {
                Some(rest) if rest.starts_with('/') => &rest[1..],
                // a file is fine too
                Some("") => path.as_str(),
                _ => continue,
            },
            None => path.as_str(),
        };
        // an absolute path is one that's outside of where the agent works
        let is_absolute = inside.starts_with('/');
        let mut parts: Vec<&str> = inside.split('/').filter(|part| !part.is_empty()).collect();
        let first = format!("/{}", parts.first().copied().unwrap_or_default());
        if is_absolute && !parts.is_empty() {
            parts[0] = &first;
        }
        root.add(&parts, file.ms);
    }
    if root.files == 0 {
        return Err(format!(
            "None of the files in benchmark {} are in `{}`. Leave out `directory` to see where they are.",
            run.number,
            directory.unwrap_or_default()
        ));
    }
    root.collapse();

    // Open the largest ones first, for as long as there's room
    struct Closed<'a>(&'a Node);
    impl PartialEq for Closed<'_> {
        fn eq(&self, other: &Self) -> bool {
            self.cmp(other).is_eq()
        }
    }
    impl Eq for Closed<'_> {}
    impl PartialOrd for Closed<'_> {
        fn partial_cmp(&self, other: &Self) -> Option<std::cmp::Ordering> {
            Some(self.cmp(other))
        }
    }
    impl Ord for Closed<'_> {
        fn cmp(&self, other: &Self) -> std::cmp::Ordering {
            self.0.ms.total_cmp(&other.0.ms)
        }
    }
    let smallest = root.ms * MIN_SHARE;
    let mut shown: std::collections::HashSet<*const Node> = std::collections::HashSet::new();
    let mut room = limit;
    let mut heap = BinaryHeap::from([Closed(&root)]);
    while let Some(Closed(node)) = heap.pop() {
        for (index, (_, child)) in node.sorted().into_iter().enumerate() {
            if room == 0 || (index > 0 && child.ms < smallest) {
                break;
            }
            room -= 1;
            shown.insert(child);
            if !child.children.is_empty() {
                heap.push(Closed(child));
            }
        }
    }

    fn write(
        out: &mut String,
        node: &Node,
        depth: usize,
        shown: &std::collections::HashSet<*const Node>,
        everything: f64,
    ) {
        let indent = "  ".repeat(depth);
        let mut rest = Node::default();
        let mut is_open = false;
        for (name, child) in node.sorted() {
            if !shown.contains(&std::ptr::from_ref(child)) {
                rest.ms += child.ms;
                rest.files += child.files;
                continue;
            }
            is_open = true;
            let share = percent(child.ms, everything);
            let time = duration(child.ms);
            if child.children.is_empty() {
                let _ = writeln!(out, "{indent}- {share} {time} {name}");
            } else {
                let files = count(child.files as u64);
                let _ = writeln!(out, "{indent}- {share} {time} **{name}/** ({files} files)");
                write(out, child, depth + 1, shown, everything);
            }
        }
        if is_open && rest.files > 0 {
            let _ = writeln!(
                out,
                "{indent}- {} {} … {} more file{}",
                percent(rest.ms, everything),
                duration(rest.ms),
                count(rest.files as u64),
                if rest.files == 1 { "" } else { "s" }
            );
        }
    }
    let mut out = format!(
        "# Treemap of benchmark {}{}\n\n{} files took {} to check{}. This is from the run with a trace, which is slower than normal, so the percentages say more than the times.\n\n",
        run.number,
        directory
            .as_ref()
            .map_or(String::new(), |directory| format!(": {directory}")),
        count(root.files as u64),
        duration(root.ms),
        match directory {
            Some(_) => format!(", {} of the project", percent(root.ms, everything)),
            None => String::new(),
        }
    );
    write(&mut out, &root, 0, &shown, everything);
    out += "\nUse `directory` to see more of one of these, and `inspect` to see what's slow in a file.\n";
    Ok(out)
}
