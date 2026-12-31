import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useLocation, useSearch } from "@tanstack/react-router";
import {
  type Audience,
  readFilters,
  type StatsByVisitPage,
  type ViewsResponse,
  type VisitPage,
} from "../shared/api";
import type {
  EventCounts,
  EventDetail,
  EventName,
  EventsResponse,
  FeedbackCounts,
  FeedbackFilter,
  FeedbackResponse,
  Me,
  PeopleResponse,
  Profile,
  Range,
  Role,
  Source,
  StatsByPage,
  StatsPage,
  Tool,
} from "../shared/api";
import { api } from "./api";

export const useMe = () =>
  useQuery({ queryKey: ["me"], queryFn: () => api<Me>("me") });

export const useEventCounts = () =>
  useQuery({
    queryKey: ["counts"],
    queryFn: () => api<EventCounts>("counts"),
  });

/** What the website is like now is more interesting than what it was like once */
export const useRange = (): Range => {
  const isWebsite = useLocation().pathname.startsWith("/website");
  return useSearch({ strict: false }).range ?? (isWebsite ? "30d" : "all");
};

export const useFilters = () => readFilters(useSearch({ strict: false }));

/** Somebody could be there right now, so it looks again every minute */
export const useVisits = <Page extends VisitPage>(page: Page) => {
  const params = new URLSearchParams({ ...useFilters(), range: useRange() });
  return useQuery({
    queryKey: ["website", page, params.toString()],
    queryFn: () => api<StatsByVisitPage[Page]>(`website/${page}?${params}`),
    placeholderData: keepPreviousData,
    refetchInterval: 60_000,
  });
};

export const useViews = (audience: Audience) => {
  const params = new URLSearchParams({
    ...useFilters(),
    range: useRange(),
    audience,
  });
  return useInfiniteQuery({
    queryKey: ["website", "views", params.toString()],
    queryFn: ({ pageParam }) =>
      api<ViewsResponse>(
        `website/views?${params}${pageParam ? `&before=${pageParam}` : ""}`,
      ),
    initialPageParam: null as string | null,
    getNextPageParam: page => page.next,
  });
};

/** Undefined for all of them */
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
export const useTool = (): Tool | undefined =>
  useSearch({ strict: false }).tool;

export const useEvents = (
  name: EventName,
  search: string,
  tool: Tool | undefined,
  source: Source | undefined,
) =>
  useInfiniteQuery({
    queryKey: ["events", name, search, tool, source],
    queryFn: ({ pageParam }) => {
      const params = new URLSearchParams();
      if (search) {
        params.set("search", search);
      }
      if (tool) {
        params.set("tool", tool);
      }
      if (source) {
        params.set("source", source);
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
