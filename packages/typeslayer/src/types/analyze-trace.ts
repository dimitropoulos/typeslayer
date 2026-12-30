import CopyAll from "@mui/icons-material/CopyAll";
import Whatshot from "@mui/icons-material/Whatshot";
import type {
  EventChecktypes__CheckCrossProductUnion_DepthLimit,
  EventChecktypes__CheckTypeRelatedTo_DepthLimit,
  EventChecktypes__GetTypeAtFlowNode_DepthLimit,
  EventChecktypes__InstantiateType_DepthLimit,
  EventChecktypes__RecursiveTypeRelatedTo_DepthLimit,
  EventChecktypes__RemoveSubtypes_DepthLimit,
  EventChecktypes__TraceUnionsOrIntersectionsTooLarge_DepthLimit,
  EventChecktypes__TypeRelatedToDiscriminatedType_DepthLimit,
  TraceEvent,
} from "@typeslayer/validate";

export const ANALYZE_TRACE_FILENAME = "analyze-trace.json";

// These are what `AnalyzeTraceResult` is in `packages/core/src/analyze_trace/types.rs`.

/** Positions start at 1. The offsets are only there if the file couldn't be read. */
export interface HotSpot {
  description: string;
  /** in microseconds, and so are the start and the end */
  duration: number;
  start: number;
  end: number;
  children: HotSpot[];
  path?: string;
  types?: number[];
  checkerId?: number;
  startLine?: number;
  startChar?: number;
  startOffset?: number;
  endLine?: number;
  endChar?: number;
  endOffset?: number;
  emittedImports?: { name: string; count: number }[];
}

export interface DuplicatedPackage {
  name: string;
  instances: { path: string; version: string }[];
}

/** Where a limit was hit, as far as the trace has that */
export type Located<Event> = Event & {
  path?: string;
  startLine?: number;
  startChar?: number;
};

export interface AnalyzeTraceResult {
  fileStatistics: {
    totalFiles: number;
    totalDuration: number;
    meanDuration: number;
    maxDuration: number;
    minDuration: number;
  };
  /**
   * from the first to the last event, in microseconds. the compiler works on
   * several files at once, so that's much less than what the files add up to
   */
  elapsed?: number;
  hotSpots: HotSpot[];
  duplicatePackages: DuplicatedPackage[];
  /** By the name of a package: everywhere that it is */
  nodeModulePaths: Record<string, string[]>;
  unterminatedEvents: TraceEvent[];
  unmatchedEndEvents: TraceEvent[];
  /** Why this may not be the whole story */
  warnings: string[];
  depthLimits: {
    checkCrossProductUnion_DepthLimit: Located<EventChecktypes__CheckCrossProductUnion_DepthLimit>[];
    checkTypeRelatedTo_DepthLimit: Located<EventChecktypes__CheckTypeRelatedTo_DepthLimit>[];
    getTypeAtFlowNode_DepthLimit: Located<EventChecktypes__GetTypeAtFlowNode_DepthLimit>[];
    instantiateType_DepthLimit: Located<EventChecktypes__InstantiateType_DepthLimit>[];
    recursiveTypeRelatedTo_DepthLimit: Located<EventChecktypes__RecursiveTypeRelatedTo_DepthLimit>[];
    removeSubtypes_DepthLimit: Located<EventChecktypes__RemoveSubtypes_DepthLimit>[];
    traceUnionsOrIntersectionsTooLarge_DepthLimit: Located<EventChecktypes__TraceUnionsOrIntersectionsTooLarge_DepthLimit>[];
    typeRelatedToDiscriminatedType_DepthLimit: Located<EventChecktypes__TypeRelatedToDiscriminatedType_DepthLimit>[];
  };
}

export const analyzeTraceInfo = {
  hotSpots: {
    title: "Hot Spots",
    description:
      "Files or paths where the TypeScript compiler spent the most cumulative time. Use these to target expensive type-checking work for refactors.",
    icon: Whatshot,
    route: "hot-spots",
  },
  duplicatePackages: {
    title: "Duplicate Packages",
    description:
      "Packages that appear multiple times in the bundle (different install paths / versions). Consolidate to reduce size & divergence.",
    icon: CopyAll,
    route: "duplicate-packages",
  },
} as const;
