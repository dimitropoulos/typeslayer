use crate::analyze_trace::types::{AnalyzeTraceOptions, EventSpan, EventSpanEvent, ParseResult};
use crate::validate::trace_json::{EventPhase, TraceEvent};
use std::collections::HashMap;

/// Begin and end events only pair up within the same thread.
/// Every checker has a thread of its own, and so does every file that's being parsed, bound, or emitted. Their events
/// are interleaved.
pub type ThreadKey = (u64, u64);

fn thread_key(event: &TraceEvent) -> ThreadKey {
    let common = event.common();
    (common.pid, common.tid)
}

pub fn create_spans(trace_file: &[TraceEvent]) -> ParseResult {
    let mut unclosed_stack: Vec<TraceEvent> = Vec::new();
    // per thread, the indices into `begin_events` that haven't ended yet
    let mut open_by_thread: HashMap<ThreadKey, Vec<usize>> = HashMap::new();
    let mut begin_events: Vec<Option<TraceEvent>> = Vec::new();
    let mut spans: Vec<EventSpan> = Vec::new();
    let mut unmatched_end_events: Vec<TraceEvent> = Vec::new();

    for event in trace_file {
        match event.ph() {
            EventPhase::Begin => {
                // Begin event
                open_by_thread
                    .entry(thread_key(event))
                    .or_default()
                    .push(begin_events.len());
                begin_events.push(Some(event.clone()));
            }
            EventPhase::End => {
                // End event
                let begin_event = open_by_thread
                    .get_mut(&thread_key(event))
                    .and_then(|open| {
                        open.pop_if(|index| {
                            begin_events[*index]
                                .as_ref()
                                .is_some_and(|begin| begin.name() == event.name())
                        })
                    })
                    .and_then(|index| begin_events[index].take());
                let Some(begin_event) = begin_event else {
                    unmatched_end_events.push(event.clone());
                    continue;
                };
                let begin_ts = begin_event.common().ts;
                let end_ts = event.common().ts;
                spans.push(EventSpan {
                    event: EventSpanEvent::TraceEvent(begin_event),
                    start: begin_ts,
                    end: end_ts,
                    duration: end_ts - begin_ts,
                    children: Vec::new(),
                });
            }
            EventPhase::Complete => {
                // Treat events with a duration (dur) as complete events.
                if let Some(duration) = event.dur() {
                    let start = event.common().ts;
                    spans.push(EventSpan {
                        event: EventSpanEvent::TraceEvent(event.clone()),
                        start,
                        end: start + duration,
                        duration,
                        children: Vec::new(),
                    });
                }
            }
            EventPhase::Instant | EventPhase::Metadata => {
                // Instant or metadata - skip
                continue;
            }
        }
    }

    // whatever never ended, in the order it began
    unclosed_stack.extend(begin_events.into_iter().flatten());

    let first_span_start = spans.iter().map(|s| s.start).fold(f64::INFINITY, f64::min);
    let last_span_end = spans
        .iter()
        .map(|s| s.end)
        .fold(f64::NEG_INFINITY, f64::max);

    ParseResult {
        first_span_start,
        last_span_end,
        spans,
        unclosed_stack,
        unmatched_end_events,
    }
}

pub fn create_span_tree(parse_result: ParseResult, options: &AnalyzeTraceOptions) -> EventSpan {
    let first_span_start = parse_result.first_span_start;
    let last_span_end = parse_result.last_span_end;
    let mut spans = parse_result.spans;
    let unclosed_stack = parse_result.unclosed_stack;

    // Add unclosed events to the spans
    for event in unclosed_stack.iter().rev() {
        let start = event.common().ts;
        let end = last_span_end;
        spans.push(EventSpan {
            event: EventSpanEvent::TraceEvent(event.clone()),
            start,
            end,
            duration: end - start,
            children: Vec::new(),
        });
    }

    let shortest = options.skip_millis * 1000.0;
    spans.retain(|span| span.duration >= shortest);

    // The clock isn't very precise on Windows, so a span and its parent often have the same start. Parents go first, and
    // those are the ones that end later: in time, or else in the order of the events.
    spans.reverse();
    spans.sort_by(|a, b| a.start.total_cmp(&b.start).then(b.end.total_cmp(&a.end)));

    let root = EventSpan {
        event: EventSpanEvent::Root {
            name: "root".to_string(),
            cat: "program".to_string(),
        },
        start: first_span_start,
        end: last_span_end,
        duration: last_span_end - first_span_start,
        children: Vec::new(),
    };

    // The spans that made the cut, along with the index of their parent. A parent always comes before its children.
    const ROOT: usize = 0;
    let mut tree: Vec<(EventSpan, usize)> = vec![(root, ROOT)];
    // Spans can overlap without being nested when they're from different threads, so each thread gets its own stack.
    let mut stacks: HashMap<ThreadKey, Vec<usize>> = HashMap::new();

    for span in spans {
        let EventSpanEvent::TraceEvent(event) = &span.event else {
            continue;
        };
        let stack = stacks.entry(thread_key(event)).or_default();

        // Pop down to the parent
        while stack.pop_if(|i| tree[*i].0.end <= span.start).is_some() {}
        let parent_index = stack.last().copied().unwrap_or(ROOT);
        let parent = &tree[parent_index].0;

        let threshold_duration = options.force_millis * 1000.0;
        let is_above_threshold = span.duration >= threshold_duration;

        let parent_duration = parent.end - parent.start;
        let is_significant_portion =
            span.duration >= parent_duration * options.min_span_parent_percentage;

        if is_above_threshold || is_significant_portion {
            stack.push(tree.len());
            tree.push((span, parent_index));
        }
    }

    // Move every span into its parent, last to first, so that a span has all its children before it's moved itself.
    while tree.len() > 1 {
        let (mut span, parent_index) = tree.pop().expect("the tree to have more than the root");
        span.children.reverse();
        tree[parent_index].0.children.push(span);
    }

    let (mut root, _) = tree.pop().expect("the tree to have a root");
    root.children.reverse();
    root
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::validate::trace_json::parse_trace_json;
    use serde_json::json;

    fn events(value: serde_json::Value) -> Vec<TraceEvent> {
        parse_trace_json("trace.json".into(), value.to_string().as_bytes()).unwrap()
    }

    fn check_file(ph: &str, tid: u64, ts: f64, path: &str) -> serde_json::Value {
        json!({ "name": "checkSourceFile", "cat": "check", "ph": ph, "pid": 1, "tid": tid, "ts": ts, "args": { "checkerId": tid - 2, "path": path } })
    }

    fn compare(tid: u64, ts: f64, dur: f64, source_id: i64) -> serde_json::Value {
        json!({ "name": "structuredTypeRelatedTo", "cat": "checkTypes", "ph": "X", "pid": 1, "tid": tid, "ts": ts, "dur": dur, "args": { "checkerId": tid - 2, "sourceId": source_id, "targetId": 1 } })
    }

    fn describe(span: &EventSpan) -> serde_json::Value {
        let label = match &span.event {
            EventSpanEvent::Root { name, .. } => name.clone(),
            EventSpanEvent::TraceEvent(TraceEvent::CheckSourceFile { args, .. }) => {
                args.path.clone()
            }
            EventSpanEvent::TraceEvent(TraceEvent::StructuredTypeRelatedTo { args, .. }) => {
                args.source_id.to_string()
            }
            EventSpanEvent::TraceEvent(event) => event.name().to_string(),
        };
        json!({ label: span.children.iter().map(describe).collect::<Vec<_>>() })
    }

    #[test]
    fn pairs_interleaved_events_by_thread() {
        // two checkers working at the same time
        let result = create_spans(&events(json!([
            check_file("B", 2, 0.0, "a.ts"),
            check_file("B", 3, 10.0, "b.ts"),
            check_file("E", 2, 100.0, "a.ts"),
            check_file("E", 3, 500.0, "b.ts"),
        ])));

        let durations: Vec<_> = result
            .spans
            .iter()
            .map(|span| (describe(span), span.duration))
            .collect();
        assert_eq!(
            durations,
            vec![
                (json!({ "a.ts": [] }), 100.0),
                (json!({ "b.ts": [] }), 490.0)
            ]
        );
        assert!(result.unclosed_stack.is_empty());
    }

    #[test]
    fn keeps_events_without_a_begin_or_end() {
        let result = create_spans(&events(json!([
            check_file("B", 2, 0.0, "a.ts"),
            check_file("B", 2, 5.0, "b.ts"),
            check_file("E", 2, 9.0, "b.ts"),
            // from another thread
            check_file("E", 3, 10.0, "a.ts"),
        ])));
        assert_eq!(result.spans.len(), 1);
        assert_eq!(result.unclosed_stack.len(), 1);
        assert_eq!(result.unmatched_end_events.len(), 1);
    }

    #[test]
    fn nests_spans_that_start_at_the_same_time_as_their_parent() {
        let second = 1_000_000.0;
        let parse_result = create_spans(&events(json!([
            check_file("B", 2, 0.0, "a.ts"),
            compare(2, 0.0, second, 21),
            check_file("E", 2, 2.0 * second, "a.ts"),
            // these end at the same time too
            check_file("B", 2, 2.0 * second, "b.ts"),
            compare(2, 2.0 * second, second, 22),
            check_file("E", 2, 3.0 * second, "b.ts"),
        ])));

        let tree = create_span_tree(parse_result, &AnalyzeTraceOptions::default());
        assert_eq!(
            describe(&tree),
            json!({ "root": [
                { "a.ts": [{ "21": [] }] },
                { "b.ts": [{ "22": [] }] },
            ] })
        );
    }

    #[test]
    fn nests_spans_within_their_own_thread_only() {
        let second = 1_000_000.0;
        let parse_result = create_spans(&events(json!([
            check_file("B", 2, 0.0, "a.ts"),
            check_file("B", 3, 0.1 * second, "b.ts"),
            compare(2, 0.2 * second, second, 21),
            compare(3, 0.3 * second, second, 31),
            compare(3, 0.4 * second, 0.8 * second, 32),
            // too short to matter
            compare(3, 1.5 * second, 10.0, 33),
            check_file("E", 2, 2.0 * second, "a.ts"),
            check_file("B", 2, 2.0 * second, "c.ts"),
            check_file("E", 3, 3.0 * second, "b.ts"),
            check_file("E", 2, 4.0 * second, "c.ts"),
        ])));

        let tree = create_span_tree(parse_result, &AnalyzeTraceOptions::default());
        assert_eq!(
            describe(&tree),
            json!({ "root": [
                { "a.ts": [{ "21": [] }] },
                { "b.ts": [{ "31": [{ "32": [] }] }] },
                { "c.ts": [] },
            ] })
        );
    }
}
