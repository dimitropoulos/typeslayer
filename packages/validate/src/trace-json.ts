import type { SvgIconComponent } from "@mui/icons-material";
import Air from "@mui/icons-material/Air";
import Calculate from "@mui/icons-material/Calculate";
import Diversity1 from "@mui/icons-material/Diversity1";
import Expand from "@mui/icons-material/Expand";
import Lightbulb from "@mui/icons-material/Lightbulb";
import RotateRight from "@mui/icons-material/RotateRight";
import SafetyDivider from "@mui/icons-material/SafetyDivider";
import SubdirectoryArrowRight from "@mui/icons-material/SubdirectoryArrowRight";
import { z } from "zod/v4";
import { absolutePath, typeId } from "./utils";

export const TRACE_JSON_FILENAME = "trace.json";

export const eventPhase = {
  begin: "B",
  end: "E",
  complete: "X",
  metadata: "M",
  instantGlobal: "I",
  // 'i' is instantThread (not currently used)
} as const;

const durationEvent = {
  ph: z.union([z.literal(eventPhase.begin), z.literal(eventPhase.end)]),
};

const completeEvent = {
  ph: z.literal(eventPhase.complete),
  dur: z.number().positive(),
};

const instantEvent = {
  ph: z.literal(eventPhase.instantGlobal),
  s: z.literal("g"), // "global", which is the only scope that TypeScript uses
};

/**
 * There are several checkers working in parallel, each with types of its own.
 * So any type ids that are with this are ids in `types_<checkerId>.json`.
 */
const checker = {
  checkerId: z.number().int().nonnegative(),
};

const category = {
  parse: {
    cat: z.literal("parse"),
  },
  program: {
    cat: z.literal("program"),
  },
  bind: {
    cat: z.literal("bind"),
  },
  check: {
    cat: z.literal("check"),
  },
  checkTypes: {
    cat: z.literal("checkTypes"),
  },
  emit: {
    cat: z.literal("emit"),
  },
};

const eventCommon = {
  pid: z.number().int().positive(),
  tid: z.number().int().positive(),
  /** can be 0, because the clock isn't that precise on Windows */
  ts: z.number().nonnegative(),
};

/*
 * METADATA EVENTS
 */

const event_metadata__TracingStartedInBrowser = z
  .object({
    ...eventCommon,
    cat: z.literal("disabled-by-default-devtools.timeline"),
    name: z.literal("TracingStartedInBrowser"),
    ph: z.literal(eventPhase.metadata),
  })
  .strict();

const event_metadata__process_name = z
  .object({
    ...eventCommon,
    ph: z.literal(eventPhase.metadata),
    args: z.object({
      name: z.literal("tsc"),
    }),
    cat: z.literal("__metadata"),
    name: z.literal("process_name"),
  })
  .strict();

const event_metadata__thread_name = z
  .object({
    ...eventCommon,
    name: z.literal("thread_name"),
    cat: z.literal("__metadata"),
    ph: z.literal(eventPhase.metadata),
    args: z.object({
      // "Main", "checker:<checkerId>", or "file:<path>"
      name: z.string(),
    }),
  })
  .strict();

/*
 * PARSE PHASE EVENTS
 */

const event_parse__createSourceFile = z
  .object({
    ...eventCommon,
    ...category.parse,
    ...durationEvent,
    name: z.literal("createSourceFile"),
    args: z.object({
      path: absolutePath,
    }),
  })
  .strict();

const event_parse__parseJsonSourceFileConfigFileContent = z
  .object({
    ...eventCommon,
    ...category.parse,
    ...completeEvent,
    name: z.literal("parseJsonSourceFileConfigFileContent"),
    args: z.object({
      path: absolutePath,
    }),
  })
  .strict();

/*
 * PROGRAM PHASE EVENTS
 */

const event_program__createProgram = z
  .object({
    ...eventCommon,
    ...category.program,
    ...durationEvent,
    name: z.literal("createProgram"),
    args: z.object({
      configFilePath: absolutePath, // path to the tsconfig.json file, or empty if there is none
    }),
  })
  .strict();

const event_program__findSourceFile = z
  .object({
    ...eventCommon,
    ...category.program,
    ...completeEvent,
    name: z.literal("findSourceFile"),
    args: z.object({
      fileName: absolutePath,
    }),
  })
  .strict();

const event_program__processRootFiles = z
  .object({
    ...eventCommon,
    ...category.program,
    ...completeEvent,
    name: z.literal("processRootFiles"),
    args: z.object({ count: z.number().int().positive() }),
  })
  .strict();

const event_program__processTypeReferenceDirective = z
  .object({
    ...eventCommon,
    ...category.program,
    ...completeEvent,
    name: z.literal("processTypeReferenceDirective"),
    args: z.object({
      directive: z.string(),
      hasResolved: z.boolean(),
      refKind: z.number().int().positive(),
      refPath: absolutePath.optional(), // the file with the reference, if it's not an automatic one
    }),
  })
  .strict();

const event_program__processTypeReferences = z
  .object({
    ...eventCommon,
    ...category.program,
    ...completeEvent,
    name: z.literal("processTypeReferences"),
  })
  .strict();

const event_program__resolveLibrary = z
  .object({
    ...eventCommon,
    ...category.program,
    ...completeEvent,
    name: z.literal("resolveLibrary"),
    args: z.object({
      resolveFrom: absolutePath,
    }),
  })
  .strict();

const event_program__resolveModuleNamesWorker = z
  .object({
    ...eventCommon,
    ...category.program,
    ...completeEvent,
    name: z.literal("resolveModuleNamesWorker"),
    args: z.object({
      containingFileName: absolutePath,
    }),
  })
  .strict();

const event_program__resolveTypeReferenceDirectiveNamesWorker = z
  .object({
    ...eventCommon,
    ...category.program,
    ...completeEvent,
    name: z.literal("resolveTypeReferenceDirectiveNamesWorker"),
    args: z.object({
      containingFileName: absolutePath,
    }),
  })
  .strict();

/*
 * BIND PHASE EVENTS
 */

const event_bind__bindSourceFile = z
  .object({
    ...eventCommon,
    ...category.bind,
    ...durationEvent,
    name: z.literal("bindSourceFile"),
    args: z.object({
      path: absolutePath,
    }),
  })
  .strict();

/** All of the files together, since they're bound in parallel */
const event_bind__bindSourceFiles = z
  .object({
    ...eventCommon,
    ...category.bind,
    ...durationEvent,
    name: z.literal("bindSourceFiles"),
  })
  .strict();

/*
 * CHECK PHASE EVENTS
 */

const event_check__checkExpression = z
  .object({
    ...eventCommon,
    ...category.check,
    ...completeEvent,
    name: z.literal("checkExpression"),
    args: z.object({
      ...checker,
      kind: z.number(),
      pos: z.number(),
      end: z.number(),
      path: absolutePath,
    }),
  })
  .strict();

const event_check__checkSourceFile = z
  .object({
    ...eventCommon,
    ...category.check,
    ...durationEvent,
    name: z.literal("checkSourceFile"),
    args: z.object({
      ...checker,
      path: absolutePath,
    }),
  })
  .strict();

/** All of the files together, since they're checked in parallel */
const event_check__checkSourceFiles = z
  .object({
    ...eventCommon,
    ...category.check,
    ...durationEvent,
    name: z.literal("checkSourceFiles"),
  })
  .strict();

const event_check__checkVariableDeclaration = z
  .object({
    ...eventCommon,
    ...category.check,
    ...completeEvent,
    name: z.literal("checkVariableDeclaration"),
    args: z.object({
      ...checker,
      kind: z.number(),
      pos: z.number(),
      end: z.number(),
      path: absolutePath,
    }),
  })
  .strict();

const event_check__checkDeferredNode = z
  .object({
    ...eventCommon,
    ...category.check,
    ...completeEvent,
    name: z.literal("checkDeferredNode"),
    args: z.object({
      ...checker,
      kind: z.number(),
      pos: z.number(),
      end: z.number(),
      path: absolutePath,
    }),
  })
  .strict();

/*
 * CHECKTYPES PHASE EVENTS
 */
const event_checktypes__checkTypeParameterDeferred = z
  .object({
    ...eventCommon,
    ...category.checkTypes,
    ...completeEvent,
    name: z.literal("checkTypeParameterDeferred"),
    args: z.object({
      ...checker,
      parent: typeId,
      id: typeId,
    }),
  })
  .strict();

const variances = z.array(
  z.union([
    z.literal("[independent]"),
    z.literal("[independent] (unreliable)"),
    z.literal("[independent] (unmeasurable)"),
    z.literal("[bivariant]"),
    z.literal("[bivariant] (unreliable)"),
    z.literal("[bivariant] (unmeasurable)"),
    z.literal("in"),
    z.literal("in (unreliable)"),
    z.literal("in (unmeasurable)"),
    z.literal("out"),
    z.literal("out (unreliable)"),
    z.literal("out (unmeasurable)"),
    z.literal("in out" /*burger*/),
    z.literal("in out (unreliable)"),
    z.literal("in out (unmeasurable)"),
  ]),
);

const getVariancesWorkerArgs = {
  ...checker,
  arity: z.number().int().nonnegative(),
  id: typeId,
};

const event_checktypes__getVariancesWorker = z.discriminatedUnion("ph", [
  z
    .object({
      ...eventCommon,
      ...category.checkTypes,
      ph: z.literal(eventPhase.begin),
      name: z.literal("getVariancesWorker"),
      args: z.object(getVariancesWorkerArgs),
    })
    .strict(),
  z
    .object({
      ...eventCommon,
      ...category.checkTypes,
      ph: z.literal(eventPhase.end),
      name: z.literal("getVariancesWorker"),
      args: z.object({ ...getVariancesWorkerArgs, variances }),
    })
    .strict(),
]);

const event_checktypes__structuredTypeRelatedTo = z
  .object({
    ...eventCommon,
    ...category.checkTypes,
    ...completeEvent,
    name: z.literal("structuredTypeRelatedTo"),
    args: z.object({
      ...checker,
      sourceId: typeId,
      targetId: typeId,
    }),
  })
  .strict();

/*
 * CHECKTYPES PHASE DEPTH LIMIT EVENTS
 */

/**
 * The `checkCrossProductUnion_DepthLimit` limit is hit when the cross-product of two types exceeds 100_000 combinations while expanding intersections into a union.
 *
 * This triggers the error `TS(2590) Expression produces a union type that is too complex to represent.`
 */
export const event_checktypes__checkCrossProductUnion_DepthLimit = z
  .object({
    ...eventCommon,
    ...category.checkTypes,
    ...instantEvent,
    name: z.literal("checkCrossProductUnion_DepthLimit"),
    args: z.object({
      ...checker,
      size: z.number().int().positive(),
    }),
  })
  .strict();
export type EventChecktypes__CheckCrossProductUnion_DepthLimit = z.infer<
  typeof event_checktypes__checkCrossProductUnion_DepthLimit
>;

/**
 * The `checkTypeRelatedTo_DepthLimit` limit is hit when comparing two types takes so many steps that it exhausts the relation-complexity budget.
 * An invocation of `checkTypeRelatedTo` can add up to 1/8th of what's left of the 16_000_000 entries that a relation may have.
 * This limit being hit means the relation will be recorded as failing.
 *
 * This triggers the error `TS(2859) Excessive complexity comparing types '{0}' and '{1}'.`
 */
export const event_checktypes__checkTypeRelatedTo_DepthLimit = z
  .object({
    ...eventCommon,
    ...category.checkTypes,
    ...instantEvent,
    name: z.literal("checkTypeRelatedTo_DepthLimit"),
    args: z.object({
      ...checker,
      sourceId: typeId,
      targetId: typeId,
      depth: z.number().int().nonnegative(),
      targetDepth: z.number().int().nonnegative(),
    }),
  })
  .strict();
export type EventChecktypes__CheckTypeRelatedTo_DepthLimit = z.infer<
  typeof event_checktypes__checkTypeRelatedTo_DepthLimit
>;

/**
 * The `getTypeAtFlowNode_DepthLimit` limit is hit when resolving the control flow type for a reference causes more than 2_000 recursions.
 * To avoid overflowing the call stack we report an error and disable further control flow analysis in the containing function or module body.
 *
 * This triggers the error `TS(2563) The containing function or module body is too large for control flow analysis.`
 */
export const event_checktypes__getTypeAtFlowNode_DepthLimit = z
  .object({
    ...eventCommon,
    ...category.checkTypes,
    ...instantEvent,
    name: z.literal("getTypeAtFlowNode_DepthLimit"),
    args: z.object({
      ...checker,
      depth: z.number().int().positive(),
    }),
  })
  .strict();
export type EventChecktypes__GetTypeAtFlowNode_DepthLimit = z.infer<
  typeof event_checktypes__getTypeAtFlowNode_DepthLimit
>;

/**
 * The `instantiateType_DepthLimit` is hit when more than 100 recursive type instantiations or 5_000_000 instantiations are caused by the same statement or expression.
 * There is a very high likelihood we're dealing with a combination of infinite generic types that perpetually generate new type identities, so TypeScript stops and throws this error.
 *
 * This triggers one of the following errors:
 * - `TS(2589) Type instantiation is excessively deep and possibly infinite.`
 * - `TS(5114) Instantiations of type '{0}' appear infinitely circular.`
 * - `TS(5115) Instantiations of the following types appear infinitely circular: {0}.`
 */
export const event_checktypes__instantiateType_DepthLimit = z
  .object({
    ...eventCommon,
    ...category.checkTypes,
    ...instantEvent,
    name: z.literal("instantiateType_DepthLimit"),
    args: z.object({
      ...checker,
      typeId,
      instantiationDepth: z.number().int(),
      instantiationCount: z.number().int().positive(),
    }),
  })
  .strict();
export type EventChecktypes__InstantiateType_DepthLimit = z.infer<
  typeof event_checktypes__instantiateType_DepthLimit
>;

/**
 * The `recursiveTypeRelatedTo_DepthLimit` limit is hit when the sourceDepth or targetDepth of a type check exceeds 100 during recursive type comparison, indicating a runaway recursion from deeply nested generics or type instantiations.
 *
 * This is not currently considered a hard error by the compiler and therefore
    does not report to the user (unless you're a TypeSlayer user 😉).
 */
export const event_checktypes__recursiveTypeRelatedTo_DepthLimit = z
  .object({
    ...eventCommon,
    ...category.checkTypes,
    ...instantEvent,
    name: z.literal("recursiveTypeRelatedTo_DepthLimit"),
    args: z.object({
      ...checker,
      sourceId: typeId,
      targetId: typeId,
      depth: z.number().int().nonnegative(),
      targetDepth: z.number().int().nonnegative(),
    }),
  })
  .strict();
export type EventChecktypes__RecursiveTypeRelatedTo_DepthLimit = z.infer<
  typeof event_checktypes__recursiveTypeRelatedTo_DepthLimit
>;

/**
 * The `removeSubtypes_DepthLimit` limit is hit when subtype-reduction work becomes too large.
 * Specifically, when more than 100,000 pairwise constituent checks occur, the type checker will pause and estimate remaining work.
 * If that estimate exceeds 1_000_000 pairwise checks, the checker will halt and report this error.
 *
 * This triggers the error `TS(2590) Expression produces a union type that is too complex to represent.`
 *
 */
export const event_checktypes__removeSubtypes_DepthLimit = z
  .object({
    ...eventCommon,
    ...category.checkTypes,
    ...instantEvent,
    name: z.literal("removeSubtypes_DepthLimit"),
    args: z.object({
      ...checker,
      estimatedCount: z.number().int().positive(),
    }),
  })
  .strict();
export type EventChecktypes__RemoveSubtypes_DepthLimit = z.infer<
  typeof event_checktypes__removeSubtypes_DepthLimit
>;

/**
 * The `traceUnionsOrIntersectionsTooLarge_DepthLimit` limit is hit when the product of a source and target type that will be part of a union will exceed 1_000_000 members when multiplied out.
 *
 * This is not currently considered a hard error by the compiler and therefore
    does not report to the user (unless you're a TypeSlayer user 😉).
 */
export const event_checktypes__traceUnionsOrIntersectionsTooLarge_DepthLimit = z
  .object({
    ...eventCommon,
    ...category.checkTypes,
    ...instantEvent,
    name: z.literal("traceUnionsOrIntersectionsTooLarge_DepthLimit"),
    args: z.object({
      ...checker,
      sourceId: typeId,
      sourceSize: z.number().int().positive(),
      targetId: typeId,
      targetSize: z.number().int().positive(),
    }),
  })
  .strict();
export type EventChecktypes__TraceUnionsOrIntersectionsTooLarge_DepthLimit =
  z.infer<
    typeof event_checktypes__traceUnionsOrIntersectionsTooLarge_DepthLimit
  >;

/**
 * The `typeRelatedToDiscriminatedType_DepthLimit` limit is hit when comparing a source object to a discriminated-union target type with more than 25 constituent types.
 * When this occurs, the type checker will just return `false` for the type comparison to avoid excessive computation.
 *
 * This is not currently considered a hard error by the compiler and therefore
    does not report to the user (unless you're a TypeSlayer user 😉).
 */
export const event_checktypes__typeRelatedToDiscriminatedType_DepthLimit = z
  .object({
    ...eventCommon,
    ...category.checkTypes,
    ...instantEvent,
    name: z.literal("typeRelatedToDiscriminatedType_DepthLimit"),
    args: z.object({
      ...checker,
      sourceId: typeId,
      targetId: typeId,
      numCombinations: z.number().int().positive(),
    }),
  })
  .strict();

export type EventChecktypes__TypeRelatedToDiscriminatedType_DepthLimit =
  z.infer<typeof event_checktypes__typeRelatedToDiscriminatedType_DepthLimit>;

export const depthLimits = [
  event_checktypes__checkCrossProductUnion_DepthLimit,
  event_checktypes__checkTypeRelatedTo_DepthLimit,
  event_checktypes__getTypeAtFlowNode_DepthLimit,
  event_checktypes__instantiateType_DepthLimit,
  event_checktypes__recursiveTypeRelatedTo_DepthLimit,
  event_checktypes__removeSubtypes_DepthLimit,
  event_checktypes__traceUnionsOrIntersectionsTooLarge_DepthLimit,
  event_checktypes__typeRelatedToDiscriminatedType_DepthLimit,
];

export type DepthLimitNames =
  | EventChecktypes__CheckCrossProductUnion_DepthLimit["name"]
  | EventChecktypes__CheckTypeRelatedTo_DepthLimit["name"]
  | EventChecktypes__GetTypeAtFlowNode_DepthLimit["name"]
  | EventChecktypes__InstantiateType_DepthLimit["name"]
  | EventChecktypes__RecursiveTypeRelatedTo_DepthLimit["name"]
  | EventChecktypes__RemoveSubtypes_DepthLimit["name"]
  | EventChecktypes__TraceUnionsOrIntersectionsTooLarge_DepthLimit["name"]
  | EventChecktypes__TypeRelatedToDiscriminatedType_DepthLimit["name"];

export const depthLimitInfo = {
  instantiateType_DepthLimit: {
    title: "Type Instantiation",
    notFound: "no Type Instantiation limits found",
    route: "instantiate-type-depth-limit",
    icon: Lightbulb,
  },
  recursiveTypeRelatedTo_DepthLimit: {
    title: "Recursive Relations",
    notFound: "no Recursive Relations limits found",
    route: "recursive-type-related-to-depth-limit",
    icon: Diversity1,
  },
  typeRelatedToDiscriminatedType_DepthLimit: {
    title: "Discrimination",
    notFound: "no Discriminated Type limits found",
    route: "type-related-to-discriminated-type-depth-limit",
    icon: SafetyDivider,
  },
  checkCrossProductUnion_DepthLimit: {
    title: "Cross-Product Union",
    notFound: "no Cross-Product Union limits found",
    route: "check-cross-product-union-depth-limit",
    icon: Calculate,
  },
  checkTypeRelatedTo_DepthLimit: {
    title: "Type Relation Depth",
    notFound: "no Type Relation Depth limits found",
    route: "check-type-related-to-depth-limit",
    icon: RotateRight,
  },
  getTypeAtFlowNode_DepthLimit: {
    title: "Flow Node Type",
    notFound: "no Flow Node Type limits found",
    route: "get-type-at-flow-node-depth-limit",
    icon: Air,
  },
  removeSubtypes_DepthLimit: {
    title: "Remove Subtypes",
    notFound: "no Remove Subtypes limits found",
    route: "remove-subtypes-depth-limit",
    icon: SubdirectoryArrowRight,
  },
  traceUnionsOrIntersectionsTooLarge_DepthLimit: {
    title: "Union/Intersection Size",
    notFound: "no Union/Intersection Size limits found",
    route: "trace-unions-or-intersections-too-large-depth-limit",
    icon: Expand,
  },
} satisfies Record<
  DepthLimitNames,
  {
    title: string;
    notFound: string;
    route: string;
    icon: SvgIconComponent;
  }
>;

/*
 * EMIT PHASE EVENTS
 */

const event_emit__emit = z
  .object({
    ...eventCommon,
    ...category.emit,
    ...durationEvent,
    name: z.literal("emit"),
    // there's one for the whole program, which doesn't have any, and one for each of the files
    args: z.object({ path: absolutePath }).optional(),
  })
  .strict();

const event_emit__emitBuildInfo = z
  .object({
    ...eventCommon,
    ...category.emit,
    ...durationEvent,
    name: z.literal("emitBuildInfo"),
  })
  .strict();

const event_emit__emitDeclarationFileOrBundle = z
  .object({
    ...eventCommon,
    ...category.emit,
    ...durationEvent,
    name: z.literal("emitDeclarationFileOrBundle"),
    args: z.object({
      declarationFilePath: absolutePath,
    }),
  })
  .strict();

const event_emit__emitJsFileOrBundle = z
  .object({
    ...eventCommon,
    ...category.emit,
    ...durationEvent,
    name: z.literal("emitJsFileOrBundle"),
    args: z.object({
      jsFilePath: absolutePath,
    }),
  })
  .strict();

const event_emit__emitPrint = z
  .object({
    ...eventCommon,
    ...category.emit,
    ...durationEvent,
    name: z.literal("emitPrint"),
    args: z.object({
      path: absolutePath,
    }),
  })
  .strict();

const event_emit__transformNodes = z
  .object({
    ...eventCommon,
    ...category.emit,
    ...completeEvent,
    name: z.literal("transformNodes"),
    args: z.object({
      path: absolutePath,
    }),
  })
  .strict();

/*
 * TRACE EVENT UNION
 */

export const traceEvent = z.discriminatedUnion(
  "name",
  [
    event_metadata__TracingStartedInBrowser,
    event_metadata__process_name,
    event_metadata__thread_name,

    event_parse__createSourceFile,
    event_parse__parseJsonSourceFileConfigFileContent,

    event_program__createProgram,
    event_program__findSourceFile,
    event_program__processRootFiles,
    event_program__processTypeReferenceDirective,
    event_program__processTypeReferences,
    event_program__resolveLibrary,
    event_program__resolveModuleNamesWorker,
    event_program__resolveTypeReferenceDirectiveNamesWorker,

    event_bind__bindSourceFile,
    event_bind__bindSourceFiles,

    event_check__checkExpression,
    event_check__checkSourceFile,
    event_check__checkSourceFiles,
    event_check__checkVariableDeclaration,
    event_check__checkDeferredNode,

    event_checktypes__checkTypeParameterDeferred,
    event_checktypes__getVariancesWorker,
    event_checktypes__structuredTypeRelatedTo,

    ...depthLimits,

    event_emit__emit,
    event_emit__emitBuildInfo,
    event_emit__emitDeclarationFileOrBundle,
    event_emit__emitJsFileOrBundle,
    event_emit__emitPrint,
    event_emit__transformNodes,
  ],
  {
    // errorMap: (issue, ctx) => ({
    // 	// prettier-ignore
    // 	message: issue.code === "invalid_union_discriminator" ?
    // 			`Invalid discriminator value. Expected ${issue.options.map(opt => `'${String(opt)}'`).join(' | ')}, got '${ctx.data.type}'.`
    // 			: ctx.defaultError,
    // }),
  },
);

export type TraceEvent = z.infer<typeof traceEvent>;
export const traceJsonSchema = z.array(traceEvent);
export type TraceJsonSchema = z.infer<typeof traceJsonSchema>;
