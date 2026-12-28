import { execFile } from "node:child_process";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { getCheckerId } from "./checkers";
import { traceEvent, traceJsonSchema } from "./trace-json";
import { typesJsonSchema } from "./types-json";

const testbed = fileURLToPath(new URL("../../../testbed/", import.meta.url));

const readJson = async (path: string) =>
  JSON.parse(await readFile(path, "utf8"));

/** Everything in there has to be valid, without anything that the schemas don't know about */
const validateDir = async (dir: string) => {
  const trace = await readJson(join(dir, "trace.json"));
  const events = traceJsonSchema.parse(trace);
  expect(events).toEqual(trace);

  const typesFilenames = (await readdir(dir)).filter(
    filename => getCheckerId(filename) !== undefined,
  );
  for (const filename of typesFilenames) {
    const types = await readJson(join(dir, filename));
    expect(typesJsonSchema.parse(types)).toEqual(types);
  }

  return {
    eventNames: new Set(events.map(({ name }) => name)),
    typesFilenames,
  };
};

it("knows everything in the recorded traces", async () => {
  const { eventNames, typesFilenames } = await validateDir(
    join(testbed, "traces/typescript-7.1"),
  );
  expect(typesFilenames).toHaveLength(2);
  expect(eventNames).toContain("checkCrossProductUnion_DepthLimit");
  expect(eventNames).toContain("instantiateType_DepthLimit");
});

it("knows everything that the installed version of TypeScript writes", async () => {
  const typescript = dirname(
    createRequire(import.meta.url).resolve("typescript/package.json"),
  );
  const dir = await mkdtemp(join(tmpdir(), "typeslayer-"));
  try {
    const args = [
      join(typescript, "lib/tsc.js"),
      "--project",
      join(testbed, "tiny"),
      "--checkers",
      "2",
      "--noEmit",
      "false",
      "--noEmitOnError",
      "false",
      "--declaration",
      "--incremental",
      "--rootDir",
      join(testbed, "tiny"),
      "--outDir",
      join(dir, "dist"),
      "--generateTrace",
      dir,
    ];
    // it's supposed to exit with an error, because of the limits it runs into
    const output = await new Promise<string>(resolve =>
      execFile(process.execPath, args, (_, stdout, stderr) =>
        resolve(stdout + stderr),
      ),
    );
    expect(output).toContain("TS2590");

    const { eventNames } = await validateDir(dir);
    for (const name of [
      "createProgram",
      "createSourceFile",
      "bindSourceFiles",
      "checkSourceFile",
      "getVariancesWorker",
      "emit",
      "emitPrint",
      "emitJsFileOrBundle",
      "emitDeclarationFileOrBundle",
      "emitBuildInfo",
    ]) {
      expect(eventNames).toContain(name);
    }
  } finally {
    await rm(dir, { recursive: true });
  }
});

/** What the source code of TypeScript says, for events that don't happen in a project as tiny as that */
describe("other events", () => {
  const common = { pid: 1, tid: 2, ts: 1.5 };
  const program = { ...common, cat: "program", ph: "X", dur: 1 };
  const check = { ...common, cat: "check", ph: "X", dur: 1 };
  const checkTypes = { ...common, cat: "checkTypes" };
  const depthLimit = { ...checkTypes, ph: "I", s: "g" };
  const variances = {
    ...checkTypes,
    name: "getVariancesWorker",
    args: { checkerId: 0, arity: 1, id: 7 },
  };

  it.each([
    { ...program, name: "findSourceFile", args: { fileName: "/a.ts" } },
    { ...program, name: "processTypeReferences", ts: 0 },
    { ...program, name: "processTypeReferences" },
    {
      ...program,
      name: "processTypeReferenceDirective",
      args: { directive: "node", hasResolved: true, refKind: 6 },
    },
    {
      ...program,
      name: "processTypeReferenceDirective",
      args: {
        directive: "nope",
        hasResolved: false,
        refKind: 2,
        refPath: "/a.ts",
      },
    },
    { ...program, name: "resolveLibrary", args: { resolveFrom: "/lib.d.ts" } },
    ...["checkExpression", "checkVariableDeclaration", "checkDeferredNode"].map(
      name => ({
        ...check,
        name,
        args: { checkerId: 0, kind: 80, pos: 0, end: 4, path: "/a.ts" },
      }),
    ),
    {
      ...checkTypes,
      ph: "X",
      dur: 1,
      name: "structuredTypeRelatedTo",
      args: { checkerId: 0, sourceId: 1, targetId: 2 },
    },
    {
      ...depthLimit,
      name: "getTypeAtFlowNode_DepthLimit",
      args: { checkerId: 0, depth: 2000 },
    },
    {
      ...depthLimit,
      name: "removeSubtypes_DepthLimit",
      args: { checkerId: 0, estimatedCount: 1_000_001 },
    },
    {
      ...depthLimit,
      name: "checkTypeRelatedTo_DepthLimit",
      args: {
        checkerId: 0,
        sourceId: 1,
        targetId: 2,
        depth: 0,
        targetDepth: 0,
      },
    },
    {
      ...depthLimit,
      name: "recursiveTypeRelatedTo_DepthLimit",
      args: {
        checkerId: 1,
        sourceId: 1,
        targetId: 2,
        depth: 3,
        targetDepth: 3,
      },
    },
  ])("$name", event => {
    expect(traceEvent.parse(event)).toEqual(event);
  });

  it.each([
    ["an event it doesn't know", { ...checkTypes, ph: "B", name: "ripTear" }],
    ["the variances missing at the end", { ...variances, ph: "E" }],
    [
      "types without a checker",
      {
        ...checkTypes,
        ph: "X",
        dur: 1,
        name: "structuredTypeRelatedTo",
        args: { sourceId: 1, targetId: 2 },
      },
    ],
  ])("rejects %s", (_, event) => {
    expect(traceEvent.safeParse(event).success).toBe(false);
  });

  it("has the variances at the end only", () => {
    const begin = { ...variances, ph: "B" };
    const end = {
      ...variances,
      ph: "E",
      args: { ...variances.args, variances: ["in out"] },
    };
    expect([begin, end].map(event => traceEvent.parse(event))).toEqual([
      begin,
      end,
    ]);
  });
});
