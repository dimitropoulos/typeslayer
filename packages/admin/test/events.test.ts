import { expect, test } from "vitest";
import type { McpTool } from "../shared/api";
import { getCounts, getEvent, listEvents } from "../worker/events";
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

test("tells which launches failed, and why", async () => {
  const fail = (data: object, rest: Partial<FakeEvent> = {}): FakeEvent => ({
    name: "app_started_fail",
    version: "0.4.0",
    data,
    ...rest,
  });
  const reason = "missing library: libwebkit2gtk-4.1.so.0";
  const env = createEnv([
    // nobody would know if these failed
    launch("/a", 1),
    launch("/a", 1, { version: "0.3.0" }),
    launch("/a", 1, { version: "0.4.0" }),
    launch("/a", 1, { version: "1.0.0" }),
    launch("/a", 1, { version: "0.10.0", mode: "MCP" }),
    fail({ stage: "program", reason }),
    fail({ stage: "program", reason }, { mode: "MCP" }),
    fail({ stage: "interface", reason: "The window stayed empty." }),
  ]);
  const { failed, launches } = await getStats(env, "app-started", "30d");
  expect(launches).toEqual({ GUI: 4, MCP: 1 });
  expect(failed.outcomes).toEqual({
    GUI: { success: 2, fail: 2 },
    MCP: { success: 1, fail: 1 },
  });
  expect(failed.reasons).toMatchObject([
    { label: reason, count: 2 },
    { label: "The window stayed empty.", count: 1 },
  ]);
  expect(failed.stages).toEqual([
    { label: "the program didn't run, or it crashed", count: 2 },
    { label: "the window stayed empty", count: 1 },
  ]);
  expect(failed.versions).toEqual([{ label: "0.4.0", count: 3 }]);
});

test("a project counts once, with its latest launch", async () => {
  const env = createEnv([
    launch("/a", 5, { platform: "Windows 10.0.19045 x86_64" }),
    launch("/a", 1, { platform: "Mac OS 26.5.1 arm64" }),
    launch("/a", 3, { mode: "MCP" }),
    launch("/b", 40, { data: { projectRoot: "/b", openedByMcp: true } }),
  ]);
  const all = await getStats(env, "app-started", "all");
  expect(all).toMatchObject({
    launches: { GUI: 3, MCP: 1 },
    openedByMcp: 1,
    projects: 2,
    platforms: [
      { label: "Mac OS 26.5.1 arm64", count: 1 },
      { label: "Ubuntu 24.4.0 x86_64", count: 1 },
    ],
  });
});

const DAY_AGO = Date.now() - DAY;

const toolCall = (
  sessionId: string,
  tool: string,
  rest: { reason?: string; benchmark?: unknown; daysAgo?: number } = {},
): FakeEvent => ({
  name: rest.reason ? "mcp_tool_call_fail" : "mcp_tool_call_success",
  sessionId,
  mode: "MCP",
  timestamp: Date.now() - (rest.daysAgo ?? 1) * DAY,
  data: {
    tool,
    duration: 5000,
    client: { name: "claude-code", version: "2" },
    reason: rest.reason,
    benchmark: rest.benchmark ?? null,
  },
});

const trace = (sessionId: string, mode: "GUI" | "MCP"): FakeEvent => ({
  name: "generate_trace_success",
  sessionId,
  mode,
  timestamp: DAY_AGO,
  data: { projectRoot: `/${sessionId}`, packageManager: "npm" },
});

test("only what was done counts as use, separately for the app and MCP", async () => {
  const env = createEnv([
    // agents start it all the time
    ...["a", "b", "c", "d"].map(sessionId =>
      launch("/a", 1, { sessionId, mode: "MCP" }),
    ),
    toolCall("a", "benchmark"),
    toolCall("a", "inspect"),
    trace("a", "MCP"),
    toolCall("old", "benchmark", { daysAgo: 40 }),
    launch("/g", 1, { sessionId: "g" }),
    launch("/h", 1, { sessionId: "h" }),
    trace("g", "GUI"),
    { ...trace("g", "GUI"), name: "generate_trace_fail" },
  ]);
  const stats = await getStats(env, "overview", "30d");
  expect(stats).toMatchObject({
    usage: {
      GUI: {
        launches: 2,
        used: 1,
        projects: 1,
        traces: { success: 1, fail: 1 },
      },
      MCP: {
        launches: 4,
        used: 1,
        projects: 1,
        traces: { success: 1, fail: 0 },
      },
    },
    previouslyUsed: { GUI: 0, MCP: 1, CLI: 0, CI: 0 },
    toolCalls: { success: 2, fail: 0 },
  });
  const total = (key: "GUI" | "MCP") =>
    stats.usedOverTime.buckets.reduce((sum, b) => sum + b.values[key], 0);
  expect([total("GUI"), total("MCP")]).toEqual([1, 1]);

  const successes = async (source: "GUI" | "MCP" | null) =>
    (await getStats(env, "generate-trace", "all", source)).outcomes;
  expect(await successes("GUI")).toEqual({ success: 1, fail: 1 });
  expect(await successes("MCP")).toEqual({ success: 1, fail: 0 });
  expect(await successes(null)).toEqual({ success: 2, fail: 1 });
});

test("knows which tools agents use, and whether projects got faster", async () => {
  const benchmark = (checkTime: number, baselineCheckTime: number | null) => ({
    benchmark: { number: 1, checkTime, baselineCheckTime },
  });
  const env = createEnv([
    // half the time in the end, even though it got worse in between
    toolCall("a", "benchmark", benchmark(1000, null)),
    toolCall("a", "benchmark", benchmark(1500, 1000)),
    toolCall("a", "benchmark", benchmark(500, 1000)),
    // that could be anything
    toolCall("b", "benchmark", benchmark(1000, null)),
    toolCall("b", "benchmark", benchmark(950, 1000)),
    toolCall("c", "benchmark", benchmark(1000, null)),
    toolCall("c", "inspect", { reason: "There's no type …." }),
  ]);
  expect(await getStats(env, "mcp", "all")).toMatchObject({
    used: 3,
    outcomes: { success: 6, fail: 1 },
    tools: [
      { label: "benchmark", success: 6, fail: 0 },
      { label: "inspect", success: 0, fail: 1 },
    ],
    clients: [{ label: "claude-code", count: 3 }],
    failures: [{ label: "inspect: There's no type ….", count: 1 }],
    benchmarkDuration: { median: 5000 },
    compared: { sessions: 2, faster: 1, medianGain: 0.5 },
  });
  const { events } = await listEvents(
    env,
    "mcp_tool_call_fail",
    "inspect",
    null,
  );
  expect(events).toMatchObject([{ tool: "inspect", mode: "MCP" }]);
});

test("counts and lists the calls of each tool", async () => {
  const env = createEnv([
    launch("/a", 1),
    toolCall("a", "benchmark"),
    toolCall("a", "benchmark", { reason: "It's too old." }),
    toolCall("a", "inspect"),
    // what it was called until 0.3.0
    toolCall("a", "awards"),
    toolCall("b", "findings"),
    // anybody can send events
    toolCall("b", "something else"),
  ]);
  expect(await getCounts(env)).toMatchObject({
    events: {
      app_started_success: 1,
      mcp_tool_call_success: 5,
      mcp_tool_call_fail: 1,
    },
    tools: {
      benchmark: { success: 1, fail: 1 },
      inspect: { success: 1, fail: 0 },
      findings: { success: 2, fail: 0 },
      treemap: { success: 0, fail: 0 },
      query: { success: 0, fail: 0 },
      files: { success: 0, fail: 0 },
      checkers: { success: 0, fail: 0 },
      find_projects: { success: 0, fail: 0 },
      open_in_app: { success: 0, fail: 0 },
      guide: { success: 0, fail: 0 },
      bug_report: { success: 0, fail: 0 },
      feedback: { success: 0, fail: 0 },
      slay: { success: 0, fail: 0 },
    },
  });

  const toolsOf = async (tool: McpTool | null) => {
    const list = await listEvents(env, "mcp_tool_call_success", "", null, tool);
    return list.events.map(event => event.tool).sort();
  };
  expect(await toolsOf("inspect")).toEqual(["inspect"]);
  expect(await toolsOf("slay")).toEqual([]);
  expect(await toolsOf("findings")).toEqual(["findings", "findings"]);
  expect(await toolsOf(null)).toEqual([
    "benchmark",
    "findings",
    "findings",
    "inspect",
    "something else",
  ]);
});

const command = (
  mode: "CLI" | "CI",
  name: string,
  rest: { reason?: string; check?: unknown } = {},
): FakeEvent => ({
  name: rest.reason ? "cli_command_fail" : "cli_command_success",
  sessionId: `${mode} ${name} ${JSON.stringify(rest)}`,
  mode,
  timestamp: DAY_AGO,
  data: {
    command: name,
    duration: 3000,
    ci: mode === "CI" ? "GitHub Actions" : null,
    benchmark: null,
    check: null,
    ...rest,
  },
});

test("keeps the command line and CI apart", async () => {
  const check = (passed: boolean, limits = {}, tooMuch: string[] = []) => ({
    check: { passed, hasBaseline: !passed, limits, tooMuch, typeCount: 500 },
  });
  const env = createEnv([
    command("CLI", "benchmark"),
    command("CLI", "query", { reason: "The query didn't work." }),
    command("CI", "check", check(true)),
    command("CI", "check", check(false, { instantiateType: 3 }, ["types"])),
    command("CI", "check", { reason: "TypeScript isn't installed." }),
    toolCall("a", "benchmark"),
  ]);
  expect(await getStats(env, "cli", "all")).toMatchObject({
    outcomes: { success: 1, fail: 1 },
    failures: [{ label: "query: The query didn't work.", count: 1 }],
    benchmarkDuration: { median: 3000 },
    checks: { outcomes: { success: 0, fail: 0 }, limits: [] },
  });
  expect(await getStats(env, "ci", "all")).toMatchObject({
    outcomes: { success: 2, fail: 1 },
    commands: [{ label: "check", success: 2, fail: 1 }],
    providers: [{ label: "GitHub Actions", count: 3 }],
    checks: {
      outcomes: { success: 1, fail: 1 },
      withBaseline: 1,
      typeCount: { median: 500 },
      limits: [{ label: "instantiateType", count: 1 }],
      tooMuch: [{ label: "types", count: 1 }],
    },
  });
  expect(await getStats(env, "overview", "all")).toMatchObject({
    commands: { CLI: { success: 1, fail: 1 }, CI: { success: 2, fail: 1 } },
    checks: { success: 1, fail: 1 },
  });
  const { commands, tools } = await getCounts(env);
  expect(commands.CLI.benchmark).toEqual({ success: 1, fail: 0 });
  expect(commands.CI.check).toEqual({ success: 2, fail: 1 });
  expect(tools.benchmark).toEqual({ success: 1, fail: 0 });

  const list = (source: "CLI" | "CI") =>
    listEvents(env, "cli_command_success", "", null, null, source);
  expect((await list("CLI")).events).toMatchObject([{ tool: "benchmark" }]);
  expect((await list("CI")).events).toHaveLength(2);
});

test("every page has statistics, even without any events", async () => {
  const env = createEnv();
  for (const page of [
    "overview",
    "app-started",
    "generate-trace",
    "analyze-trace",
    "type-graph",
    "mcp",
    "cli",
    "ci",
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
