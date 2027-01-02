//! How many types the compiler made while it checked a file or a piece of code. No event says that, but it numbers them in the
//! order that they're made. So the largest id that was seen before, and after, says how many there are in between.

use crate::validate::trace_json::{EventPhase, TraceEvent};
use std::{cmp::Reverse, collections::HashMap};

/// Every checker has its own thread, and its own ids
type Thread = (u64, u64);

pub struct TypesMade(HashMap<Thread, Vec<(f64, usize)>>);

impl TypesMade {
    pub fn new(trace: &[TraceEvent]) -> Self {
        let mut seen: HashMap<Thread, Vec<(f64, usize)>> = HashMap::new();
        for event in trace {
            let ids = match event {
                TraceEvent::StructuredTypeRelatedTo { args, .. } => {
                    [args.source_id, args.target_id]
                }
                TraceEvent::RecursiveTypeRelatedToDepthLimit { args, .. } => {
                    [args.source_id, args.target_id]
                }
                TraceEvent::InstantiateTypeDepthLimit { args, .. } => [args.type_id, args.type_id],
                _ => continue,
            };
            let common = event.common();
            let id = ids.into_iter().max().map_or(0, |id| id as usize);
            // Both types are there from the start. What else was made isn't known before the next event.
            seen.entry((common.pid, common.tid))
                .or_default()
                .push((common.ts, id));
        }
        for seen in seen.values_mut() {
            seen.sort_by(|a, b| a.0.total_cmp(&b.0));
            let mut largest = 0;
            for (_, id) in seen {
                largest = largest.max(*id);
                *id = largest;
            }
        }
        Self(seen)
    }

    /// At least that many. It's only exact if types were compared right before and after.
    pub fn between(&self, thread: Thread, start: f64, end: f64) -> usize {
        let Some(seen) = self.0.get(&thread) else {
            return 0;
        };
        let until = |time: f64| match seen.partition_point(|(ts, _)| *ts <= time) {
            0 => 0,
            at => seen[at - 1].1,
        };
        until(end) - until(start)
    }

    /// The most first
    pub fn by_file(&self, trace: &[TraceEvent]) -> Vec<(String, usize)> {
        let mut started: HashMap<Thread, f64> = HashMap::new();
        let mut files: HashMap<&str, usize> = HashMap::new();
        for event in trace {
            let TraceEvent::CheckSourceFile {
                common, ph, args, ..
            } = event
            else {
                continue;
            };
            let thread = (common.pid, common.tid);
            if *ph == EventPhase::Begin {
                started.insert(thread, common.ts);
            } else if let Some(start) = started.remove(&thread) {
                *files.entry(&args.path).or_default() += self.between(thread, start, common.ts);
            }
        }
        let mut files: Vec<(String, usize)> = files
            .into_iter()
            .filter(|(_, types)| *types > 0)
            .map(|(path, types)| (path.to_string(), types))
            .collect();
        files.sort_by(|a, b| (Reverse(a.1), &a.0).cmp(&(Reverse(b.1), &b.0)));
        files
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::validate::trace_json::parse_trace_json;
    use serde_json::{Value, json};

    fn compared(tid: u64, ts: f64, id: usize) -> Value {
        json!({ "name": "structuredTypeRelatedTo", "cat": "checkTypes", "ph": "X", "pid": 1, "tid": tid, "ts": ts, "dur": 1.0, "args": { "checkerId": tid - 2, "sourceId": 7, "targetId": id } })
    }

    fn file(ph: &str, tid: u64, ts: f64, path: &str) -> Value {
        json!({ "name": "checkSourceFile", "cat": "check", "ph": ph, "pid": 1, "tid": tid, "ts": ts, "args": { "checkerId": tid - 2, "path": path } })
    }

    #[test]
    fn counts_the_types_of_every_file() {
        let trace = json!([
            compared(2, 1.0, 100),
            file("B", 2, 10.0, "/a.ts"),
            compared(2, 11.0, 900),
            // an old one again
            compared(2, 12.0, 50),
            file("E", 2, 20.0, "/a.ts"),
            file("B", 2, 21.0, "/b.ts"),
            file("B", 3, 21.0, "/c.ts"),
            compared(2, 22.0, 950),
            compared(3, 23.0, 400),
            file("E", 2, 30.0, "/b.ts"),
            file("E", 3, 30.0, "/c.ts"),
        ]);
        let trace = parse_trace_json("trace.json".into(), trace.to_string().as_bytes()).unwrap();
        let made = TypesMade::new(&trace);
        assert_eq!(
            made.by_file(&trace),
            [
                ("/a.ts".to_string(), 800),
                // the other checker starts from nothing
                ("/c.ts".to_string(), 400),
                ("/b.ts".to_string(), 50),
            ]
        );
        assert_eq!(made.between((1, 2), 10.0, 11.5), 800);
        assert_eq!(made.between((1, 9), 10.0, 11.5), 0);
    }
}
