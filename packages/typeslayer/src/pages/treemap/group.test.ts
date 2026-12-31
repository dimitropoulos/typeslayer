import { expect, test } from "vitest";
import { groupByDirectory } from "./group";

const file = (path: string, value: number) => ({ name: path, path, value });
const names = (files: [string, number][]) =>
  groupByDirectory(files.map(([path, value]) => file(path, value))).map(
    ({ name, value }) => [name, value],
  );

test("starts below the directory that all files are in", () => {
  expect(
    names([
      ["/a/b/src/one.ts", 1],
      ["/a/b/lib/two.ts", 2],
    ]),
  ).toEqual([
    ["lib", 2],
    ["src", 1],
  ]);
});

test("one directory is just that", () => {
  expect(names([["/a/src/one.ts", 1]])).toEqual([["src", 1]]);
  expect(names([])).toEqual([]);
});

test("works with the paths of Windows", () => {
  expect(
    names([
      ["C:\\a\\src\\one.ts", 1],
      ["C:\\a\\lib\\two.ts", 2],
    ]),
  ).toEqual([
    ["lib", 2],
    ["src", 1],
  ]);
});

test("nothing gets lost, and there aren't too many", () => {
  const files = Array.from({ length: 300 }, (_, index): [string, number] => [
    `/p/${index % 7}/${index % 5}/${index}.ts`,
    index,
  ]);
  const groups = groupByDirectory(
    files.map(([path, value]) => file(path, value)),
  );
  expect(groups.length).toBeLessThanOrEqual(9);
  expect(new Set(groups.map(({ name }) => name)).size).toBe(groups.length);
  expect(groups.flatMap(({ files }) => files).length).toBe(300);
  expect(groups.reduce((sum, { value }) => sum + value, 0)).toBe(
    files.reduce((sum, [, value]) => sum + value, 0),
  );
});
