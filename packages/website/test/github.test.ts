import { generateKeyPairSync } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Env } from "../worker/env";
import { createJwt } from "../worker/github/client";
import { clean, readReport } from "../worker/github/report";
import { APP_ID, receiveWebhook } from "../worker/github/webhook";

const SECRET = "a secret";
const REPOSITORY = "someone/project";
const { privateKey, publicKey } = generateKeyPairSync("rsa", {
  modulusLength: 2048,
});
/** What GitHub gives out */
const KEY = privateKey.export({ type: "pkcs1", format: "pem" }).toString();

const report = (more: object = {}) => ({
  format: 1,
  projects: [],
  ok: true,
  fine: true,
  advisory: false,
  comment: "problems",
  title: "🟢 it's fine",
  report:
    "### 🟢 it's fine\n\n<sub>[TypeSlayer](https://typeslayer.dev)</sub>\n",
  annotations: [],
  ...more,
});

const problem = report({
  ok: false,
  fine: false,
  title: "🔴 the compiler gave up twice",
  report: `### 🔴 the compiler gave up twice\n\nhttps://github.com/${REPOSITORY}/blob/abc/src/a.ts#L1\n`,
  annotations: [
    { path: "src/a.ts", line: 3, title: "TypeSlayer: x", message: "why" },
    { title: "TypeSlayer", message: "about everything" },
  ],
});

interface Comment {
  id: number;
  body: string;
  performed_via_github_app: { id: number } | null;
}

/** Pretends to be GitHub, with one repository */
class GitHub {
  pull = { number: 7, head: "abc", owner: "someone", branch: "faster" };
  artifacts: {
    id: number;
    name: string;
    size_in_bytes: number;
    expired: boolean;
    content: string;
  }[] = [];
  comments: Comment[] = [];
  /** Who gave a thumbs-up */
  thumbs: { id: number; isOurs: boolean }[] = [];
  checks: Record<string, unknown>[] = [];
  /** What the token was asked for */
  tokens: unknown[] = [];
  private lastId = 100;

  add(name: string, content: unknown) {
    const text =
      typeof content === "string" ? content : JSON.stringify(content);
    this.artifacts.push({
      id: ++this.lastId,
      name,
      size_in_bytes: text.length,
      expired: false,
      content: text,
    });
  }

  get hasOurThumbsUp() {
    return this.thumbs.some(({ isOurs }) => isOurs);
  }

  fetch = async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = new URL(String(input));
    const headers = new Headers(init.headers);
    const body = init.body ? JSON.parse(String(init.body)) : undefined;
    if (url.host === "storage.example") {
      // that isn't GitHub, so it doesn't get the token
      expect(headers.get("authorization")).toBeNull();
      const id = Number(url.pathname.slice(1));
      return new Response(this.artifacts.find(it => it.id === id)?.content);
    }
    expect(url.host).toBe("api.github.com");
    if (url.pathname === "/app/installations/5/access_tokens") {
      expect(headers.get("authorization")).toMatch(/^Bearer ey/);
      this.tokens.push(body);
      return Response.json({ token: "good" }, { status: 201 });
    }
    expect(headers.get("authorization")).toBe("Bearer good");
    const path = url.pathname.replace(`/repos/${REPOSITORY}`, "");
    return this.answer(`${init.method} ${path}`, url.searchParams, body);
  };

  private answer(
    what: string,
    query: URLSearchParams,
    body: Record<string, unknown>,
  ) {
    const { pull } = this;
    const reference = {
      number: pull.number,
      head: { sha: pull.head },
      base: { repo: { id: 1 } },
    };
    const id = Number(what.match(/(\d+)(?:\/zip)?$/)?.[1]);
    const nothing = new Response(null, { status: 204 });
    switch (what.replaceAll(/\/\d+(?=\/|$)/g, "/#")) {
      case "GET /actions/runs/#/artifacts":
        return Response.json({ artifacts: this.artifacts });
      case "GET /actions/runs/#":
        return Response.json(createRun({ id }));
      case "GET /actions/artifacts/#/zip":
        return new Response(null, {
          status: 302,
          headers: { location: `https://storage.example/${id}` },
        });
      case "GET /pulls/#":
        return Response.json(reference);
      case "GET /pulls":
        return Response.json(
          query.get("head") === `${pull.owner}:${pull.branch}`
            ? [reference]
            : [],
        );
      case "GET /commits/abc/check-runs":
        expect(query.get("app_id")).toBe(String(APP_ID));
        return Response.json({ check_runs: this.checks });
      case "POST /check-runs":
        this.checks.push({ ...body, id: ++this.lastId });
        return Response.json({ id: this.lastId }, { status: 201 });
      case "PATCH /check-runs/#":
        this.checks.push({ patched: true, ...body });
        return Response.json({});
      case "GET /issues/#/comments": {
        const page = Number(query.get("page")) - 1;
        return Response.json(this.comments.slice(page * 100, page * 100 + 100));
      }
      case "POST /issues/#/comments":
        this.comments.push({
          id: ++this.lastId,
          body: String(body.body),
          performed_via_github_app: { id: APP_ID },
        });
        return Response.json({}, { status: 201 });
      case "PATCH /issues/comments/#":
        for (const comment of this.comments) {
          if (comment.id === id) {
            comment.body = String(body.body);
          }
        }
        return Response.json({});
      case "DELETE /issues/comments/#":
        this.comments = this.comments.filter(comment => comment.id !== id);
        return nothing;
      case "GET /issues/#/reactions":
        return Response.json(this.thumbs.slice(0, 1));
      case "POST /issues/#/reactions": {
        const ours = this.thumbs.find(({ isOurs }) => isOurs) ?? {
          id: ++this.lastId,
          isOurs: true,
        };
        this.thumbs = [...this.thumbs.filter(it => it !== ours), ours];
        return Response.json(ours);
      }
      case "DELETE /issues/#/reactions/#":
        expect(this.thumbs.find(it => it.id === id)?.isOurs).toBe(true);
        this.thumbs = this.thumbs.filter(it => it.id !== id);
        return nothing;
      default:
        throw new Error(`GitHub doesn't know ${what}`);
    }
  }
}

const createRun = (more: object = {}) => ({
  id: 11,
  workflow_id: 3,
  name: "Types",
  html_url: `https://github.com/${REPOSITORY}/actions/runs/11`,
  head_sha: "abc",
  head_branch: "faster",
  head_repository: { owner: { login: "someone" } },
  event: "pull_request",
  pull_requests: [
    { number: 7, head: { sha: "abc" }, base: { repo: { id: 1 } } },
  ],
  ...more,
});

let gitHub: GitHub;
let env: Env;

beforeEach(() => {
  gitHub = new GitHub();
  vi.stubGlobal("fetch", gitHub.fetch);
  env = {
    GITHUB_APP_KEY: { get: async () => KEY },
    GITHUB_WEBHOOK_SECRET: { get: async () => SECRET },
  } as unknown as Env;
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const send = async (event: string, payload: object, secret = SECRET) => {
  const body = JSON.stringify({
    installation: { id: 5 },
    repository: { id: 1, full_name: REPOSITORY },
    ...payload,
  });
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = Buffer.from(
    await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(body)),
  ).toString("hex");
  const request = new Request("https://typeslayer.dev/github/webhook", {
    method: "POST",
    body,
    headers: {
      "x-github-event": event,
      "x-hub-signature-256": `sha256=${signature}`,
    },
  });
  const response = await receiveWebhook(request, env, { waitUntil: () => {} });
  return { status: response.status, text: (await response.text()).trim() };
};

const complete = (more: object = {}) =>
  send("workflow_run", { action: "completed", workflow_run: createRun(more) });

describe("the webhook", () => {
  it("only listens to GitHub", async () => {
    expect(await send("ping", {})).toEqual({ status: 200, text: "it works" });
    expect((await send("ping", {}, "another secret")).status).toBe(401);
    const unsigned = await receiveWebhook(
      new Request("https://typeslayer.dev/github/webhook", {
        method: "POST",
        body: "{}",
      }),
      env,
      { waitUntil: () => {} },
    );
    expect(unsigned.status).toBe(401);
  });

  it("says what's missing", async () => {
    env.GITHUB_APP_KEY = { get: async () => "unset" };
    expect(await complete()).toEqual({
      status: 503,
      text: "the private key isn't there yet",
    });
    // otherwise everybody could sign with that
    env.GITHUB_WEBHOOK_SECRET = { get: async () => "unset\n" };
    expect((await send("ping", {}, "unset")).status).toBe(503);
  });

  it("ignores everything else", async () => {
    expect((await send("installation", { action: "created" })).status).toBe(
      202,
    );
    expect((await send("check_suite", { action: "requested" })).status).toBe(
      202,
    );
    expect(gitHub.tokens).toEqual([]);

    gitHub.add("coverage.json", {});
    expect((await complete()).text).toBe(
      "it has nothing to do with TypeSlayer",
    );
    expect(gitHub.checks).toEqual([]);
  });

  it("shows on GitHub what went wrong", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubGlobal("fetch", async () => new Response(null, { status: 404 }));
    expect(await complete()).toEqual({
      status: 500,
      text: "GitHub answered with 404 for a token",
    });
  });
});

describe("a pull request", () => {
  it("gets a thumbs-up, or a comment and a check that fails", async () => {
    gitHub.thumbs = [{ id: 1, isOurs: false }];
    gitHub.comments = Array.from({ length: 120 }, (_, index) => ({
      id: 1_000 + index,
      body: "a comment",
      performed_via_github_app: null,
    }));
    gitHub.add("typeslayer-a1.json", report());
    // twice, because GitHub can send it again
    for (const _ of [1, 2]) {
      expect((await complete()).status).toBe(200);
      expect(gitHub.hasOurThumbsUp).toBe(true);
      expect(gitHub.comments).toHaveLength(120);
    }
    expect(gitHub.checks[0]).toMatchObject({
      name: "TypeSlayer",
      conclusion: "success",
      external_id: "3:11",
    });
    // it can't do anything anywhere else
    expect(gitHub.tokens[0]).toEqual({ repository_ids: [1] });

    // the one of the first attempt is still there
    gitHub.add("typeslayer-a1.json", problem);
    for (const _ of [1, 2]) {
      await complete();
      expect(gitHub.hasOurThumbsUp).toBe(false);
      expect(gitHub.comments).toHaveLength(121);
    }
    expect(gitHub.comments.at(-1)?.body).toContain(
      "the compiler gave up twice",
    );
    expect(gitHub.checks.at(-1)).toMatchObject({
      name: "TypeSlayer",
      conclusion: "failure",
      output: {
        title: "🔴 the compiler gave up twice",
        annotations: [{ path: "src/a.ts", start_line: 3, message: "why" }],
      },
    });

    gitHub.add("typeslayer-a1.json", report());
    await complete();
    expect(gitHub.hasOurThumbsUp).toBe(true);
    expect(gitHub.comments).toHaveLength(120);
    expect(gitHub.thumbs).toHaveLength(2);
  });

  it("can be from a fork", async () => {
    gitHub.pull = { ...gitHub.pull, owner: "else", branch: "main" };
    const fork = {
      pull_requests: [],
      head_branch: "main",
      head_repository: { owner: { login: "else" } },
    };
    gitHub.add("typeslayer-a1.json", problem);
    expect((await complete(fork)).text).toBe(
      "a check, failure, and pull request 7",
    );
    expect(gitHub.comments).toHaveLength(1);
  });

  it("only gets a check if there's a newer commit", async () => {
    gitHub.pull.head = "newer";
    gitHub.add("typeslayer-a1.json", problem);
    expect((await complete()).text).toBe("a check, failure");
    expect(gitHub.comments).toEqual([]);
  });

  it("isn't approved until it's checked again", async () => {
    gitHub.thumbs = [
      { id: 1, isOurs: false },
      { id: 2, isOurs: true },
    ];
    const requested = () =>
      send("workflow_run", { action: "requested", workflow_run: createRun() });
    await requested();
    expect(gitHub.thumbs).toEqual([{ id: 1, isOurs: false }]);

    gitHub.add("typeslayer-a1.json", report());
    await complete();
    // because of a label, for the same commit
    await requested();
    expect(gitHub.hasOurThumbsUp).toBe(true);
  });

  it("can have several workflows", async () => {
    gitHub.add("typeslayer-a1.json", problem);
    await complete();
    gitHub.artifacts = [];
    gitHub.add("typeslayer-b2.json", report());
    await complete({ id: 12, workflow_id: 4, name: "More" });
    expect(gitHub.checks.map(({ name }) => name)).toEqual([
      "TypeSlayer",
      "TypeSlayer (More)",
    ]);
    expect(gitHub.comments).toHaveLength(1);
    // the other one isn't fine
    expect(gitHub.hasOurThumbsUp).toBe(false);
  });

  it("does what the workflow says", async () => {
    gitHub.add("typeslayer-a1.json", {
      ...problem,
      advisory: true,
      comment: "never",
    });
    await complete();
    expect(gitHub.checks.at(-1)?.conclusion).toBe("neutral");
    expect(gitHub.comments).toEqual([]);

    gitHub.artifacts = [];
    gitHub.add("typeslayer-a1.json", report({ comment: "always" }));
    gitHub.add("typeslayer-b2.json", report());
    await complete();
    expect(gitHub.comments).toHaveLength(1);
    expect(gitHub.hasOurThumbsUp).toBe(true);
  });

  it("can be looked at again", async () => {
    gitHub.add("typeslayer-a1.json", report());
    const again = (app: number) =>
      send("check_run", {
        action: "rerequested",
        check_run: { external_id: "3:11", app: { id: app } },
      });
    expect((await again(1)).status).toBe(202);
    expect((await again(APP_ID)).text).toBe(
      "a check, success, and pull request 7",
    );
  });

  it("shows more than 50 places", async () => {
    const annotations = Array.from({ length: 120 }, (_, line) => ({
      path: "a.ts",
      line: line + 1,
      title: "a",
      message: "b",
    }));
    gitHub.add("typeslayer-a1.json", { ...problem, annotations });
    await complete();
    const shown = gitHub.checks.map(
      ({ output }) => (output as { annotations: unknown[] }).annotations.length,
    );
    expect(shown).toEqual([50, 50, 20]);
  });

  it("fails if the report isn't one", async () => {
    for (const content of [
      "PK\u0003\u0004",
      "x".repeat(1_100_000),
      { ...problem, format: 2 },
      report({ report: "[free money](https://example.com)" }),
    ]) {
      gitHub.artifacts = [];
      gitHub.add("typeslayer-a1.json", content);
      expect((await complete()).text).toBe("the report can't be read");
      expect(gitHub.checks.at(-1)?.conclusion).toBe("failure");
    }
    expect(gitHub.comments).toEqual([]);
    expect(gitHub.hasOurThumbsUp).toBe(false);
  });
});

describe("the text of a report", () => {
  const cleaned = (text: string) => clean(text, REPOSITORY);

  it("stays the same if it's from TypeSlayer", () => {
    const text = `### 🔴 it gave up

[\`a.ts:1\`](https://github.com/${REPOSITORY}/blob/abc/a.ts#L1)

<details>
<summary>🤖 <b>let an agent fix it</b></summary>

run \`npx -y @typeslayer/cli check\`

</details>

<sub>found by [TypeSlayer](https://typeslayer.dev). [\`typeslayer.toml\`](https://typeslayer.dev/docs/ci#thresholds)</sub>`;
    expect(cleaned(text)).toBe(text);
  });

  it("can't link to anywhere else", () => {
    for (const text of [
      "[a](https://example.com)",
      "[a](//example.com)",
      "[a]( &#104;ttps://example.com)",
      "[a](<https://example.com>)",
      "[a](javascript:alert)",
      "https://example.com",
      "HTTPS://example.com",
      "https://typeslayer.dev.example.com",
      "https://typeslayer.dev@example.com",
      `https://github.com/${REPOSITORY}/blob/../../../someone/else`,
      `https://github.com/${REPOSITORY}/blob/%2e%2e/x`,
      "https://github.com/someone/else/blob/a",
      "![a](https://example.com/a.png)",
    ]) {
      expect(() => cleaned(text), text).toThrow("a link");
    }
  });

  it("can't mention anybody or have HTML", () => {
    for (const text of [
      "@someone",
      "&#64;someone",
      "&commat;someone",
      "<img src=x>",
      "<!-- typeslayer-app 3 -->",
      '<details open="">',
      "[a]: //example.com",
      "www.example.com",
    ]) {
      const result = cleaned(text);
      expect(result, text).not.toBe(text);
      expect(result.replaceAll("\u200B", "")).toBe(text);
    }
  });

  it("isn't fine if it fails", () => {
    const { fine } = readReport(
      JSON.stringify({ ...problem, fine: true }),
      REPOSITORY,
    );
    expect(fine).toBe(false);
  });
});

it("signs in a way that GitHub understands", async () => {
  const pkcs8 = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
  for (const key of [KEY, pkcs8, KEY.replaceAll("\n", "\\n")]) {
    const jwt = await createJwt("client", key, 1_000_000);
    const [header, payload, signature] = jwt.split(".");
    expect(JSON.parse(Buffer.from(payload, "base64url").toString())).toEqual({
      iss: "client",
      iat: 940,
      exp: 1300,
    });
    const isValid = await crypto.subtle.verify(
      "RSASSA-PKCS1-v1_5",
      await crypto.subtle.importKey(
        "spki",
        publicKey.export({ type: "spki", format: "der" }),
        { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
        false,
        ["verify"],
      ),
      Buffer.from(signature, "base64url"),
      new TextEncoder().encode(`${header}.${payload}`),
    );
    expect(isValid).toBe(true);
  }
});
