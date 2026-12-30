import type { TypeId } from "@typeslayer/validate";

export const TYPE_GRAPH_FILENAME = "type-graph.json";

export type LinkKind =
  | "unionTypes"
  | "intersectionTypes"
  | "typeArguments"
  | "instantiatedType"
  | "aliasTypeArguments"
  | "conditionalCheckType"
  | "conditionalExtendsType"
  | "conditionalFalseType"
  | "conditionalTrueType"
  | "indexedAccessObjectType"
  | "indexedAccessIndexType"
  | "keyofType"
  | "reverseMappedSourceType"
  | "reverseMappedMappedType"
  | "reverseMappedConstraintType"
  | "substitutionBaseType"
  | "constraintType"
  | "evolvingArrayElementType"
  | "evolvingArrayFinalType"
  | "aliasType";

/** The second one is made of the first one */
export type GraphLink = [sourceId: TypeId, targetId: TypeId];

export const graphLinkIndex = {
  sourceId: 0,
  targetId: 1,
} as const;

export type CountAndMax = {
  count: number;
  max: number;
};

export type GraphStats = {
  link: Record<LinkKind, CountAndMax>;
  node: Record<NodeStatKind, CountAndMax>;
};

export type NodeStatKind =
  | "typeArguments"
  | "unionTypes"
  | "intersectionTypes"
  | "aliasTypeArguments";

export type GraphStatNode = {
  id: TypeId;
  name: string;
  value: number;
  path?: string;
};

export type NodeStatKindData = {
  max: number;
  count: number;
  nodes: GraphStatNode[];
};

export type GraphNodeStats = Record<NodeStatKind, NodeStatKindData>;

export type LinkKindData = {
  byTarget: ByTarget;
  bySource: BySource;
};

export const targetToSourcesIndex = {
  targetId: 0,
  sourceIds: 1,
} as const;

export type ByTarget = {
  max: number;
  count: number;
  targetToSources: [targetId: TypeId, sourceIds: TypeId[]][];
};

export const sourceToTargetsIndex = {
  sourceId: 0,
  targetIds: 1,
} as const;

export type BySource = {
  max: number;
  count: number;
  sourceToTargets: [sourceId: TypeId, targetIds: TypeId[]][];
};

export type GraphLinkStats = Record<LinkKind, LinkKindData>;

/** How a relation reads from both of its ends */
export const relationWords: Record<
  LinkKind,
  { usedBy: string; madeOf: string }
> = {
  unionTypes: { usedBy: "member of the union", madeOf: "union member" },
  intersectionTypes: {
    usedBy: "part of the intersection",
    madeOf: "intersection member",
  },
  typeArguments: { usedBy: "type argument of", madeOf: "type argument" },
  instantiatedType: { usedBy: "instantiated as", madeOf: "instance of" },
  aliasTypeArguments: {
    usedBy: "generic argument of",
    madeOf: "generic argument",
  },
  conditionalCheckType: {
    usedBy: "checked by the conditional type",
    madeOf: "condition checks",
  },
  conditionalExtendsType: {
    usedBy: "after `extends` in",
    madeOf: "condition extends",
  },
  conditionalFalseType: {
    usedBy: "false branch of",
    madeOf: "false branch",
  },
  conditionalTrueType: { usedBy: "true branch of", madeOf: "true branch" },
  indexedAccessObjectType: {
    usedBy: "object that's indexed by",
    madeOf: "indexed object",
  },
  indexedAccessIndexType: { usedBy: "index of", madeOf: "index" },
  keyofType: { usedBy: "its keys are", madeOf: "keys of" },
  reverseMappedSourceType: {
    usedBy: "reverse-mapped source of",
    madeOf: "reverse-mapped source",
  },
  reverseMappedMappedType: {
    usedBy: "reverse-mapped by",
    madeOf: "reverse-mapped type",
  },
  reverseMappedConstraintType: {
    usedBy: "reverse-mapped constraint of",
    madeOf: "reverse-mapped constraint",
  },
  substitutionBaseType: {
    usedBy: "substitution base of",
    madeOf: "substitution base",
  },
  constraintType: { usedBy: "constraint of", madeOf: "constraint" },
  evolvingArrayElementType: {
    usedBy: "element of the evolving array",
    madeOf: "evolving array element",
  },
  evolvingArrayFinalType: {
    usedBy: "final type of the evolving array",
    madeOf: "evolving array's final type",
  },
  aliasType: { usedBy: "alias of", madeOf: "alias" },
};
