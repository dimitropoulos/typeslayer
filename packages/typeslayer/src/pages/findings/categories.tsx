import Diversity2 from "@mui/icons-material/Diversity2";
import DonutSmall from "@mui/icons-material/DonutSmall";
import Expand from "@mui/icons-material/Expand";
import Flag from "@mui/icons-material/Flag";
import Foundation from "@mui/icons-material/Foundation";
import FolderCopy from "@mui/icons-material/FolderCopy";
import ViewStream from "@mui/icons-material/ViewStream";
import { analyzeTraceInfo } from "../../types/analyze-trace";
import { limitDescriptions } from "@typeslayer/docs";
import { depthLimitInfo, typeRelationInfo } from "@typeslayer/validate";

export type CategoryId = keyof typeof categories;

export const categories = {
  //
  // TYPE METRICS (source)
  //

  source_unionTypes: {
    ...typeRelationInfo.unionTypes.source,
    icon: typeRelationInfo.unionTypes.icon,
    route: `source-${typeRelationInfo.unionTypes.route}`,
  },
  source_intersectionTypes: {
    ...typeRelationInfo.intersectionTypes.source,
    icon: typeRelationInfo.intersectionTypes.icon,
    route: `source-${typeRelationInfo.intersectionTypes.route}`,
  },
  source_typeArguments: {
    ...typeRelationInfo.typeArguments.source,
    icon: typeRelationInfo.typeArguments.icon,
    route: `source-${typeRelationInfo.typeArguments.route}`,
  },
  source_aliasTypeArguments: {
    ...typeRelationInfo.aliasTypeArguments.source,
    icon: typeRelationInfo.aliasTypeArguments.icon,
    route: `source-${typeRelationInfo.aliasTypeArguments.route}`,
  },

  //
  // TYPE RELATION METRICS (target)
  //

  target_unionTypes: {
    ...typeRelationInfo.unionTypes.target,
    route: `target-${typeRelationInfo.unionTypes.route}`,
    icon: typeRelationInfo.unionTypes.icon,
  },
  target_intersectionTypes: {
    ...typeRelationInfo.intersectionTypes.target,
    route: `target-${typeRelationInfo.intersectionTypes.route}`,
    icon: typeRelationInfo.intersectionTypes.icon,
  },
  target_typeArguments: {
    ...typeRelationInfo.typeArguments.target,
    route: `target-${typeRelationInfo.typeArguments.route}`,
    icon: typeRelationInfo.typeArguments.icon,
  },
  target_instantiatedType: {
    ...typeRelationInfo.instantiatedType.target,
    route: `target-${typeRelationInfo.instantiatedType.route}`,
    icon: typeRelationInfo.instantiatedType.icon,
  },
  target_aliasTypeArguments: {
    ...typeRelationInfo.aliasTypeArguments.target,
    route: `target-${typeRelationInfo.aliasTypeArguments.route}`,
    icon: typeRelationInfo.aliasTypeArguments.icon,
  },
  target_conditionalCheckType: {
    ...typeRelationInfo.conditionalCheckType.target,
    route: `target-${typeRelationInfo.conditionalCheckType.route}`,
    icon: typeRelationInfo.conditionalCheckType.icon,
  },
  target_conditionalExtendsType: {
    ...typeRelationInfo.conditionalExtendsType.target,
    route: `target-${typeRelationInfo.conditionalExtendsType.route}`,
    icon: typeRelationInfo.conditionalExtendsType.icon,
  },
  target_conditionalFalseType: {
    ...typeRelationInfo.conditionalFalseType.target,
    route: `target-${typeRelationInfo.conditionalFalseType.route}`,
    icon: typeRelationInfo.conditionalFalseType.icon,
  },
  target_conditionalTrueType: {
    ...typeRelationInfo.conditionalTrueType.target,
    route: `target-${typeRelationInfo.conditionalTrueType.route}`,
    icon: typeRelationInfo.conditionalTrueType.icon,
  },
  target_indexedAccessObjectType: {
    ...typeRelationInfo.indexedAccessObjectType.target,
    route: `target-${typeRelationInfo.indexedAccessObjectType.route}`,
    icon: typeRelationInfo.indexedAccessObjectType.icon,
  },
  target_indexedAccessIndexType: {
    ...typeRelationInfo.indexedAccessIndexType.target,
    route: `target-${typeRelationInfo.indexedAccessIndexType.route}`,
    icon: typeRelationInfo.indexedAccessIndexType.icon,
  },
  target_keyofType: {
    ...typeRelationInfo.keyofType.target,
    route: `target-${typeRelationInfo.keyofType.route}`,
    icon: typeRelationInfo.keyofType.icon,
  },
  target_reverseMappedSourceType: {
    ...typeRelationInfo.reverseMappedSourceType.target,
    route: `target-${typeRelationInfo.reverseMappedSourceType.route}`,
    icon: typeRelationInfo.reverseMappedSourceType.icon,
  },
  target_reverseMappedMappedType: {
    ...typeRelationInfo.reverseMappedMappedType.target,
    route: `target-${typeRelationInfo.reverseMappedMappedType.route}`,
    icon: typeRelationInfo.reverseMappedMappedType.icon,
  },
  target_reverseMappedConstraintType: {
    ...typeRelationInfo.reverseMappedConstraintType.target,
    route: `target-${typeRelationInfo.reverseMappedConstraintType.route}`,
    icon: typeRelationInfo.reverseMappedConstraintType.icon,
  },
  target_substitutionBaseType: {
    ...typeRelationInfo.substitutionBaseType.target,
    route: `target-${typeRelationInfo.substitutionBaseType.route}`,
    icon: typeRelationInfo.substitutionBaseType.icon,
  },
  target_constraintType: {
    ...typeRelationInfo.constraintType.target,
    route: `target-${typeRelationInfo.constraintType.route}`,
    icon: typeRelationInfo.constraintType.icon,
  },
  target_evolvingArrayElementType: {
    ...typeRelationInfo.evolvingArrayElementType.target,
    route: `target-${typeRelationInfo.evolvingArrayElementType.route}`,
    icon: typeRelationInfo.evolvingArrayElementType.icon,
  },
  target_evolvingArrayFinalType: {
    ...typeRelationInfo.evolvingArrayFinalType.target,
    route: `target-${typeRelationInfo.evolvingArrayFinalType.route}`,
    icon: typeRelationInfo.evolvingArrayFinalType.icon,
  },
  target_aliasType: {
    ...typeRelationInfo.aliasType.target,
    route: `target-${typeRelationInfo.aliasType.route}`,
    icon: typeRelationInfo.aliasType.icon,
  },

  types_loadBearing: {
    title: "Load-Bearing Types",
    icon: Foundation,
    route: "load-bearing-types",
  },

  //
  // PERFORMANCE METRICS
  //

  perf_hotSpots: {
    ...analyzeTraceInfo.hotSpots,
  },
  types_origins: {
    title: "Type Origins",
    icon: DonutSmall,
    route: "type-origins",
  },
  perf_checkers: {
    title: "Checkers",
    icon: ViewStream,
    route: "checkers",
  },

  //
  // TYPE-LEVEL LIMITS
  //

  instantiateType_DepthLimit: {
    ...depthLimitInfo.instantiateType_DepthLimit,
    description: limitDescriptions.instantiateType_DepthLimit,
    icon: depthLimitInfo.instantiateType_DepthLimit.icon,
  },
  recursiveTypeRelatedTo_DepthLimit: {
    ...depthLimitInfo.recursiveTypeRelatedTo_DepthLimit,
    description: limitDescriptions.recursiveTypeRelatedTo_DepthLimit,
    icon: depthLimitInfo.recursiveTypeRelatedTo_DepthLimit.icon,
  },
  typeRelatedToDiscriminatedType_DepthLimit: {
    ...depthLimitInfo.typeRelatedToDiscriminatedType_DepthLimit,
    description: limitDescriptions.typeRelatedToDiscriminatedType_DepthLimit,
    icon: depthLimitInfo.typeRelatedToDiscriminatedType_DepthLimit.icon,
  },
  checkCrossProductUnion_DepthLimit: {
    ...depthLimitInfo.checkCrossProductUnion_DepthLimit,
    description: limitDescriptions.checkCrossProductUnion_DepthLimit,
    icon: depthLimitInfo.checkCrossProductUnion_DepthLimit.icon,
  },
  checkTypeRelatedTo_DepthLimit: {
    ...depthLimitInfo.checkTypeRelatedTo_DepthLimit,
    description: limitDescriptions.checkTypeRelatedTo_DepthLimit,
    icon: depthLimitInfo.checkTypeRelatedTo_DepthLimit.icon,
  },
  getTypeAtFlowNode_DepthLimit: {
    ...depthLimitInfo.getTypeAtFlowNode_DepthLimit,
    description: limitDescriptions.getTypeAtFlowNode_DepthLimit,
    icon: depthLimitInfo.getTypeAtFlowNode_DepthLimit.icon,
  },
  removeSubtypes_DepthLimit: {
    ...depthLimitInfo.removeSubtypes_DepthLimit,
    description: limitDescriptions.removeSubtypes_DepthLimit,
    icon: depthLimitInfo.removeSubtypes_DepthLimit.icon,
  },
  traceUnionsOrIntersectionsTooLarge_DepthLimit: {
    ...depthLimitInfo.traceUnionsOrIntersectionsTooLarge_DepthLimit,
    property: "traceUnionsOrIntersectionsTooLarge_DepthLimit",
    description:
      limitDescriptions.traceUnionsOrIntersectionsTooLarge_DepthLimit,
    icon: depthLimitInfo.traceUnionsOrIntersectionsTooLarge_DepthLimit.icon,
  },

  //
  // BUNDLE IMPLICATIONS
  //

  bundle_duplicatePackages: {
    ...analyzeTraceInfo.duplicatePackages,
  },

  //
  // TRIVIA
  //
  trivia_sourceFiles: {
    title: "Source Files",
    icon: FolderCopy,
    route: `trivia-source-files`,
  },
  trivia_typeKinds: {
    title: "Type Kinds",
    icon: Flag,
    route: `trivia-type-kinds`,
  },
  trivia_relations: {
    title: "Type Relations",
    icon: Diversity2,
    route: `trivia-relations`,
  },
  trivia_largestDisplay: {
    title: "Largest Display Values",
    icon: Expand,
    route: `trivia-largest-display`,
  },
} as const;
