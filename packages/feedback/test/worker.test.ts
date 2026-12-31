import type { DatabaseSync } from "node:sqlite";
import { beforeEach, expect, test, vi } from "vitest";
import { MAX_REPORT_BYTES, MAX_TEXT_LENGTH } from "../shared.ts";
import type { FeedbackEnv } from "../worker/env.ts";
import worker from "../worker/index.ts";
import { createKv, openFeedbackDatabase, toD1 } from "./fake.ts";

let db: DatabaseSync;
let reports: Map<string, ArrayBuffer>;
let env: FeedbackEnv;
let isLimited: boolean;

beforeEach(() => {
  db = openFeedbackDatabase();
  const { kv, values } = createKv();
  reports = values;
  isLimited = false;
  env = {
    FEEDBACK: toD1(db),
    BUG_REPORTS: kv,
    LIMIT: { limit: async () => ({ success: !isLimited }) } as RateLimit,
  };
});

const FEEDBACK = {
  outcome: "partly",
  goal: "Make the editor faster",
  worked: "The report named the right type.",
  didNotWork: "It didn't say how to fix it.",
  version: "0.1.33",
  platform: "Ubuntu 24.4.0 x86_64",
  client: "claude-code 2.1.358",
};
const ZIP = new Uint8Array([0x50, 0x4b, 3, 4, 5, 6]);

const send = async (
  feedback: unknown,
  report?: Uint8Array<ArrayBuffer>,
  headers: Record<string, string> = {},
) => {
  const form = new FormData();
  form.set("feedback", JSON.stringify(feedback));
  if (report) {
    form.set("report", new Blob([report]), "report.zip");
  }
  const encoded = new Response(form);
  const body = await encoded.arrayBuffer();
  const request = new Request("https://feedback.example.com/", {
    method: "POST",
    body,
    headers: {
      "content-type": encoded.headers.get("content-type") ?? "",
      "content-length": String(body.byteLength),
      ...headers,
    },
  });
  // oxlint-disable-next-line typescript/no-explicit-any
  return worker.fetch(request as any, env);
};

const count = () => db.prepare("SELECT COUNT(*) AS n FROM feedback").get()?.n;

test("stores feedback", async () => {
  const response = await send(FEEDBACK);
  expect(response.status).toBe(201);
  const receipt = (await response.json()) as { id: string };
  expect(receipt).toEqual({ id: expect.any(String), hasReport: false });
  expect(db.prepare("SELECT * FROM feedback").get()).toMatchObject({
    id: receipt.id,
    outcome: "partly",
    goal: FEEDBACK.goal,
    did_not_work: FEEDBACK.didNotWork,
    missing: "",
    contact: "",
    client: FEEDBACK.client,
    report_size: null,
    done_at: null,
  });
});

test("stores a bug report with it", async () => {
  const response = await send(FEEDBACK, ZIP);
  const receipt = (await response.json()) as { id: string };
  expect(receipt).toMatchObject({ hasReport: true });
  expect([...new Uint8Array(reports.get(receipt.id) ?? [])]).toEqual([...ZIP]);
  const row = db.prepare("SELECT * FROM feedback").get();
  expect(row?.report_size).toBe(ZIP.length);
  expect(row?.report_expires_at).toBeGreaterThan(Date.now());
});

test("keeps the feedback when there's no space for the bug report", async () => {
  await send(FEEDBACK, ZIP);
  db.exec("UPDATE feedback SET report_size = 900 * 1024 * 1024");
  const response = await send(FEEDBACK, ZIP);
  expect(await response.json()).toMatchObject({ hasReport: false });
  expect(count()).toBe(2);
  expect(reports.size).toBe(1);

  // that one is gone by then
  db.exec("UPDATE feedback SET report_expires_at = 1");
  const later = await send(FEEDBACK, ZIP);
  expect(await later.json()).toMatchObject({ hasReport: true });
});

test.each([
  ["no outcome", { ...FEEDBACK, outcome: "great" }, 400],
  ["no goal", { ...FEEDBACK, goal: " " }, 400],
  ["nothing to say", { ...FEEDBACK, worked: "", didNotWork: "" }, 400],
  ["a number", { ...FEEDBACK, worked: 12 }, 400],
  ["too much", { ...FEEDBACK, worked: "a".repeat(MAX_TEXT_LENGTH + 1) }, 400],
  ["nothing", null, 400],
])("refuses feedback with %s", async (_, feedback, status) => {
  expect((await send(feedback)).status).toBe(status);
  expect(count()).toBe(0);
});

test("refuses files that aren't bug reports", async () => {
  expect((await send(FEEDBACK, new Uint8Array(20))).status).toBe(400);
  const large = new Uint8Array(MAX_REPORT_BYTES + 1);
  large.set(ZIP);
  expect((await send(FEEDBACK, large)).status).toBe(413);
  expect(count()).toBe(0);
  expect(reports.size).toBe(0);
});

test("refuses websites, and those who send too much", async () => {
  const origin = { origin: "https://example.com" };
  expect((await send(FEEDBACK, undefined, origin)).status).toBe(403);
  const huge = { "content-length": "999999999" };
  expect((await send(FEEDBACK, undefined, huge)).status).toBe(413);
  isLimited = true;
  expect((await send(FEEDBACK)).status).toBe(429);
  isLimited = false;

  await send(FEEDBACK);
  const [{ sql }] = db
    .prepare(
      `WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 299)
       SELECT group_concat('(''' || i || ''', ' || ? || ', ''solved'', ''a'', '''', '''')') AS sql FROM n`,
    )
    .all(Date.now()) as [{ sql: string }];
  db.exec(
    `INSERT INTO feedback (id, received_at, outcome, goal, version, platform) VALUES ${sql}`,
  );
  expect((await send(FEEDBACK)).status).toBe(429);
  expect(count()).toBe(300);
});

test("leaves no bug report behind when the feedback couldn't be stored", async () => {
  vi.spyOn(console, "error").mockImplementationOnce(() => {});
  db.exec(
    "CREATE TRIGGER broken BEFORE INSERT ON feedback BEGIN SELECT RAISE(ABORT, 'broken'); END",
  );
  expect((await send(FEEDBACK, ZIP)).status).toBe(500);
  expect(reports.size).toBe(0);
});

test("has nothing to read", async () => {
  await send(FEEDBACK);
  const response = await worker.fetch(
    // oxlint-disable-next-line typescript/no-explicit-any
    new Request("https://feedback.example.com/") as any,
    env,
  );
  expect(response.status).toBe(405);
  expect(await response.text()).not.toContain(FEEDBACK.goal);
});
