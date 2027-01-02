use super::{
    depth_limits::DepthLimitKind,
    node_module_paths::NodeModulePathsBuilder,
    spans::ThreadKey,
    types::{AnalyzeTraceOptions, DepthLimitHit, EventSpan, EventSpanEvent, ParseResult},
};
use crate::{
    source_files::SourceFiles,
    validate::{
        compiler_outputs::is_end_of_compile,
        json_array::{Item, JsonArray},
        trace_json::{TRACE_JSON_FILENAME, TraceEvent},
    },
};
use serde::Deserialize;
use std::{
    borrow::Cow,
    collections::{BTreeMap, HashMap},
    io::Read,
};

/// What every event has. The rest is only looked at if it matters, because most events are too short for that.
#[derive(Deserialize)]
struct Header<'a> {
    #[serde(borrow)]
    name: Cow<'a, str>,
    #[serde(borrow)]
    ph: Cow<'a, str>,
    pid: u64,
    tid: u64,
    ts: f64,
    dur: Option<f64>,
}

#[derive(Deserialize)]
struct WithArgs<T> {
    args: T,
}

#[derive(Deserialize)]
struct PathArgs<'a> {
    #[serde(borrow, alias = "fileName")]
    path: Cow<'a, str>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct CheckerArgs {
    checker_id: Option<u64>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct CodeArgs<'a> {
    #[serde(borrow)]
    path: Cow<'a, str>,
    pos: usize,
}

fn args<'a, T: Deserialize<'a>>(event: &'a [u8]) -> Option<T> {
    serde_json::from_slice::<WithArgs<T>>(event)
        .ok()
        .map(|event| event.args)
}

/// Something that has begun, and didn't end yet
struct Open {
    name: String,
    start: f64,
    event: Box<[u8]>,
}

struct Hit {
    kind: DepthLimitKind,
    ts: f64,
    hit: DepthLimitHit,
    position: Option<usize>,
}

/// Everything that the analysis needs, out of a trace that can be too large to have in memory. Whatever is too short to show
/// is dropped right away.
#[derive(Default)]
pub struct Collector {
    /// in microseconds
    shortest: f64,
    /// Begin and end events only pair up within the same thread
    open: BTreeMap<ThreadKey, Vec<Open>>,
    spans: Vec<EventSpan>,
    unmatched_end_events: Vec<TraceEvent>,
    first: Option<f64>,
    last: f64,
    hits: Vec<Hit>,
    /// per thread, the ones where the code around it can still come
    hits_without_code: HashMap<ThreadKey, Vec<usize>>,
    node_modules: NodeModulePathsBuilder,
    file_durations: HashMap<String, f64>,
    /// the names of the ones that this version of TypeSlayer doesn't know
    unknown: BTreeMap<String, usize>,
    is_cut_off: bool,
}

/// Where the file system doesn't care about upper and lower case, the compiler writes the same path in two ways: as it is when
/// it parses and checks a file, and in lowercase when it binds it. This puts them together, under the real one.
fn merge_spellings(mut durations: HashMap<String, f64>) -> HashMap<String, f64> {
    let real: Vec<String> = durations
        .keys()
        .filter(|path| path.chars().any(char::is_uppercase))
        .cloned()
        .collect();
    for path in real {
        if let Some(duration) = durations.remove(&path.to_lowercase()) {
            *durations.entry(path).or_default() += duration;
        }
    }
    durations
}

pub struct Collected {
    pub spans: ParseResult,
    pub depth_limits: Vec<(DepthLimitKind, DepthLimitHit)>,
    pub node_modules: NodeModulePathsBuilder,
    /// how long it took to parse, bind and check every file
    pub file_durations: HashMap<String, f64>,
    pub unknown: BTreeMap<String, usize>,
    pub is_cut_off: bool,
}

impl Collector {
    pub fn read(
        trace: impl Read,
        options: &AnalyzeTraceOptions,
        sources: &mut SourceFiles,
    ) -> Result<Collected, String> {
        let mut collector = Self {
            shortest: options.skip_millis * 1000.0,
            ..Self::default()
        };
        let mut events = JsonArray::new(trace);
        let mut index = 0;
        loop {
            let item = events
                .next_item()
                .map_err(|e| format!("{TRACE_JSON_FILENAME} {e}"))?;
            match item {
                Item::Object(_, event) => {
                    collector
                        .add(event)
                        .map_err(|e| format!("{TRACE_JSON_FILENAME} event[{index}]: {e}"))?;
                    if is_end_of_compile(event) {
                        break;
                    }
                }
                Item::End => break,
                Item::CutOff => {
                    collector.is_cut_off = true;
                    break;
                }
            }
            index += 1;
        }
        Ok(collector.finish(sources))
    }

    fn add(&mut self, event: &[u8]) -> Result<(), String> {
        let header: Header = serde_json::from_slice(event).map_err(|e| e.to_string())?;
        let name = header.name.as_ref();
        let thread = (header.pid, header.tid);
        if header.ph != "M" {
            self.first = Some(self.first.map_or(header.ts, |first| first.min(header.ts)));
            self.last = self.last.max(header.ts + header.dur.unwrap_or(0.0));
        }

        match header.ph.as_ref() {
            "B" => {
                if name == "checkSourceFile"
                    && let Some(CheckerArgs { checker_id: None }) = args(event)
                {
                    return Err("this trace was made by TypeScript 6 or older, and TypeSlayer needs one of TypeScript 7.1 or newer".to_string());
                }
                self.open.entry(thread).or_default().push(Open {
                    name: name.to_string(),
                    start: header.ts,
                    event: event.into(),
                });
            }
            "E" => {
                let begin = self
                    .open
                    .get_mut(&thread)
                    .and_then(|open| open.pop_if(|begin| begin.name == name));
                match begin {
                    Some(begin) => self.add_span(name, &begin.event, begin.start, header.ts),
                    None => {
                        if let Some(event) = self.parse(name, event) {
                            self.unmatched_end_events.push(event);
                        }
                    }
                }
                if name == "checkSourceFile" {
                    self.hits_without_code.remove(&thread);
                }
            }
            "X" => {
                let end = header.ts + header.dur.unwrap_or(0.0);
                self.add_span(name, event, header.ts, end);
                self.find_hits_in(thread, event, header.ts, end);
            }
            "I" | "i" if name.ends_with("_DepthLimit") => {
                let Some(kind) = DepthLimitKind::from_event_name(name) else {
                    *self.unknown.entry(name.to_string()).or_default() += 1;
                    return Ok(());
                };
                let Some(event) = self.parse(name, event) else {
                    return Ok(());
                };
                let index = self.hits.len();
                self.hits_without_code
                    .entry(thread)
                    .or_default()
                    .push(index);
                self.hits.push(Hit {
                    kind,
                    ts: header.ts,
                    hit: DepthLimitHit {
                        event,
                        path: self.file_being_checked(thread),
                        start_line: None,
                        start_char: None,
                    },
                    position: None,
                });
            }
            _ => {}
        }
        Ok(())
    }

    /// `None` if it's something new. That's no reason to stop, because the rest still makes sense without it.
    fn parse(&mut self, name: &str, event: &[u8]) -> Option<TraceEvent> {
        let event = serde_json::from_slice(event).ok();
        if event.is_none() {
            *self.unknown.entry(name.to_string()).or_default() += 1;
        }
        event
    }

    fn add_span(&mut self, name: &str, event: &[u8], start: f64, end: f64) {
        let duration = end - start;
        match name {
            "createSourceFile" | "bindSourceFile" | "checkSourceFile" => {
                if let Some(PathArgs { path }) = args(event) {
                    if name == "createSourceFile" {
                        self.node_modules.add(&path);
                    }
                    match self.file_durations.get_mut(path.as_ref()) {
                        Some(total) => *total += duration,
                        None => {
                            self.file_durations.insert(path.into_owned(), duration);
                        }
                    }
                }
            }
            "findSourceFile" => {
                if let Some(PathArgs { path }) = args(event) {
                    self.node_modules.add(&path);
                }
            }
            _ => {}
        }
        if duration >= self.shortest
            && let Some(event) = self.parse(name, event)
        {
            self.spans.push(EventSpan {
                event: EventSpanEvent::TraceEvent(event),
                start,
                end,
                duration,
                children: Vec::new(),
            });
        }
    }

    fn file_being_checked(&self, thread: ThreadKey) -> Option<String> {
        let file = self
            .open
            .get(&thread)?
            .iter()
            .rfind(|open| open.name == "checkSourceFile")?;
        args::<PathArgs>(&file.event).map(|args| args.path.into_owned())
    }

    /// A piece of code is written when it's done, and the smallest one is done first.
    fn find_hits_in(&mut self, thread: ThreadKey, event: &[u8], start: f64, end: f64) {
        let Some(waiting) = self.hits_without_code.get_mut(&thread) else {
            return;
        };
        let Some(CodeArgs { path, pos }) = args(event) else {
            return;
        };
        waiting.retain(|index| {
            let hit = &mut self.hits[*index];
            // The clock of Windows can stand still for a while, so what has the same time can have begun after the limit. It's
            // only worth believing for the file that's being checked, because everything else is just looked up from there.
            let is_after = start > hit.ts
                || (start == hit.ts
                    && hit
                        .hit
                        .path
                        .as_ref()
                        .is_some_and(|checked| !checked.eq_ignore_ascii_case(&path)));
            let is_inside = !is_after && hit.ts <= end;
            if is_inside {
                hit.hit.path = Some(path.to_string());
                hit.position = Some(pos);
            }
            !is_inside
        });
    }

    fn finish(mut self, sources: &mut SourceFiles) -> Collected {
        let mut unclosed_stack = Vec::new();
        let mut unclosed: Vec<Open> = std::mem::take(&mut self.open)
            .into_values()
            .flatten()
            .collect();
        unclosed.sort_by(|a, b| a.start.total_cmp(&b.start));
        for open in unclosed {
            unclosed_stack.extend(self.parse(&open.name, &open.event));
        }

        let depth_limits = self
            .hits
            .into_iter()
            .map(|mut hit| {
                if let (Some(path), Some(position)) = (&hit.hit.path, hit.position)
                    && let Some((line, character)) = sources.start_of_code(path, position)
                {
                    hit.hit.start_line = Some(line);
                    hit.hit.start_char = Some(character);
                }
                (hit.kind, hit.hit)
            })
            .collect();

        Collected {
            spans: ParseResult {
                first_span_start: self.first.unwrap_or(0.0),
                last_span_end: self.last,
                spans: self.spans,
                unclosed_stack,
                unmatched_end_events: self.unmatched_end_events,
            },
            depth_limits,
            node_modules: self.node_modules,
            file_durations: merge_spellings(self.file_durations),
            unknown: self.unknown,
            is_cut_off: self.is_cut_off,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn puts_both_spellings_of_a_path_together() {
        let durations = [
            ("/Users/me/src/Main.ts", 1.0),
            ("/users/me/src/main.ts", 2.0),
            ("/lib/other.ts", 4.0),
        ];
        let merged = merge_spellings(
            durations
                .map(|(path, duration)| (path.to_string(), duration))
                .into(),
        );
        assert_eq!(
            merged,
            HashMap::from([
                ("/Users/me/src/Main.ts".to_string(), 3.0),
                ("/lib/other.ts".to_string(), 4.0),
            ])
        );
    }
}
