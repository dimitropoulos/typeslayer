import type {
  AnalyzeTraceStats,
  AppStartedStats,
  EventName,
  GenerateTraceStats,
  Outcome,
  Outcomes,
  OverviewStats,
  Range,
  StatsByPage,
  StatsPage,
  Tally,
  TypeGraphStats,
} from "../shared/api";
import type { Env } from "./env";
import {
  classifyTraceFailure,
  countFailures,
  simplifyReason,
} from "../shared/failure-kinds";
import { spreadOf, startOf, toSeries } from "./numbers";

interface Context {
  env: Env;
  range: Range;
  now: number;
  since: number;
  previousSince: number | null;
}

/** The events of one kind in the range. Needs `name` and `since` as its first two parameters. */
const EVENTS = "FROM events WHERE name = ?1 AND timestamp >= ?2";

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
const MODES = ["GUI", "MCP"] as const;

type Step = "generate_trace" | "analyze_trace" | "type_graph";

const countOutcomes = async ({ env, since }: Context, step: Step) => {
  const { results } = await env.DB.prepare(
    `SELECT name, COUNT(*) AS count FROM events
     WHERE name IN (?1 || '_success', ?1 || '_fail') AND timestamp >= ?2 GROUP BY name`,
  )
    .bind(step, since)
    .all<{ name: string; count: number }>();
  const count = (outcome: Outcome) =>
    results.find(({ name }) => name === `${step}_${outcome}`)?.count ?? 0;
  return { success: count("success"), fail: count("fail") } satisfies Outcomes;
};

const outcomesOverTime = async (context: Context, step: Step) => {
  const { env, since, range, now } = context;
  const { results } = await env.DB.prepare(
    `SELECT date(timestamp / 1000, 'unixepoch') AS day, substr(name, length(?1) + 2) AS key, COUNT(*) AS count
     FROM events
     WHERE name IN (?1 || '_success', ?1 || '_fail') AND timestamp >= ?2
     GROUP BY day, key`,
  )
    .bind(step, since)
    .all<{ day: string; key: string; count: number }>();
  return toSeries(results, OUTCOMES, range, now);
};

const launchesOverTime = async (context: Context) => {
  const rows = await query<{ day: string; key: string; count: number }>(
    context,
    "app_started_success",
    `SELECT date(timestamp / 1000, 'unixepoch') AS day, mode AS key, COUNT(*) AS count
     ${EVENTS} GROUP BY day, mode`,
  );
  return toSeries(rows, MODES, context.range, context.now);
};

const countLaunches = async (env: Env, since: number, until: number) => {
  const row = await env.DB.prepare(
    `SELECT COUNT(*) AS launches, COUNT(DISTINCT nullif(data ->> '$.projectRoot', '')) AS projects
     FROM events WHERE name = 'app_started_success' AND timestamp >= ? AND timestamp < ?`,
  )
    .bind(since, until)
    .first<{ launches: number; projects: number }>();
  return row ?? { launches: 0, projects: 0 };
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
  const [current, previous, overTime, generateTrace, analyzeTrace, typeGraph] =
    await Promise.all([
      countLaunches(env, since, Number.MAX_SAFE_INTEGER),
      previousSince === null ? null : countLaunches(env, previousSince, since),
      launchesOverTime(context),
      countOutcomes(context, "generate_trace"),
      countOutcomes(context, "analyze_trace"),
      countOutcomes(context, "type_graph"),
    ]);
  return {
    ...current,
    previous,
    launchesOverTime: overTime,
    generateTrace,
    analyzeTrace,
    typeGraph,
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

  const [totals, overTime, platforms, versions, editors, compilers] =
    await Promise.all([
      query<{ gui: number; mcp: number; projects: number; firstOpens: number }>(
        context,
        "app_started_success",
        `SELECT
           coalesce(sum(mode = 'GUI'), 0) AS gui,
           coalesce(sum(mode = 'MCP'), 0) AS mcp,
           COUNT(DISTINCT nullif(data ->> '$.projectRoot', '')) AS projects,
           coalesce(sum(mode = 'GUI' AND json_array_length(data, '$.sourceHistory.fromFile') = 0), 0) AS firstOpens
         ${EVENTS}`,
      ),
      launchesOverTime(context),
      byProject("platform"),
      byProject("version"),
      byProject("data ->> '$.settings.preferredEditor'"),
      byProject("data ->> '$.settings.typescriptCompilerVariant'"),
    ]);
  const { gui, mcp, projects, firstOpens } = totals[0];
  return {
    launches: { GUI: gui, MCP: mcp },
    projects,
    firstOpens,
    overTime,
    platforms,
    versions,
    editors,
    compilers,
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
       ${EVENTS}`,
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
       ${EVENTS} ORDER BY timestamp DESC`,
    ),
  ]);

  const packageManagers = new Map<string, Outcomes>();
  const count = (rows: { packageManager: string | null }[], key: Outcome) => {
    for (const { packageManager } of rows) {
      const label = packageManager ?? "unknown";
      const entry = packageManagers.get(label) ?? { success: 0, fail: 0 };
      entry[key] += 1;
      packageManagers.set(label, entry);
    }
  };
  count(successes, "success");
  count(failures, "fail");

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
    packageManagers: [...packageManagers]
      .map(([label, counts]) => ({ label, ...counts }))
      .sort((a, b) => b.success + b.fail - (a.success + a.fail)),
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
};

export const isStatsPage = (page: string): page is StatsPage =>
  Object.hasOwn(PAGES, page);

export const getStats = <Page extends StatsPage>(
  env: Env,
  page: Page,
  range: Range,
): Promise<StatsByPage[Page]> => {
  const now = Date.now();
  return PAGES[page]({ env, range, now, ...startOf(range, now) });
};
