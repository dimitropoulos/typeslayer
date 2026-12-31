import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import {
  createKv,
  openDatabase,
  openFeedbackDatabase,
  toD1,
} from "@typeslayer/feedback/fake";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { readAgent } from "../worker/agent";
import type { Env } from "../worker/env";
import worker from "../worker/index";

const CHROME =
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36";

let visits: DatabaseSync;
let feedback: DatabaseSync;
let env: Env;
let isLimited: boolean;

beforeEach(() => {
  isLimited = false;
  visits = openDatabase(
    join(import.meta.dirname, "../migrations/0001_views.sql"),
  );
  feedback = openFeedbackDatabase();
  const limit = {
    limit: async () => ({ success: !isLimited }),
  } as unknown as RateLimit;
  env = {
    ASSETS: {
      fetch: async (request: Request) => {
        const { pathname } = new URL(request.url);
        return new Response("a page", {
          status: pathname.startsWith("/nope")
            ? 404
            : pathname === "/old"
              ? 301
              : 200,
        });
      },
    } as unknown as Fetcher,
    VISITS: toD1(visits),
    VISIT_LIMIT: limit,
    FEEDBACK: toD1(feedback),
    BUG_REPORTS: createKv().kv,
    LIMIT: limit,
    // see `github.test.ts`
    GITHUB_APP_KEY: { get: async () => "unset" },
    GITHUB_WEBHOOK_SECRET: { get: async () => "unset" },
  };
});

const send = async (
  url: string,
  {
    headers = {},
    ...init
  }: {
    method?: string;
    body?: BodyInit;
    headers?: Record<string, string>;
  } = {},
) => {
  const waiting: Promise<unknown>[] = [];
  const request = new Request(new URL(url, "https://typeslayer.dev"), {
    ...init,
    headers: {
      "user-agent": CHROME,
      "sec-fetch-dest": "document",
      "cf-connecting-ip": "192.0.2.1",
      ...headers,
    },
  });
  Object.defineProperty(request, "cf", {
    value: { country: "DE", city: "Berlin", colo: "TXL" },
  });
  const response = await worker.fetch(
    request as unknown as Parameters<typeof worker.fetch>[0],
    env,
    {
      waitUntil: (work: Promise<unknown>) => waiting.push(work),
    } as unknown as ExecutionContext,
  );
  await Promise.all(waiting);
  return response as unknown as Response;
};

const views = () =>
  visits.prepare("SELECT * FROM views ORDER BY id").all() as Record<
    string,
    string | number | null
  >[];

describe("counting visits", () => {
  it("remembers what somebody looked at, but not who it was", async () => {
    await send("/docs/ci/?utm_source=newsletter&secret=1", {
      headers: {
        referer: "https://www.reddit.com/r/typescript/?token=2",
        "accept-language": "de-DE,de;q=0.9",
      },
    });
    const [view] = views();
    expect(view).toMatchObject({
      path: "/docs/ci",
      status: 200,
      referrer_host: "reddit.com",
      referrer_path: "/r/typescript/",
      utm_source: "newsletter",
      country: "DE",
      city: "Berlin",
      language: "de",
      browser: "Chrome",
      browser_version: "159",
      os: "Linux",
      device: "desktop",
      bot: null,
    });
    const everything = JSON.stringify([
      views(),
      visits.prepare("SELECT * FROM salts").all(),
    ]);
    for (const secret of ["192.0.2.1", "secret", "token", "Mozilla"]) {
      expect(everything).not.toContain(secret);
    }
  });

  it("knows who's the same, but only for a day", async () => {
    vi.useFakeTimers({
      now: new Date("2030-01-01T12:00:00Z"),
      toFake: ["Date"],
    });
    try {
      await send("/");
      await send("/docs", { headers: { referer: "https://typeslayer.dev/" } });
      await send("/", { headers: { "cf-connecting-ip": "192.0.2.2" } });
      vi.setSystemTime(new Date("2030-01-02T12:00:00Z"));
      await send("/");
    } finally {
      vi.useRealTimers();
    }
    const [first, second, other, tomorrow] = views();
    expect(second.visitor).toBe(first.visitor);
    expect(second.from_path).toBe("/");
    expect(second.referrer_host).toBeNull();
    expect(other.visitor).not.toBe(first.visitor);
    expect(tomorrow.visitor).not.toBe(first.visitor);
    expect(visits.prepare("SELECT day FROM salts").all()).toEqual([
      { day: "2030-01-02" },
    ]);
  });

  it("only counts pages, and pages that don't exist", async () => {
    await send("/nope");
    await send("/robots.txt");
    for (const path of [
      "/favicon.svg",
      "/nope/wp-login.php",
      "/.env",
      "/old",
    ]) {
      await send(path);
    }
    await send("/", { method: "HEAD" });
    await send("/", { headers: { "sec-purpose": "prefetch;prerender" } });
    expect(views().map(({ path, status }) => [path, status])).toEqual([
      ["/nope", 404],
      ["/robots.txt", 200],
    ]);
  });

  it("doesn't let one address fill it up", async () => {
    isLimited = true;
    expect((await send("/")).status).toBe(200);
    expect(views()).toEqual([]);
  });

  it("shows the page if it can't be counted", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    visits.exec("DROP TABLE views");
    expect((await send("/")).status).toBe(200);
    expect(log).toHaveBeenCalledOnce();
    log.mockRestore();
  });
});

describe("who's asking", () => {
  const read = (agent: string, isBrowser = true) =>
    readAgent(
      new Headers({
        "user-agent": agent,
        ...(isBrowser && { "sec-fetch-dest": "document" }),
      }),
    );

  it.each([
    [
      "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; GPTBot/1.3; +https://openai.com/gptbot)",
      "GPTBot",
      "ai-training",
    ],
    [
      "Claude-User (claude-code/2.1.358; +https://support.anthropic.com/)",
      "Claude-User",
      "ai-answers",
    ],
    [
      "Mozilla/5.0 (Linux; Android 6.0.1; Nexus 5X Build/MMB29P) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Mobile Safari/537.36 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
      "Googlebot",
      "search",
    ],
    [
      "Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)",
      "Slackbot",
      "preview",
    ],
    [
      "Mozilla/5.0 (compatible; AhrefsBot/7.0; +http://ahrefs.com/robot/)",
      "AhrefsBot",
      "seo",
    ],
    ["curl/8.19.0", "curl", "tool"],
    ["SomethingNew-Crawler/1.0", "SomethingNew-Crawler", "other"],
    ["Reeder/5 (https://example.com)", "Reeder", "other"],
    ["", "no name", "other"],
    [CHROME, "Chrome", "pretends"],
  ])("%s", (agent, bot, botKind) => {
    expect(read(agent, false)).toMatchObject({ bot, botKind, browser: null });
  });

  it.each([
    [
      "Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1",
      "Safari",
      "26",
      "iOS",
      "phone",
    ],
    [
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36 Edg/159.0.0.0",
      "Edge",
      "159",
      "Windows",
      "desktop",
    ],
    [
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:150.0) Gecko/20100101 Firefox/150.0",
      "Firefox",
      "150",
      "macOS",
      "desktop",
    ],
    [
      "Mozilla/5.0 (Linux; Android 16; SM-X910) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36",
      "Chrome",
      "159",
      "Android",
      "tablet",
    ],
  ])("%s", (agent, browser, browserVersion, os, device) => {
    expect(read(agent)).toEqual({
      browser,
      browserVersion,
      os,
      device,
      bot: null,
      botKind: null,
    });
  });
});

describe("other addresses", () => {
  it("sends www to the real one", async () => {
    const response = await send("https://www.typeslayer.dev/docs?a=1");
    expect(response.status).toBe(301);
    expect(response.headers.get("location")).toBe(
      "https://typeslayer.dev/docs?a=1",
    );
  });

  it("keeps the previews out of search engines", async () => {
    const robots = async (url: string) =>
      (await send(url)).headers.get("x-robots-tag");
    expect(await robots("https://45.pr.typeslayer.dev/")).toBe("noindex");
    expect(await robots("/")).toBeNull();
  });
});

describe("feedback", () => {
  const FEEDBACK = {
    outcome: "not_solved",
    goal: "start it",
    didNotWork: "a white window",
    client: "typeslayer.dev",
  };

  const sendFeedback = async (headers: Record<string, string>) => {
    const form = new FormData();
    form.set("feedback", JSON.stringify(FEEDBACK));
    const encoded = new Response(form);
    const body = await encoded.arrayBuffer();
    return send("/feedback", {
      method: "POST",
      body,
      headers: {
        "content-type": encoded.headers.get("content-type") ?? "",
        "content-length": String(body.byteLength),
        ...headers,
      },
    });
  };
  const OWN = {
    origin: "https://typeslayer.dev",
    "sec-fetch-site": "same-origin",
  };

  it("keeps what somebody wrote, and doesn't count it as a visit", async () => {
    expect((await sendFeedback(OWN)).status).toBe(201);
    expect(feedback.prepare("SELECT goal, client FROM feedback").all()).toEqual(
      [{ goal: "start it", client: "typeslayer.dev" }],
    );
    expect(views()).toEqual([]);
  });

  it("only takes it from its own form", async () => {
    for (const headers of [
      {},
      { ...OWN, origin: "https://example.com" },
      { ...OWN, "sec-fetch-site": "cross-site" },
    ]) {
      expect((await sendFeedback(headers)).status).toBe(403);
    }
    expect(feedback.prepare("SELECT * FROM feedback").all()).toEqual([]);
  });
});
