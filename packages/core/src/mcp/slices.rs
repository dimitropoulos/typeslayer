//! The events of a trace as a tree: what the compiler was doing, and what that was a part of

use super::bench::Run;
use crate::source_files::{Place, SourceFiles};
use crate::validate::trace_json::{EventPhase, TRACE_JSON_FILENAME, TraceEvent, parse_trace_json};
use std::{collections::BTreeMap, fs::File, io::BufReader};

/// One thing that the compiler did. It has no duration if it's something that happened, like a limit that was hit.
pub struct Slice {
    pub event: TraceEvent,
    /// these are in microseconds, like in the trace
    pub start: f64,
    pub end: f64,
    /// the index of what it's a part of
    pub parent: Option<usize>,
    pub depth: usize,
}

impl Slice {
    pub fn ms(&self) -> f64 {
        (self.end - self.start) / 1000.0
    }

    /// The code that it's about. For a file as a whole there's no line.
    pub fn place(&self, sources: &mut SourceFiles) -> Option<(Place, Option<usize>)> {
        let whole = |path: &str| {
            let place = Place {
                path: path.to_string(),
                line: 0,
            };
            Some((place, None))
        };
        match &self.event {
            TraceEvent::CheckExpression { args, .. }
            | TraceEvent::CheckVariableDeclaration { args, .. }
            | TraceEvent::CheckDeferredNode { args, .. } => {
                let line = sources.line_at(&args.path, args.pos as usize).unwrap_or(0);
                let end = sources.line_of(&args.path, args.end as usize);
                let place = Place {
                    path: args.path.clone(),
                    line,
                };
                Some((place, end.map(|end| end.max(line))))
            }
            TraceEvent::CheckSourceFile { args, .. } => whole(&args.path),
            TraceEvent::CreateSourceFile { args, .. } | TraceEvent::BindSourceFile { args, .. } => {
                whole(&args.path)
            }
            TraceEvent::FindSourceFile { args, .. } => whole(&args.file_name),
            _ => None,
        }
    }
}

/// Reads the trace again. It isn't kept in memory, because it can be huge and most of the time nobody needs it anymore.
pub fn read_trace(run: &Run) -> Result<Vec<TraceEvent>, String> {
    let path = run.outputs_dir.join(TRACE_JSON_FILENAME);
    let file = File::open(&path).map_err(|_| {
        "The trace of this benchmark isn't there anymore. Call `benchmark` again.".to_string()
    })?;
    parse_trace_json(path, BufReader::new(file))
}

/// A slice and everything in it, while the tree is being built
struct Node {
    event: TraceEvent,
    start: f64,
    end: f64,
    children: Vec<Node>,
}

/// It goes by the order of the events and not only by their times. The clock can be so coarse, on Windows for example,
/// that one file ends at the same time as when something happens in it and the next file starts.
pub fn build(trace: &[TraceEvent]) -> Result<Vec<Slice>, String> {
    // for every thread, what has begun and not ended yet, and below that what isn't a part of anything
    let mut threads: BTreeMap<(u64, u64), Vec<Node>> = BTreeMap::new();
    for event in trace {
        if matches!(event, TraceEvent::TracingStartedInBrowser { .. }) {
            continue;
        }
        let common = event.common();
        let node = |end: f64| Node {
            event: event.clone(),
            start: common.ts,
            end,
            children: Vec::new(),
        };
        let open = threads
            .entry((common.pid, common.tid))
            .or_insert_with(|| vec![node(common.ts)]);
        let open_count = open.len();
        match event.ph() {
            EventPhase::Metadata => {}
            EventPhase::Begin => open.push(node(common.ts)),
            EventPhase::End => {
                // the first one isn't an event, so without another there's nothing that can end
                if let Some(mut ended) = open.pop_if(|_| open_count > 1) {
                    ended.end = common.ts;
                    add(open, ended);
                }
            }
            EventPhase::Instant => add(open, node(common.ts)),
            EventPhase::Complete => {
                let Some(duration) = event.dur() else {
                    continue;
                };
                // it's written when it ends, so what's in it was there already
                let mut whole = node(common.ts + duration);
                if let Some(around) = open.last_mut() {
                    let first = around
                        .children
                        .iter()
                        .rposition(|child| child.start < whole.start)
                        .map_or(0, |last_before| last_before + 1);
                    whole.children = around.children.split_off(first);
                }
                add(open, whole);
            }
        }
    }

    let mut slices = Vec::new();
    for open in threads.into_values() {
        // if something never ended, only what's in it is known
        let mut remaining: Vec<(Node, Option<usize>, usize)> = open
            .into_iter()
            .flat_map(|node| node.children)
            .map(|node| (node, None, 0))
            .rev()
            .collect();
        while let Some((node, parent, depth)) = remaining.pop() {
            let index = slices.len();
            slices.push(Slice {
                event: node.event,
                start: node.start,
                end: node.end,
                parent,
                depth,
            });
            let children = node.children.into_iter().rev();
            remaining.extend(children.map(|child| (child, Some(index), depth + 1)));
        }
    }
    Ok(slices)
}

fn add(open: &mut [Node], node: Node) {
    if let Some(around) = open.last_mut() {
        around.children.push(node);
    }
}

/// Where the compiler was at that moment: the smallest piece of code around it
pub fn code_around(slices: &[Slice], index: usize, sources: &mut SourceFiles) -> Option<Place> {
    let mut current = Some(index);
    while let Some(index) = current {
        if let Some((place, _)) = slices[index].place(sources) {
            return Some(place);
        }
        current = slices[index].parent;
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{Value, json};

    fn parents(trace: Value) -> Vec<(String, Option<usize>)> {
        let trace: Vec<TraceEvent> = serde_json::from_value(trace).unwrap();
        build(&trace)
            .unwrap()
            .iter()
            .map(|slice| (slice.event.name().to_string(), slice.parent))
            .collect()
    }

    fn check_file(ph: &str, ts: f64, path: &str) -> Value {
        json!({ "pid": 1, "tid": 2, "ph": ph, "cat": "check", "ts": ts, "name": "checkSourceFile", "args": { "checkerId": 0, "path": path } })
    }

    #[test]
    fn keeps_things_apart_that_happened_at_the_same_time() {
        let limit = json!({ "pid": 1, "tid": 2, "ph": "I", "cat": "checkTypes", "ts": 20.0, "name": "checkCrossProductUnion_DepthLimit", "s": "g", "args": { "checkerId": 0, "size": 1_000_000 } });
        let expression = json!({ "pid": 1, "tid": 2, "ph": "X", "cat": "check", "ts": 20.0, "dur": 15.0, "name": "checkExpression", "args": { "checkerId": 0, "kind": 1, "pos": 0, "end": 1, "path": "/b.ts" } });
        let trace = json!([
            check_file("B", 10.0, "/a.ts"),
            limit,
            check_file("E", 20.0, "/a.ts"),
            check_file("B", 20.0, "/b.ts"),
            limit,
            expression,
            check_file("E", 40.0, "/b.ts"),
        ]);
        let expected = [
            ("checkSourceFile", None),
            ("checkCrossProductUnion_DepthLimit", Some(0)),
            ("checkSourceFile", None),
            ("checkExpression", Some(2)),
            ("checkCrossProductUnion_DepthLimit", Some(3)),
        ];
        assert_eq!(
            parents(trace),
            expected.map(|(name, parent)| (name.to_string(), parent))
        );
    }
}
