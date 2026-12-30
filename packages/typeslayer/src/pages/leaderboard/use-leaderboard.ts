import { useQuery } from "@tanstack/react-query";
import { type LeaderboardNumber, queries } from "@typeslayer/analytics";
import { TRACE_JSON_FILENAME, TYPES_JSON_FILENAME } from "@typeslayer/validate";
import {
  useAnalyzeTrace,
  useGetAppStats,
  useLinkKindDataByKind,
  useOutputFileSizes,
} from "../../hooks/tauri-hooks";

const server = "https://typeslayer-analytics.typeslayer.workers.dev";

export const useLeaderboard = () =>
  useQuery({
    queryKey: ["leaderboard-stats"],
    queryFn: async (): Promise<LeaderboardNumber[]> => {
      const response = await fetch(`${server}/leaderboard`);
      if (!response.ok) {
        throw new Error(
          `failed to fetch leaderboard stats: ${response.status}`,
        );
      }
      return response.json();
    },
    staleTime: 1000 * 60 * 5,
  });

export const invalidateLeaderboard = async () => {
  const response = await fetch(`${server}/invalidate`);
  return response.text();
};

const lookUp = (data: unknown, path: readonly string[]) => {
  const value = path.reduce<unknown>(
    (value, key) =>
      typeof value === "object" && value !== null
        ? Reflect.get(value, key)
        : undefined,
    data,
  );
  return typeof value === "number" ? value : undefined;
};

/** The same numbers for this project, found in the same way as those of the others */
export const useOwnNumbers = (): Map<string, number> => {
  const { data: stats } = useGetAppStats();
  const { data: sizes } = useOutputFileSizes();
  const { data: analyzeTrace } = useAnalyzeTrace();
  const { data: linkKindDataByKind } = useLinkKindDataByKind();

  if (!stats || stats.typesCount === 0) {
    return new Map();
  }
  const events = {
    generate_trace_success: {
      typesJsonFileSize: sizes?.[TYPES_JSON_FILENAME],
      traceJsonFileSize: sizes?.[TRACE_JSON_FILENAME],
      traceCount: stats.traceEventsCount,
    },
    analyze_trace_success: analyzeTrace && {
      fileStatistics: analyzeTrace.fileStatistics,
      totalHotspots: analyzeTrace.hotSpots.length,
      totalDuplicatePackages: analyzeTrace.duplicatePackages.length,
      mostDuplicatedPackageInstances: Math.max(
        0,
        ...analyzeTrace.duplicatePackages.map(
          ({ instances }) => instances.length,
        ),
      ),
      depthLimitCounts: Object.fromEntries(
        Object.entries(analyzeTrace.depthLimits).map(([name, hits]) => [
          name,
          hits.length,
        ]),
      ),
    },
    type_graph_success: {
      nodeCount: stats.typesCount,
      linkCount: stats.linksCount,
      linkKindDataByKind,
    },
  };

  const numbers = new Map<string, number>();
  for (const { id, eventName, dataPath } of queries) {
    const value = lookUp(events[eventName], dataPath);
    if (value !== undefined) {
      numbers.set(id, value);
    }
  }
  return numbers;
};

export const isHighest = (
  number: LeaderboardNumber,
  own: number | undefined,
): own is number => own !== undefined && own > 0 && own >= number.winner;
