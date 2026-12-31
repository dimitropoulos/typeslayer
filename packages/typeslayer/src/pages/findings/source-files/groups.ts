import type { ImportGraph, SourceFile } from "../../../hooks/tauri-hooks";
import { groupByDirectory } from "../../treemap/group";
import { isStandardLibrary } from "../use-findings";

export const measures = {
  files: "files",
  lines: "lines",
  types: "types",
  checkTime: "check time",
} as const;

export type Measure = keyof typeof measures;

export type Totals = Record<Measure, number>;

/** How many others are only there because of it. `undefined` if it's not known. */
type BringsAlong = number | undefined;

export interface FileEntry extends SourceFile {
  bringsAlong: BringsAlong;
  /** Starts at 1, and it's the order in which they were parsed */
  position: number;
}

/** A package, or a folder of the project. They're all equal, because they are for the compiler too. */
export interface Group {
  id: string;
  name: string;
  files: FileEntry[];
  /** All of them, also if only some are shown */
  paths: string[];
  bringsAlong: BringsAlong;
}

const OWN_LIBRARY = "TypeScript's own lib";

type Files = Pick<Group, "id" | "name" | "files">;

const foldersOf = (files: FileEntry[]): Files[] => {
  const byPath = new Map(files.map(file => [file.path, file]));
  return groupByDirectory(
    // the slow ones are split up further, and the other ones by how many files there are
    files.map(({ path, checkTime }) => ({
      name: path,
      path,
      value: (checkTime ?? 0) + 1,
    })),
  ).map(({ name, files }) => ({
    id: `folder ${name}`,
    name,
    files: files.flatMap(({ path }) => byPath.get(path ?? "") ?? []),
  }));
};

/** The name of the package that it's from, or the folder */
export const packageOf = (path: string) => {
  if (isStandardLibrary(path)) {
    return OWN_LIBRARY;
  }
  const [, name] = /.*\/node_modules\/((?:@[^/]+\/)?[^/]+)\//.exec(path) ?? [];
  return name ?? (path.slice(0, path.lastIndexOf("/")) || "/");
};

/** The others that wouldn't be there without these. All of it are indexes. */
export const countBroughtAlong = (
  { starts, imports }: ImportGraph,
  gone: ReadonlySet<number>,
) => {
  const reach = (isSkipped: (index: number) => boolean) => {
    const found = new Set(starts.filter(index => !isSkipped(index)));
    // it also goes through what's added in the meantime
    for (const index of found) {
      for (const next of imports[index]) {
        if (!isSkipped(next)) {
          found.add(next);
        }
      }
    }
    return found.size;
  };
  const before = reach(() => false);
  const reachable = [...gone].filter(index => index < imports.length).length;
  return Math.max(0, before - reach(index => gone.has(index)) - reachable);
};

export const groupFiles = (
  files: SourceFile[],
  graph: ImportGraph | null = null,
): Group[] => {
  const outside: FileEntry[] = [];
  const packages = new Map<string, Files>();
  for (const [index, file] of files.entries()) {
    const entry = {
      ...file,
      position: index + 1,
      bringsAlong: graph?.bringsAlong[index],
    };
    const name = file.isStandardLibrary ? OWN_LIBRARY : file.package;
    if (name === null) {
      outside.push(entry);
      continue;
    }
    const group = packages.get(name);
    if (group) {
      group.files.push(entry);
    } else {
      packages.set(name, { id: `package ${name}`, name, files: [entry] });
    }
  }
  const groups = [
    ...(outside.length > 0 ? foldersOf(outside) : []),
    ...packages.values(),
  ];
  return groups.map(group => ({
    ...group,
    paths: group.files.map(({ path }) => path),
    bringsAlong:
      graph === null
        ? undefined
        : countBroughtAlong(
            graph,
            new Set(group.files.map(({ position }) => position - 1)),
          ),
  }));
};

export const totalsOf = (files: FileEntry[]): Totals => {
  const totals = { files: files.length, lines: 0, types: 0, checkTime: 0 };
  for (const { lines, types, checkTime } of files) {
    totals.lines += lines ?? 0;
    totals.types += types;
    totals.checkTime += checkTime ?? 0;
  }
  return totals;
};

/** Only what has all of these words in its path or in the name of its package */
export const filterGroups = (groups: Group[], query: string): Group[] => {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) {
    return groups;
  }
  return groups.flatMap(group => {
    const name = group.name.toLowerCase();
    const files = group.files.filter(({ path }) => {
      const text = `${name} ${path.toLowerCase()}`;
      return words.every(word => text.includes(word));
    });
    if (files.length === 0) {
      return [];
    }
    return { ...group, files };
  });
};

export type SortBy = Measure | "name" | "position" | "bringsAlong";

/** Numbers start with the largest one, and names with A */
const compare = (sortBy: SortBy) => {
  switch (sortBy) {
    case "name":
      return (a: Row, b: Row) => a.name.localeCompare(b.name);
    case "position":
      return (a: Row, b: Row) => a.position - b.position;
    case "bringsAlong":
      return (a: Row, b: Row) =>
        (b.bringsAlong ?? 0) - (a.bringsAlong ?? 0) ||
        b.totals.files - a.totals.files ||
        a.name.localeCompare(b.name);
    default:
      return (a: Row, b: Row) =>
        b.totals[sortBy] - a.totals[sortBy] ||
        b.totals.types - a.totals.types ||
        a.name.localeCompare(b.name);
  }
};

export interface Row {
  id: string;
  name: string;
  depth: number;
  position: number;
  totals: Totals;
  bringsAlong: BringsAlong;
  /** If it's a group, and whether what's in it is shown */
  isOpen?: boolean;
  /** If it's a file */
  file?: FileEntry;
}

const nameOf = (path: string) => path.slice(path.lastIndexOf("/") + 1);

const fileRows = (files: FileEntry[], depth: number, sortBy: SortBy): Row[] =>
  files
    .map(file => ({
      id: file.path,
      name: nameOf(file.path),
      depth,
      position: file.position,
      totals: totalsOf([file]),
      bringsAlong: file.bringsAlong,
      file,
    }))
    .sort(compare(sortBy));

const groupRows = (
  groups: Group[],
  sortBy: SortBy,
  isOpen: (id: string) => boolean,
): Row[] =>
  groups
    .map(group => ({
      group,
      id: group.id,
      name: group.name,
      depth: 0,
      position: group.files[0]?.position ?? 0,
      totals: totalsOf(group.files),
      bringsAlong: group.bringsAlong,
      isOpen: isOpen(group.id),
    }))
    .sort(compare(sortBy))
    .flatMap(({ group, ...row }) => [
      row,
      ...(!row.isOpen ? [] : fileRows(group.files, 1, sortBy)),
    ]);

/** What's in the table */
export const rowsOf = ({
  groups,
  isGrouped,
  sortBy,
  isOpen,
}: {
  groups: Group[];
  isGrouped: boolean;
  sortBy: SortBy;
  isOpen: (id: string) => boolean;
}): Row[] =>
  isGrouped
    ? groupRows(groups, sortBy, isOpen)
    : groups
        .flatMap(({ files }) => fileRows(files, 0, sortBy))
        .sort(compare(sortBy));
