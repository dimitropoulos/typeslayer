import { describe, expect, test } from "vitest";
import type { EventName } from "../shared/api";
import { compareVersions, isWorse } from "../worker/releases";
import { getStats } from "../worker/stats";
import { createEnv, type FakeEvent } from "./fake-env";

/** As many sessions as there are, of which the first ones fail */
const sessions = (
  step: string,
  version: string,
  total: number,
  failed: number,
  data: unknown = { reason: "It broke" },
): FakeEvent[] =>
  Array.from({ length: total }, (_, i) => ({
    name: `${step}_${i < failed ? "fail" : "success"}` as EventName,
    version,
    sessionId: `${step}-${version}-${i}`,
    data: i < failed ? data : {},
  }));

describe("releases", () => {
  test("are sorted by their number", () => {
    const versions = ["0.3.0", "0.10.1", "0.4.0", "0.10.0-beta", "1.0.0"];
    expect(versions.sort(compareVersions)).toEqual([
      "1.0.0",
      "0.10.1",
      "0.10.0-beta",
      "0.4.0",
      "0.3.0",
    ]);
  });

  test("are only worse if it can't be a coincidence", () => {
    const of = (fail: number, total: number) => ({
      success: total - fail,
      fail,
    });
    expect(isWorse(of(30, 100), of(10, 100))).toBe(true);
    // better
    expect(isWorse(of(10, 100), of(30, 100))).toBe(false);
    // a few unlucky ones
    expect(isWorse(of(5, 10), of(10, 100))).toBe(false);
    expect(isWorse(of(6, 30), of(3, 30))).toBe(false);
    // so many sessions that it's certain, but it doesn't matter
    expect(isWorse(of(1_200, 100_000), of(1_000, 100_000))).toBe(false);
  });

  test("say what fails more often, and which errors are new", async () => {
    const env = createEnv([
      ...sessions("generate_trace", "0.4.0", 40, 4, {
        stderr: "JavaScript heap out of memory",
      }),
      ...sessions("generate_trace", "0.4.1", 40, 20, {
        stderr: "JavaScript heap out of memory",
      }),
      ...sessions("analyze_trace", "0.4.0", 40, 4),
      ...sessions("analyze_trace", "0.4.1", 40, 4, { reason: "Brand new" }),
      // the same person who tries again and again
      ...sessions("type_graph", "0.4.0", 40, 0),
      ...sessions("type_graph", "0.4.1", 40, 1),
      ...Array.from({ length: 50 }, (): FakeEvent => ({
        name: "type_graph_fail",
        version: "0.4.1",
        sessionId: "type_graph-0.4.1-0",
        data: { reason: "It broke" },
      })),
    ]);
    const { releases, newFailures } = await getStats(env, "releases", "30d");
    expect(releases.map(({ version }) => version)).toEqual(["0.4.1", "0.4.0"]);
    expect(releases[0].steps).toMatchObject({
      app_started: null,
      generate_trace: { success: 20, fail: 20, isWorse: true },
      analyze_trace: { success: 36, fail: 4, isWorse: false },
      type_graph: { success: 39, fail: 1, isWorse: false },
    });
    expect(newFailures).toMatchObject([
      { label: "type graph: It broke", count: 51, name: "type_graph_fail" },
      { label: "analysis: Brand new", count: 4, name: "analyze_trace_fail" },
    ]);
  });

  test("don't pretend to know about launches that nobody recorded", async () => {
    const env = createEnv([
      ...sessions("app_started", "0.3.0", 40, 0),
      ...sessions("app_started", "0.4.0", 40, 20),
    ]);
    const { releases } = await getStats(env, "releases", "30d");
    expect(releases.map(({ steps }) => steps.app_started)).toEqual([
      { success: 20, fail: 20, isWorse: false },
      null,
    ]);
  });

  test("can have nothing", async () => {
    expect(await getStats(createEnv(), "releases", "30d")).toEqual({
      releases: [],
      newFailures: [],
    });
  });
});

describe("the ecosystem", () => {
  const trace = (sessionId: string, projectRoot: string): FakeEvent => ({
    name: "generate_trace_success",
    sessionId,
    data: { projectRoot },
  });
  const analysis = (
    sessionId: string,
    data: object,
    timestamp = Date.now(),
  ): FakeEvent => ({
    name: "analyze_trace_success",
    sessionId,
    timestamp,
    data: { totalHotspots: 0, totalDuplicatePackages: 0, ...data },
  });

  test("counts every project once, with its last trace", async () => {
    const limits = {
      instantiateType_DepthLimit: 3,
      removeSubtypes_DepthLimit: 0,
    };
    const env = createEnv([
      trace("a", "/hell"),
      trace("b", "/hell"),
      trace("c", "/mars"),
      // it doesn't hit this anymore
      analysis("a", { depthLimitCounts: limits }, Date.now() - 1_000),
      analysis("b", {
        totalDuplicatePackages: 2,
        typescriptVersion: "7.2",
        typeCount: 100,
        duplicatePackages: { zod: 2 },
        packagesWithMostTypes: [{ name: "zod", types: 40 }],
      }),
      // from before 0.4.0
      analysis("c", { depthLimitCounts: limits, totalHotspots: 1 }),
    ]);
    expect(await getStats(env, "ecosystem", "30d")).toEqual({
      projects: 2,
      withLimit: 1,
      withHotspots: 1,
      withDuplicates: 1,
      limits: [{ label: "instantiateType", count: 1 }],
      withNames: 1,
      duplicatePackages: [{ label: "zod", count: 1 }],
      packages: [{ name: "zod", projects: 1, share: 0.4 }],
      typescript: [
        {
          version: "7.2",
          projects: 1,
          withLimit: 0,
          withHotspots: 0,
          withDuplicates: 1,
        },
      ],
    });
  });
});
