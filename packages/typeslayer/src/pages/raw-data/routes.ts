import {
  CPU_PROFILE_FILENAME,
  TRACE_JSON_FILENAME,
  TYPES_JSON_FILENAME,
} from "@typeslayer/validate";
import type { BugReportFile, TextFileId } from "../../hooks/tauri-hooks";
import { ANALYZE_TRACE_FILENAME } from "../../types/analyze-trace";
import { TYPE_GRAPH_FILENAME } from "../../types/type-graph";

/** The page of every file in a bug report */
const routes: Record<string, string> = {
  [ANALYZE_TRACE_FILENAME]: "analyze-trace",
  [TRACE_JSON_FILENAME]: "trace-json",
  [TYPES_JSON_FILENAME]: "types-json",
  [CPU_PROFILE_FILENAME]: "tsc-cpuprofile",
  [TYPE_GRAPH_FILENAME]: "type-graph",
  "package.json": "package-json" satisfies TextFileId,
  "typeslayer.toml": "typeslayer-toml" satisfies TextFileId,
  "events.ndjson": "events-ndjson" satisfies TextFileId,
  "typeslayer.log": "typeslayer-log" satisfies TextFileId,
};

/** `undefined` for what isn't a file, like the output of the compiler */
export const routeOf = ({ name, filePath }: BugReportFile) =>
  filePath === "terminal"
    ? undefined
    : // the tsconfig can have any name
      (routes[name] ?? ("tsconfig-json" satisfies TextFileId));
