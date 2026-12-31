import { act, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { openApp } from "../test/app";
import type { TraceEvent } from "@typeslayer/validate";
import { withoutOutputs } from "../test/backend";
import { separateFiles } from "./perfetto";

afterEach(() => {
  vi.useRealTimers();
});

const open = async () => {
  const app = await openApp("/perfetto?start=1000000&end=2000000");
  const frame = await screen.findByTitle<HTMLIFrameElement>("Perfetto UI");
  const post = vi.fn();
  if (!frame.contentWindow) {
    throw new Error("the frame has no window");
  }
  frame.contentWindow.postMessage = post;
  return { ...app, perfetto: frame.contentWindow, post };
};

test("sends the trace once Perfetto is ready", async () => {
  const { perfetto, post } = await open();
  await vi.waitFor(() => expect(post).toHaveBeenCalledWith("PING", "*"));
  act(() => {
    window.dispatchEvent(
      new MessageEvent("message", { data: "PONG", source: perfetto }),
    );
  });
  const messages = post.mock.calls
    .map(([message]) => message)
    .filter(message => message !== "PING");
  expect(messages[0].perfetto.title).toBe("trace.json");
  expect(messages[1].perfetto).toMatchObject({ timeStart: 1, timeEnd: 2 });

  post.mockClear();
  await new Promise(resolve => setTimeout(resolve, 250));
  expect(post).not.toHaveBeenCalled();
});

test("stops asking when somebody leaves before that", async () => {
  const { post, router } = await open();
  await vi.waitFor(() => expect(post).toHaveBeenCalledWith("PING", "*"));
  await act(() => router.navigate({ to: "/settings" }));
  await screen.findByRole("heading", { name: "Settings" });
  post.mockClear();
  await new Promise(resolve => setTimeout(resolve, 250));
  expect(post).not.toHaveBeenCalled();
});

test("keeps the files out of the way of the checkers", () => {
  const common = { cat: "__metadata", ph: "M", ts: 1, pid: 1 } as const;
  const parse = {
    cat: "parse",
    name: "createSourceFile",
    pid: 1,
    tid: 666,
    args: { path: "/a.ts" },
  } as const;
  const trace = [
    { ...common, tid: 1, name: "process_name", args: { name: "tsc" } },
    { ...common, tid: 1, name: "thread_name", args: { name: "Main" } },
    { ...common, tid: 2, name: "thread_name", args: { name: "checker:0" } },
    { ...common, tid: 666, name: "thread_name", args: { name: "file:/a.ts" } },
    { ...parse, ph: "B", ts: 2 },
    { ...parse, ph: "E", ts: 3 },
  ] satisfies TraceEvent[];
  const events = separateFiles(trace) as { pid: number; tid: number }[];
  expect(events.slice(0, 6).map(({ pid }) => pid)).toEqual([1, 1, 1, 2, 2, 2]);
  expect(events).toContainEqual(
    expect.objectContaining({
      pid: 2,
      args: { name: "reading and binding 1 file" },
    }),
  );
  // it's the same for everything else
  expect(separateFiles(trace.slice(0, 3))).toEqual(trace.slice(0, 3));
});

test("doesn't open without a trace", async () => {
  await openApp("/perfetto", withoutOutputs);
  await screen.findByRole("main");
  expect(screen.queryByTitle("Perfetto UI")).toBeNull();
});
