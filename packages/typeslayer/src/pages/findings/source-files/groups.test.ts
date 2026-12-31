import { expect, test } from "vitest";
import { sourceFiles } from "../../../test/backend";
import {
  countBroughtAlong,
  filterGroups,
  groupFiles,
  packageOf,
  rowsOf,
  totalsOf,
} from "./groups";

const groups = groupFiles(sourceFiles.files, sourceFiles.graph);

test("packages and folders are all the same", () => {
  expect(groups.map(({ name }) => name).sort()).toEqual([
    "TypeScript's own lib",
    "src",
    "zod",
  ]);
  expect(groups.flatMap(({ files }) => files).length).toBe(4);
});

test("adds up everything, also if some of it isn't known", () => {
  expect(totalsOf(groups.flatMap(({ files }) => files))).toEqual({
    files: 4,
    lines: 4_960,
    types: 94,
    checkTime: 1_501_000,
  });
});

test("finds all of the words, in the path or the name", () => {
  const find = (query: string) =>
    filterGroups(groups, query).flatMap(({ files }) =>
      files.map(({ position }) => position),
    );
  expect(find("SRC demons")).toEqual([2]);
  expect(find("own lib")).toEqual([1]);
  expect(find("nope")).toEqual([]);
  expect(find("  ").length).toBe(4);
});

test("sorts the groups and what's in them", () => {
  const rows = (
    isGrouped: boolean,
    sortBy: "checkTime" | "name" | "position" | "bringsAlong",
  ) =>
    rowsOf({
      groups,
      isGrouped,
      sortBy,
      isOpen: id => id === "folder src",
    }).map(({ name, depth }) => `${"  ".repeat(depth)}${name}`);
  expect(rows(true, "checkTime")).toEqual([
    "src",
    "  demons.ts",
    "  weapons.ts",
    "zod",
    "TypeScript's own lib",
  ]);
  expect(rows(false, "position")).toEqual([
    "lib.es5.d.ts",
    "demons.ts",
    "weapons.ts",
    "index.d.ts",
  ]);
  expect(rows(false, "name")[0]).toBe("demons.ts");
});

test("counts what's only there because of a few files", () => {
  // 0 → 1 → 2 → 1, and 3 → 2
  const graph = {
    starts: [0, 3],
    imports: [[1], [2], [1, 4], [2], []],
    bringsAlong: [],
  };
  const count = (...gone: number[]) => countBroughtAlong(graph, new Set(gone));
  expect(count(0)).toBe(0);
  expect(count(2)).toBe(1);
  expect(count(0, 3)).toBe(3);
  expect(count(1)).toBe(0);
  expect(count()).toBe(0);

  const broughtBy = (name: string) =>
    groups.find(group => group.name === name)?.bringsAlong;
  expect(broughtBy("src")).toBe(1);
  expect(broughtBy("zod")).toBe(0);
  expect(groupFiles(sourceFiles.files)[0].bringsAlong).toBeUndefined();
});

test("knows which package a file is from", () => {
  expect(
    packageOf("/a/node_modules/.pnpm/@b+c@1.0.0/node_modules/@b/c/d/e.d.ts"),
  ).toBe("@b/c");
  expect(packageOf("/a/node_modules/zod/index.d.ts")).toBe("zod");
  expect(packageOf("/a/src/index.ts")).toBe("/a/src");
  expect(packageOf("/index.ts")).toBe("/");
});
