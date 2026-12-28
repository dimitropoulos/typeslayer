import { expect, test } from "vitest";
import { getEvent, listEvents } from "../worker/events";
import { spreadOf, startOf, toSeries } from "../worker/numbers";
import { getStats } from "../worker/stats";
import { createEnv, type FakeEvent } from "./fake-env";

const DAY = 24 * 60 * 60 * 1000;

const launch = (
  projectRoot: string,
  daysAgo: number,
  rest: Partial<FakeEvent> = {},
): FakeEvent => ({
  name: "app_started_success",
  timestamp: Date.now() - daysAgo * DAY,
  data: {
    projectRoot,
    settings: { preferredEditor: "code" },
    sourceHistory: { fromFile: [] },
  },
  ...rest,
});

test("pages through all events without repeating or skipping any", async () => {
  // many at the very same time
  const timestamp = Date.now();
  const env = createEnv(
    Array.from({ length: 120 }, () => launch("/a", 0, { timestamp })),
  );
  const ids: number[] = [];
  let before: string | null = null;
  do {
    const page = await listEvents(env, "app_started_success", "", before);
    ids.push(...page.events.map(({ id }) => id));
    before = page.next;
  } while (before);
  expect(ids).toEqual(Array.from({ length: 120 }, (_, i) => 120 - i));
});

test("searches, and takes special characters literally", async () => {
  const env = createEnv([launch("/home/Ada/100%", 1), launch("/b", 1)]);
  const search = async (text: string) =>
    (await listEvents(env, "app_started_success", text, null)).events.length;
  expect(await search("ada")).toBe(1);
  expect(await search("ubuntu")).toBe(2);
  expect(await search("0%")).toBe(1);
  expect(await search("a_a")).toBe(0);
  expect(await search("' OR 1=1 --")).toBe(0);
});

test("events know the project and the others of their session", async () => {
  const env = createEnv([
    launch("/project", 2, { sessionId: "s" }),
    { name: "type_graph_success", sessionId: "s", data: { nodeCount: 1 } },
  ]);
  const { events } = await listEvents(env, "type_graph_success", "", null);
  expect(events).toMatchObject([{ projectRoot: "/project", firstOpen: false }]);
  const event = await getEvent(env, "type_graph_success", events[0].id);
  expect(event.data).toEqual({ nodeCount: 1 });
  expect(event.session.map(({ name }) => name)).toEqual([
    "app_started_success",
    "type_graph_success",
  ]);
});

test("a project counts once, with its latest launch", async () => {
  const env = createEnv([
    launch("/a", 5, { platform: "Windows 10.0.19045 x86_64" }),
    launch("/a", 1, { platform: "Mac OS 26.5.1 arm64" }),
    launch("/a", 3, { mode: "MCP" }),
    launch("/b", 40),
  ]);
  const all = await getStats(env, "app-started", "all");
  expect(all).toMatchObject({
    launches: { GUI: 3, MCP: 1 },
    projects: 2,
    platforms: [
      { label: "Mac OS 26.5.1 arm64", count: 1 },
      { label: "Ubuntu 24.4.0 x86_64", count: 1 },
    ],
  });
  expect(await getStats(env, "overview", "30d")).toMatchObject({
    launches: 3,
    projects: 1,
    previous: { launches: 1, projects: 1 },
  });
});

test("every page has statistics, even without any events", async () => {
  const env = createEnv();
  for (const page of [
    "overview",
    "app-started",
    "generate-trace",
    "analyze-trace",
    "type-graph",
  ] as const) {
    for (const range of ["30d", "90d", "1y", "all"] as const) {
      await expect(getStats(env, page, range)).resolves.toBeDefined();
    }
  }
});

test("failed traces get counted by reason", async () => {
  const fail = (stdout: string): FakeEvent => ({
    name: "generate_trace_fail",
    data: { packageManager: "npm", stdout, stderr: null },
  });
  const stats = await getStats(
    createEnv([
      fail("a.ts(1,1): error TS2322: Type"),
      fail("b.ts(1,1): error TS7006: Parameter"),
      fail("error TS6379: Composite projects"),
    ]),
    "generate-trace",
    "all",
  );
  expect(stats.failures.map(({ count }) => count)).toEqual([2, 1]);
  expect(stats.packageManagers).toEqual([
    { label: "npm", success: 0, fail: 3 },
  ]);
  expect(stats.duration).toBeNull();
});

test("time series have the empty buckets too", () => {
  const now = Date.parse("2026-03-04T12:00:00Z"); // a Wednesday
  const rows = [
    { day: "2025-12-31", key: "GUI", count: 1 },
    { day: "2026-03-01", key: "GUI", count: 2 }, // a Sunday
    { day: "2026-03-02", key: "GUI", count: 4 },
    { day: "2026-03-02", key: "other", count: 8 },
  ];
  const valuesOf = (range: "30d" | "90d" | "all") =>
    toSeries(rows, ["GUI"], range, now).buckets.map(
      ({ start, values }) => `${start} ${values.GUI}`,
    );
  expect(valuesOf("all")).toEqual([
    "2025-12-01 1",
    "2026-01-01 0",
    "2026-02-01 0",
    "2026-03-01 6",
  ]);
  expect(valuesOf("90d").slice(-2)).toEqual(["2026-02-23 2", "2026-03-02 4"]);
  expect(valuesOf("30d")).toHaveLength(31);
  expect(startOf("all", now)).toEqual({ since: 0, previousSince: null });
});

test("median and 90%", () => {
  expect(spreadOf([])).toBeNull();
  expect(spreadOf([5])).toEqual({ median: 5, p90: 5, max: 5 });
  expect(spreadOf([10, 1, 2, 3, 4, 5, 6, 7, 8, 9])).toEqual({
    median: 5,
    p90: 9,
    max: 10,
  });
});
