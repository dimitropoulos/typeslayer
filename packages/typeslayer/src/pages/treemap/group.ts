import type { TreemapNode } from "../../hooks/tauri-hooks";

export interface Directory {
  /** Below the directory that all files are in */
  name: string;
  value: number;
  files: TreemapNode[];
}

const MAX_GROUPS = 9;

const add = (files: TreemapNode[]) =>
  files.reduce((sum, { value }) => sum + value, 0);

const directoriesOf = (path: string) => path.split(/[\\/]/).slice(0, -1);

/** By the name of the directory at that depth, or null for the files that are right there */
const splitBy = (files: TreemapNode[], depth: number) => {
  const parts = new Map<string | null, TreemapNode[]>();
  for (const file of files) {
    const name = directoriesOf(file.path ?? file.name)[depth] ?? null;
    const others = parts.get(name);
    if (others) {
      others.push(file);
    } else {
      parts.set(name, [file]);
    }
  }
  return parts;
};

/**
 * By directory, and the slowest directories are split up further, until there
 * are enough of them to see where the time goes.
 */
export const groupByDirectory = (files: TreemapNode[]): Directory[] => {
  interface Group {
    path: string[];
    files: TreemapNode[];
    isDone: boolean;
  }
  let groups: Group[] = [{ path: [], files, isDone: false }];
  let root: string[] | null = null;

  for (;;) {
    const next = groups
      .filter(({ isDone }) => !isDone)
      .sort((a, b) => add(b.files) - add(a.files))[0];
    if (!next) {
      break;
    }
    const parts = splitBy(next.files, next.path.length);
    const [only] = parts.keys();
    if (parts.size === 1 && only !== null) {
      next.path = [...next.path, only];
      continue;
    }
    root ??= next.path;
    if (parts.size === 1 || groups.length + parts.size - 1 > MAX_GROUPS) {
      next.isDone = true;
      continue;
    }
    groups = [
      ...groups.filter(group => group !== next),
      ...Array.from(parts, ([name, files]) => ({
        path: name === null ? next.path : [...next.path, name],
        files,
        isDone: name === null,
      })),
    ];
  }

  const depth = root?.length ?? 0;
  return groups
    .map(({ path, files }) => ({
      name: path.slice(depth).join("/") || (path.at(-1) ?? ""),
      value: add(files),
      files,
    }))
    .sort((a, b) => b.value - a.value);
};
