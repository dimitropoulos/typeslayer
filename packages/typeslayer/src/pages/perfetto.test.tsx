import { act, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { openApp } from "../test/app";
import { withoutOutputs } from "../test/backend";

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

test("doesn't open without a trace", async () => {
  await openApp("/perfetto", withoutOutputs);
  await screen.findByRole("main");
  expect(screen.queryByTitle("Perfetto UI")).toBeNull();
});
