import { readAgent } from "./agent";
import type { Env } from "./env";

/** Nobody needs more than this to know what it was */
const MAX_LENGTH = 200;

const cut = (text: string | null | undefined) =>
  text ? text.slice(0, MAX_LENGTH) : null;

/** Pages and what bots read to find them, and not pictures or what somebody looks for to break in */
const isPage = (path: string) =>
  !/\.[^/]*$/.test(path) || /^\/[\w.-]+\.(?:txt|xml)$/.test(path);

const toDay = (time: number) => new Date(time).toISOString().slice(0, 10);

let today: { day: string; salt: string } | undefined;

/** Every Worker has to have the same one, so it's in the database for as long as it's needed */
const saltOf = async (db: D1Database, day: string) => {
  if (today?.day !== day) {
    const row = await db
      .prepare(
        `INSERT INTO salts (day, salt) VALUES (?, ?)
         ON CONFLICT (day) DO UPDATE SET day = day RETURNING salt`,
      )
      .bind(day, crypto.randomUUID())
      .first<{ salt: string }>();
    if (!row) {
      throw new Error("There's no salt for today");
    }
    today = { day, salt: row.salt };
    await db.prepare("DELETE FROM salts WHERE day < ?").bind(day).run();
  }
  return today.salt;
};

const hash = async (...parts: string[]) => {
  const bytes = new TextEncoder().encode(parts.join("\n"));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest, 0, 8)]
    .map(byte => byte.toString(16).padStart(2, "0"))
    .join("");
};

const readReferrer = (referrer: string | null, host: string) => {
  const url = referrer && URL.canParse(referrer) ? new URL(referrer) : null;
  if (!url) {
    return { host: null, path: null, from: null };
  }
  if (url.host === host) {
    return { host: null, path: null, from: url.pathname };
  }
  return {
    // apps have addresses like android-app://com.slack
    host: url.host.replace(/^www\./, "") || null,
    path: url.pathname === "/" ? null : url.pathname,
    from: null,
  };
};

/** Remembers that somebody looked at a page. `duration` is how long it took to answer. */
export const recordView = async (
  request: Request<unknown, IncomingRequestCfProperties>,
  { status }: { status: number },
  duration: number,
  env: Env,
) => {
  const { headers, cf } = request;
  const url = new URL(request.url);
  if (
    request.method !== "GET" ||
    !isPage(url.pathname) ||
    // the next request is for where it sends them to
    (status >= 300 && status < 400 && status !== 304) ||
    // the browser only guesses that somebody will want it
    /prefetch|prerender/.test(headers.get("sec-purpose") ?? "")
  ) {
    return;
  }
  // It's only used for these two, and not stored
  const address = headers.get("cf-connecting-ip") ?? "unknown";
  if (!(await env.VISIT_LIMIT.limit({ key: address })).success) {
    return;
  }

  const time = Date.now();
  const agent = readAgent(headers);
  const referrer = readReferrer(headers.get("referer"), url.host);
  const visitor =
    agent.bot === null
      ? await hash(
          await saltOf(env.VISITS, toDay(time)),
          address,
          headers.get("user-agent") ?? "",
        )
      : null;

  const view = {
    time,
    path: cut(url.pathname.replace(/(.)\/+$/, "$1")),
    // the browser had it already, but somebody still looked at it
    status: status === 304 ? 200 : status,
    visitor,
    referrer_host: cut(referrer.host),
    referrer_path: cut(referrer.path),
    from_path: cut(referrer.from),
    utm_source: cut(
      url.searchParams.get("utm_source") ?? url.searchParams.get("ref"),
    ),
    utm_medium: cut(url.searchParams.get("utm_medium")),
    utm_campaign: cut(url.searchParams.get("utm_campaign")),
    country: cf?.country ?? null,
    region: cf?.region ?? null,
    city: cf?.city ?? null,
    network: cut(cf?.asOrganization),
    language:
      headers
        .get("accept-language")
        ?.match(/^[a-z]{2,3}/i)?.[0]
        .toLowerCase() ?? null,
    browser: agent.browser,
    browser_version: agent.browserVersion,
    os: agent.os,
    device: agent.device,
    bot: agent.bot,
    bot_kind: agent.botKind,
    colo: cf?.colo ?? null,
    duration: Math.round(duration),
  };
  const columns = Object.keys(view);
  await env.VISITS.prepare(
    `INSERT INTO views (${columns.join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`,
  )
    .bind(...Object.values(view))
    .run();
};
