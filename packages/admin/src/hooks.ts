import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useSearch } from "@tanstack/react-router";
import type {
  EventCounts,
  EventDetail,
  EventName,
  EventsResponse,
  FeedbackCounts,
  FeedbackFilter,
  FeedbackResponse,
  McpTool,
  Me,
  PeopleResponse,
  Profile,
  Range,
  Role,
  Source,
  StatsByPage,
  StatsPage,
} from "../shared/api";
import { api } from "./api";

export const useMe = () =>
  useQuery({ queryKey: ["me"], queryFn: () => api<Me>("me") });

export const useEventCounts = () =>
  useQuery({
    queryKey: ["counts"],
    queryFn: () => api<EventCounts>("counts"),
  });

export const useRange = (): Range =>
  useSearch({ strict: false }).range ?? "all";

/** Undefined for both */
export const useSource = (): Source | undefined =>
  useSearch({ strict: false }).source;

export const useStats = <Page extends StatsPage>(
  page: Page,
  source?: Source,
) => {
  const range = useRange();
  return useQuery({
    queryKey: ["stats", page, range, source],
    queryFn: () => {
      const params = new URLSearchParams({ range, ...(source && { source }) });
      return api<StatsByPage[Page]>(`stats/${page}?${params}`);
    },
    placeholderData: keepPreviousData,
  });
};

/** Undefined for all of them */
export const useTool = (): McpTool | undefined =>
  useSearch({ strict: false }).tool;

export const useEvents = (
  name: EventName,
  search: string,
  tool: McpTool | undefined,
) =>
  useInfiniteQuery({
    queryKey: ["events", name, search, tool],
    queryFn: ({ pageParam }) => {
      const params = new URLSearchParams();
      if (search) {
        params.set("search", search);
      }
      if (tool) {
        params.set("tool", tool);
      }
      if (pageParam) {
        params.set("before", pageParam);
      }
      return api<EventsResponse>(`events/${name}?${params}`);
    },
    initialPageParam: null as string | null,
    getNextPageParam: page => page.next,
  });

export const useEvent = (name: EventName, id: number) =>
  useQuery({
    queryKey: ["event", name, id],
    queryFn: () => api<EventDetail>(`events/${name}/${id}`),
    // events never change
    staleTime: Number.POSITIVE_INFINITY,
  });

export const useFeedbackCounts = () =>
  useQuery({
    queryKey: ["feedback", "counts"],
    queryFn: () => api<FeedbackCounts>("feedback/counts"),
  });

export const useFeedback = (filter: FeedbackFilter) =>
  useInfiniteQuery({
    queryKey: ["feedback", "list", filter],
    queryFn: ({ pageParam }) => {
      const params = new URLSearchParams({
        filter,
        ...(pageParam && { before: pageParam }),
      });
      return api<FeedbackResponse>(`feedback?${params}`);
    },
    initialPageParam: null as string | null,
    getNextPageParam: page => page.next,
  });

export type FeedbackChange =
  | { kind: "done"; id: string; isDone: boolean }
  | { kind: "delete"; id: string };

export const useChangeFeedback = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (change: FeedbackChange) => {
      const path = `feedback/${encodeURIComponent(change.id)}`;
      return change.kind === "delete"
        ? api<FeedbackCounts>(path, { method: "DELETE" })
        : api<FeedbackCounts>(path, {
            method: "PUT",
            body: { isDone: change.isDone },
          });
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["feedback"] }),
  });
};

export const usePeople = () =>
  useQuery({
    queryKey: ["people"],
    queryFn: () => api<PeopleResponse>("people"),
  });

export type PeopleChange =
  | { kind: "add"; email: string; role: Role }
  | { kind: "role"; email: string; role: Role }
  | { kind: "remove"; email: string }
  | { kind: "sync" };

const sendPeopleChange = (change: PeopleChange) => {
  switch (change.kind) {
    case "add": {
      const { email, role } = change;
      return api<PeopleResponse>("people", {
        method: "POST",
        body: { email, role },
      });
    }
    case "role":
      return api<PeopleResponse>(`people/${encodeURIComponent(change.email)}`, {
        method: "PUT",
        body: { role: change.role },
      });
    case "remove":
      return api<PeopleResponse>(`people/${encodeURIComponent(change.email)}`, {
        method: "DELETE",
      });
    case "sync":
      return api<PeopleResponse>("people/sync", { method: "POST" });
  }
};

export const useChangePeople = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: sendPeopleChange,
    onSuccess: people => queryClient.setQueryData(["people"], people),
  });
};

export const useSaveProfile = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (profile: Profile) =>
      api<Me>("me", { method: "PUT", body: profile }),
    onSuccess: me => {
      queryClient.setQueryData(["me"], me);
      return queryClient.invalidateQueries({ queryKey: ["people"] });
    },
  });
};
