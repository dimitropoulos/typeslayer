import type { StrippedLinkKindData } from "@typeslayer/rust-types";
import type { ResolvedType, TraceEvent } from "@typeslayer/validate";
import { typeRelationInfo } from "@typeslayer/validate";
import type {
  AnalyticsConsentResult,
  AppStats,
  BugReportFile,
  FoundType,
  LargestDisplayEntry,
  LinksToType,
  NodesAndLinks,
  SourceFileDetails,
  SourceFilesStats,
  Branch,
  Checkers,
  LoadBearingType,
  WhyFiles,
  TextFile,
  TextFileContents,
  TreemapNode,
} from "../hooks/tauri-hooks";
import type { AnalyzeTraceResult } from "../types/analyze-trace";
import type {
  GraphLinkStats,
  GraphNodeStats,
  LinkKind,
} from "../types/type-graph";
import { readCommands } from "./commands";

// A small project, and what the Rust side says about it. All of it has the types that the interface expects.

export const projectRoot = "/projects/hell";
const libPath =
  "/projects/hell/node_modules/@typescript/linux/lib/lib.es5.d.ts";
const demons = `${projectRoot}/src/demons.ts`;
const weapons = `${projectRoot}/src/weapons.ts`;
const zod = `${projectRoot}/node_modules/zod/index.d.ts`;

const type = (
  id: number,
  symbolName: string | undefined,
  path: string,
  more: Partial<ResolvedType> = {},
): ResolvedType => ({
  id,
  flags: ["Object"],
  recursionId: id,
  ...(symbolName && { symbolName }),
  firstDeclaration: {
    path,
    start: { line: id, character: 1 },
    end: { line: id, character: 20 },
  },
  ...more,
});

const types: Record<number, ResolvedType> = {
  1: type(1, "Demon", demons, { flags: ["Union"], unionTypes: [2, 3] }),
  2: type(2, "Imp", demons),
  3: type(3, "Baron", demons, { flags: ["Union"], unionTypes: [2, 4] }),
  4: type(4, "ZodObject", zod, { typeArguments: [2] }),
};

const kinds = Object.keys(typeRelationInfo) as LinkKind[];

const linkStats = Object.fromEntries(
  kinds.map(kind => [
    kind,
    kind === "unionTypes"
      ? {
          linkCount: 4,
          byTarget: {
            max: 2,
            count: 3,
            targetToSources: [
              [2, [1, 3]],
              [3, [1]],
              [4, [3]],
            ],
          },
          bySource: {
            max: 2,
            count: 2,
            sourceToTargets: [
              [1, [2, 3]],
              [3, [2, 4]],
            ],
          },
        }
      : {
          linkCount: 0,
          byTarget: { max: 0, count: 0, targetToSources: [] },
          bySource: { max: 0, count: 0, sourceToTargets: [] },
        },
  ]),
) as unknown as GraphLinkStats;

const noNodes = { max: 0, count: 0, nodes: [] };
const nodeStats: GraphNodeStats = {
  unionTypes: {
    max: 2,
    count: 2,
    nodes: [
      { id: 1, name: "Demon", value: 2, path: demons },
      { id: 3, name: "Baron", value: 2, path: demons },
    ],
  },
  intersectionTypes: noNodes,
  typeArguments: noNodes,
  aliasTypeArguments: noNodes,
};

export const analyzeTrace: AnalyzeTraceResult = {
  fileStatistics: {
    totalFiles: 4,
    totalDuration: 1_600_000,
    meanDuration: 400_000,
    maxDuration: 1_200_000,
    minDuration: 1_000,
  },
  elapsed: 1_700_000,
  hotSpots: [
    {
      description: "Check file /projects/hell/src/demons.ts",
      duration: 1_200_000,
      start: 1_000,
      end: 1_201_000,
      children: [],
      path: demons,
      checkerId: 1,
    },
  ],
  duplicatePackages: [
    {
      name: "zod",
      instances: [
        { path: `${projectRoot}/node_modules/zod`, version: "4.6.7" },
        { path: `${projectRoot}/api/node_modules/zod`, version: "3.25.76" },
      ],
    },
  ],
  nodeModulePaths: {},
  unterminatedEvents: [],
  unmatchedEndEvents: [],
  warnings: [],
  depthLimits: {
    checkCrossProductUnion_DepthLimit: [],
    checkTypeRelatedTo_DepthLimit: [],
    getTypeAtFlowNode_DepthLimit: [],
    instantiateType_DepthLimit: [
      {
        cat: "checkTypes",
        name: "instantiateType_DepthLimit",
        ph: "I",
        s: "g",
        ts: 500_000,
        pid: 1,
        tid: 1,
        args: {
          checkerId: 1,
          typeId: 1,
          instantiationDepth: 100,
          instantiationCount: 666,
        },
        path: demons,
        startLine: 3,
        startChar: 1,
      },
    ],
    recursiveTypeRelatedTo_DepthLimit: [],
    removeSubtypes_DepthLimit: [],
    traceUnionsOrIntersectionsTooLarge_DepthLimit: [],
    typeRelatedToDiscriminatedType_DepthLimit: [],
  },
};

export const sourceFiles: SourceFilesStats = {
  files: [
    [libPath, "typescript", true, 4_000, 90, 1_000],
    [demons, null, false, 40, 3, 1_200_000],
    [weapons, null, false, 20, 0, null],
    [zod, "zod", false, 900, 1, 300_000],
  ].map(([path, name, isStandardLibrary, lines, types, checkTime]) => ({
    path,
    package: name,
    isStandardLibrary,
    lines,
    types,
    checkTime,
  })) as SourceFilesStats["files"],
  typesWithoutFile: 2,
  graph: {
    starts: [0, 1],
    imports: [[], [2, 3], [], []],
    bringsAlong: [0, 2, 0, 0],
  },
};

const config = `project_root = "${projectRoot}"
verbose = false

[settings]
relativePaths = true
maxNodes = 1000000
`;

const texts: (TextFile & { text: string | null })[] = (
  [
    ["package-json", `${projectRoot}/package.json`, '{ "name": "hell" }\n'],
    ["tsconfig-json", `${projectRoot}/tsconfig.build.json`, "{}\n"],
    ["typeslayer-toml", "/data/typeslayer.toml", config],
    ["events-ndjson", "/data/events.ndjson", '{"name":"rip"}\n'],
    ["typeslayer-log", "/data/typeslayer.log", null],
  ] as const
).map(([id, path, text]) => ({
  id,
  name: path.slice(path.lastIndexOf("/") + 1),
  path,
  text,
  size: text === null ? null : text.length,
}));

const outputs = [
  "analyze-trace.json",
  "trace.json",
  "types.json",
  "tsc.cpuprofile",
  "type-graph.json",
];

type Answer = (args: never) => unknown;
export type Answers = Record<string, Answer>;

/** After a run */
export const answers = {
  get_version: (): string => "6.6.6",
  get_project_root: (): string => projectRoot,
  get_data_dir: (): string => "/data",
  get_tsconfig_paths: (): string[] => [`${projectRoot}/tsconfig.build.json`],
  get_selected_tsconfig: (): string | null =>
    `${projectRoot}/tsconfig.build.json`,
  get_compiler_note: () => null,
  get_tsc_example_call: (): string =>
    "npx tsc --noEmit --incremental false --generateTrace /data/outputs",
  get_extra_tsc_flags: (): string => "--noEmit --incremental false",
  get_default_extra_tsc_flags: (): string => "--noEmit --incremental false",
  get_apply_tsc_project_flag: (): boolean => true,
  get_relative_paths: (): boolean => true,
  get_prefer_editor_open: (): boolean => true,
  get_preferred_editor: (): string | null => "code",
  get_available_editors: (): [string, string][] => [["code", "VS Code"]],
  get_max_nodes: (): number => 1_000_000,
  get_findings_limit: (): number => 100,
  get_available_mcp_tools: (): unknown[] => [],
  get_analytics_consent: (): AnalyticsConsentResult => [
    [
      "Generate Trace",
      ...(["success", "fail"] as const).map(how => ({
        id: `generate_trace_${how}`,
        description: `generating a trace, ${how}`,
        jsonExample: "{}",
        enabled: true,
      })),
    ] as unknown as AnalyticsConsentResult[number],
  ],

  get_app_stats: (): AppStats => ({
    typesCount: 4,
    linksCount: 4,
    traceEventsCount: 3,
  }),
  get_analyze_trace: () => analyzeTrace,
  get_type_graph_limited_node_and_link_stats: () => ({
    nodeStats,
    linkStats,
    pathMap: { 1: demons, 2: demons, 3: demons, 4: zod },
  }),
  get_type_graph_nodes_and_links: (): NodesAndLinks => ({
    nodeCount: 5,
    isLimited: false,
    linksByType: {
      unionTypes: [
        [2, 1],
        [3, 1],
        [2, 3],
        [4, 3],
      ],
    } as unknown as NodesAndLinks["linksByType"],
  }),
  get_link_kind_data_by_kind: (): Partial<
    Record<LinkKind, StrippedLinkKindData>
  > => ({
    unionTypes: {
      linkCount: 4,
      byTarget: { max: 2, count: 3 },
      bySource: { max: 2, count: 2 },
    },
  }),
  get_type_kinds: () => [
    [2, "50.00%", ["Object"]],
    [2, "50.00%", ["Union"]],
  ],
  get_largest_display_values: (): LargestDisplayEntry[] => [
    { typeId: 3, displayBytes: 666, name: "Baron", path: demons },
  ],
  get_compilation_files: (): string[] =>
    sourceFiles.files.map(({ path }) => path),
  get_source_files: () => sourceFiles,
  get_source_file_details: (): SourceFileDetails => ({
    types: [[1, 1]],
    checkStart: 1_000,
  }),
  get_why_files: ({ paths }: { paths: string[] }): WhyFiles | null => ({
    way: [
      {
        path: demons,
        kind: "include",
        text: "src",
        line: null,
        isOnlyWay: true,
      },
      ...(paths[0] === demons
        ? []
        : [
            {
              path: paths[0],
              kind: "import" as const,
              text: "zod",
              line: 6,
              isOnlyWay: true,
            },
          ]),
    ],
    importers:
      paths[0] === demons
        ? []
        : [{ path: demons, kind: "import", text: "zod", line: 6 }],
    bringsAlong: paths[0] === demons ? [weapons, zod] : [],
  }),
  get_checkers: (): Checkers | null => null,
  measure_checkers: () => null,
  get_type_errors: (): string[] => [],
  get_why: () => ({
    isWorthALook: true,
    isQuick: false,
    largest: [
      {
        kind: "data",
        cost: { of: "time", share: 0.12, ms: 1_200 },
        what: "data that's checked like code, a literal of 1,300 lines",
        place: { path: weapons, line: 3 },
      },
      {
        kind: "calls",
        cost: { of: "time", share: 0.04, ms: 400 },
        what: "calls of `api.summon`, in at least 48 places",
        place: { path: weapons, line: 8 },
      },
    ],
    origins: [
      { kind: "package", name: "zod", types: 600 },
      { kind: "nowhere", name: null, types: 300 },
      { kind: "project", name: null, types: 100 },
    ],
    magnets: [
      {
        id: 4,
        name: "ZodType",
        package: "zod",
        path: zod,
        line: 7,
        sources: 131,
        ms: 700,
        share: 0.6,
        advice: "Zod has a small base type: accept `z.core.$ZodType`.",
        mentions: [
          { path: demons, line: 12, code: "type Schema = string | ZodType;" },
        ],
      },
    ],
    costly: [],
    remade: [
      {
        path: "/doom/node_modules/csstype/index.d.ts",
        package: "csstype",
        types: 200,
        share: 0.2,
        different: 40,
        spreads: [
          {
            name: "muted",
            typeName: "Css",
            path: demons,
            line: 20,
            times: 49,
          },
        ],
      },
    ],
    slowCalls: [
      {
        name: "api.summon",
        ms: 900,
        share: 0.1,
        places: 48,
        example: { path: demons, line: 30 },
        declared: { path: weapons, line: 8 },
        candidates: 0,
        advice: "It uses `Extract` or `Exclude`.",
      },
    ],
    data: [
      {
        path: weapons,
        line: 3,
        lines: 1_300,
        isGenerated: false,
        ms: 1_200,
        share: 0.12,
      },
    ],
    mapped: [
      {
        name: "Possessed",
        path: demons,
        line: 66,
        package: "hell",
        times: 2414,
        properties: 224502,
        share: 0.24,
        over: "Imp.Attacks",
      },
    ],
    twice: [
      {
        path: "/doom/libs/armory/src",
        built: "/doom/libs/armory/dist",
        files: 589,
        types: 41_000,
        share: 0.05,
        imports: [{ path: demons, line: 2 }],
      },
    ],
  }),
  get_load_bearing_types: () => ({
    types: [
      {
        id: 1,
        name: "Imp",
        path: demons,
        line: 1,
        own: 1,
        hanging: 3,
        owner: null,
      },
      {
        id: 3,
        name: "Baron",
        path: demons,
        line: 3,
        own: 2,
        hanging: 1,
        owner: "Hell",
      },
    ] satisfies LoadBearingType[],
    count: 2,
  }),
  get_what_hangs_on: (): Branch => ({
    id: 1,
    name: "Imp",
    path: demons,
    line: 1,
    own: 1,
    hanging: 3,
    others: { branches: 1, types: 1 },
    branches: [
      {
        id: 3,
        name: "Baron",
        path: demons,
        line: 3,
        own: 1,
        hanging: 1,
        others: { branches: 0, types: 0 },
        branches: [
          {
            id: 2,
            name: null,
            path: null,
            line: null,
            own: 1,
            hanging: 0,
            others: { branches: 0, types: 0 },
            branches: [],
          },
        ],
      },
    ],
  }),
  get_treemap_data: (): TreemapNode[] => [
    { name: "demons.ts", value: 1_200_000, path: demons },
    { name: "index.d.ts", value: 300_000, path: zod },
    { name: "lib.es5.d.ts", value: 1_000, path: libPath },
  ],
  get_trace_json: (): TraceEvent[] => [
    {
      cat: "program",
      name: "createProgram",
      ph: "B",
      ts: 1,
      pid: 1,
      tid: 1,
      args: { configFilePath: `${projectRoot}/tsconfig.build.json` },
    } as unknown as TraceEvent,
  ],
  get_traces_related_to_typeid: (): TraceEvent[] => [],
  get_cpu_profile: (): string => "{}",
  get_resolved_type_by_id: ({ typeId }: { typeId: number }) =>
    types[typeId] ?? null,
  get_resolved_types_by_ids: ({ typeIds }: { typeIds: number[] }) =>
    Object.fromEntries(typeIds.map(id => [id, types[id]])),
  get_recursive_resolved_types: () => types,
  get_links_to_type_id: ({ typeId }: { typeId: number }): LinksToType =>
    typeId === 2
      ? [
          [
            "unionTypes",
            [
              [1, ["Demon"]],
              [3, ["Baron"]],
            ],
          ] as unknown as LinksToType[number],
        ]
      : [],
  describe_types: ({ typeIds }: { typeIds: number[] }) =>
    Object.fromEntries(typeIds.map(id => [id, types[id]?.symbolName ?? "?"])),
  find_types: ({ name }: { name: string }): FoundType[] =>
    Object.values(types).flatMap(({ id, symbolName, firstDeclaration }) =>
      symbolName?.toLowerCase().includes(name.toLowerCase())
        ? { id, name: symbolName, path: firstDeclaration?.path ?? null }
        : [],
    ),
  get_source_excerpt: () => ({ firstLine: 1, lines: ["type Demon = Imp"] }),
  get_limit_explanations: () => [
    { kind: "instantiateType_DepthLimit", what: "too deep", fix: "less deep" },
  ],
  explain_failure: (): string[] => [],
  get_build_info_files: (): string[] => [],
  delete_build_info_files: (): number => 0,

  get_output_file_sizes: () =>
    Object.fromEntries(outputs.map(name => [name, 666])),
  get_analyze_trace_preview: (): string => "{}",
  get_trace_json_preview: (): string => "[]",
  get_types_json_preview: (): string => "[]",
  get_type_graph_preview: (): string => "{}",
  get_cpu_profile_preview: (): string => "{}",
  get_text_files: (): TextFile[] => texts.map(({ text: _, ...file }) => file),
  read_text_file: ({ id }: { id: string }): TextFileContents => {
    const text = texts.find(file => file.id === id)?.text ?? null;
    if (text === null) {
      throw "Could not read it";
    }
    return { text, part: "all" };
  },
  save_config: () => null,
  get_bug_report_files: (): BugReportFile[] =>
    [
      ...outputs,
      ...texts.flatMap(({ name, text }) => (text === null ? [] : name)),
    ].map(name => ({
      name,
      filePath: `/data/${name}`,
      description: "it's in there",
    })),

  interface_is_ready: () => null,
  generate_all: () => null,
  cancel_generation: () => null,
  clear_outputs: () => null,
} satisfies Answers;

/** Before the first run. It's an error if something needs the outputs. */
export const withoutOutputs: Answers = {
  get_app_stats: () => ({ typesCount: 0, linksCount: 0, traceEventsCount: 0 }),
  get_output_file_sizes: () => ({}),
  get_compilation_files: () => [],
  get_source_files: () => ({ files: [], typesWithoutFile: 0, graph: null }),
  get_treemap_data: () => [],
  get_trace_json: () => [],
  get_type_kinds: () => [],
  get_largest_display_values: () => [],
  get_link_kind_data_by_kind: () => ({}),
  get_recursive_resolved_types: () => ({}),
  get_resolved_type_by_id: () => null,
  find_types: () => [],
  ...Object.fromEntries(
    [
      "get_analyze_trace",
      "get_analyze_trace_preview",
      "get_trace_json_preview",
      "get_types_json_preview",
      "get_type_graph_preview",
      "get_cpu_profile_preview",
      "get_cpu_profile",
      "get_type_graph_limited_node_and_link_stats",
      "get_type_graph_nodes_and_links",
    ].map(name => [
      name,
      () => {
        throw `${name}: there's nothing yet`;
      },
    ]),
  ),
};

const { commands } = readCommands();

export interface Call {
  command: string;
  args: Record<string, unknown>;
}

/** Answers instead of the Rust side, and doesn't accept anything that it wouldn't */
export const startBackend = (overrides: Answers = {}) => {
  const calls: Call[] = [];
  const mistakes: string[] = [];
  const callbacks = new Map<number, (event: unknown) => void>();
  const listeners = new Map<string, number>();
  const all: Answers = { ...answers, ...overrides };

  const invoke = async (
    command: string,
    args: Record<string, unknown> = {},
  ) => {
    if (command === "plugin:event|listen") {
      listeners.set(String(args.event), Number(args.handler));
      return 1;
    }
    if (command.startsWith("plugin:")) {
      return null;
    }
    calls.push({ command, args });
    const known = commands.get(command);
    const names = Object.keys(args).filter(name => args[name] !== undefined);
    if (!known) {
      mistakes.push(`there's no command ${command}`);
    } else {
      mistakes.push(
        ...known.required
          .filter(name => !names.includes(name))
          .map(name => `${command} needs ${name}`),
        ...names
          .filter(
            name => ![...known.required, ...known.optional].includes(name),
          )
          .map(name => `${command} doesn't know ${name}`),
      );
    }
    const answer = all[command];
    if (!answer) {
      if (command.startsWith("set_")) {
        return null;
      }
      mistakes.push(`the test has no answer for ${command}`);
      return null;
    }
    return answer(args as never);
  };

  Object.assign(window, {
    __TAURI_INTERNALS__: {
      metadata: {
        currentWindow: { label: "main" },
        currentWebview: { label: "main", windowLabel: "main" },
      },
      invoke,
      convertFileSrc: (path: string) => path,
      transformCallback: (callback: (event: unknown) => void) => {
        callbacks.set(callbacks.size + 1, callback);
        return callbacks.size;
      },
      unregisterCallback: () => undefined,
    },
    __TAURI_EVENT_PLUGIN_INTERNALS__: { unregisterListener: () => undefined },
  });

  return {
    calls,
    mistakes,
    callsOf: (command: string) =>
      calls.filter(call => call.command === command).map(({ args }) => args),
    /** What the Rust side sends on its own */
    emit: (event: string, payload: unknown) =>
      callbacks.get(listeners.get(event) ?? 0)?.({ event, id: 1, payload }),
  };
};
