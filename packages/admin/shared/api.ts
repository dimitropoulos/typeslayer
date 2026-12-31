import type { StoredFeedback } from "@typeslayer/feedback";
import type { BotKind } from "@typeslayer/website/agent";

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
  "mcp_tool_call_success",
  "mcp_tool_call_fail",
  "cli_command_success",
  "cli_command_fail",
] as const;
export type EventName = (typeof EVENT_NAMES)[number];

export const isEventName = (name: string): name is EventName =>
  (EVENT_NAMES as readonly string[]).includes(name);

/** The tools of the MCP server, and its prompt `slay`. They're in `packages/core/src/mcp/mod.rs`. */
export const MCP_TOOLS = [
  "benchmark",
  "inspect",
  "findings",
  "treemap",
  "files",
  "checkers",
  "query",
  "find_projects",
  "open_in_app",
  "guide",
  "bug_report",
  "feedback",
  "slay",
] as const;
export type McpTool = (typeof MCP_TOOLS)[number];

export const isMcpTool = (tool: unknown): tool is McpTool =>
  (MCP_TOOLS as readonly unknown[]).includes(tool);

/** The commands of `typeslayer-cli`. They're in `packages/cli/src/main.rs`. */
export const CLI_COMMANDS = [
  "check",
  "benchmark",
  "inspect",
  "findings",
  "treemap",
  "files",
  "checkers",
  "query",
  "find-projects",
  "analyze-trace",
  "open",
  "guide",
  "bug-report",
  "feedback",
] as const;
export type CliCommand = (typeof CLI_COMMANDS)[number];

export const isCliCommand = (command: unknown): command is CliCommand =>
  (CLI_COMMANDS as readonly unknown[]).includes(command);

/** What was used. Some commands are called like the tool that does the same. */
export type Tool = McpTool | CliCommand;

export const isTool = (tool: unknown): tool is Tool =>
  isMcpTool(tool) || isCliCommand(tool);

export const RANGES = ["7d", "30d", "90d", "1y", "all"] as const;
export type Range = (typeof RANGES)[number];

export const isRange = (range: unknown): range is Range =>
  (RANGES as readonly unknown[]).includes(range);

/** Where TypeSlayer was used: in its window, by an agent, on the command line, or on the command line of a CI */
export const SOURCES = ["GUI", "MCP", "CLI", "CI"] as const;
export type Source = (typeof SOURCES)[number];

export const isSource = (source: unknown): source is Source =>
  (SOURCES as readonly unknown[]).includes(source);

/** The ones that are a server or a window, so they start and then something can happen */
export const APP_SOURCES = ["GUI", "MCP"] as const satisfies Source[];
export type AppSource = (typeof APP_SOURCES)[number];

export const COMMAND_SOURCES = ["CLI", "CI"] as const satisfies Source[];
export type CommandSource = (typeof COMMAND_SOURCES)[number];

/** What still has to be looked at, or everything else */
export const FEEDBACK_FILTERS = ["open", "done"] as const;
export type FeedbackFilter = (typeof FEEDBACK_FILTERS)[number];

export const isFeedbackFilter = (filter: unknown): filter is FeedbackFilter =>
  (FEEDBACK_FILTERS as readonly unknown[]).includes(filter);

export interface FeedbackResponse {
  items: StoredFeedback[];
  /** to load the ones after these, or null if there are no more */
  next: string | null;
}

export type FeedbackCounts = Record<FeedbackFilter, number>;

/** Owners can also change things: who has access, and what happens to feedback */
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

export interface EventCounts {
  events: Partial<Record<EventName, number>>;
  tools: Record<McpTool, Outcomes>;
  commands: Record<CommandSource, Record<CliCommand, Outcomes>>;
}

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
  /** only for MCP tool calls, and for commands */
  tool: string | null;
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
  session: Pick<EventSummary, "id" | "name" | "timestamp" | "tool">[];
}

/** What the visits of the website can be filtered by. Each is a column of `views` in `packages/website`. */
export const DIMENSIONS = [
  "path",
  "status",
  "referrer_host",
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "country",
  "city",
  "network",
  "language",
  "browser",
  "os",
  "device",
  "bot_kind",
  "bot",
  // only good for a single day, see `packages/website`
  "visitor",
] as const;
export type Dimension = (typeof DIMENSIONS)[number];
export type VisitFilters = Partial<Record<Dimension, string>>;

export const readFilters = (
  input: Partial<Record<Dimension, unknown>>,
): VisitFilters =>
  Object.fromEntries(
    DIMENSIONS.flatMap(dimension => {
      const value = input[dimension];
      // the router reads `status=404` as a number
      const text = typeof value === "number" ? String(value) : value;
      return typeof text === "string" && text !== "" && text.length <= 200
        ? [[dimension, text]]
        : [];
    }),
  );

export interface Bucket<K extends string> {
  /** the first day, like `2026-04-01` */
  start: string;
  values: Record<K, number>;
}

export interface Series<K extends string> {
  unit: "hour" | "day" | "week" | "month";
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

export interface Usage {
  /** every time that it started, even if nothing happened after that */
  launches: number;
  /** sessions where something was done: a trace, a graph, a tool call, … */
  used: number;
  /** projects of the sessions where something was done */
  projects: number;
  traces: Outcomes;
}

export interface OverviewStats {
  usage: Record<AppSource, Usage>;
  /** Every run is a session of its own */
  commands: Record<CommandSource, Outcomes>;
  /** the runs of `check` in CI: `fail` is that it found something */
  checks: Outcomes;
  /** `used` for the equally long time before that */
  previouslyUsed: Record<Source, number> | null;
  /** sessions where something was done */
  usedOverTime: Series<Source>;
  analyzeTrace: Outcomes;
  typeGraph: Outcomes;
  toolCalls: Outcomes;
}

export interface McpStats {
  launches: number;
  /** sessions with a tool call or a trace */
  used: number;
  /** of the tool calls. Using the `slay` prompt counts as one too. */
  outcomes: Outcomes;
  overTime: Series<Outcome>;
  failures: FailureKind[];
  tools: ({ label: string } & Outcomes)[];
  /** sessions with each client */
  clients: Tally[];
  benchmarkDuration: Spread | null;
  /** sessions that benchmarked a project again after the first time */
  compared: {
    sessions: number;
    /** the last benchmark took less time than the first, by more than what could be a coincidence */
    faster: number;
    /** how much less time it took in those, from 0 to 1 */
    medianGain: number | null;
  };
}

/** For the command line and for CI, one at a time */
export interface CommandStats {
  /** whether it could do what it should. A `check` that finds something did that */
  outcomes: Outcomes;
  overTime: Series<Outcome>;
  failures: FailureKind[];
  commands: ({ label: string } & Outcomes)[];
  /** of each run, because there's nothing that says which ones are from the same project */
  platforms: Tally[];
  versions: Tally[];
  benchmarkDuration: Spread | null;
  /** which CI it was */
  providers: Tally[];
  checks: {
    /** `fail` is that it found something */
    outcomes: Outcomes;
    /** how many had something to compare with */
    withBaseline: number;
    duration: Spread | null;
    typeCount: Spread | null;
    /** how many failed for each limit */
    limits: Tally[];
    /** how many failed because this increased too much */
    tooMuch: Tally[];
  };
}

/** How far a launch got before it failed. They're in `event_app_started_fail.rs`. */
export const LAUNCH_STAGES = {
  install: "the program wasn't installed",
  program: "the program didn't run, or it crashed",
  project: "reading the settings and the project",
  port: "getting its port",
  window: "opening the window",
  interface: "the window stayed empty",
} as const;

export const describeStage = (stage: unknown) =>
  typeof stage === "string" && stage in LAUNCH_STAGES
    ? LAUNCH_STAGES[stage as keyof typeof LAUNCH_STAGES]
    : "unknown";

/** Up to version 0.3.0 nobody knew about launches that failed, so all of this is only about the versions after that */
export interface LaunchFailures {
  outcomes: Record<AppSource, Outcomes>;
  overTime: Series<AppSource>;
  reasons: FailureKind[];
  stages: Tally[];
  platforms: Tally[];
  versions: Tally[];
}

export interface AppStartedStats {
  launches: Record<AppSource, number>;
  /** app launches that an agent asked for */
  openedByMcp: number;
  projects: number;
  firstOpens: number;
  overTime: Series<AppSource>;
  /** in all of these a project counts once, with its latest launch */
  platforms: Tally[];
  versions: Tally[];
  editors: Tally[];
  compilers: Tally[];
  failed: LaunchFailures;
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

/** What can fail, in the order in which it happens */
export const RELEASE_STEPS = {
  app_started: "launch",
  generate_trace: "trace",
  analyze_trace: "analysis",
  type_graph: "type graph",
  mcp_tool_call: "tool call",
  cli_command: "command",
} as const;
export type ReleaseStep = keyof typeof RELEASE_STEPS;

export interface ReleaseOutcomes extends Outcomes {
  /** clearly worse than in the version before it */
  isWorse: boolean;
}

/** All of these are sessions */
export interface Release {
  version: string;
  firstSeen: number;
  steps: Record<ReleaseStep, ReleaseOutcomes | null>;
}

export interface NewFailure extends FailureKind {
  name: Extract<EventName, `${string}_fail`>;
}

export interface ReleaseStats {
  /** the newest first */
  releases: Release[];
  /** what never happened before the newest one */
  newFailures: NewFailure[];
}

interface ProjectCounts {
  projects: number;
  withLimit: number;
  withHotspots: number;
  withDuplicates: number;
}

/** All of these are projects, and each one counts once */
export interface EcosystemStats extends ProjectCounts {
  limits: Tally[];
  /** the ones that also sent the names of well-known packages, which they do since 0.4.0 */
  withNames: number;
  duplicatePackages: Tally[];
  /** `share` is how much of all types is usually theirs, from 0 to 1 */
  packages: { name: string; projects: number; share: number }[];
  typescript: ({ version: string } & ProjectCounts)[];
}

export interface VisitCounts {
  /** browsers on a day: somebody who comes back tomorrow counts again */
  visitors: number;
  /** pages without half an hour of nothing between them */
  visits: number;
  views: number;
  /** visits with only one page */
  bounces: number;
}

export interface VisitOverview {
  counts: VisitCounts;
  /** for the equally long time before that */
  previous: VisitCounts | null;
  /** how long visits with more than one page were, until the last one was opened */
  length: Spread | null;
  /** how long the server took */
  duration: Spread | null;
  notFound: number;
  bots: number;
  overTime: Series<"visitors" | "views">;
  /** visitors in the last half hour */
  now: number;
  /** the last 24 hours, whatever the range is */
  hours: Series<"views">;
  pages: Tally[];
  sources: Tally[];
  countries: Tally[];
}

export interface PageVisits {
  path: string;
  views: number;
  visitors: number;
  /** visits that began here, ended here, and did both without anything else */
  entries: number;
  exits: number;
  bounces: number;
}

export interface VisitPages {
  pages: PageVisits[];
  /** from one page of the website to another */
  steps: { from: string; to: string; count: number }[];
  notFound: { path: string; count: number; from: string | null }[];
}

export const CHANNELS = [
  "direct",
  "search",
  "ai",
  "social",
  "code",
  "website",
  "campaign",
] as const;
export type Channel = (typeof CHANNELS)[number];

/** Few enough to tell them apart in a chart */
export const CHANNEL_GROUPS = ["links", "search", "ai", "direct"] as const;
export type ChannelGroup = (typeof CHANNEL_GROUPS)[number];

/** All of these are visits, by how they began */
export interface VisitSources {
  visits: number;
  channels: { channel: Channel; count: number }[];
  overTime: Series<ChannelGroup>;
  referrers: Tally[];
  /** with the path, for the websites that send it */
  referrerPages: Tally[];
  campaigns: Record<"utm_source" | "utm_medium" | "utm_campaign", Tally[]>;
  /** what the visits of each website began with */
  landings: { referrer: string; path: string; count: number }[];
}

/** All of these are visitors */
export interface VisitVisitors {
  visitors: number;
  countries: Tally[];
  cities: Tally[];
  networks: Tally[];
  languages: Tally[];
  browsers: Tally[];
  versions: Tally[];
  systems: Tally[];
  devices: Tally[];
  /** data centers of Cloudflare */
  colos: Tally[];
}

/** All of these are views */
export interface VisitBots {
  views: number;
  kinds: { kind: BotKind; count: number }[];
  overTime: Series<"answers" | "training" | "search" | "rest">;
  bots: { bot: string; kind: BotKind; count: number; lastTime: number }[];
  pages: Tally[];
  /** what the ones that work for a person or train a model read */
  aiPages: Tally[];
  /** robots.txt and so on */
  files: { path: string; bot: string; count: number }[];
}

export interface StatsByVisitPage {
  overview: VisitOverview;
  pages: VisitPages;
  sources: VisitSources;
  visitors: VisitVisitors;
  bots: VisitBots;
}
export type VisitPage = keyof StatsByVisitPage;

export interface View {
  id: number;
  time: number;
  path: string;
  status: number;
  /** the same for one browser on one day */
  visitor: string | null;
  referrer: string | null;
  from: string | null;
  campaign: string | null;
  country: string | null;
  region: string | null;
  city: string | null;
  network: string | null;
  language: string | null;
  browser: string | null;
  version: string | null;
  os: string | null;
  device: string | null;
  bot: string | null;
  botKind: BotKind | null;
}

/** Who the list of views has in it */
export const AUDIENCES = ["people", "bots", "all"] as const;
export type Audience = (typeof AUDIENCES)[number];

export const isAudience = (audience: unknown): audience is Audience =>
  (AUDIENCES as readonly unknown[]).includes(audience);

export interface ViewsResponse {
  views: View[];
  next: string | null;
}

export interface StatsByPage {
  overview: OverviewStats;
  "app-started": AppStartedStats;
  "generate-trace": GenerateTraceStats;
  "analyze-trace": AnalyzeTraceStats;
  "type-graph": TypeGraphStats;
  releases: ReleaseStats;
  ecosystem: EcosystemStats;
  mcp: McpStats;
  cli: CommandStats;
  ci: CommandStats;
}
export type StatsPage = keyof StatsByPage;
