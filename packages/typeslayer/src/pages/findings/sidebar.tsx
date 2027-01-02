import { CountBadge } from "../../components/count-badge";
import {
  SideNav,
  SideNavGroup,
  SideNavLabel,
  SideNavLink,
  sideNavRowStyles,
} from "../../components/side-nav";
import { compactNumber } from "../../components/utils";
import {
  useAnalyzeTrace,
  useCompilationFiles,
  useLargestDisplayValues,
  useLinkKindDataByKind,
  useLoadBearingTypes,
  useTypeGraphLimitedNodeAndLinkStats,
  useTypeKinds,
  useWhy,
} from "../../hooks/tauri-hooks";
import type { LinkKind, NodeStatKind } from "../../types/type-graph";
import { addsUp, isMinorLimit, useFindings } from "./use-findings";
import { type CategoryId, categories } from "./categories";
import { useCategory } from "./use-category";

export const typeMetrics = [
  "source_unionTypes",
  "source_intersectionTypes",
  "source_typeArguments",
  "source_aliasTypeArguments",
] satisfies CategoryId[];

export const typeRelationMetrics = [
  "target_unionTypes",
  "target_intersectionTypes",
  "target_typeArguments",
  "target_instantiatedType",
  "target_aliasTypeArguments",
  "target_conditionalCheckType",
  "target_conditionalExtendsType",
  "target_conditionalFalseType",
  "target_conditionalTrueType",
  "target_indexedAccessObjectType",
  "target_indexedAccessIndexType",
  "target_keyofType",
  "target_reverseMappedSourceType",
  "target_reverseMappedMappedType",
  "target_reverseMappedConstraintType",
  "target_substitutionBaseType",
  "target_constraintType",
  "target_evolvingArrayElementType",
  "target_evolvingArrayFinalType",
  "target_aliasType",
] satisfies CategoryId[];

export const typeLevelLimits = [
  "instantiateType_DepthLimit",
  "recursiveTypeRelatedTo_DepthLimit",
  "typeRelatedToDiscriminatedType_DepthLimit",
  "checkCrossProductUnion_DepthLimit",
  "checkTypeRelatedTo_DepthLimit",
  "getTypeAtFlowNode_DepthLimit",
  "removeSubtypes_DepthLimit",
  "traceUnionsOrIntersectionsTooLarge_DepthLimit",
] as const satisfies CategoryId[];

export type LimitId = (typeof typeLevelLimits)[number];

export const isLimit = (categoryId: CategoryId): categoryId is LimitId =>
  (typeLevelLimits as readonly CategoryId[]).includes(categoryId);

const groups: { title: string; categoryIds: CategoryId[] }[] = [
  {
    title: "problems",
    categoryIds: [
      "types_origins",
      "perf_hotSpots",
      "bundle_duplicatePackages",
      "perf_checkers",
    ],
  },
  { title: "type-level limits", categoryIds: [...typeLevelLimits] },
  { title: "largest types", categoryIds: typeMetrics },
  {
    title: "most used types",
    categoryIds: ["types_loadBearing", ...typeRelationMetrics],
  },
  {
    title: "trivia",
    categoryIds: [
      "trivia_sourceFiles",
      "trivia_largestDisplay",
      "trivia_typeKinds",
      "trivia_relations",
    ],
  },
];

/** The largest number of each. `undefined` if it isn't known yet. */
const useValue = () => {
  const { data: typeGraph } = useTypeGraphLimitedNodeAndLinkStats();
  const { data: analyzeTrace } = useAnalyzeTrace();
  const { data: typeKinds } = useTypeKinds();
  const { data: sourceFiles } = useCompilationFiles();
  const { data: relations } = useLinkKindDataByKind();
  const { data: loadBearing } = useLoadBearingTypes();
  const { data: why } = useWhy();
  const { data: largestDisplay } = useLargestDisplayValues();

  return (categoryId: CategoryId): number | undefined => {
    if (isLimit(categoryId)) {
      return analyzeTrace?.depthLimits[categoryId].length;
    }
    if (categoryId.startsWith("source_")) {
      const kind = categoryId.replace("source_", "") as NodeStatKind;
      return typeGraph?.nodeStats[kind].max;
    }
    if (categoryId.startsWith("target_")) {
      const kind = categoryId.replace("target_", "") as LinkKind;
      return typeGraph && (typeGraph.linkStats[kind]?.byTarget.max ?? 0);
    }
    switch (categoryId) {
      case "types_origins":
        return (
          why && why.magnets.length + why.remade.length + why.mapped.length
        );
      case "perf_hotSpots": {
        const { data, slowCalls } = addsUp(why);
        return (
          analyzeTrace &&
          analyzeTrace.hotSpots.length + data.length + slowCalls.length
        );
      }
      case "bundle_duplicatePackages":
        return (
          analyzeTrace &&
          analyzeTrace.duplicatePackages.length + (why?.twice.length ?? 0)
        );
      case "types_loadBearing":
        return loadBearing && (loadBearing.types[0]?.hanging ?? 0);
      case "trivia_sourceFiles":
        return sourceFiles?.length;
      case "trivia_typeKinds":
        return typeKinds?.length;
      case "trivia_relations":
        return relations && Object.keys(relations).length;
      case "trivia_largestDisplay":
        return largestDisplay && (largestDisplay[0]?.displayBytes ?? 0);
      default:
        return undefined;
    }
  };
};

const formatNumber = (value: number) =>
  value >= 100_000 ? compactNumber.format(value) : value.toLocaleString();

const NavItem = ({
  categoryId,
  value,
  isProblem,
  isActive,
}: {
  categoryId: CategoryId;
  value: number | undefined;
  isProblem: boolean;
  isActive: boolean;
}) => {
  const { title, icon: Icon, route } = categories[categoryId];
  return (
    <SideNavLink
      to="/findings/$categoryId"
      params={{ categoryId: route }}
      aria-current={isActive ? "page" : undefined}
      sx={{
        ...sideNavRowStyles,
        ...(value === 0 && { color: "text.disabled" }),
      }}
    >
      <Icon />
      <SideNavLabel>{title}</SideNavLabel>
      {value !== undefined && (
        <CountBadge isProblem={isProblem}>{formatNumber(value)}</CountBadge>
      )}
    </SideNavLink>
  );
};

export const Sidebar = () => {
  const { activeCategory } = useCategory();
  const getValue = useValue();
  const problems = new Set(
    useFindings()
      .filter(({ isProblem }) => isProblem)
      .map(({ to }) => to),
  );

  const isProblem = (categoryId: CategoryId) =>
    isLimit(categoryId)
      ? !isMinorLimit(categoryId) && (getValue(categoryId) ?? 0) > 0
      : problems.has(`/findings/${categories[categoryId].route}`);

  return (
    <SideNav label="Findings">
      {groups.map(({ title, categoryIds }) => (
        <SideNavGroup key={title} title={title}>
          {categoryIds.map(categoryId => (
            <NavItem
              key={categoryId}
              categoryId={categoryId}
              value={getValue(categoryId)}
              isProblem={isProblem(categoryId)}
              isActive={activeCategory === categoryId}
            />
          ))}
        </SideNavGroup>
      ))}
    </SideNav>
  );
};
