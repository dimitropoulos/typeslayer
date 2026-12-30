import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { beforeEach, expect, test } from "vitest";
import { openDatabase, toD1 } from "../../feedback/test/fake";
import type { Env } from "../worker/env";
import { getVisits, listViews } from "../worker/visits";
import { createEnv } from "./fake-env";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

let db: DatabaseSync;
let env: Env;
let now: number;

const add = (ago: number, view: Record<string, string | number>) => {
  const row = {
    time: now - ago,
    path: "/",
    status: 200,
    visitor: "ada",
    duration: 5,
    ...view,
  };
  if ("bot" in view) {
    delete (row as Partial<typeof row>).visitor;
  }
  const keys = Object.keys(row);
  db.prepare(
    `INSERT INTO views (${keys.join(", ")}) VALUES (${keys.map(() => "?")})`,
  ).run(...Object.values(row));
};

beforeEach(() => {
  now = Date.now();
  db = openDatabase(
    join(import.meta.dirname, "../../website/migrations/0001_views.sql"),
  );
  env = { ...createEnv(), VISITS: toD1(db) };
  // one visit of three pages, and later another one with only one
  add(3 * HOUR, { referrer_host: "news.ycombinator.com", country: "NL" });
  add(3 * HOUR - MINUTE, { path: "/docs", from_path: "/", country: "NL" });
  add(3 * HOUR - 5 * MINUTE, {
    path: "/docs/ci",
    from_path: "/docs",
    country: "NL",
  });
  add(HOUR, { path: "/docs/ci", country: "NL" });
  add(10 * MINUTE, {
    visitor: "bob",
    path: "/nope",
    status: 404,
    referrer_host: "example.com",
    referrer_path: "/a",
    country: "US",
  });
  add(2 * DAY, { bot: "GPTBot", bot_kind: "ai-training", path: "/docs" });
  add(2 * DAY, { bot: "GPTBot", bot_kind: "ai-training", path: "/robots.txt" });
  add(10 * DAY, { visitor: "long ago" });
});

test("counts visitors, their visits, and what they looked at", async () => {
  const stats = await getVisits(env, "overview", "7d", {});
  expect(stats).toMatchObject({
    counts: { visitors: 2, visits: 3, views: 5, bounces: 2 },
    previous: { visitors: 1, visits: 1, views: 1, bounces: 1 },
    length: { median: 5 * MINUTE },
    notFound: 1,
    bots: 2,
    now: 1,
  });
  expect(stats.pages[0]).toEqual({ label: "/docs/ci", count: 2 });
  expect(stats.sources).toEqual([
    { label: "direct", count: 1 },
    { label: "example.com", count: 1 },
    { label: "news.ycombinator.com", count: 1 },
  ]);
  const hours = stats.hours.buckets.map(({ values }) => values.views);
  expect(hours).toHaveLength(24);
  expect(hours.reduce((sum, views) => sum + views, 0)).toBe(5);
  const { buckets } = stats.overTime;
  expect(buckets.reduce((sum, { values }) => sum + values.views, 0)).toBe(5);
});

test("knows where visits begin and end, and where people go next", async () => {
  const { pages, steps, notFound } = await getVisits(env, "pages", "7d", {});
  expect(pages).toEqual([
    {
      path: "/docs/ci",
      views: 2,
      visitors: 1,
      entries: 1,
      exits: 2,
      bounces: 1,
    },
    { path: "/", views: 1, visitors: 1, entries: 1, exits: 0, bounces: 0 },
    { path: "/docs", views: 1, visitors: 1, entries: 0, exits: 0, bounces: 0 },
  ]);
  expect(steps).toContainEqual({ from: "/docs", to: "/docs/ci", count: 1 });
  expect(notFound).toEqual([
    { path: "/nope", count: 1, from: "example.com/a" },
  ]);
});

test("sorts where visits come from", async () => {
  add(MINUTE, { visitor: "cy", referrer_host: "chatgpt.com" });
  add(MINUTE, { visitor: "di", referrer_host: "google.co.uk" });
  add(MINUTE, { visitor: "ed", utm_source: "tldr", referrer_host: "x.com" });
  const { visits, channels, landings, campaigns } = await getVisits(
    env,
    "sources",
    "7d",
    {},
  );
  expect(visits).toBe(6);
  expect(
    Object.fromEntries(channels.map(({ channel, count }) => [channel, count])),
  ).toEqual({
    direct: 1,
    search: 1,
    ai: 1,
    social: 1,
    website: 1,
    campaign: 1,
  });
  expect(landings).toContainEqual({ referrer: "tldr", path: "/", count: 1 });
  expect(campaigns.utm_source).toEqual([{ label: "tldr", count: 1 }]);
});

test("counts people once, wherever they are", async () => {
  const { visitors, countries } = await getVisits(env, "visitors", "7d", {});
  expect(visitors).toBe(2);
  expect(countries).toEqual([
    { label: "NL", count: 1 },
    { label: "US", count: 1 },
  ]);
});

test("keeps bots apart", async () => {
  const stats = await getVisits(env, "bots", "7d", {});
  expect(stats).toMatchObject({
    views: 2,
    kinds: [{ kind: "ai-training", count: 2 }],
    bots: [{ bot: "GPTBot", kind: "ai-training", count: 2 }],
    aiPages: [{ label: "/docs", count: 1 }],
    files: [{ path: "/robots.txt", bot: "GPTBot", count: 1 }],
  });
});

test("filters by everything at once, and knows the visit anyway", async () => {
  const filters = { path: "/docs/ci", country: "NL" };
  const { counts } = await getVisits(env, "overview", "7d", filters);
  // the first of them isn't a bounce, because there was something before it
  expect(counts).toEqual({ visitors: 1, visits: 2, views: 2, bounces: 1 });
  const { notFound } = await getVisits(env, "pages", "7d", { status: "404" });
  expect(notFound).toHaveLength(1);
  const nasty = { path: "' OR 1 = 1 --" };
  expect((await getVisits(env, "overview", "7d", nasty)).counts.views).toBe(0);
});

test("works without a single visit", async () => {
  db.exec("DELETE FROM views");
  for (const page of [
    "overview",
    "pages",
    "sources",
    "visitors",
    "bots",
  ] as const) {
    for (const range of ["7d", "all"] as const) {
      await expect(getVisits(env, page, range, {})).resolves.toBeDefined();
    }
  }
});

test("lists every view, page by page", async () => {
  for (let i = 0; i < 120; i++) {
    add(MINUTE, { visitor: "many" });
  }
  const first = await listViews(env, "7d", {}, "people", null);
  expect(first.views).toHaveLength(100);
  const second = await listViews(env, "7d", {}, "people", first.next);
  expect(second.views).toHaveLength(25);
  expect(second.next).toBeNull();
  const bots = await listViews(env, "7d", {}, "bots", null);
  expect(bots.views.map(({ bot }) => bot)).toEqual(["GPTBot", "GPTBot"]);
  await expect(listViews(env, "7d", {}, "all", "x")).rejects.toThrow();
});
