import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { ANALYZE_TRACE_FILENAME } from "./constants";
import { createDepthLimits } from "./depth-limits";
import { getDuplicateNodeModules } from "./get-duplicate-node-modules";
import { getHotspots } from "./get-hotspots";
import { getNodeModulePaths } from "./node-module-paths";
import { readTraceDir } from "./read-trace-dir";
import { createSpans, createSpanTree } from "./spans";
import type { AnalyzeTraceResult } from "./utils";
import type { AbsolutePath, AnalyzeTraceOptions } from "./utils";

export function validateOptions(options: AnalyzeTraceOptions) {
  if (options.forceMillis < options.skipMillis) {
    throw new Error("forceMillis cannot be less than skipMillis");
  }
}

export const defaultOptions: AnalyzeTraceOptions = {
  forceMillis: 500,
  skipMillis: 100,
  expandTypes: true,
  minSpanParentPercentage: 0.6,
  importExpressionThreshold: 10,
};

export const analyzeTrace = async ({
  traceDir,
  options = defaultOptions,
}: {
  traceDir: AbsolutePath;
  options?: AnalyzeTraceOptions;
}) => {
  validateOptions(options);
  const { traceFile, typesFile } = await readTraceDir(traceDir);

  const nodeModulePaths = getNodeModulePaths(traceFile);

  const spans = createSpans(traceFile);
  const hotPathsTree = createSpanTree(spans, options);

  const result: AnalyzeTraceResult = {
    nodeModulePaths,
    unterminatedEvents: spans.unclosedStack.reverse(),
    hotSpots: await getHotspots(hotPathsTree, typesFile, options),
    duplicatePackages: await getDuplicateNodeModules(nodeModulePaths),
    depthLimits: createDepthLimits(traceFile),
  };
  await writeFile(
    join(traceDir, ANALYZE_TRACE_FILENAME),
    JSON.stringify(result, null, 2),
  );

  return result;
};
