import type { SourceFile } from "../../../hooks/tauri-hooks";
import { groupByDirectory } from "../../treemap/group";

export const measures = {
  files: "files",
  lines: "lines",
  types: "types",
  checkTime: "check time",
} as const;

export type Measure = keyof typeof measures;

export type Totals = Record<Measure, number>;

export interface FileEntry extends SourceFile {
  /** Starts at 1, and it's the order in which they were parsed */
  position: number;
}

export interface Group {
  id: string;
  name: string;
  kind: "own" | "library" | "package";
  files: FileEntry[];
  /** Only for the project's own code */
  folders: Group[];
}

const OWN = "your code";

const foldersOf = (files: FileEntry[]): Group[] => {
  const byPath = new Map(files.map(file => [file.path, file]));
  const folders = groupByDirectory(
    // the slow ones are split up further, and the other ones by how many files there are
    files.map(({ path, checkTime }) => ({
      name: path,
      path,
      value: (checkTime ?? 0) + 1,
    })),
  );
  return folders.length < 2
    ? []
    : folders.map(({ name, files }) => ({
        id: `own/${name}`,
        name,
        kind: "own",
        files: files.flatMap(({ path }) => byPath.get(path ?? "") ?? []),
        folders: [],
      }));
};

/** By package, and the project's own code also by folder */
export const groupFiles = (files: SourceFile[]): Group[] => {
  const groups = new Map<string, Group>();
  for (const [index, file] of files.entries()) {
    const id = file.isStandardLibrary ? "library" : (file.package ?? "own");
    let group = groups.get(id);
    if (!group) {
      group = {
        id,
        name: file.isStandardLibrary
          ? "TypeScript's own lib"
          : (file.package ?? OWN),
        kind: file.isStandardLibrary
          ? "library"
          : file.package
            ? "package"
            : "own",
        files: [],
        folders: [],
      };
      groups.set(id, group);
    }
    group.files.push({ ...file, position: index + 1 });
  }
  const own = groups.get("own");
  if (own) {
    own.folders = foldersOf(own.files);
  }
  return [...groups.values()];
};

export const measureOf = (file: FileEntry, measure: Measure) =>
  measure === "files" ? 1 : (file[measure] ?? 0);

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
    const paths = new Set(files.map(({ path }) => path));
    return {
      ...group,
      files,
      folders: group.folders
        .map(folder => ({
          ...folder,
          files: folder.files.filter(({ path }) => paths.has(path)),
        }))
        .filter(({ files }) => files.length > 0),
    };
  });
};

export type SortBy = Measure | "name" | "position";

/** Numbers start with the largest one, and names with A */
const compare = (sortBy: SortBy) => {
  switch (sortBy) {
    case "name":
      return (a: Row, b: Row) => a.name.localeCompare(b.name);
    case "position":
      return (a: Row, b: Row) => a.position - b.position;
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
  kind: Group["kind"];
  /** If it's a group, and whether what's in it is shown */
  isOpen?: boolean;
  /** If it's a file */
  file?: FileEntry;
}

const nameOf = (path: string) => path.slice(path.lastIndexOf("/") + 1);

const fileRows = (
  files: FileEntry[],
  kind: Group["kind"],
  depth: number,
  sortBy: SortBy,
): Row[] =>
  files
    .map(file => ({
      id: file.path,
      name: nameOf(file.path),
      depth,
      kind,
      position: file.position,
      totals: totalsOf([file]),
      file,
    }))
    .sort(compare(sortBy));

const groupRows = (
  groups: Group[],
  depth: number,
  sortBy: SortBy,
  isOpen: (id: string) => boolean,
): Row[] =>
  groups
    .map(group => ({
      group,
      id: group.id,
      name: group.name,
      kind: group.kind,
      depth,
      position: group.files[0]?.position ?? 0,
      totals: totalsOf(group.files),
      isOpen: isOpen(group.id),
    }))
    .sort(compare(sortBy))
    .flatMap(({ group, ...row }) => [
      row,
      ...(!row.isOpen
        ? []
        : group.folders.length > 0
          ? groupRows(group.folders, depth + 1, sortBy, isOpen)
          : fileRows(group.files, group.kind, depth + 1, sortBy)),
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
    ? groupRows(groups, 0, sortBy, isOpen)
    : groups
        .flatMap(({ files, kind }) => fileRows(files, kind, 0, sortBy))
        .sort(compare(sortBy));
