import type { ToolDefinition } from "@typeslayer/docs";
import {
  keepPreviousData,
  type QueryClient,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { StrippedLinkKindData } from "@typeslayer/rust-types";
import {
  extractPackageName,
  type Flag,
  type ResolvedType,
  type TraceEvent,
  type TraceJsonSchema,
  type TypeId,
} from "@typeslayer/validate";
import { useEffect } from "react";
import { friendlyPath } from "../components/utils";
import type { AnalyzeTraceResult } from "../types/analyze-trace";
import type {
  GraphLink,
  GraphLinkStats,
  GraphNodeStats,
  LinkKind,
} from "../types/type-graph";

export type TaskId =
  | "generate_trace"
  | "generate_cpu_profile"
  | "generate_analyze_trace"
  | "generate_type_graph"
  | "measure_checkers";

export type TaskProgress = {
  taskId: TaskId;
  start: number;
  done: boolean;
  /** Only once it's done */
  end?: number;
};

export function useTaskProgressEvents() {
  const queryClient = useQueryClient();

  useEffect(() => {
    let unlisten: null | (() => void) = null;

    (async () => {
      unlisten = await listen<TaskProgress>(
        "tasks",
        ({ payload: { taskId, start, done } }) => {
          queryClient.setQueryData<TaskProgress>(["task", taskId], {
            taskId,
            start,
            done,
            ...(done && { end: Date.now() }),
          });
        },
      );
    })();

    return () => {
      unlisten?.();
    };
  }, [queryClient]);
}

export function useTaskProgress(taskId: TaskId) {
  return useQuery<TaskProgress | null>({
    queryKey: ["task", taskId],
    queryFn: () => null,
    initialData: null,
    staleTime: Number.POSITIVE_INFINITY,
  });
}

export const useGetRecursiveResolvedTypes = (typeId: TypeId | undefined) => {
  const queryClient = useQueryClient();

  const query = useQuery<Record<TypeId, ResolvedType>, unknown>({
    queryKey: ["resolved_type", "recursive", typeId],
    queryFn: () =>
      invoke<Record<TypeId, ResolvedType>>("get_recursive_resolved_types", {
        typeId,
      }),
    enabled: typeId !== undefined,
    staleTime: Number.POSITIVE_INFINITY,
  });

  useEffect(() => {
    if (!query.isSuccess && query.data) {
      Object.entries(query.data ?? {}).forEach(([id, resolvedType]) => {
        queryClient.setQueryData(["resolved_type", Number(id)], resolvedType);
      });
    }
  }, [query.isSuccess, query.data, queryClient.setQueryData, queryClient]);

  return {
    data: query.data,
    isLoading: query.isLoading,
    error: query.error,
  };
};

export const useGetResolvedTypeById = (typeId: TypeId | undefined) => {
  const queryClient = useQueryClient();

  const query = useQuery<ResolvedType | undefined, unknown>({
    queryKey: ["resolved_type", typeId],
    queryFn: () =>
      invoke<ResolvedType | undefined>("get_resolved_type_by_id", { typeId }),
    enabled: typeId !== undefined,
    staleTime: Number.POSITIVE_INFINITY,
  });

  useEffect(() => {
    if (!query.isSuccess && query.data) {
      queryClient.setQueryData(["resolved_type", typeId], query.data);
    }
  }, [
    query.isSuccess,
    query.data,
    queryClient.setQueryData,
    typeId,
    queryClient,
  ]);

  return {
    data: query.data,
    isLoading: query.isLoading,
    error: query.error,
  };
};

export const useGetResolvedTypesByIds = (typeIds: TypeId[]) => {
  const queryClient = useQueryClient();

  const query = useQuery<Record<TypeId, ResolvedType>, unknown>({
    queryKey: ["resolved_type", "ids", ...typeIds],
    queryFn: () =>
      invoke<Record<TypeId, ResolvedType>>("get_resolved_types_by_ids", {
        typeIds,
      }),
    enabled: typeIds.length > 0,
    staleTime: Number.POSITIVE_INFINITY,
  });

  useEffect(() => {
    if (!query.isSuccess && query.data) {
      Object.entries(query.data ?? {}).forEach(([id, resolvedType]) => {
        const typeId = Number(id);
        if (resolvedType) {
          queryClient.setQueryData(["resolved_type", typeId], resolvedType);
        } else {
          queryClient.setQueryData(["resolved_type", typeId], undefined);
        }
      });
    }
  }, [query.isSuccess, query.data, queryClient.setQueryData, queryClient]);

  return {
    data: query.data,
    isLoading: query.isLoading,
    error: query.error,
  };
};

export function useRelativePaths() {
  const queryClient = useQueryClient();

  const query = useQuery({
    queryKey: ["relative_paths"],
    queryFn: () => invoke<boolean>("get_relative_paths"),
    staleTime: Number.POSITIVE_INFINITY,
  });

  const mutation = useMutation({
    mutationFn: (value: boolean) =>
      invoke<void>("set_relative_paths", { value }),
    onSuccess: (_, value) => {
      queryClient.setQueryData(["relative_paths"], value);
    },
  });

  return {
    data: query.data,
    isLoading: query.isLoading,
    error: query.error,
    set: mutation.mutateAsync,
    isSettingValue: mutation.isPending,
  };
}

export function usePreferEditorOpen() {
  const queryClient = useQueryClient();

  const query = useQuery({
    queryKey: ["prefer_editor_open"],
    queryFn: () => invoke<boolean>("get_prefer_editor_open"),
    staleTime: Number.POSITIVE_INFINITY,
  });

  const mutation = useMutation({
    mutationFn: (value: boolean) =>
      invoke<void>("set_prefer_editor_open", { value }),
    onSuccess: (_, value) => {
      queryClient.setQueryData(["prefer_editor_open"], value);
    },
  });

  return {
    data: query.data,
    isLoading: query.isLoading,
    error: query.error,
    set: mutation.mutateAsync,
    isSettingValue: mutation.isPending,
  };
}

export function useApplyTscProjectFlag() {
  const queryClient = useQueryClient();

  const query = useQuery({
    queryKey: ["apply_tsc_project_flag"],
    queryFn: () => invoke<boolean>("get_apply_tsc_project_flag"),
    staleTime: Number.POSITIVE_INFINITY,
  });

  const mutation = useMutation({
    mutationFn: (value: boolean) =>
      invoke<void>("set_apply_tsc_project_flag", { value }),
    onSettled: async () => {
      await queryClient.invalidateQueries({
        queryKey: ["get_tsc_example_call"],
      });
    },
    onSuccess: (_, value) => {
      queryClient.setQueryData(["apply_tsc_project_flag"], value);
    },
  });

  return {
    data: query.data,
    isLoading: query.isLoading,
    error: query.error,
    set: mutation.mutateAsync,
    isSettingValue: mutation.isPending,
  };
}

export function usePreferredEditor() {
  const queryClient = useQueryClient();

  const query = useQuery({
    queryKey: ["preferred_editor"],
    queryFn: () => invoke<string | null>("get_preferred_editor"),
    staleTime: Number.POSITIVE_INFINITY,
  });

  const mutation = useMutation({
    mutationFn: (editor: string | null) =>
      invoke<void>("set_preferred_editor", { editor }),
    onSuccess: (_, editor) => {
      queryClient.setQueryData(["preferred_editor"], editor);
    },
  });

  return {
    data: query.data,
    isLoading: query.isLoading,
    error: query.error,
    set: mutation.mutateAsync,
    isSettingValue: mutation.isPending,
  };
}

export function useExtraTscFlags() {
  const queryClient = useQueryClient();

  const query = useQuery({
    queryKey: ["extra_tsc_flags"],
    queryFn: () => invoke<string>("get_extra_tsc_flags"),
    staleTime: Number.POSITIVE_INFINITY,
  });

  const defaultQuery = useQuery({
    queryKey: ["default_extra_tsc_flags"],
    queryFn: () => invoke<string>("get_default_extra_tsc_flags"),
    staleTime: Number.POSITIVE_INFINITY,
  });

  const mutation = useMutation({
    mutationFn: (flags: string) =>
      invoke<void>("set_extra_tsc_flags", { flags }),
    onSettled: async () => {
      await queryClient.invalidateQueries({
        queryKey: ["get_tsc_example_call"],
      });
    },
    // not what was sent, because it can repair them
    onSuccess: async () => {
      // it also says what the flags leave out
      void queryClient.invalidateQueries({ queryKey: ["compiler_note"] });
      await queryClient.invalidateQueries({ queryKey: ["extra_tsc_flags"] });
    },
  });

  return {
    data: query.data,
    isLoading: query.isLoading,
    error: query.error,
    set: mutation.mutateAsync,
    isSettingValue: mutation.isPending,
    defaultFlags: defaultQuery.data,
  };
}

export function useAvailableEditors() {
  return useQuery({
    queryKey: ["available_editors"],
    queryFn: () =>
      invoke<[command: string, label: string][]>("get_available_editors"),
    staleTime: Number.POSITIVE_INFINITY,
  });
}

/** The results are about one project and tsconfig. This takes the old ones away right now, so that nobody reads them as if they were about the new one. */
const showOtherProject = (queryClient: QueryClient) =>
  Promise.all(
    [
      ...refreshGenerateTraceInvalidations,
      ...refreshCpuProfileInvalidations,
      ...refreshTypeGraphInvalidations,
    ].map(queryKey => queryClient.resetQueries({ queryKey: [queryKey] })),
  );

export function useProjectRoot() {
  const queryClient = useQueryClient();

  const query = useQuery({
    queryKey: ["project_root"],
    queryFn: () => invoke<string>("get_project_root"),
    staleTime: Number.POSITIVE_INFINITY,
  });

  const mutation = useMutation({
    mutationFn: (projectRoot: string) =>
      invoke<void>("set_project_root", { projectRoot }),
    onSettled: async () => {
      await queryClient.invalidateQueries({ queryKey: ["tsconfig_paths"] });
      await queryClient.invalidateQueries({ queryKey: ["selected_tsconfig"] });
      await queryClient.invalidateQueries({ queryKey: ["compiler_note"] });
      void showOtherProject(queryClient);
      await queryClient.invalidateQueries({
        queryKey: ["get_tsc_example_call"],
      });
    },
    onSuccess: (_, projectRoot) => {
      queryClient.setQueryData(["project_root"], projectRoot);
    },
  });

  return {
    data: query.data,
    isLoading: query.isLoading,
    error: query.error,
    set: mutation.mutateAsync,
    isSettingValue: mutation.isPending,
  };
}

export function useGetTracesRelatedToTypeId({ typeId }: { typeId: TypeId }) {
  return useQuery({
    queryKey: ["get_traces_related_to_typeid", typeId],
    queryFn: () =>
      invoke<TraceEvent[]>("get_traces_related_to_typeid", { typeId }),
    staleTime: Number.POSITIVE_INFINITY,
  });
}

/** @deprecated this should be used only for the perfetto page */
export function useTraceJson() {
  return useQuery({
    queryKey: ["trace_json"],
    queryFn: () => invoke<TraceJsonSchema>("get_trace_json"),
    staleTime: Number.POSITIVE_INFINITY,
  });
}

export type NodesAndLinks = {
  nodeCount: number;
  isLimited: boolean;
  linksByType: Record<LinkKind, GraphLink[]>;
};

export function useTypeGraphNodesAndLinks() {
  return useQuery({
    queryKey: ["type_graph_nodes_and_links"],
    queryFn: () => invoke<NodesAndLinks>("get_type_graph_nodes_and_links"),
    staleTime: Number.POSITIVE_INFINITY,
  });
}

export function useTypeGraphLimitedNodeAndLinkStats() {
  return useQuery({
    queryKey: ["type_graph_limited_node_and_link_stats"],
    queryFn: () =>
      invoke<{
        nodeStats: GraphNodeStats;
        linkStats: GraphLinkStats;
        pathMap: Record<TypeId, string>;
      }>("get_type_graph_limited_node_and_link_stats"),
    staleTime: Number.POSITIVE_INFINITY,
  });
}

export function useAnalyzeTrace() {
  return useQuery({
    queryKey: ["analyze_trace"],
    queryFn: () => invoke<AnalyzeTraceResult>("get_analyze_trace"),
    staleTime: Number.POSITIVE_INFINITY,
  });
}

export function useCpuProfile() {
  return useQuery({
    queryKey: ["cpu_profile"],
    queryFn: () => invoke<string>("get_cpu_profile"),
    staleTime: Number.POSITIVE_INFINITY,
  });
}

export function useTsconfigPaths() {
  return useQuery({
    queryKey: ["tsconfig_paths"],
    queryFn: () => invoke<string[]>("get_tsconfig_paths"),
    staleTime: Number.POSITIVE_INFINITY,
  });
}

const refreshGenerateTraceInvalidations = new Set([
  "analyze_trace",
  "bug_report_files",
  "get_analyze_trace_preview",
  "get_app_stats",
  "get_links_to_type_id",
  "get_output_file_sizes",
  "get_compilation_files",
  "source_files",
  "load_bearing_types",
  "checkers",
  "treemap_data",
  "why",
  "type_errors",
  "get_trace_json_preview",
  "get_type_graph_preview",
  "get_types_json_preview",
  "resolved_type",
  "trace_json",
  "type_graph_node_and_link_stats",
  "type_graph_nodes_and_links",
  "type_graph_stats",
]);

const refreshGenerateTrace = (queryClient: QueryClient) => async () => {
  refreshGenerateTraceInvalidations.forEach(queryKey => {
    queryClient.invalidateQueries({ queryKey: [queryKey] });
  });
};

export function useGenerateTrace() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: () => invoke<void>("generate_trace"),
    onSettled: refreshGenerateTrace(queryClient),
  });
}

export function useUploadTrace() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (filePath: string) =>
      invoke<void>("upload_trace_json", { filePath }),
    onSettled: refreshGenerateTrace(queryClient),
  });
}

export function useUploadTypes() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (filePath: string) =>
      invoke<void>("upload_types_json", { filePath }),
    onSettled: refreshGenerateTrace(queryClient),
  });
}

const refreshCpuProfileInvalidations = new Set([
  "cpu_profile",
  "get_cpu_profile_preview",
  "get_output_file_sizes",
  "bug_report_files",
]);

export const refreshCpuProfile = (queryClient: QueryClient) => async () => {
  refreshCpuProfileInvalidations.forEach(queryKey => {
    queryClient.invalidateQueries({ queryKey: [queryKey] });
  });
};

export function useGenerateCpuProfile() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: () => invoke<void>("generate_cpu_profile"),
    onSettled: refreshCpuProfile(queryClient),
  });
}

export function useUploadCpuProfile() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (filePath: string) =>
      invoke<void>("upload_cpu_profile", { filePath }),
    onSettled: refreshCpuProfile(queryClient),
  });
}

const refreshAnalyzeTraceInvalidations = new Set([
  "analyze_trace",
  "get_analyze_trace_preview",
  "get_output_file_sizes",
  "bug_report_files",
]);

const refreshAnalyzeTrace = (queryClient: QueryClient) => async () => {
  refreshAnalyzeTraceInvalidations.forEach(queryKey => {
    queryClient.invalidateQueries({ queryKey: [queryKey] });
  });
};

export function useGenerateAnalyzeTrace() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: () => invoke<void>("generate_analyze_trace"),
    onSettled: refreshAnalyzeTrace(queryClient),
  });
}

export function useUploadAnalyzeTrace() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (filePath: string) =>
      invoke<void>("upload_analyze_trace", { filePath }),
    onSettled: refreshAnalyzeTrace(queryClient),
  });
}

const refreshTypeGraphInvalidations = new Set([
  "type_graph_nodes_and_links",
  "type_graph_node_and_link_stats",
  "type_graph_stats",
  "get_type_graph_preview",
  "get_links_to_type_id",
  "get_output_file_sizes",
  "bug_report_files",
  "max_nodes",
  "type_kinds",
  "largest_display_values",
  "type_graph_limited_node_and_link_stats",
  "link_kind_data_by_kind",
  "get_app_stats",
]);

const refreshTypeGraph = (queryClient: QueryClient) => async () => {
  refreshTypeGraphInvalidations.forEach(queryKey => {
    queryClient.invalidateQueries({ queryKey: [queryKey] });
  });
};

export function useGenerateTypeGraph() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: () => invoke<void>("generate_type_graph"),
    onSettled: refreshTypeGraph(queryClient),
  });
}

export const useGenerateAll = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => invoke<void>("generate_all"),
    onSettled: async () => {
      await queryClient.invalidateQueries();
    },
  });
};

export function useUploadTypeGraph() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (filePath: string) =>
      invoke<void>("upload_type_graph", { filePath }),
    onSettled: refreshTypeGraph(queryClient),
  });
}

export function useSelectedTsconfig() {
  const queryClient = useQueryClient();

  const query = useQuery({
    queryKey: ["selected_tsconfig"],
    queryFn: () => invoke<string | null>("get_selected_tsconfig"),
    staleTime: Number.POSITIVE_INFINITY,
  });

  const mutation = useMutation({
    mutationFn: (tsconfigPath: string) =>
      invoke<void>("set_selected_tsconfig", { tsconfigPath }),
    onSettled: async () => {
      void showOtherProject(queryClient);
      await queryClient.invalidateQueries({
        queryKey: ["get_tsc_example_call"],
      });
    },
    onSuccess: (_, tsconfigPath) => {
      queryClient.setQueryData(["selected_tsconfig"], tsconfigPath || null);
    },
  });

  return {
    data: query.data,
    isLoading: query.isLoading,
    error: query.error,
    set: mutation.mutateAsync,
    isSettingValue: mutation.isPending,
  };
}

export function useOpenFile() {
  return useMutation({
    mutationFn: (path: string) => invoke<void>("open_file", { path }),
  });
}

export const useFriendlyPackageName = () => {
  const { data: relativePaths } = useRelativePaths();
  const { data: projectRoot } = useProjectRoot();

  if (!relativePaths || !projectRoot) {
    return () => null;
  }

  return (maybePath: string | null) => {
    if (!maybePath) {
      return null;
    }

    const extracted = extractPackageName(maybePath);
    if (extracted !== maybePath) {
      // we were able to extract a package name
      return extracted;
    }

    if (!relativePaths) {
      return maybePath;
    }

    return friendlyPath(maybePath, projectRoot, relativePaths);
  };
};

export function useAvailableTools() {
  return useQuery({
    queryKey: ["available_mcp_tools"],
    queryFn: () => invoke<ToolDefinition[]>("get_available_mcp_tools"),
    staleTime: Number.POSITIVE_INFINITY, // Tool definitions don't change during app lifetime
  });
}

export const useOutputFileSizes = () => {
  return useQuery({
    queryKey: ["get_output_file_sizes"],
    queryFn: () => invoke<Record<string, number>>("get_output_file_sizes"),
    staleTime: 5000,
    refetchInterval: 10000,
  });
};

export const useCompilationFiles = () => {
  return useQuery({
    queryKey: ["get_compilation_files"],
    queryFn: () => invoke<string[]>("get_compilation_files"),
    staleTime: 5000,
    refetchInterval: 10000,
  });
};

/** What to know about the compiler, if it isn't the one of the project */
export function useCompilerNote() {
  return useQuery({
    queryKey: ["compiler_note"],
    queryFn: () => invoke<string | null>("get_compiler_note"),
    staleTime: Number.POSITIVE_INFINITY,
  });
}

export const useTscExample = () => {
  return useQuery({
    queryKey: ["get_tsc_example_call"],
    queryFn: () => invoke<string>("get_tsc_example_call"),
  });
};

export interface BugReportFile {
  filePath: string;
  name: string;
  description: string;
}

export const useBugReportFiles = () => {
  return useQuery({
    queryKey: ["bug_report_files"],
    queryFn: () => invoke<BugReportFile[]>("get_bug_report_files"),
    staleTime: 5000,
  });
};

/** What it's called in the address of its page */
export type TextFileId =
  | "package-json"
  | "tsconfig-json"
  | "typeslayer-toml"
  | "events-ndjson"
  | "typeslayer-log";

export interface TextFile {
  id: TextFileId;
  name: string;
  /** null if the project has no tsconfig */
  path: string | null;
  /** null if it isn't there */
  size: number | null;
}

export const useTextFiles = () => {
  return useQuery({
    queryKey: ["text_files"],
    queryFn: () => invoke<TextFile[]>("get_text_files"),
    staleTime: 5000,
    refetchInterval: 10000,
  });
};

export interface TextFileContents {
  text: string;
  /** Only the start or the end of it if it's long */
  part: "all" | "start" | "end";
}

export const useTextFileContents = (id: TextFileId) => {
  return useQuery({
    queryKey: ["text_file_contents", id],
    queryFn: () => invoke<TextFileContents>("read_text_file", { id }),
    // they can be changed by anything, and at any time
    staleTime: 0,
    retry: false,
  });
};

export const useSaveConfig = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (text: string) => invoke<void>("save_config", { text }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["text_file_contents"] });
      // every setting is in there, and which project it is
      void queryClient.invalidateQueries();
    },
  });
};

export const useCreateBugReport = () => {
  const mutation = useMutation({
    mutationFn: async (params: {
      description: string;
      stdout?: string;
      stderr?: string;
    }) => invoke<string>("create_bug_report", params),
  });

  return {
    submit: mutation.mutateAsync,
    isSubmitting: mutation.isPending,
    error: mutation.error,
  };
};

export type FeedbackOutcome = "solved" | "partly" | "not_solved";

export const useSendFeedback = () => {
  const mutation = useMutation({
    mutationFn: async (params: {
      feedback: { outcome: FeedbackOutcome } & Record<string, string>;
      attachBugReport: boolean;
      stdout?: string;
      stderr?: string;
    }) => invoke<{ id: string; hasReport: boolean }>("send_feedback", params),
  });

  return {
    submit: mutation.mutateAsync,
    isSubmitting: mutation.isPending,
    error: mutation.error,
  };
};

export const useDataDir = () => {
  return useQuery({
    queryKey: ["data_dir"],
    queryFn: () => invoke<string>("get_data_dir"),
    staleTime: Number.POSITIVE_INFINITY,
  });
};

export const useGetAnalyzeTracePreview = () => {
  return useQuery({
    queryKey: ["get_analyze_trace_preview"],
    queryFn: () => invoke<string>("get_analyze_trace_preview"),
    staleTime: Number.POSITIVE_INFINITY,
  });
};

export const useGetTraceJsonPreview = () => {
  return useQuery({
    queryKey: ["get_trace_json_preview"],
    queryFn: () => invoke<string>("get_trace_json_preview"),
    staleTime: Number.POSITIVE_INFINITY,
  });
};

export const useGetTypesJsonPreview = () => {
  return useQuery({
    queryKey: ["get_types_json_preview"],
    queryFn: () => invoke<string>("get_types_json_preview"),
    staleTime: Number.POSITIVE_INFINITY,
  });
};

export const useGetTypeGraphPreview = () => {
  return useQuery({
    queryKey: ["get_type_graph_preview"],
    queryFn: () => invoke<string>("get_type_graph_preview"),
    staleTime: Number.POSITIVE_INFINITY,
  });
};

export const useGetCpuProfilePreview = () => {
  return useQuery({
    queryKey: ["get_cpu_profile_preview"],
    queryFn: () => invoke<string>("get_cpu_profile_preview"),
    staleTime: Number.POSITIVE_INFINITY,
  });
};

export interface SourceFile {
  path: string;
  /** null if it isn't from one */
  package: string | null;
  isStandardLibrary: boolean;
  /** null if the file isn't on this computer */
  lines: number | null;
  /** how many are declared in it */
  types: number;
  /** in microseconds, and null if the compiler didn't check it */
  checkTime: number | null;
}

/** How the files lead to each other. All of the numbers are the index of a file. */
export interface ImportGraph {
  /** what the tsconfig asks for */
  starts: number[];
  /** what every file asks for */
  imports: number[][];
  /** how many others are only there because of it, for every file */
  bringsAlong: number[];
}

export interface SourceFilesStats {
  files: SourceFile[];
  typesWithoutFile: number;
  /** null if it's not known, because the trace is from somewhere else */
  graph: ImportGraph | null;
}

export const useSourceFiles = () => {
  return useQuery({
    queryKey: ["source_files"],
    queryFn: () => invoke<SourceFilesStats>("get_source_files"),
    staleTime: Number.POSITIVE_INFINITY,
  });
};

export interface SourceFileDetails {
  /** the ids and the lines they're on */
  types: [TypeId, number][];
  /** in microseconds */
  checkStart: number | null;
}

export const useSourceFileDetails = (path: string) => {
  return useQuery({
    queryKey: ["source_files", "details", path],
    queryFn: () =>
      invoke<SourceFileDetails>("get_source_file_details", { path }),
    staleTime: Number.POSITIVE_INFINITY,
  });
};

export type ReasonKind =
  | "import"
  | "reference"
  | "typeReference"
  | "libReference"
  | "automaticImport"
  | "include"
  | "files"
  | "lib"
  | "defaultLib"
  | "types"
  | "automaticTypes"
  | "other";

export interface ImportStep {
  path: string;
  /** why it's there: because of the one before it, or because of the tsconfig if it's the first one */
  kind: ReasonKind;
  /** how it's written there */
  text: string | null;
  /** where that is, in the file before it */
  line: number | null;
  /** every way to the file goes through this one */
  isOnlyWay: boolean;
}

export interface WhyFiles {
  /** the shortest way from the tsconfig */
  way: ImportStep[];
  importers: Pick<ImportStep, "path" | "line" | "kind" | "text">[];
  /** the others that wouldn't be there without them */
  bringsAlong: string[];
}

/** Why a file is there, or a few of them, like the ones of a package. null if it's not known. */
export const useWhyFiles = (id: string, paths: string[]) => {
  return useQuery({
    queryKey: ["source_files", "why", id],
    queryFn: () => invoke<WhyFiles | null>("get_why_files", { paths }),
    staleTime: Number.POSITIVE_INFINITY,
  });
};

/** What `--extendedDiagnostics` says. The times are in seconds. */
export interface Metrics {
  files: number;
  types: number;
  instantiations: number;
  memoryKb: number;
  parse: number;
  bind: number;
  check: number;
  total: number;
}

export interface CheckedFile {
  path: string;
  /** In milliseconds since the first checker started */
  start: number;
  /** In milliseconds */
  duration: number;
}

export interface Checker {
  id: number;
  files: CheckedFile[];
  end: number;
  types: number;
}

export interface Checkers {
  /** With a trace, so slower than in the metrics */
  checkers: Checker[];
  /** Types that more than one checker had to make */
  repeated: { package: string | null; types: number; again: number }[];
  single: Metrics;
  parallel: Metrics;
}

/** `null` if it wasn't measured yet */
export const useCheckers = () =>
  useQuery({
    queryKey: ["checkers"],
    queryFn: () => invoke<Checkers | null>("get_checkers"),
    staleTime: Number.POSITIVE_INFINITY,
  });

export const useMeasureCheckers = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => invoke<void>("measure_checkers"),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["checkers"] }),
  });
};

export interface LoadBearingType {
  id: TypeId;
  name: string | null;
  path: string | null;
  line: number | null;
  /** how many types it is by itself, with all of its versions */
  own: number;
  /** how many others are built with it */
  hanging: number;
  /** what a type parameter belongs to: it's `NonNullable` for its `T` */
  owner: string | null;
}

export interface Branch extends Omit<LoadBearingType, "owner"> {
  branches: Branch[];
  /** what isn't in there because there are too many */
  others: { branches: number; types: number };
}

export interface OriginOfTypes {
  kind: "package" | "project" | "typescript" | "nowhere";
  /** of a package */
  name: string | null;
  types: number;
}

/** A type that a lot of different types are compared with */
export interface Magnet {
  id: TypeId;
  name: string;
  package: string | null;
  path: string;
  line: number;
  /** how many different types are compared with it */
  sources: number;
  ms: number;
  /** of all types, or of the time if it's not from a package. From 0 to 1 */
  share: number;
  /** if it's known what to do about it */
  advice: string | null;
  /** the lines of the project that ask for it, the most likely ones first */
  mentions: { path: string; line: number; code: string | null }[];
}

interface CodePlace {
  path: string;
  line: number;
}

/** Unions that are made again and again, because objects with a large type are spread */
export interface RemadeUnions {
  /** where the types in them are declared */
  path: string;
  package: string | null;
  types: number;
  /** of all types. From 0 to 1 */
  share: number;
  different: number;
  /** found by name, the ones that are spread most often first */
  spreads: (CodePlace & { name: string; typeName: string; times: number })[];
}

/** A function whose calls are only slow together */
export interface SlowCalls {
  name: string;
  ms: number;
  /** of the time. From 0 to 1 */
  share: number;
  places: number;
  example: CodePlace;
  declared: CodePlace | null;
  /** how many others have that name, if it isn't clear which one it is */
  candidates: number;
  advice: string | null;
}

/** A large literal with nothing but data */
export interface LiteralData extends CodePlace {
  lines: number;
  /** all of it is on one long line, so nobody wrote it by hand */
  isGenerated: boolean;
  ms: number;
  /** of the time. From 0 to 1 */
  share: number;
}

/** A package of a monorepo that's there as source code and as declarations */
export interface TwicePackage {
  /** of the source code */
  path: string;
  /** of the declarations */
  built: string;
  files: number;
  types: number;
  /** of all types, or of the time. From 0 to 1 */
  share: number;
  /** what imports the source code */
  imports: CodePlace[];
}

/** A mapped type over something large that's made again for every type argument */
export interface MappedType extends CodePlace {
  name: string;
  package: string | null;
  times: number;
  /** about how many properties that makes. they aren't in the number of types */
  properties: number;
  /** of all properties and other symbols, estimated. From 0 to 1 */
  share: number;
  /** what it goes over, if that's always the same */
  over: string | null;
}

export type CauseKind =
  | "magnet"
  | "remade"
  | "data"
  | "calls"
  | "code"
  | "limit"
  | "declarations"
  | "union"
  | "intersection"
  | "dependencies"
  | "duplicates"
  | "twice"
  | "mapped"
  | "file";

/** Something that makes checking slower */
export interface Cause {
  kind: CauseKind;
  /** the shares are from 0 to 1 */
  cost:
    | { of: "time"; share: number; ms: number }
    | { of: "types"; share: number; types: number }
    | { of: "properties"; share: number; properties: number }
    | {
        of: "unknown";
        times: number;
        /** it can't be more than this share of the time, if that's known */
        atMost: number | null;
      };
  /** in a few words, with code in backticks */
  what: string;
  /** where to start, if there's one place for that */
  place: CodePlace | null;
}

export interface Why {
  /** What to start with, the largest first */
  largest: Cause[];
  /** whether one of them is large enough. If not, then the types are most likely in good shape. */
  isWorthALook: boolean;
  /** checked in less than 2 seconds. then a large share is still a short time */
  isQuick: boolean;
  origins: OriginOfTypes[];
  magnets: Magnet[];
  /** the large unions and intersections that take a noticeable part of the time */
  costly: TypeId[];
  remade: RemadeUnions[];
  slowCalls: SlowCalls[];
  data: LiteralData[];
  twice: TwicePackage[];
  mapped: MappedType[];
}

/** What the compiler reported in the last run. It measures everything anyway. */
export const useTypeErrors = () =>
  useQuery({
    queryKey: ["type_errors"],
    queryFn: () => invoke<string[]>("get_type_errors"),
    staleTime: Number.POSITIVE_INFINITY,
  });

export const useWhy = () =>
  useQuery({
    queryKey: ["why"],
    queryFn: () => invoke<Why>("get_why"),
    staleTime: Number.POSITIVE_INFINITY,
  });

export const useLoadBearingTypes = () => {
  return useQuery({
    queryKey: ["load_bearing_types"],
    queryFn: () =>
      invoke<{ types: LoadBearingType[]; count: number }>(
        "get_load_bearing_types",
      ),
    staleTime: Number.POSITIVE_INFINITY,
  });
};

export const useWhatHangsOn = (typeId: TypeId) => {
  return useQuery({
    queryKey: ["load_bearing_types", "tree", typeId],
    queryFn: () => invoke<Branch | null>("get_what_hangs_on", { typeId }),
    staleTime: Number.POSITIVE_INFINITY,
  });
};

export interface TreemapNode {
  name: string;
  value: number;
  path?: string;
  children?: TreemapNode[];
}

export const useTreemap = () => {
  return useQuery({
    queryKey: ["treemap_data"],
    queryFn: () => invoke<TreemapNode[]>("get_treemap_data"),
    staleTime: Number.POSITIVE_INFINITY,
  });
};

export const useValidateAnalyzeTrace = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async () => invoke<void>("validate_analyze_trace"),
    onSettled: async () => {
      await queryClient.invalidateQueries({ queryKey: ["analyze_trace"] });
      await queryClient.invalidateQueries({
        queryKey: ["get_output_file_sizes"],
      });
      await queryClient.invalidateQueries({ queryKey: ["bug_report_files"] });
    },
  });
};

export const useValidateTraceJson = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async () => invoke<void>("validate_trace_json"),
    onSettled: refreshGenerateTrace(queryClient),
  });
};

export const useValidateTypesJson = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async () => invoke<void>("validate_types_json"),
    onSettled: refreshGenerateTrace(queryClient),
  });
};

export const useValidateTypeGraph = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async () => invoke<void>("validate_type_graph"),
    onSettled: refreshTypeGraph(queryClient),
  });
};

export const useValidateCpuProfile = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async () => invoke<void>("validate_cpu_profile"),
    onSettled: async () => {
      await queryClient.invalidateQueries({ queryKey: ["cpu_profile"] });
      await queryClient.invalidateQueries({
        queryKey: ["get_output_file_sizes"],
      });
      await queryClient.invalidateQueries({ queryKey: ["bug_report_files"] });
    },
  });
};

export const useCancelGeneration = () => {
  return useMutation({
    mutationFn: async () => invoke<void>("cancel_generation"),
  });
};

export type LinksToType = [LinkKind, [TypeId, string][]][];

export const useGetLinksToTypeId = (typeId: TypeId) => {
  return useQuery({
    queryKey: ["get_links_to_type_id", typeId],
    queryFn: () =>
      invoke<LinksToType>("get_links_to_type_id", {
        typeId,
      }),
    staleTime: Number.POSITIVE_INFINITY,
  });
};

export interface AppStats {
  typesCount: number;
  linksCount: number;
  traceEventsCount: number;
}

export const useGetAppStats = () => {
  return useQuery({
    queryKey: ["get_app_stats"],
    queryFn: () => invoke<AppStats>("get_app_stats"),
    staleTime: Number.POSITIVE_INFINITY,
  });
};

export const useClearOutputs = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (cancelRunning: boolean) =>
      invoke<void>("clear_outputs", { cancelRunning }),
    onSettled: async () => {
      // Invalidate all queries to clear out the data
      await queryClient.invalidateQueries();
    },
  });
};

// get_max_nodes getter and setter
export const useMaxNodes = () => {
  const queryClient = useQueryClient();

  const query = useQuery({
    queryKey: ["max_nodes"],
    queryFn: () => invoke<number>("get_max_nodes"),
    staleTime: Number.POSITIVE_INFINITY,
  });

  const mutation = useMutation({
    mutationFn: (maxNodes: number) =>
      invoke<void>("set_max_nodes", { maxNodes }),
    onSettled: refreshTypeGraph(queryClient),
    onSuccess: (_, maxNodes) => {
      queryClient.setQueryData(["max_nodes"], maxNodes);
    },
  });

  return {
    data: query.data,
    isLoading: query.isLoading,
    error: query.error,
    set: mutation.mutateAsync,
    isSettingValue: mutation.isPending,
  };
};

const findingsLimitInvalidations = [
  "load_bearing_types",
  "type_graph_limited_node_and_link_stats",
  "largest_display_values",
];

const refreshFindingsLimit = (queryClient: QueryClient) => async () => {
  findingsLimitInvalidations.forEach(queryKey => {
    queryClient.invalidateQueries({ queryKey: [queryKey] });
  });
};

export const useFindingsLimit = () => {
  const queryClient = useQueryClient();

  const query = useQuery({
    queryKey: ["findings_limit"],
    queryFn: () => invoke<number>("get_findings_limit"),
    staleTime: Number.POSITIVE_INFINITY,
  });

  const mutation = useMutation({
    mutationFn: (findingsLimit: number) =>
      invoke<void>("set_findings_limit", { findingsLimit }),
    onSettled: refreshFindingsLimit(queryClient),
    onSuccess: (_, findingsLimit) => {
      queryClient.setQueryData(["findings_limit"], findingsLimit);
    },
  });

  return {
    data: query.data,
    isLoading: query.isLoading,
    error: query.error,
    set: mutation.mutateAsync,
    isSettingValue: mutation.isPending,
  };
};

export type AnalyticsConsent = {
  id: string;
  description: string;
  jsonExample: string;
  enabled: boolean;
};

export type AnalyticsConsentResult = [
  description: string,
  success: AnalyticsConsent,
  fail: AnalyticsConsent,
][];

export const useAnalyticsConsent = () => {
  const queryClient = useQueryClient();

  const query = useQuery({
    queryKey: ["analytics_consent"],
    queryFn: () => invoke<AnalyticsConsentResult>("get_analytics_consent"),
    staleTime: Number.POSITIVE_INFINITY,
  });

  const mutation = useMutation({
    mutationFn: ({ eventId, consent }: { eventId: string; consent: boolean }) =>
      invoke<void>("set_analytics_consent", { event: eventId, consent }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["analytics_consent"] });
    },
  });

  return {
    data: query.data,
    isLoading: query.isLoading,
    error: query.error,
    set: mutation.mutateAsync,
    isSettingValue: mutation.isPending,
  };
};

export const useTypeKinds = () => {
  return useQuery({
    queryKey: ["type_kinds"],
    queryFn: () => invoke<[number, `${string}%`, Flag[]][]>("get_type_kinds"),
    staleTime: Number.POSITIVE_INFINITY,
  });
};

export const useLinkKindDataByKind = () => {
  return useQuery({
    queryKey: ["link_kind_data_by_kind"],
    queryFn: () =>
      invoke<Partial<Record<LinkKind, StrippedLinkKindData>>>(
        "get_link_kind_data_by_kind",
      ),
    staleTime: Number.POSITIVE_INFINITY,
  });
};

export interface LargestDisplayEntry {
  typeId: number;
  displayBytes: number;
  name: string;
  path: string | null;
}

export const useLargestDisplayValues = () => {
  return useQuery({
    queryKey: ["largest_display_values"],
    queryFn: () => invoke<LargestDisplayEntry[]>("get_largest_display_values"),
    staleTime: Number.POSITIVE_INFINITY,
  });
};

export const useVersion = () => {
  return useQuery({
    queryKey: ["app_version"],
    queryFn: () => invoke<string>("get_version"),
    staleTime: Number.POSITIVE_INFINITY,
  });
};

/** Something like `string | number | … 12 more`, for types that don't have a name of their own */
export const useTypeDescriptions = (typeIds: TypeId[]) => {
  return useQuery({
    queryKey: ["resolved_type", "descriptions", ...typeIds],
    queryFn: () =>
      invoke<Record<TypeId, string>>("describe_types", { typeIds }),
    enabled: typeIds.length > 0,
    staleTime: Number.POSITIVE_INFINITY,
  });
};

export interface FoundType {
  id: TypeId;
  name: string;
  path: string | null;
}

export const useFindTypes = (name: string) => {
  return useQuery({
    queryKey: ["resolved_type", "by_name", name],
    queryFn: () => invoke<FoundType[]>("find_types", { name }),
    enabled: name !== "",
    staleTime: Number.POSITIVE_INFINITY,
    // while somebody is typing, there's always something to see
    placeholderData: keepPreviousData,
  });
};

export interface SourceExcerpt {
  firstLine: number;
  lines: string[];
}

export const useSourceExcerpt = ({
  path,
  line,
  around = 4,
}: {
  path: string | undefined;
  line: number | undefined;
  around?: number;
}) => {
  return useQuery({
    queryKey: ["source_excerpt", path, line, around],
    queryFn: () =>
      invoke<SourceExcerpt | null>("get_source_excerpt", {
        path,
        line,
        around,
      }),
    enabled: path !== undefined && line !== undefined,
    // the file can be changed at any time
    staleTime: 5000,
  });
};

export const useLimitExplanations = () => {
  return useQuery({
    queryKey: ["limit_explanations"],
    queryFn: () =>
      invoke<{ kind: string; what: string; fix: string }[]>(
        "get_limit_explanations",
      ),
    staleTime: Number.POSITIVE_INFINITY,
  });
};

/** What to do about the errors that the compiler stopped with, one step at a time */
export const useExplainFailure = (output: string) => {
  return useQuery({
    queryKey: ["explain_failure", output],
    queryFn: () => invoke<string[]>("explain_failure", { output }),
    enabled: output !== "",
    staleTime: Number.POSITIVE_INFINITY,
  });
};

/** The `*.tsbuildinfo` files of the project */
export const useBuildInfoFiles = () => {
  const queryClient = useQueryClient();
  const queryKey = ["build_info_files"];

  const query = useQuery({
    queryKey,
    queryFn: () => invoke<string[]>("get_build_info_files"),
    staleTime: 0,
  });

  const mutation = useMutation({
    mutationFn: () => invoke<number>("delete_build_info_files"),
    onSettled: () => queryClient.invalidateQueries({ queryKey }),
  });

  return { data: query.data, deleteAll: mutation.mutateAsync };
};
