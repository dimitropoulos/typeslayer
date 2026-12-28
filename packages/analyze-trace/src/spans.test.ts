import type { TraceEvent } from "@typeslayer/validate";
import { expect, it } from "vitest";
import { defaultOptions } from "./analyze-trace";
import { createSpans, createSpanTree } from "./spans";
import type { EventSpan } from "./utils";

const second = 1_000_000;

const checkFile = (
  ph: "B" | "E",
  tid: number,
  ts: number,
  path: string,
): TraceEvent => ({
  pid: 1,
  tid,
  ts,
  ph,
  cat: "check",
  name: "checkSourceFile",
  args: { checkerId: tid - 2, path },
});

const compare = (
  tid: number,
  ts: number,
  dur: number,
  sourceId: number,
): TraceEvent => ({
  pid: 1,
  tid,
  ts,
  dur,
  ph: "X",
  cat: "checkTypes",
  name: "structuredTypeRelatedTo",
  args: { checkerId: tid - 2, sourceId, targetId: 1 },
});

const describeSpan = ({ event, children }: EventSpan): unknown => {
  const label =
    event.name === "checkSourceFile"
      ? event.args.path
      : event.name === "structuredTypeRelatedTo"
        ? event.args.sourceId
        : event.name;
  return children.length ? [label, ...children.map(describeSpan)] : label;
};

it("pairs interleaved events by thread", () => {
  const { spans, unclosedStack } = createSpans([
    checkFile("B", 2, 0, "a.ts"),
    checkFile("B", 3, 10, "b.ts"),
    checkFile("E", 2, 100, "a.ts"),
    checkFile("E", 3, 500, "b.ts"),
  ]);
  expect(spans.map(span => [describeSpan(span), span.duration])).toEqual([
    ["a.ts", 100],
    ["b.ts", 490],
  ]);
  expect(unclosedStack).toEqual([]);
});

it("keeps unclosed events and rejects unmatched ends", () => {
  const unclosed = checkFile("B", 1, 0, "a.ts");
  const { unclosedStack } = createSpans([
    unclosed,
    checkFile("B", 1, 5, "b.ts"),
    checkFile("E", 1, 9, "b.ts"),
  ]);
  expect(unclosedStack).toEqual([unclosed]);

  expect(() =>
    createSpans([checkFile("B", 2, 0, "a.ts"), checkFile("E", 3, 5, "a.ts")]),
  ).toThrow("Unmatched end event");
});

it("nests spans that start at the same time as their parent", () => {
  const parseResult = createSpans([
    checkFile("B", 2, 0, "a.ts"),
    compare(2, 0, second, 21),
    checkFile("E", 2, 2 * second, "a.ts"),
    // these end at the same time too
    checkFile("B", 2, 2 * second, "b.ts"),
    compare(2, 2 * second, second, 22),
    checkFile("E", 2, 3 * second, "b.ts"),
  ]);
  expect(describeSpan(createSpanTree(parseResult, defaultOptions))).toEqual([
    "root",
    ["a.ts", 21],
    ["b.ts", 22],
  ]);
});

it("only nests spans within their own thread", () => {
  const parseResult = createSpans([
    checkFile("B", 2, 0, "a.ts"),
    checkFile("B", 3, 0.1 * second, "b.ts"),
    compare(2, 0.2 * second, second, 21),
    compare(3, 0.3 * second, second, 31),
    compare(3, 0.4 * second, 0.8 * second, 32),
    // too short to matter
    compare(3, 1.5 * second, 10, 33),
    checkFile("E", 2, 2 * second, "a.ts"),
    checkFile("B", 2, 2 * second, "c.ts"),
    checkFile("E", 3, 3 * second, "b.ts"),
    checkFile("E", 2, 4 * second, "c.ts"),
  ]);
  expect(describeSpan(createSpanTree(parseResult, defaultOptions))).toEqual([
    "root",
    ["a.ts", 21],
    ["b.ts", [31, 32]],
    "c.ts",
  ]);
});
