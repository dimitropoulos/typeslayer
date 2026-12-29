import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";
import type { Env } from "../worker/env";
import worker from "../worker/index";
import { createEnv } from "./fake-env";

const TEAM = "https://typeslayer.cloudflareaccess.com";
const API = "https://api.cloudflare.com/";
const OWNER = "owner@example.com";

let keys: CryptoKeyPair;
let env: Env;
/** the policy at Cloudflare */
let policy: { include: Record<string, unknown>[] } & Record<string, unknown>;
let isApiBroken: boolean;

beforeAll(async () => {
  keys = (await generateKeyPair("RS256")) as CryptoKeyPair;
});

beforeEach(() => {
  env = createEnv();
  isApiBroken = false;
  policy = {
    id: "policy",
    name: "TypeSlayer admins",
    decision: "allow",
    include: [{ email: { email: OWNER } }, { geo: { country_code: "NL" } }],
    session_duration: "24h",
  };
  vi.stubGlobal("fetch", async (input: string | URL, init?: RequestInit) => {
    const url = String(input);
    if (url === `${TEAM}/cdn-cgi/access/certs`) {
      const key = await exportJWK(keys.publicKey);
      return Response.json({ keys: [{ ...key, kid: "key", alg: "RS256" }] });
    }
    if (url.startsWith(API)) {
      if (isApiBroken) {
        return Response.json(
          { result: null, errors: [{ message: "No permission" }] },
          { status: 403 },
        );
      }
      if (init?.method === "PUT") {
        policy = { ...policy, ...JSON.parse(String(init.body)) };
      }
      return Response.json({ result: policy });
    }
    throw new Error(`Unexpected request to ${url}`);
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const createPass = (
  email: string,
  { audience = "our-application", issuer = TEAM, expires = "1h" } = {},
) =>
  new SignJWT({ email })
    .setProtectedHeader({ alg: "RS256", kid: "key" })
    .setIssuer(issuer)
    .setAudience(audience)
    .setIssuedAt(0)
    .setExpirationTime(expires === "1h" ? "1h" : new Date(1000))
    .sign(keys.privateKey);

const send = async (
  pass: string | null,
  method: string,
  path: string,
  body?: unknown,
  site = "same-origin",
) => {
  const response = await worker.fetch(
    new Request(`https://admin.example.com/api/${path}`, {
      method,
      headers: {
        "sec-fetch-site": site,
        ...(pass && { "cf-access-jwt-assertion": pass }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    }) as Parameters<typeof worker.fetch>[0],
    env,
    {} as ExecutionContext,
  );
  // oxlint-disable-next-line typescript/no-explicit-any
  return { status: response.status, body: (await response.json()) as any };
};

const as = async (
  email: string,
  method: string,
  path: string,
  body?: unknown,
) => send(await createPass(email), method, path, body);

const allowedEmails = () =>
  policy.include.flatMap(rule =>
    "email" in rule ? [(rule.email as { email: string }).email] : [],
  );

test("nobody gets in without a valid pass", async () => {
  const forger = await generateKeyPair("RS256");
  const forged = await new SignJWT({ email: OWNER })
    .setProtectedHeader({ alg: "RS256", kid: "key" })
    .setIssuer(TEAM)
    .setAudience("our-application")
    .setExpirationTime("1h")
    .sign(forger.privateKey);

  for (const pass of [
    null,
    "nonsense",
    forged,
    await createPass(OWNER, { audience: "another-application" }),
    await createPass(OWNER, { issuer: "https://evil.cloudflareaccess.com" }),
    await createPass(OWNER, { expires: "long ago" }),
  ]) {
    expect((await send(pass, "GET", "me")).status).toBe(403);
  }
  // and none of them became the first owner
  expect((await as(OWNER, "GET", "me")).body.role).toBe("owner");
});

test("only the very first one becomes the owner, others have to be on the list", async () => {
  expect((await as(OWNER, "GET", "me")).body).toMatchObject({
    email: OWNER,
    role: "owner",
  });
  for (const path of ["me", "counts", "people", "stats/overview"]) {
    expect((await as("stranger@example.com", "GET", path)).status).toBe(403);
  }
});

test("events can be filtered by a tool that exists", async () => {
  await as(OWNER, "GET", "me");
  const list = "events/mcp_tool_call_success?tool=";
  expect((await as(OWNER, "GET", `${list}benchmark`)).status).toBe(200);
  expect((await as(OWNER, "GET", `${list}nonsense`)).status).toBe(400);
});

test("viewers can look, but not change who has access", async () => {
  await as(OWNER, "POST", "people", {
    email: "Viewer@Example.com",
    role: "viewer",
  });
  const viewer = "viewer@example.com";

  expect((await as(viewer, "GET", "counts")).status).toBe(200);
  expect((await as(viewer, "GET", "people")).body).toMatchObject({
    people: [{ email: OWNER }, { email: viewer, addedBy: OWNER }],
    access: null,
  });
  const attempts = [
    ["POST", "people", { email: "friend@example.com", role: "owner" }],
    ["POST", "people/sync", {}],
    ["PUT", `people/${viewer}`, { role: "owner" }],
    ["DELETE", `people/${OWNER}`, undefined],
  ] as const;
  for (const [method, path, body] of attempts) {
    expect((await as(viewer, method, path, body)).status).toBe(403);
  }

  // but their own name is theirs
  const { body } = await as(viewer, "PUT", "me", { name: " Vi ", picture: "" });
  expect(body).toMatchObject({ name: "Vi", role: "viewer" });
});

test("removing somebody locks them out right away", async () => {
  const viewer = "viewer@example.com";
  await as(OWNER, "POST", "people", { email: viewer, role: "viewer" });
  expect((await as(viewer, "GET", "me")).status).toBe(200);
  await as(OWNER, "DELETE", `people/${encodeURIComponent(viewer)}`);
  expect((await as(viewer, "GET", "me")).status).toBe(403);
});

test("there's always an owner", async () => {
  await as(OWNER, "GET", "me");
  const demote = () => as(OWNER, "PUT", `people/${OWNER}`, { role: "viewer" });
  expect((await demote()).status).toBe(409);
  expect((await as(OWNER, "DELETE", `people/${OWNER}`)).status).toBe(409);

  await as(OWNER, "POST", "people", { email: "b@example.com", role: "owner" });
  expect((await demote()).status).toBe(200);
});

test("other websites can't change anything", async () => {
  const body = { email: "evil@example.com", role: "owner" };
  const pass = await createPass(OWNER);
  for (const site of ["cross-site", "same-site", "none"]) {
    expect((await send(pass, "POST", "people", body, site)).status).toBe(403);
  }
});

test("a picture can only be a small JPEG", async () => {
  const save = async (picture: string) =>
    (await as(OWNER, "PUT", "me", { name: "", picture })).status;
  expect(await save("data:image/jpeg;base64,/9j/4AAQ")).toBe(200);
  expect(await save("")).toBe(200);
  expect(await save("https://example.com/a.jpg")).toBe(400);
  expect(await save("data:image/svg+xml;base64,/9j/4AAQ")).toBe(400);
  expect(await save('data:image/jpeg;base64,/9j/"onload')).toBe(400);
  expect(await save(`data:image/jpeg;base64,/9j/${"A".repeat(60_000)}`)).toBe(
    400,
  );
});

test("with a token, Cloudflare Access follows the list", async () => {
  env.ACCESS_API_TOKEN = "token";
  const person = { email: "b@example.com", role: "viewer" };

  const added = await as(OWNER, "POST", "people", person);
  expect(added.body.access).toEqual({ kind: "same" });
  expect(allowedEmails().sort()).toEqual(["b@example.com", OWNER]);
  // rules that aren't about addresses stay
  expect(policy.include).toContainEqual({ geo: { country_code: "NL" } });
  expect(policy.session_duration).toBe("24h");

  await as(OWNER, "DELETE", "people/b@example.com");
  expect(allowedEmails()).toEqual([OWNER]);
});

test("if Access can't be changed, the list still is, and it says so", async () => {
  const person = { email: "b@example.com", role: "viewer" };
  const manual = await as(OWNER, "POST", "people", person);
  expect(manual.body.access).toEqual({ kind: "manual" });

  env.ACCESS_API_TOKEN = "token";
  expect((await as(OWNER, "GET", "people")).body.access).toEqual({
    kind: "different",
    missing: ["b@example.com"],
    extra: [],
  });

  isApiBroken = true;
  const removed = await as(OWNER, "DELETE", "people/b@example.com");
  expect(removed.body).toMatchObject({
    people: [{ email: OWNER }],
    access: { kind: "failed", message: "No permission" },
  });

  isApiBroken = false;
  const synced = await as(OWNER, "POST", "people/sync", {});
  expect(synced.body.access).toEqual({ kind: "same" });
});

test("what doesn't exist is a 404", async () => {
  for (const path of [
    "",
    "nope",
    "events/nope",
    "events/app_started_fail/1",
    "stats/toString",
    "me/x",
  ]) {
    expect((await as(OWNER, "GET", path)).status, path).toBe(404);
  }
});
