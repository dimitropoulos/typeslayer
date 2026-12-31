use crate::analyze_trace::{EventSpan, EventSpanEvent, create_spans};
use crate::validate::trace_json::TraceEvent;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TreemapNode {
    pub name: String,
    pub value: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub path: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub children: Option<Vec<TreemapNode>>,
}

/// Build treemap data from trace events, grouping by file and summing
/// `checkSourceFile` durations derived from span reconstruction. This mirrors
/// Perfetto's per-file timings and avoids double-counting nested work.
pub fn build_treemap_from_trace(events: &[TraceEvent]) -> Result<Vec<TreemapNode>, String> {
    let parse_result = create_spans(events);
    let last_span_end = if parse_result.last_span_end.is_finite() {
        parse_result.last_span_end
    } else if let Some(last_event) = events.last() {
        last_event.common().ts
    } else {
        0.0
    };

    // Incorporate any unclosed spans by stretching them to the last observed
    // timestamp so they still contribute deterministically.
    let mut spans: Vec<EventSpan> = parse_result.spans;
    for event in parse_result.unclosed_stack.into_iter() {
        let start = event.common().ts;
        spans.push(EventSpan {
            event: EventSpanEvent::TraceEvent(event),
            start,
            end: last_span_end,
            duration: last_span_end - start,
            children: Vec::new(),
        });
    }

    let mut file_durations: HashMap<String, f64> = HashMap::new();

    for span in spans {
        let EventSpanEvent::TraceEvent(event) = span.event else {
            continue;
        };

        if let TraceEvent::CheckSourceFile { args, .. } = event {
            *file_durations.entry(args.path).or_insert(0.0) += span.duration;
        }
    }

    let mut nodes: Vec<TreemapNode> = file_durations
        .into_iter()
        .map(|(path, duration)| {
            let filename = path
                .rsplit('/')
                .next()
                .map(|s| s.to_string())
                .unwrap_or_else(|| path.clone());

            TreemapNode {
                name: filename,
                value: duration,
                path: Some(path),
                children: None,
            }
        })
        .collect();

    // the same order every time, also if two took equally long
    nodes.sort_by(|a, b| {
        b.value
            .total_cmp(&a.value)
            .then_with(|| a.path.cmp(&b.path))
    });

    Ok(nodes)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::validate::trace_json::parse_trace_json;
    use serde_json::{Value, json};

    fn check(ph: &str, tid: u64, ts: f64, path: &str) -> Value {
        json!({ "name": "checkSourceFile", "cat": "check", "ph": ph, "pid": 1, "tid": tid, "ts": ts, "args": { "checkerId": tid - 2, "path": path } })
    }

    fn treemap(events: Value) -> Vec<(String, f64)> {
        let events = parse_trace_json("trace.json".into(), events.to_string().as_bytes()).unwrap();
        build_treemap_from_trace(&events)
            .unwrap()
            .into_iter()
            .map(|node| {
                assert!(node.path.unwrap().ends_with(&node.name));
                (node.name, node.value)
            })
            .collect()
    }

    #[test]
    fn adds_up_every_check_of_a_file() {
        // two checkers at the same time, and one of them comes back to a file
        assert_eq!(
            treemap(json!([
                check("B", 2, 0.0, "/p/a.ts"),
                check("B", 3, 5.0, "/p/b.ts"),
                check("E", 2, 10.0, "/p/a.ts"),
                check("B", 2, 10.0, "/p/c.ts"),
                check("E", 2, 20.0, "/p/c.ts"),
                check("E", 3, 45.0, "/p/b.ts"),
                check("B", 2, 50.0, "/p/a.ts"),
                check("E", 2, 65.0, "/p/a.ts"),
            ])),
            [
                ("b.ts".to_string(), 40.0),
                ("a.ts".to_string(), 25.0),
                ("c.ts".to_string(), 10.0)
            ]
        );
    }

    #[test]
    fn a_file_that_never_finished_goes_up_to_the_end() {
        assert_eq!(
            treemap(json!([
                check("B", 2, 0.0, "/p/a.ts"),
                check("E", 2, 10.0, "/p/a.ts"),
                check("B", 2, 10.0, "/p/crashed.ts"),
                check("B", 3, 10.0, "/p/b.ts"),
                check("E", 3, 40.0, "/p/b.ts"),
            ])),
            [
                ("b.ts".to_string(), 30.0),
                ("crashed.ts".to_string(), 30.0),
                ("a.ts".to_string(), 10.0)
            ]
        );
        assert!(treemap(json!([])).is_empty());
    }
}
