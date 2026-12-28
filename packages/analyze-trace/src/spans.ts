import {
  eventPhase,
  type TraceEvent,
  type TraceJsonSchema,
} from "@typeslayer/validate";
import type {
  AnalyzeTraceOptions,
  EventSpan,
  Microseconds,
  ParseResult,
} from "./utils";

/**
 * Begin and end events only pair up within the same thread.
 * Every checker has a thread of its own, and so does every file that's being parsed, bound, or emitted. Their events are interleaved.
 */
const getThreadKey = ({ pid, tid }: { pid: number; tid: number }) =>
  `${pid}:${tid}`;

/*
 * This function takes an array of trace events and converts them into spans.
 */
export function createSpans(traceFile: TraceJsonSchema): ParseResult {
  // Sorted in increasing order of start time (even when below timestamp resolution)
  const unclosed = new Set<TraceEvent>();
  const unclosedByThread = new Map<string, TraceEvent[]>();

  // Sorted in increasing order of end time, then increasing order of start time (even when below timestamp resolution)
  const spans: EventSpan[] = [];

  traceFile.forEach((event: TraceEvent) => {
    switch (event.ph) {
      case eventPhase.begin:
        unclosed.add(event);
        getOrCreate(unclosedByThread, getThreadKey(event), () => []).push(
          event,
        );
        return;

      case eventPhase.end: {
        const beginEvent = unclosedByThread.get(getThreadKey(event))?.pop();
        if (!beginEvent) {
          throw new Error("Unmatched end event");
        }
        unclosed.delete(beginEvent);
        spans.push({
          event: beginEvent,
          start: beginEvent.ts,
          end: event.ts,
          duration: event.ts - beginEvent.ts,
          children: [],
        });
        break;
      }

      case eventPhase.complete: {
        const start = event.ts;
        const duration = event.dur;
        spans.push({
          event,
          start,
          end: start + duration,
          duration,
          children: [],
        });
        break;
      }

      case eventPhase.instantGlobal:
      case eventPhase.metadata:
        return;

      default:
        event satisfies never;
    }
  });

  // these can be too many spans to spread into `Math.min` and `Math.max`
  const parseResult: ParseResult = {
    firstSpanStart: spans.reduce(
      (min, span) => Math.min(min, span.start),
      Number.POSITIVE_INFINITY,
    ),
    lastSpanEnd: spans.reduce(
      (max, span) => Math.max(max, span.end),
      Number.NEGATIVE_INFINITY,
    ),
    spans,
    unclosedStack: [...unclosed],
  };
  return parseResult;
}

const getOrCreate = <K, V>(map: Map<K, V>, key: K, create: () => V): V => {
  const existing = map.get(key);
  if (existing !== undefined) {
    return existing;
  }
  const created = create();
  map.set(key, created);
  return created;
};

export function createSpanTree(
  parseResult: ParseResult,
  options: AnalyzeTraceOptions,
): EventSpan {
  const { firstSpanStart, lastSpanEnd, spans, unclosedStack } = parseResult;

  // Add unclosed events to the spans
  for (let i = unclosedStack.length - 1; i >= 0; i--) {
    const event = unclosedStack[i];
    const start = event.ts;
    const end = lastSpanEnd;
    spans.push({
      event,
      start,
      end,
      duration: end - start,
      children: [],
    });
  }

  // The clock isn't very precise on Windows, so a span and its parent often have the same start. Parents go first, and
  // those are the ones that end later: in time, or else in the order of the events.
  spans.reverse().sort((a, b) => a.start - b.start || b.end - a.end);

  const root: EventSpan = {
    event: {
      name: "root",
      cat: "program",
    },
    start: firstSpanStart,
    end: lastSpanEnd,
    duration: lastSpanEnd - firstSpanStart,
    children: [],
  };
  // Spans can overlap without being nested when they're from different threads, so each thread gets its own stack.
  const stacks = new Map<string, EventSpan[]>();

  for (const span of spans) {
    if (span.event.name === "root") {
      continue;
    }
    const stack = getOrCreate(stacks, getThreadKey(span.event), () => [root]);
    let i = stack.length - 1;
    for (; i > 0; i--) {
      // No need to check root at stack[0]
      const curr = stack[i];
      if (curr.end > span.start) {
        // Pop down to parent
        stack.length = i + 1;
        break;
      }
    }

    /** Microseconds */
    const thresholdDuration: Microseconds = options.forceMillis * 1000;
    const isAboveThresholdDuration = span.duration >= thresholdDuration;

    const parent = stack[i];
    const parentDuration = parent.end - parent.start;
    const isSignificantPortionOfParent =
      span.duration >= parentDuration * options.minSpanParentPercentage;

    if (isAboveThresholdDuration || isSignificantPortionOfParent) {
      parent.children.push(span);
      stack.push(span);
    }
  }

  return root;
}
