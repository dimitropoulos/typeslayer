import { cp, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { analyzeTrace, defaultOptions } from "./analyze-trace";

const trace = fileURLToPath(
  new URL("../../../testbed/traces/typescript-7.1", import.meta.url),
);

let traceDir: string;
beforeEach(async () => {
  traceDir = await mkdtemp(join(tmpdir(), "typeslayer-"));
});
afterEach(async () => {
  await rm(traceDir, { recursive: true });
});

// the traces are of a tiny project, so everything in them is fast
const options = {
  ...defaultOptions,
  forceMillis: 0,
  skipMillis: 0,
  minSpanParentPercentage: 0,
};

describe("analyzeTrace", () => {
  it("works with the outputs of the compiler", async () => {
    await cp(trace, traceDir, { recursive: true });
    const before = await readdir(traceDir);

    const result = await analyzeTrace({ traceDir, options });

    expect(result.unterminatedEvents).toEqual([]);
    const checkedFiles = result.hotSpots
      .filter(({ description }) => description.startsWith("Check file"))
      .map(({ path }) => path);
    // with backslashes on Windows
    expect(checkedFiles.toSorted()).toEqual(
      [
        "/testbed/tiny/lib.d.ts",
        "/testbed/tiny/src/demons.ts",
        "/testbed/tiny/src/index.ts",
        "/testbed/tiny/src/weapons.ts",
      ].map(normalize),
    );
    expect(result.depthLimits.checkCrossProductUnion_DepthLimit).toHaveLength(
      1,
    );
    expect(result.depthLimits.instantiateType_DepthLimit).toHaveLength(1);

    // it's not up to this to change what the compiler wrote
    expect(await readdir(traceDir)).toEqual(
      [...before, "analyze-trace.json"].toSorted(),
    );
  });

  it("refers to the types of the right checker", async () => {
    await cp(trace, traceDir, { recursive: true });
    const { hotSpots } = await analyzeTrace({ traceDir, options });

    const names = hotSpots
      .flatMap(hotSpot => hotSpot.children)
      .filter(({ description }) =>
        description.startsWith("Determine variance of type"),
      )
      .flatMap(({ types }) => types ?? [])
      .map(({ resolvedType }) => resolvedType.symbolName);
    expect(names.toSorted()).toMatchInlineSnapshot(`
      [
        "Demon",
        "Weapon",
        "Weapon",
      ]
    `);
  });

  it("ignores what's left of an earlier run", async () => {
    await cp(trace, traceDir, { recursive: true });
    const expected = await analyzeTrace({ traceDir, options });
    // there's no checker 7 in the legend
    await writeFile(join(traceDir, "types_7.json"), "rip and tear");
    expect(await analyzeTrace({ traceDir, options })).toEqual(expected);
  });

  it("explains what's missing", async () => {
    await expect(analyzeTrace({ traceDir })).rejects.toThrow(
      "types_<checkerId>.json must exist",
    );
    await writeFile(join(traceDir, "types_0.json"), "[]");
    await expect(analyzeTrace({ traceDir })).rejects.toThrow("trace.json");
  });

  it("explains that TypeScript is too old", async () => {
    await writeFile(join(traceDir, "types.json"), "[]");
    await writeFile(join(traceDir, "trace.json"), "[]");
    await expect(analyzeTrace({ traceDir })).rejects.toThrow(
      "TypeScript 7.1 or later",
    );
  });
});
