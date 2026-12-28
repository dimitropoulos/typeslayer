import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import {
  getCheckerId,
  mergeCheckers,
  TRACE_JSON_FILENAME,
  type TraceJsonSchema,
  TYPES_JSON_FILENAME,
  type TypesJsonSchema,
  traceJsonSchema,
  typesJsonSchema,
} from "@typeslayer/validate";
import { type AbsolutePath, throwIfNotDirectory } from "./utils";

const LEGEND_JSON_FILENAME = "legend.json";

const readJson = async (path: string): Promise<unknown> =>
  JSON.parse(await readFile(path, "utf8"));

/**
 * The ids of the checkers that wrote a `types_<checkerId>.json`
 */
const findCheckerIds = async (traceDir: AbsolutePath): Promise<number[]> => {
  const checkerIds = (await readdir(traceDir))
    .map(getCheckerId)
    .filter(checkerId => checkerId !== undefined);

  // The compiler doesn't clean up, so there can be leftovers of an earlier run that had more checkers.
  // The legend is rewritten every time. It also lists checkers that had nothing to write, though.
  const legendPath = join(traceDir, LEGEND_JSON_FILENAME);
  if (checkerIds.length === 0 || !existsSync(legendPath)) {
    return checkerIds;
  }
  const legend = (await readJson(legendPath)) as { checkerId: number }[];
  return checkerIds.filter(checkerId =>
    legend.some(entry => entry.checkerId === checkerId),
  );
};

/**
 * Read and validate what `--generateTrace` wrote.
 */
export const readTraceDir = async (
  traceDir: AbsolutePath,
): Promise<{
  traceFile: TraceJsonSchema;
  typesFile: TypesJsonSchema;
}> => {
  await throwIfNotDirectory(traceDir);

  const checkerIds = await findCheckerIds(traceDir);
  if (checkerIds.length === 0) {
    throw new Error(
      existsSync(join(traceDir, TYPES_JSON_FILENAME))
        ? `${traceDir} has a types.json, which is what TypeScript 6 and below writes. this needs the types_<checkerId>.json files of TypeScript 7.1 or later. either upgrade TypeScript and run --generateTrace again, or use version 0.1.32 or below of @typeslayer/analyze-trace`
        : `types_<checkerId>.json must exist in ${traceDir}. first run --generateTrace with TypeScript 7.1 or later`,
    );
  }

  const traceFilePath = join(traceDir, TRACE_JSON_FILENAME);
  if (!existsSync(traceFilePath)) {
    throw new Error(
      `trace.json must exist in ${traceDir}. first run --generateTrace`,
    );
  }

  const typesByChecker = new Map<number, unknown>();
  for (const checkerId of checkerIds) {
    typesByChecker.set(
      checkerId,
      await readJson(join(traceDir, `types_${checkerId}.json`)),
    );
  }
  const merged = mergeCheckers({
    typesByChecker,
    trace: await readJson(traceFilePath),
  });
  return {
    traceFile: traceJsonSchema.parse(merged.trace),
    typesFile: typesJsonSchema.parse(merged.types),
  };
};
