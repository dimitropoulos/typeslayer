//! The events of a trace as a tree: what the compiler was doing, and what that was a part of

use super::{
    bench::Run,
    insights::{Place, SourceFiles},
};
use crate::{
    analyze_trace::{EventSpanEvent, create_spans},
    validate::trace_json::{EventPhase, TRACE_JSON_FILENAME, TraceEvent, parse_trace_json},
};
use std::{fs::File, io::BufReader};

/// One thing that the compiler did. It has no duration if it's something that happened, like a limit that was hit.
pub struct Slice {
    pub event: TraceEvent,
    thread: (u64, u64),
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

pub fn build(trace: &[TraceEvent]) -> Result<Vec<Slice>, String> {
    let instants = trace
        .iter()
        .filter(|event| *event.ph() == EventPhase::Instant)
        .filter(|event| !matches!(event, TraceEvent::TracingStartedInBrowser { .. }))
        .map(|event| (event.clone(), event.common().ts, event.common().ts));
    let spans = create_spans(trace)?.spans.into_iter().filter_map(|span| {
        let EventSpanEvent::TraceEvent(event) = span.event else {
            return None;
        };
        Some((event, span.start, span.end))
    });
    let mut slices: Vec<Slice> = spans
        .chain(instants)
        .map(|(event, start, end)| {
            let common = event.common();
            Slice {
                thread: (common.pid, common.tid),
                event,
                start,
                end,
                parent: None,
                depth: 0,
            }
        })
        .collect();
    // They're in the order in which they ended, so a parent comes after its children. That's what decides if the times
    // are equal.
    slices.reverse();
    slices.sort_by(|a, b| {
        a.thread
            .cmp(&b.thread)
            .then(a.start.total_cmp(&b.start))
            .then(b.end.total_cmp(&a.end))
    });

    let mut open: Vec<usize> = Vec::new();
    for index in 0..slices.len() {
        while let Some(last) = open.last() {
            let last = &slices[*last];
            if last.thread == slices[index].thread
                && last.end >= slices[index].end
                && last.end > last.start
            {
                break;
            }
            open.pop();
        }
        slices[index].parent = open.last().copied();
        slices[index].depth = open.len();
        open.push(index);
    }
    Ok(slices)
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
