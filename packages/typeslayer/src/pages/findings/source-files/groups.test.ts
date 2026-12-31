import { expect, test } from "vitest";
import { sourceFiles } from "../../../test/backend";
import { filterGroups, groupFiles, rowsOf, totalsOf } from "./groups";

const groups = groupFiles(sourceFiles.files);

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
    sortBy: "checkTime" | "name" | "position",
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
