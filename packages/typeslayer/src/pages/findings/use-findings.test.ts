import { screen, within } from "@testing-library/react";
import { expect, test } from "vitest";
import { openApp } from "../../test/app";
import { analyzeTrace } from "../../test/backend";
import { countLimits, countOutliers, isStandardLibrary } from "./use-findings";

test("counts those that are far ahead of the others", () => {
  expect(countOutliers([100, 90, 20, 19])).toBe(2);
  expect(countOutliers([100, 90, 80])).toBe(0);
  expect(countOutliers([])).toBe(0);
});

test("a limit that every project hits doesn't count", () => {
  const [hit] = analyzeTrace.depthLimits.instantiateType_DepthLimit;
  expect(
    countLimits({
      ...analyzeTrace.depthLimits,
      recursiveTypeRelatedTo_DepthLimit: [hit, hit] as never,
    }),
  ).toBe(1);
});

test("knows the standard library on every system", () => {
  for (const path of [
    "/p/node_modules/typescript/lib/lib.dom.d.ts",
    "C:\\p\\node_modules\\@typescript\\win32-x64\\lib\\lib.es5.d.ts",
  ]) {
    expect(isStandardLibrary(path)).toBe(true);
  }
  expect(isStandardLibrary("/p/typescript/lib/library.ts")).toBe(false);
  expect(isStandardLibrary(undefined)).toBe(false);
});

test("the problems in the sidebar are links to where they are", async () => {
  await openApp("/findings");
  const nav = await screen.findByRole("navigation", { name: "Findings" });
  const links = within(nav).getAllByRole("link");
  expect(links.length).toBeGreaterThan(30);
  const limit = links.find(link =>
    link.getAttribute("href")?.endsWith("/instantiate-type-depth-limit"),
  );
  expect(limit?.textContent).toMatch(/1$/);
});
