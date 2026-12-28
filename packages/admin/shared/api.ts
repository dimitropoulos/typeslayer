/** What the Worker and the site tell each other */

export const EVENT_NAMES = [
  "app_started_success",
  "app_started_fail",
  "generate_trace_success",
  "generate_trace_fail",
  "analyze_trace_success",
  "analyze_trace_fail",
  "type_graph_success",
  "type_graph_fail",
] as const;
export type EventName = (typeof EVENT_NAMES)[number];

export const isEventName = (name: string): name is EventName =>
  (EVENT_NAMES as readonly string[]).includes(name);

export const RANGES = ["30d", "90d", "1y", "all"] as const;
export type Range = (typeof RANGES)[number];

export const isRange = (range: unknown): range is Range =>
  (RANGES as readonly unknown[]).includes(range);

/** Owners can also add and remove people */
export const ROLES = ["viewer", "owner"] as const;
export type Role = (typeof ROLES)[number];

export const isRole = (role: unknown): role is Role =>
  (ROLES as readonly unknown[]).includes(role);

export const MAX_NAME_LENGTH = 60;
/** Letters of a data URL. A small square JPEG has far fewer. */
export const MAX_PICTURE_LENGTH = 60_000;
export const PICTURE_PREFIX = "data:image/jpeg;base64,";

export interface Profile {
  /** can be empty */
  name: string;
  /** a data URL, or empty */
  picture: string;
}

export interface Me extends Profile {
  email: string;
  role: Role;
}

export interface Person extends Me {
  addedAt: number;
  addedBy: string | null;
  lastSeenAt: number | null;
}

/** How the list of people compares to who Cloudflare Access lets through to the site */
export type AccessState =
  /** the Worker has no token, so somebody has to change Access by hand */
  | { kind: "manual" }
  | { kind: "same" }
  | { kind: "different"; missing: string[]; extra: string[] }
  | { kind: "failed"; message: string };

export interface PeopleResponse {
  people: Person[];
  /** only for owners */
  access: AccessState | null;
}

export type EventCounts = Partial<Record<EventName, number>>;

interface EventBase {
  id: number;
  name: EventName;
  sessionId: string;
  timestamp: number;
  version: string | null;
  platform: string | null;
  mode: string | null;
}

export interface EventSummary extends EventBase {
  packageManager: string | null;
  projectRoot: string | null;
  /** TypeSlayer had no settings file yet */
  firstOpen: boolean;
}

export interface EventsResponse {
  events: EventSummary[];
  /** what to send as `before` to get the next page */
  next: string | null;
}

export interface EventDetail extends EventBase {
  data: unknown;
  /** everything from the same session, oldest first, including this event */
  session: Pick<EventBase, "id" | "name" | "timestamp">[];
}

export interface Bucket<K extends string> {
  /** the first day, like `2026-04-01` */
  start: string;
  values: Record<K, number>;
}

export interface Series<K extends string> {
  unit: "day" | "week" | "month";
  buckets: Bucket<K>[];
}

export type Outcome = "success" | "fail";
export type Outcomes = Record<Outcome, number>;

export interface Tally {
  label: string;
  count: number;
}

export interface Spread {
  median: number;
  p90: number;
  max: number;
}

export interface FailureKind {
  label: string;
  count: number;
  /** the most recent example */
  latestId: number;
}

export interface BigOne {
  id: number;
  projectRoot: string | null;
  value: number;
}

export interface OverviewStats {
  launches: number;
  projects: number;
  /** the same numbers for the equally long time before that */
  previous: { launches: number; projects: number } | null;
  launchesOverTime: Series<"GUI" | "MCP">;
  generateTrace: Outcomes;
  analyzeTrace: Outcomes;
  typeGraph: Outcomes;
}

export interface AppStartedStats {
  launches: Record<"GUI" | "MCP", number>;
  projects: number;
  firstOpens: number;
  overTime: Series<"GUI" | "MCP">;
  /** in all of these a project counts once, with its latest launch */
  platforms: Tally[];
  versions: Tally[];
  editors: Tally[];
  compilers: Tally[];
}

export interface GenerateTraceStats {
  outcomes: Outcomes;
  overTime: Series<Outcome>;
  failures: FailureKind[];
  packageManagers: ({ label: string } & Outcomes)[];
  duration: Spread | null;
  typeCount: Spread | null;
  traceSize: Spread | null;
  typesSize: Spread | null;
  mostTypes: BigOne[];
}

export interface AnalyzeTraceStats {
  outcomes: Outcomes;
  overTime: Series<Outcome>;
  failures: FailureKind[];
  duration: Spread | null;
  files: Spread | null;
  withHotspots: number;
  withDuplicatePackages: number;
  /** how many traces ran into each of TypeScript's limits */
  depthLimits: Tally[];
}

export interface TypeGraphStats {
  outcomes: Outcomes;
  overTime: Series<Outcome>;
  failures: FailureKind[];
  duration: Spread | null;
  nodes: Spread | null;
  links: Spread | null;
  /** all links of all graphs, by their kind */
  linkKinds: Tally[];
  biggest: (BigOne & { sessionId: string })[];
}

export interface StatsByPage {
  overview: OverviewStats;
  "app-started": AppStartedStats;
  "generate-trace": GenerateTraceStats;
  "analyze-trace": AnalyzeTraceStats;
  "type-graph": TypeGraphStats;
}
export type StatsPage = keyof StatsByPage;
