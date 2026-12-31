import {
  APP_SOURCES,
  type AppSource,
  type AnalyzeTraceStats,
  type AppStartedStats,
  type CommandSource,
  type CommandStats,
  type EventName,
  describeStage,
  type GenerateTraceStats,
  type LaunchFailures,
  type Outcome,
  type Outcomes,
  type McpStats,
  type OverviewStats,
  type Range,
  type Source,
  SOURCES,
  type StatsByPage,
  type StatsPage,
  type Tally,
  type TypeGraphStats,
  type Usage,
} from "../shared/api";
import { getEcosystem } from "./ecosystem";
import type { Env } from "./env";
import { TOOL } from "./events";
import {
  classifyTraceFailure,
  countFailures,
  simplifyReason,
} from "../shared/failure-kinds";
import { spreadOf, startOf, toSeries } from "./numbers";
import { getReleases } from "./releases";

interface Context {
  env: Env;
  range: Range;
  now: number;
  since: number;
  previousSince: number | null;
  /** null for all of them */
  source: Source | null;
}

/** The events of one kind in the range. Needs `name` and `since` as its first two parameters. */
const EVENTS = "FROM events WHERE name = ?1 AND timestamp >= ?2";

/** For events that come from more than one of them. It's safe in SQL, because it's one of a few words. */
const from = (source: Source | null) =>
  source === null ? "" : `AND mode = '${source}'`;

/**
 * Agents start the MCP server for every session, also if nobody asks about types. And the app can
 * be opened just to look around. So what counts as use is that something was done.
 */
const IS_USE = "name NOT IN ('app_started_success', 'app_started_fail')";

const query = async <Row>(
  { env, since }: Context,
  name: EventName,
  sql: string,
) => {
  const { results } = await env.DB.prepare(sql).bind(name, since).all<Row>();
  return results;
};

const isPositive = (value: number | null): value is number =>
  value !== null && value > 0;

const OUTCOMES = ["success", "fail"] as const satisfies Outcome[];

type Step =
  | "generate_trace"
  | "analyze_trace"
  | "type_graph"
  | "mcp_tool_call"
  | "cli_command";

const countOutcomes = async (
  { env, since, source }: Context,
  step: Step,
): Promise<Outcomes> => {
  const { results } = await env.DB.prepare(
    `SELECT name, COUNT(*) AS count FROM events
     WHERE name IN (?1 || '_success', ?1 || '_fail') AND timestamp >= ?2 ${from(source)}
     GROUP BY name`,
  )
    .bind(step, since)
    .all<{ name: string; count: number }>();
  const count = (outcome: Outcome) =>
    results.find(({ name }) => name === `${step}_${outcome}`)?.count ?? 0;
  return { success: count("success"), fail: count("fail") };
};

const outcomesOverTime = async (context: Context, step: Step) => {
  const { env, since, range, now, source } = context;
  const { results } = await env.DB.prepare(
    `SELECT date(timestamp / 1000, 'unixepoch') AS day, substr(name, length(?1) + 2) AS key, COUNT(*) AS count
     FROM events
     WHERE name IN (?1 || '_success', ?1 || '_fail') AND timestamp >= ?2 ${from(source)}
     GROUP BY day, key`,
  )
    .bind(step, since)
    .all<{ day: string; key: string; count: number }>();
  return toSeries(results, OUTCOMES, range, now);
};

const launchesOverTime = async (
  context: Context,
  name: "app_started_success" | "app_started_fail",
) => {
  const rows = await query<{ day: string; key: string; count: number }>(
    context,
    name,
    `SELECT date(timestamp / 1000, 'unixepoch') AS day, mode AS key, COUNT(*) AS count
     ${EVENTS} GROUP BY day, mode`,
  );
  return toSeries(rows, APP_SOURCES, context.range, context.now);
};

/** Sessions where something was done. A session belongs to the day it was first used. */
const usedOverTime = async ({ env, since, range, now }: Context) => {
  const { results } = await env.DB.prepare(
    `SELECT date(first / 1000, 'unixepoch') AS day, mode AS key, COUNT(*) AS count FROM (
       SELECT mode, min(timestamp) AS first FROM events
       WHERE timestamp >= ? AND ${IS_USE} GROUP BY mode, session_id
     ) GROUP BY day, mode`,
  )
    .bind(since)
    .all<{ day: string; key: string; count: number }>();
  return toSeries(results, SOURCES, range, now);
};

const countUsed = async (env: Env, since: number, until: number) => {
  const { results } = await env.DB.prepare(
    `SELECT mode, COUNT(DISTINCT session_id) AS used,
       -- tool calls don't have it, but the traces of the same session do
       COUNT(DISTINCT nullif(data ->> '$.projectRoot', '')) AS projects
     FROM events WHERE timestamp >= ? AND timestamp < ? AND ${IS_USE} GROUP BY mode`,
  )
    .bind(since, until)
    .all<{ mode: string; used: number; projects: number }>();
  return (source: Source) =>
    results.find(({ mode }) => mode === source) ?? { used: 0, projects: 0 };
};

const countLaunches = async (context: Context) => {
  const rows = await query<{ mode: string; count: number }>(
    context,
    "app_started_success",
    `SELECT mode, COUNT(*) AS count ${EVENTS} GROUP BY mode`,
  );
  return (source: Source) =>
    rows.find(({ mode }) => mode === source)?.count ?? 0;
};

const failuresWithReason = async (context: Context, name: EventName) => {
  const rows = await query<{ id: number; reason: string | null }>(
    context,
    name,
    `SELECT id, data ->> '$.reason' AS reason ${EVENTS} ORDER BY timestamp DESC`,
  );
  return countFailures(
    rows.map(({ id, reason }) => ({
      id,
      label: simplifyReason(reason ?? "No reason given"),
    })),
  );
};

const overview = async (context: Context): Promise<OverviewStats> => {
  const { env, since, previousSince } = context;
  const [
    launches,
    used,
    previous,
    overTime,
    guiTraces,
    mcpTraces,
    analyzeTrace,
    typeGraph,
    toolCalls,
    cli,
    ci,
    checks,
  ] = await Promise.all([
    countLaunches(context),
    countUsed(env, since, Number.MAX_SAFE_INTEGER),
    previousSince === null ? null : countUsed(env, previousSince, since),
    usedOverTime(context),
    countOutcomes({ ...context, source: "GUI" }, "generate_trace"),
    countOutcomes({ ...context, source: "MCP" }, "generate_trace"),
    countOutcomes(context, "analyze_trace"),
    countOutcomes(context, "type_graph"),
    countOutcomes(context, "mcp_tool_call"),
    countOutcomes({ ...context, source: "CLI" }, "cli_command"),
    countOutcomes({ ...context, source: "CI" }, "cli_command"),
    query<Outcomes>(
      context,
      "cli_command_success",
      `SELECT coalesce(sum(data ->> '$.check.passed' = 1), 0) AS success,
         coalesce(sum(data ->> '$.check.passed' = 0), 0) AS fail
       ${EVENTS} ${from("CI")}`,
    ),
  ]);
  const usageOf = (source: AppSource, traces: Outcomes): Usage => ({
    launches: launches(source),
    used: used(source).used,
    projects: used(source).projects,
    traces,
  });
  return {
    usage: { GUI: usageOf("GUI", guiTraces), MCP: usageOf("MCP", mcpTraces) },
    previouslyUsed: previous && {
      GUI: previous("GUI").used,
      MCP: previous("MCP").used,
      CLI: previous("CLI").used,
      CI: previous("CI").used,
    },
    commands: { CLI: cli, CI: ci },
    checks: checks[0],
    usedOverTime: overTime,
    analyzeTrace,
    typeGraph,
    toolCalls,
  };
};

/** The same as what TypeSlayer tells an agent: less than 10% can be a coincidence */
const NOISE = 0.1;

/** How often each of them worked, the most used first */
const countByLabel = (
  successes: { label: string | null }[],
  failures: { label: string | null }[],
) => {
  const counts = new Map<string, Outcomes>();
  const count = (rows: { label: string | null }[], key: Outcome) => {
    for (const { label } of rows) {
      const entry = counts.get(label ?? "unknown") ?? { success: 0, fail: 0 };
      entry[key] += 1;
      counts.set(label ?? "unknown", entry);
    }
  };
  count(successes, "success");
  count(failures, "fail");
  return [...counts]
    .map(([label, outcomes]) => ({ label, ...outcomes }))
    .sort((a, b) => b.success + b.fail - (a.success + a.fail));
};

const mcp = async (context: Context): Promise<McpStats> => {
  const { env, since } = context;
  const [launches, used, outcomes, overTime, successes, failures, clients] =
    await Promise.all([
      countLaunches(context),
      countUsed(env, since, Number.MAX_SAFE_INTEGER),
      countOutcomes(context, "mcp_tool_call"),
      outcomesOverTime(context, "mcp_tool_call"),
      query<{
        sessionId: string;
        label: string | null;
        duration: number | null;
        checkTime: number | null;
        baseline: number | null;
      }>(
        context,
        "mcp_tool_call_success",
        `SELECT session_id AS sessionId,
           ${TOOL} AS label,
           data ->> '$.duration' AS duration,
           data ->> '$.benchmark.checkTime' AS checkTime,
           data ->> '$.benchmark.baselineCheckTime' AS baseline
         ${EVENTS} ORDER BY timestamp, id`,
      ),
      query<{ id: number; label: string | null; reason: string | null }>(
        context,
        "mcp_tool_call_fail",
        `SELECT id, ${TOOL} AS label, data ->> '$.reason' AS reason
         ${EVENTS} ORDER BY timestamp DESC, id DESC`,
      ),
      env.DB.prepare(
        `SELECT coalesce(data ->> '$.client.name', 'Unknown') AS label,
           COUNT(DISTINCT session_id) AS count
         FROM events
         WHERE name IN ('mcp_tool_call_success', 'mcp_tool_call_fail') AND timestamp >= ?
         GROUP BY label ORDER BY count DESC, label`,
      )
        .bind(since)
        .all<Tally>(),
    ]);

  // the last comparison of each session says how it ended
  const gains = new Map<string, number>();
  for (const { sessionId, checkTime, baseline } of successes) {
    if (isPositive(baseline) && checkTime !== null) {
      gains.set(sessionId, 1 - checkTime / baseline);
    }
  }
  const faster = [...gains.values()].filter(gain => gain > NOISE);

  return {
    launches: launches("MCP"),
    used: used("MCP").used,
    outcomes,
    overTime,
    failures: countFailures(
      failures.map(({ id, label, reason }) => ({
        id,
        label: `${label ?? "unknown"}: ${reason || "No reason given"}`,
      })),
    ),
    tools: countByLabel(successes, failures),
    clients: clients.results,
    benchmarkDuration: spreadOf(
      successes
        .filter(({ label }) => label === "benchmark")
        .map(({ duration }) => duration)
        .filter(isPositive),
    ),
    compared: {
      sessions: gains.size,
      faster: faster.length,
      medianGain: spreadOf(faster)?.median ?? null,
    },
  };
};

/** How many there are of each, the most first */
const tally = (labels: (string | null)[]): Tally[] => {
  const counts = new Map<string, number>();
  for (const label of labels) {
    counts.set(label ?? "Unknown", (counts.get(label ?? "Unknown") ?? 0) + 1);
  }
  return [...counts]
    .map(([label, count]) => ({ label, count }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
};

const commands =
  (source: CommandSource) =>
  async (everything: Context): Promise<CommandStats> => {
    const context = { ...everything, source };
    /** What's in a list or in an object of the checks that failed */
    const checksWith = (path: string, column: "key" | "value") =>
      query<Tally>(
        context,
        "cli_command_success",
        `SELECT found.${column} AS label, COUNT(*) AS count
         FROM events, json_each(events.data, '${path}') AS found
         WHERE events.name = ?1 AND events.timestamp >= ?2 ${from(source)}
         GROUP BY label ORDER BY count DESC, label`,
      );
    const [outcomes, overTime, successes, failures, limits, tooMuch] =
      await Promise.all([
        countOutcomes(context, "cli_command"),
        outcomesOverTime(context, "cli_command"),
        query<{
          label: string | null;
          platform: string | null;
          version: string | null;
          provider: string | null;
          duration: number | null;
          passed: 0 | 1 | null;
          hasBaseline: 0 | 1 | null;
          typeCount: number | null;
        }>(
          context,
          "cli_command_success",
          `SELECT ${TOOL} AS label, platform, version,
             data ->> '$.ci' AS provider,
             data ->> '$.duration' AS duration,
             data ->> '$.check.passed' AS passed,
             data ->> '$.check.hasBaseline' AS hasBaseline,
             data ->> '$.check.typeCount' AS typeCount
           ${EVENTS} ${from(source)}`,
        ),
        query<{
          id: number;
          label: string | null;
          platform: string | null;
          version: string | null;
          provider: string | null;
          reason: string | null;
        }>(
          context,
          "cli_command_fail",
          `SELECT id, ${TOOL} AS label, platform, version,
             data ->> '$.ci' AS provider,
             data ->> '$.reason' AS reason
           ${EVENTS} ${from(source)} ORDER BY timestamp DESC, id DESC`,
        ),
        checksWith("$.check.limits", "key"),
        checksWith("$.check.tooMuch", "value"),
      ]);

    const runs = [...successes, ...failures];
    const checks = successes.filter(({ passed }) => passed !== null);
    return {
      outcomes,
      overTime,
      failures: countFailures(
        failures.map(({ id, label, reason }) => ({
          id,
          label: `${label ?? "unknown"}: ${reason || "No reason given"}`,
        })),
      ),
      commands: countByLabel(successes, failures),
      platforms: tally(runs.map(({ platform }) => platform)),
      versions: tally(runs.map(({ version }) => version)),
      benchmarkDuration: spreadOf(
        successes
          .filter(({ label }) => label === "benchmark")
          .map(({ duration }) => duration)
          .filter(isPositive),
      ),
      providers: tally(runs.map(({ provider }) => provider)),
      checks: {
        outcomes: {
          success: checks.filter(({ passed }) => passed === 1).length,
          fail: checks.filter(({ passed }) => passed === 0).length,
        },
        withBaseline: checks.filter(({ hasBaseline }) => hasBaseline === 1)
          .length,
        duration: spreadOf(checks.map(c => c.duration).filter(isPositive)),
        typeCount: spreadOf(checks.map(c => c.typeCount).filter(isPositive)),
        limits,
        tooMuch,
      },
    };
  };

/** The versions after 0.3.0 */
const recordsFailures = (version: string | null) => {
  const [major, minor] = (version ?? "").split(".").map(Number);
  return major > 0 || minor > 3;
};

const launchFailures = async (context: Context): Promise<LaunchFailures> => {
  const [successes, failures, overTime] = await Promise.all([
    query<{ mode: string; version: string | null; count: number }>(
      context,
      "app_started_success",
      `SELECT mode, version, COUNT(*) AS count ${EVENTS} GROUP BY mode, version`,
    ),
    query<{
      id: number;
      mode: string;
      version: string | null;
      platform: string | null;
      stage: string | null;
      reason: string | null;
    }>(
      context,
      "app_started_fail",
      `SELECT id, mode, version, platform, data ->> '$.stage' AS stage, data ->> '$.reason' AS reason
       ${EVENTS} ORDER BY timestamp DESC`,
    ),
    launchesOverTime(context, "app_started_fail"),
  ]);
  const outcomesOf = (source: AppSource): Outcomes => ({
    success: successes
      .filter(
        ({ mode, version }) => mode === source && recordsFailures(version),
      )
      .reduce((sum, { count }) => sum + count, 0),
    fail: failures.filter(({ mode }) => mode === source).length,
  });
  return {
    outcomes: { GUI: outcomesOf("GUI"), MCP: outcomesOf("MCP") },
    overTime,
    reasons: countFailures(
      failures.map(({ id, reason }) => ({
        id,
        label: reason ?? "No reason given",
      })),
    ),
    stages: tally(failures.map(({ stage }) => describeStage(stage))),
    platforms: tally(failures.map(({ platform }) => platform)),
    versions: tally(failures.map(({ version }) => version)),
  };
};

const appStarted = async (context: Context): Promise<AppStartedStats> => {
  // With `max(timestamp)`, SQLite takes the other columns from that same row
  const byProject = (column: string) =>
    query<Tally>(
      context,
      "app_started_success",
      `SELECT label, COUNT(*) AS count FROM (
         SELECT coalesce(${column}, 'Unknown') AS label, max(timestamp)
         ${EVENTS} AND data ->> '$.projectRoot' <> ''
         GROUP BY data ->> '$.projectRoot'
       ) GROUP BY label ORDER BY count DESC, label`,
    );

  const [totals, overTime, platforms, versions, editors, compilers, failed] =
    await Promise.all([
      query<{
        gui: number;
        mcp: number;
        openedByMcp: number;
        projects: number;
        firstOpens: number;
      }>(
        context,
        "app_started_success",
        `SELECT
           coalesce(sum(mode = 'GUI'), 0) AS gui,
           coalesce(sum(mode = 'MCP'), 0) AS mcp,
           coalesce(sum(data ->> '$.openedByMcp'), 0) AS openedByMcp,
           COUNT(DISTINCT nullif(data ->> '$.projectRoot', '')) AS projects,
           coalesce(sum(mode = 'GUI' AND json_array_length(data, '$.sourceHistory.fromFile') = 0), 0) AS firstOpens
         ${EVENTS}`,
      ),
      launchesOverTime(context, "app_started_success"),
      byProject("platform"),
      byProject("version"),
      byProject("data ->> '$.settings.preferredEditor'"),
      byProject("data ->> '$.settings.typescriptCompilerVariant'"),
      launchFailures(context),
    ]);
  const { gui, mcp, openedByMcp, projects, firstOpens } = totals[0];
  return {
    launches: { GUI: gui, MCP: mcp },
    openedByMcp,
    projects,
    firstOpens,
    overTime,
    platforms,
    versions,
    editors,
    compilers,
    failed,
  };
};

const generateTrace = async (context: Context): Promise<GenerateTraceStats> => {
  const [outcomes, overTime, successes, failures] = await Promise.all([
    countOutcomes(context, "generate_trace"),
    outcomesOverTime(context, "generate_trace"),
    query<{
      id: number;
      packageManager: string | null;
      projectRoot: string | null;
      duration: number | null;
      typeCount: number | null;
      traceSize: number | null;
      typesSize: number | null;
    }>(
      context,
      "generate_trace_success",
      `SELECT id,
         data ->> '$.packageManager' AS packageManager,
         data ->> '$.projectRoot' AS projectRoot,
         data ->> '$.duration' AS duration,
         data ->> '$.typeCount' AS typeCount,
         data ->> '$.traceJsonFileSize' AS traceSize,
         data ->> '$.typesJsonFileSize' AS typesSize
       ${EVENTS} ${from(context.source)}`,
    ),
    query<{
      id: number;
      packageManager: string | null;
      stdout: string;
      stderr: string;
    }>(
      context,
      "generate_trace_fail",
      `SELECT id,
         data ->> '$.packageManager' AS packageManager,
         substr(coalesce(data ->> '$.stdout', ''), 1, 1500) AS stdout,
         substr(coalesce(data ->> '$.stderr', ''), 1, 1500) AS stderr
       ${EVENTS} ${from(context.source)} ORDER BY timestamp DESC`,
    ),
  ]);

  // the biggest trace of each project
  const mostTypes = new Map<string | null, (typeof successes)[number]>();
  for (const trace of successes) {
    const known = mostTypes.get(trace.projectRoot);
    if ((trace.typeCount ?? 0) > (known?.typeCount ?? 0)) {
      mostTypes.set(trace.projectRoot, trace);
    }
  }

  return {
    outcomes,
    overTime,
    failures: countFailures(
      failures.map(({ id, stdout, stderr }) => ({
        id,
        label: classifyTraceFailure(stdout, stderr),
      })),
    ),
    packageManagers: countByLabel(
      successes.map(({ packageManager }) => ({ label: packageManager })),
      failures.map(({ packageManager }) => ({ label: packageManager })),
    ),
    duration: spreadOf(successes.map(t => t.duration).filter(isPositive)),
    typeCount: spreadOf(successes.map(t => t.typeCount).filter(isPositive)),
    traceSize: spreadOf(successes.map(t => t.traceSize).filter(isPositive)),
    typesSize: spreadOf(successes.map(t => t.typesSize).filter(isPositive)),
    mostTypes: [...mostTypes.values()]
      .map(({ id, projectRoot, typeCount }) => ({
        id,
        projectRoot,
        value: typeCount ?? 0,
      }))
      .sort((a, b) => b.value - a.value)
      .slice(0, 10),
  };
};

const analyzeTrace = async (context: Context): Promise<AnalyzeTraceStats> => {
  const [outcomes, overTime, failures, rows, depthLimits] = await Promise.all([
    countOutcomes(context, "analyze_trace"),
    outcomesOverTime(context, "analyze_trace"),
    failuresWithReason(context, "analyze_trace_fail"),
    query<{
      duration: number | null;
      files: number | null;
      hotspots: number | null;
      duplicates: number | null;
    }>(
      context,
      "analyze_trace_success",
      `SELECT
         data ->> '$.duration' AS duration,
         data ->> '$.fileStatistics.totalFiles' AS files,
         data ->> '$.totalHotspots' AS hotspots,
         data ->> '$.totalDuplicatePackages' AS duplicates
       ${EVENTS}`,
    ),
    query<Tally>(
      context,
      "analyze_trace_success",
      `SELECT limits.key AS label, sum(limits.value > 0) AS count
       FROM events, json_each(events.data, '$.depthLimitCounts') AS limits
       WHERE events.name = ?1 AND events.timestamp >= ?2
       GROUP BY limits.key ORDER BY count DESC, label`,
    ),
  ]);
  return {
    outcomes,
    overTime,
    failures,
    duration: spreadOf(rows.map(r => r.duration).filter(isPositive)),
    files: spreadOf(rows.map(r => r.files).filter(isPositive)),
    withHotspots: rows.filter(r => isPositive(r.hotspots)).length,
    withDuplicatePackages: rows.filter(r => isPositive(r.duplicates)).length,
    depthLimits: depthLimits.map(({ label, count }) => ({
      label: label.replace("_DepthLimit", ""),
      count,
    })),
  };
};

const typeGraph = async (context: Context): Promise<TypeGraphStats> => {
  const [outcomes, overTime, failures, rows, linkKinds] = await Promise.all([
    countOutcomes(context, "type_graph"),
    outcomesOverTime(context, "type_graph"),
    failuresWithReason(context, "type_graph_fail"),
    query<{
      id: number;
      sessionId: string;
      duration: number | null;
      nodes: number | null;
      links: number | null;
      projectRoot: string | null;
    }>(
      context,
      "type_graph_success",
      // these events don't have the project themselves, but others of the same session do
      `SELECT id, session_id AS sessionId,
         data ->> '$.duration' AS duration,
         data ->> '$.nodeCount' AS nodes,
         data ->> '$.linkCount' AS links,
         (SELECT traces.data ->> '$.projectRoot' FROM events AS traces
          WHERE traces.session_id = events.session_id AND traces.name = 'generate_trace_success'
          LIMIT 1) AS projectRoot
       ${EVENTS}`,
    ),
    query<Tally>(
      context,
      "type_graph_success",
      `SELECT kinds.key AS label, sum(kinds.value ->> '$.linkCount') AS count
       FROM events, json_each(events.data, '$.linkKindDataByKind') AS kinds
       WHERE events.name = ?1 AND events.timestamp >= ?2
       GROUP BY kinds.key ORDER BY count DESC`,
    ),
  ]);

  const biggest = new Map<string, (typeof rows)[number]>();
  for (const graph of rows) {
    const key = graph.projectRoot ?? graph.sessionId;
    if ((graph.nodes ?? 0) > (biggest.get(key)?.nodes ?? 0)) {
      biggest.set(key, graph);
    }
  }

  return {
    outcomes,
    overTime,
    failures,
    duration: spreadOf(rows.map(r => r.duration).filter(isPositive)),
    nodes: spreadOf(rows.map(r => r.nodes).filter(isPositive)),
    links: spreadOf(rows.map(r => r.links).filter(isPositive)),
    linkKinds,
    biggest: [...biggest.values()]
      .map(({ id, sessionId, projectRoot, nodes }) => ({
        id,
        sessionId,
        projectRoot,
        value: nodes ?? 0,
      }))
      .sort((a, b) => b.value - a.value)
      .slice(0, 10),
  };
};

const PAGES: {
  [Page in StatsPage]: (context: Context) => Promise<StatsByPage[Page]>;
} = {
  overview,
  "app-started": appStarted,
  "generate-trace": generateTrace,
  "analyze-trace": analyzeTrace,
  "type-graph": typeGraph,
  releases: getReleases,
  ecosystem: getEcosystem,
  mcp,
  cli: commands("CLI"),
  ci: commands("CI"),
};

export const isStatsPage = (page: string): page is StatsPage =>
  Object.hasOwn(PAGES, page);

export const getStats = <Page extends StatsPage>(
  env: Env,
  page: Page,
  range: Range,
  source: Source | null = null,
): Promise<StatsByPage[Page]> => {
  const now = Date.now();
  return PAGES[page]({ env, range, now, source, ...startOf(range, now) });
};
