import type { BotKind } from "@typeslayer/website/agent";
import {
  type Audience,
  type Channel,
  type ChannelGroup,
  CHANNEL_GROUPS,
  CHANNELS,
  DIMENSIONS,
  type PageVisits,
  type Range,
  type StatsByVisitPage,
  type Tally,
  type View,
  type ViewsResponse,
  type VisitBots,
  type VisitCounts,
  type VisitFilters,
  type VisitOverview,
  type VisitPage,
  type VisitPages,
  type VisitSources,
  type VisitVisitors,
} from "../shared/api";
import type { Env } from "./env";
import { HttpError } from "./http";
import { spreadOf, startOf, toSeries } from "./numbers";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
/** After this long without a new page, it's another visit */
const PAUSE = 30 * MINUTE;
/** More of anything isn't useful to look at */
const MAX_ROWS = 100;

interface Context {
  env: Env;
  range: Range;
  filters: VisitFilters;
  now: number;
  since: number;
  previousSince: number | null;
}

/** The names of the columns are ours, and the values are only ever parameters. Those begin with the 3rd. */
const conditionsOf = (filters: VisitFilters) => {
  const used = DIMENSIONS.filter(dimension => filters[dimension] !== undefined);
  return {
    sql: used
      // `status` is a number, and everything from an address is a text
      .map(
        (dimension, index) => ` AND CAST(${dimension} AS TEXT) = ?${index + 3}`,
      )
      .join(""),
    values: used.map(dimension => filters[dimension] ?? ""),
  };
};

const query = async <Row>(
  { env, since, filters }: Context,
  toSql: (matches: string) => string,
  until = Number.MAX_SAFE_INTEGER,
) => {
  const { sql, values } = conditionsOf(filters);
  const { results } = await env.VISITS.prepare(toSql(sql))
    .bind(since, until, ...values)
    .all<Row>();
  return results;
};

/**
 * What people looked at, as `seen`. Every view knows which visit it belongs to, and if it's the first or the last one of
 * it. The filters come after that, so that a page can be the first one even if it's the only one that's shown.
 */
const withVisits = (matches: string) => `
  WITH gaps AS (
    SELECT *, time - lag(time) OVER (PARTITION BY visitor ORDER BY time, id) AS gap
    FROM views WHERE bot IS NULL AND time >= ?1 AND time < ?2
  ), numbered AS (
    SELECT *, visitor || sum(gap IS NULL OR gap > ${PAUSE}) OVER (PARTITION BY visitor ORDER BY time, id) AS visit
    FROM gaps
  ), placed AS (
    SELECT *,
      row_number() OVER (PARTITION BY visit ORDER BY time, id) = 1 AS is_first,
      row_number() OVER (PARTITION BY visit ORDER BY time DESC, id DESC) = 1 AS is_last
    FROM numbered
  ), seen AS (
    SELECT * FROM placed WHERE 1${matches}
  )`;

/** How often there's each of them, without the views that don't have it */
const tally = (
  context: Context,
  column: string,
  count: "COUNT(*)" | "COUNT(DISTINCT visitor)",
  condition = "1",
) =>
  query<Tally>(
    context,
    matches => `${withVisits(matches)}
      SELECT ${column} AS label, ${count} AS count FROM seen
      WHERE label IS NOT NULL AND ${condition}
      GROUP BY label ORDER BY count DESC, label LIMIT ${MAX_ROWS}`,
  );

const countVisits = async (
  context: Context,
  until?: number,
): Promise<VisitCounts> => {
  const [counts] = await query<VisitCounts>(
    context,
    matches => `${withVisits(matches)}
      SELECT COUNT(DISTINCT visitor) AS visitors, COUNT(DISTINCT visit) AS visits, COUNT(*) AS views,
        coalesce(sum(is_first AND is_last), 0) AS bounces
      FROM seen`,
    until,
  );
  return counts;
};

const DAY_OF_VIEW = "date(time / 1000, 'unixepoch')";

const overview = async (context: Context): Promise<VisitOverview> => {
  const { env, range, now, since, previousSince } = context;
  const firstHour = Math.floor(now / HOUR - 23) * HOUR;
  const [
    counts,
    previous,
    lengths,
    durations,
    [{ notFound }],
    [{ bots }],
    days,
    recent,
    hours,
    pages,
    sources,
    countries,
  ] = await Promise.all([
    countVisits(context),
    previousSince === null
      ? null
      : countVisits({ ...context, since: previousSince }, since),
    query<{ length: number }>(
      context,
      matches => `${withVisits(matches)}
        SELECT max(time) - min(time) AS length FROM seen GROUP BY visit HAVING COUNT(*) > 1`,
    ),
    query<{ duration: number }>(
      context,
      matches =>
        `SELECT duration FROM views WHERE time >= ?1 AND time < ?2${matches}
         ORDER BY time DESC LIMIT 5000`,
    ),
    query<{ notFound: number }>(
      context,
      matches =>
        `SELECT COUNT(*) AS notFound FROM views
         WHERE bot IS NULL AND status = 404 AND time >= ?1 AND time < ?2${matches}`,
    ),
    query<{ bots: number }>(
      context,
      matches =>
        `SELECT COUNT(*) AS bots FROM views
         WHERE bot IS NOT NULL AND time >= ?1 AND time < ?2${matches}`,
    ),
    query<{ day: string; visitors: number; views: number }>(
      context,
      matches => `${withVisits(matches)}
        SELECT ${DAY_OF_VIEW} AS day, COUNT(DISTINCT visitor) AS visitors, COUNT(*) AS views
        FROM seen GROUP BY day`,
    ),
    env.VISITS.prepare(
      "SELECT COUNT(DISTINCT visitor) AS now FROM views WHERE bot IS NULL AND time >= ?",
    )
      .bind(now - PAUSE)
      .first<{ now: number }>(),
    query<{ hour: number; views: number }>(
      { ...context, since: firstHour },
      matches =>
        `SELECT time / ${HOUR} AS hour, COUNT(*) AS views FROM views
         WHERE bot IS NULL AND time >= ?1 AND time < ?2${matches} GROUP BY hour`,
    ),
    tally(context, "path", "COUNT(*)"),
    tally(
      context,
      "coalesce(utm_source, referrer_host, 'direct')",
      "COUNT(*)",
      "is_first",
    ),
    tally(context, "country", "COUNT(DISTINCT visitor)"),
  ]);
  const rows = days.flatMap(({ day, visitors, views }) => [
    { day, key: "visitors", count: visitors },
    { day, key: "views", count: views },
  ]);
  return {
    counts,
    previous,
    length: spreadOf(lengths.map(({ length }) => length)),
    duration: spreadOf(durations.map(({ duration }) => duration)),
    notFound,
    bots,
    overTime: toSeries(rows, ["visitors", "views"], range, now),
    now: recent?.now ?? 0,
    hours: {
      unit: "hour",
      buckets: Array.from({ length: 24 }, (_, index) => {
        const start = firstHour + index * HOUR;
        const views =
          hours.find(({ hour }) => hour * HOUR === start)?.views ?? 0;
        return { start: new Date(start).toISOString(), values: { views } };
      }),
    },
    pages,
    sources,
    countries,
  };
};

const pages = async (context: Context): Promise<VisitPages> => {
  const [pages, steps, notFound] = await Promise.all([
    query<PageVisits>(
      context,
      matches => `${withVisits(matches)}
        SELECT path, COUNT(*) AS views, COUNT(DISTINCT visitor) AS visitors,
          sum(is_first) AS entries, sum(is_last) AS exits, sum(is_first AND is_last) AS bounces
        FROM seen WHERE status <> 404
        GROUP BY path ORDER BY views DESC, path LIMIT ${MAX_ROWS}`,
    ),
    query<VisitPages["steps"][number]>(
      context,
      matches =>
        `SELECT from_path AS "from", path AS "to", COUNT(*) AS count FROM views
         WHERE bot IS NULL AND from_path IS NOT NULL AND from_path <> path
           AND time >= ?1 AND time < ?2${matches}
         GROUP BY from_path, path ORDER BY count DESC, from_path, path LIMIT ${MAX_ROWS}`,
    ),
    query<VisitPages["notFound"][number]>(
      context,
      // with `max(time)`, SQLite takes the other columns from that same row
      matches =>
        `SELECT path, count, coalesce(from_path, referrer_host || coalesce(referrer_path, '')) AS "from" FROM (
           SELECT path, COUNT(*) AS count, from_path, referrer_host, referrer_path,
             max(CASE WHEN from_path IS NOT NULL OR referrer_host IS NOT NULL THEN time ELSE 0 END)
           FROM views WHERE bot IS NULL AND status = 404 AND time >= ?1 AND time < ?2${matches}
           GROUP BY path
         ) ORDER BY count DESC, path LIMIT ${MAX_ROWS}`,
    ),
  ]);
  return { pages, steps, notFound };
};

const HOSTS: [channel: Channel, pattern: RegExp][] = [
  [
    "ai",
    /(^|\.)(chatgpt\.com|openai\.com|claude\.ai|perplexity\.ai|gemini\.google\.com|copilot\.microsoft\.com|grok\.com|deepseek\.com|mistral\.ai|phind\.com|you\.com)$/,
  ],
  [
    "search",
    /(^|\.)(google\.[a-z.]+|bing\.com|duckduckgo\.com|kagi\.com|ecosia\.org|yahoo\.com|yandex\.[a-z]+|baidu\.com|startpage\.com|search\.brave\.com|qwant\.com)$/,
  ],
  [
    "social",
    /(^|\.)(reddit\.com|news\.ycombinator\.com|twitter\.com|x\.com|t\.co|bsky\.app|linkedin\.com|lnkd\.in|facebook\.com|mastodon\.social|discord\.com|youtube\.com|lobste\.rs|slack\.com|com\.slack|threads\.net|telegram\.org|t\.me)$/,
  ],
  [
    "code",
    /(^|\.)(github\.com|gitlab\.com|npmjs\.com|stackoverflow\.com|stackexchange\.com|typescriptlang\.org|dev\.to|npmx\.dev)$/,
  ],
];

const groupOf = (channel: Channel): ChannelGroup =>
  channel === "direct" || channel === "search" || channel === "ai"
    ? channel
    : "links";

const channelOf = (referrer: string | null, campaign: string | null) => {
  if (campaign !== null) {
    return "campaign";
  }
  if (referrer === null) {
    return "direct";
  }
  return HOSTS.find(([, pattern]) => pattern.test(referrer))?.[0] ?? "website";
};

const sources = async (context: Context): Promise<VisitSources> => {
  const of = (column: string) => tally(context, column, "COUNT(*)", "is_first");
  const [
    begins,
    referrers,
    referrerPages,
    utm_source,
    utm_medium,
    utm_campaign,
    landings,
  ] = await Promise.all([
    query<{
      day: string;
      referrer: string | null;
      campaign: string | null;
      count: number;
    }>(
      context,
      matches => `${withVisits(matches)}
        SELECT ${DAY_OF_VIEW} AS day, referrer_host AS referrer,
          coalesce(utm_source, utm_campaign) AS campaign, COUNT(*) AS count
        FROM seen WHERE is_first GROUP BY day, referrer, campaign`,
    ),
    of("referrer_host"),
    of("referrer_host || referrer_path"),
    of("utm_source"),
    of("utm_medium"),
    of("utm_campaign"),
    query<VisitSources["landings"][number]>(
      context,
      matches => `${withVisits(matches)}
        SELECT coalesce(utm_source, referrer_host) AS referrer, path, COUNT(*) AS count
        FROM seen WHERE is_first AND referrer IS NOT NULL
        GROUP BY referrer, path ORDER BY count DESC, referrer, path LIMIT ${MAX_ROWS}`,
    ),
  ]);
  const byDay = begins.map(({ day, referrer, campaign, count }) => ({
    day,
    key: channelOf(referrer, campaign),
    count,
  }));
  const channels = CHANNELS.map(channel => ({
    channel,
    count: byDay
      .filter(({ key }) => key === channel)
      .reduce((sum, { count }) => sum + count, 0),
  }));
  return {
    visits: channels.reduce((sum, { count }) => sum + count, 0),
    channels: channels
      .filter(({ count }) => count > 0)
      .sort((a, b) => b.count - a.count),
    overTime: toSeries(
      byDay.map(({ day, key, count }) => ({ day, key: groupOf(key), count })),
      CHANNEL_GROUPS,
      context.range,
      context.now,
    ),
    referrers,
    referrerPages,
    campaigns: { utm_source, utm_medium, utm_campaign },
    landings,
  };
};

const visitors = async (context: Context): Promise<VisitVisitors> => {
  const of = (column: string) =>
    tally(context, column, "COUNT(DISTINCT visitor)");
  const [
    { visitors },
    countries,
    cities,
    networks,
    languages,
    browsers,
    versions,
    systems,
    devices,
    colos,
  ] = await Promise.all([
    countVisits(context),
    of("country"),
    of("city"),
    of("network"),
    of("language"),
    of("browser"),
    of("browser || ' ' || browser_version"),
    of("os"),
    of("device"),
    of("colo"),
  ]);
  return {
    visitors,
    countries,
    cities,
    networks,
    languages,
    browsers,
    versions,
    systems,
    devices,
    colos,
  };
};

const GROUPS: Partial<Record<BotKind, "answers" | "training" | "search">> = {
  "ai-answers": "answers",
  "ai-training": "training",
  search: "search",
};

const bots = async (context: Context): Promise<VisitBots> => {
  const BOTS = "bot IS NOT NULL AND time >= ?1 AND time < ?2";
  const readBy = (condition: string) =>
    query<Tally>(
      context,
      matches =>
        `SELECT path AS label, COUNT(*) AS count FROM views
         WHERE ${BOTS} AND status <> 404 AND ${condition}${matches}
         GROUP BY path ORDER BY count DESC, path LIMIT ${MAX_ROWS}`,
    );
  const IS_FILE = "(path LIKE '%.txt' OR path LIKE '%.xml')";
  const [days, bots, pages, aiPages, files] = await Promise.all([
    query<{ day: string; kind: BotKind; count: number }>(
      context,
      matches =>
        `SELECT ${DAY_OF_VIEW} AS day, bot_kind AS kind, COUNT(*) AS count
         FROM views WHERE ${BOTS}${matches} GROUP BY day, kind`,
    ),
    query<VisitBots["bots"][number]>(
      context,
      matches =>
        `SELECT bot, bot_kind AS kind, COUNT(*) AS count, max(time) AS lastTime
         FROM views WHERE ${BOTS}${matches}
         GROUP BY bot, bot_kind ORDER BY count DESC, bot LIMIT ${MAX_ROWS}`,
    ),
    readBy(`NOT ${IS_FILE}`),
    readBy(`bot_kind IN ('ai-answers', 'ai-training') AND NOT ${IS_FILE}`),
    query<VisitBots["files"][number]>(
      context,
      matches =>
        `SELECT path, bot, COUNT(*) AS count FROM views
         WHERE ${BOTS} AND ${IS_FILE}${matches}
         GROUP BY path, bot ORDER BY count DESC, path, bot LIMIT ${MAX_ROWS}`,
    ),
  ]);
  const kinds = new Map<BotKind, number>();
  for (const { kind, count } of days) {
    kinds.set(kind, (kinds.get(kind) ?? 0) + count);
  }
  return {
    views: days.reduce((sum, { count }) => sum + count, 0),
    kinds: [...kinds]
      .map(([kind, count]) => ({ kind, count }))
      .sort((a, b) => b.count - a.count),
    overTime: toSeries(
      days.map(({ day, kind, count }) => ({
        day,
        key: GROUPS[kind] ?? "rest",
        count,
      })),
      ["answers", "training", "search", "rest"],
      context.range,
      context.now,
    ),
    bots,
    pages,
    aiPages,
    files,
  };
};

const PAGES: {
  [Page in VisitPage]: (context: Context) => Promise<StatsByVisitPage[Page]>;
} = { overview, pages, sources, visitors, bots };

export const isVisitPage = (page: string | undefined): page is VisitPage =>
  page !== undefined && Object.hasOwn(PAGES, page);

const createContext = (
  env: Env,
  range: Range,
  filters: VisitFilters,
): Context => {
  const now = Date.now();
  return { env, range, filters, now, ...startOf(range, now) };
};

export const getVisits = <Page extends VisitPage>(
  env: Env,
  page: Page,
  range: Range,
  filters: VisitFilters,
): Promise<StatsByVisitPage[Page]> =>
  PAGES[page](createContext(env, range, filters));

const PAGE_SIZE = 100;

const AUDIENCE_CONDITIONS: Record<Audience, string> = {
  people: "bot IS NULL",
  bots: "bot IS NOT NULL",
  all: "1",
};

/** Every single view, the latest first. `before` is what the previous page had as its `next`. */
export const listViews = async (
  env: Env,
  range: Range,
  filters: VisitFilters,
  audience: Audience,
  before: string | null,
): Promise<ViewsResponse> => {
  if (before !== null && !/^\d+$/.test(before)) {
    throw new HttpError(400, "That's not a position in the list.");
  }
  const rows = await query<View>(
    createContext(env, range, filters),
    matches =>
      `SELECT id, time, path, status, visitor, from_path AS "from",
         referrer_host || coalesce(referrer_path, '') AS referrer,
         coalesce(utm_campaign, utm_source) AS campaign,
         country, region, city, network, language,
         browser, browser_version AS version, os, device, bot, bot_kind AS botKind
       FROM views
       WHERE time >= ?1 AND id < ?2 AND ${AUDIENCE_CONDITIONS[audience]}${matches}
       ORDER BY id DESC LIMIT ${PAGE_SIZE + 1}`,
    before === null ? undefined : Number(before),
  );
  const views = rows.slice(0, PAGE_SIZE);
  const last = views.at(-1);
  return {
    views,
    next: rows.length > PAGE_SIZE && last ? String(last.id) : null,
  };
};
