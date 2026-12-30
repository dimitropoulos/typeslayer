import { ListSubheader } from "@mui/material";
import type {
  EventChecktypes__CheckCrossProductUnion_DepthLimit,
  EventChecktypes__CheckTypeRelatedTo_DepthLimit,
  EventChecktypes__GetTypeAtFlowNode_DepthLimit,
  EventChecktypes__InstantiateType_DepthLimit,
  EventChecktypes__RecursiveTypeRelatedTo_DepthLimit,
  EventChecktypes__RemoveSubtypes_DepthLimit,
  EventChecktypes__TraceUnionsOrIntersectionsTooLarge_DepthLimit,
  EventChecktypes__TypeRelatedToDiscriminatedType_DepthLimit,
} from "@typeslayer/validate";
import { useAnalyzeTrace } from "../../hooks/tauri-hooks";
import { AwardNavItem } from "./award-nav-item";
import type { AwardId } from "./awards";
import { InlineBarGraph } from "./inline-bar-graph";
import { ShowTypeLimit } from "./show-type-limit";

const typeLevelLimits = [
  "instantiateType_DepthLimit",
  "recursiveTypeRelatedTo_DepthLimit",
  "typeRelatedToDiscriminatedType_DepthLimit",
  "checkCrossProductUnion_DepthLimit",
  "checkTypeRelatedTo_DepthLimit",
  "getTypeAtFlowNode_DepthLimit",
  "removeSubtypes_DepthLimit",
  "traceUnionsOrIntersectionsTooLarge_DepthLimit",
] satisfies AwardId[];

export type TypeLevelLimitAwardId = (typeof typeLevelLimits)[number];

const useTypeLevelLimitsValue = () => {
  const { data: analyzeTrace } = useAnalyzeTrace();

  if (!analyzeTrace) {
    return () => 0;
  }

  return (awardId: TypeLevelLimitAwardId): number => {
    switch (awardId) {
      case "instantiateType_DepthLimit":
      case "recursiveTypeRelatedTo_DepthLimit":
      case "typeRelatedToDiscriminatedType_DepthLimit":
      case "checkCrossProductUnion_DepthLimit":
      case "checkTypeRelatedTo_DepthLimit":
      case "getTypeAtFlowNode_DepthLimit":
      case "removeSubtypes_DepthLimit":
      case "traceUnionsOrIntersectionsTooLarge_DepthLimit":
        return analyzeTrace.depthLimits[awardId].length;
      default:
        awardId satisfies never;
        throw new Error(`Unknown award: ${awardId}`);
    }
  };
};

/** `first` is the biggest one, but that can still be zero */
const getWidth = (current: number, first: number) =>
  `${first > 0 ? (current / first) * 100 : 100}%`;

export const TypeLevelLimitsNavItems = () => {
  const getValue = useTypeLevelLimitsValue();

  return (
    <>
      <ListSubheader>Type-Level Limits</ListSubheader>

      {typeLevelLimits.map(awardId => (
        <AwardNavItem
          key={awardId}
          awardId={awardId}
          value={getValue(awardId)}
        />
      ))}
    </>
  );
};

export const TypeLevelLimitAward = ({
  awardId,
}: {
  awardId: TypeLevelLimitAwardId;
}) => {
  switch (awardId) {
    case "instantiateType_DepthLimit":
      return (
        <ShowTypeLimit<EventChecktypes__InstantiateType_DepthLimit>
          awardId={awardId}
          key={awardId}
          inlineBarGraph={(current, first) => (
            <InlineBarGraph
              label={`${current.args.instantiationDepth.toLocaleString()} depth, ${current.args.instantiationCount.toLocaleString()} instantiations`}
              width={getWidth(
                current.args.instantiationDepth,
                first.args.instantiationDepth,
              )}
            />
          )}
          getKey={current =>
            `${current.args.typeId}-${current.args.instantiationCount}-${current.args.instantiationDepth}:${current.ts}`
          }
          getListItemTypeId={current => current.args.typeId}
          tabs={event => [{ tabName: "type", content: event.args.typeId }]}
        />
      );

    case "recursiveTypeRelatedTo_DepthLimit":
      return (
        <ShowTypeLimit<EventChecktypes__RecursiveTypeRelatedTo_DepthLimit>
          key={awardId}
          awardId={awardId}
          inlineBarGraph={(current, first) => (
            <InlineBarGraph
              label={`${current.args.depth.toLocaleString()} depth`}
              width={getWidth(current.args.depth, first.args.depth)}
            />
          )}
          getKey={current =>
            `${current.args.sourceId}-${current.args.sourceId}:${current.ts}`
          }
          getListItemTypeId={current => current.args.sourceId}
          tabs={event => [
            { tabName: "source", content: event.args.sourceId },
            { tabName: "target", content: event.args.targetId },
          ]}
        />
      );

    case "typeRelatedToDiscriminatedType_DepthLimit":
      return (
        <ShowTypeLimit<EventChecktypes__TypeRelatedToDiscriminatedType_DepthLimit>
          key={awardId}
          awardId={awardId}
          inlineBarGraph={(current, first) => (
            <InlineBarGraph
              label={`${current.args.numCombinations.toLocaleString()} depth`}
              width={getWidth(
                current.args.numCombinations,
                first.args.numCombinations,
              )}
            />
          )}
          getKey={current =>
            `${current.args.sourceId}-${current.args.targetId}:${current.ts}`
          }
          getListItemTypeId={current => current.args.sourceId}
          tabs={event => [
            { tabName: "source", content: event.args.sourceId },
            { tabName: "target", content: event.args.targetId },
          ]}
        />
      );

    case "checkCrossProductUnion_DepthLimit":
      return (
        <ShowTypeLimit<EventChecktypes__CheckCrossProductUnion_DepthLimit>
          key={awardId}
          awardId={awardId}
          inlineBarGraph={(current, first) => (
            <InlineBarGraph
              label={`${current.args.size.toLocaleString()} size`}
              width={getWidth(current.args.size, first.args.size)}
            />
          )}
          getKey={current => `${current.args.size}:${current.ts}`}
        />
      );

    case "checkTypeRelatedTo_DepthLimit":
      return (
        <ShowTypeLimit<EventChecktypes__CheckTypeRelatedTo_DepthLimit>
          key={awardId}
          awardId={awardId}
          inlineBarGraph={() => (
            // TypeScript reports the depth, but only once it's back to (about) zero
            <InlineBarGraph label="limit hit" width="100%" />
          )}
          getKey={current =>
            `${current.args.sourceId}-${current.args.targetId}:${current.ts}`
          }
          getListItemTypeId={current => current.args.sourceId}
          tabs={event => [
            { tabName: "Source", content: event.args.sourceId },
            { tabName: "Target", content: event.args.targetId },
          ]}
        />
      );

    case "getTypeAtFlowNode_DepthLimit":
      return (
        <ShowTypeLimit<EventChecktypes__GetTypeAtFlowNode_DepthLimit>
          key={awardId}
          awardId={awardId}
          inlineBarGraph={() => (
            // the depth is always the same: it's the limit itself
            <InlineBarGraph label="limit hit" width="100%" />
          )}
          getKey={current => `${current.args.checkerId}:${current.ts}`}
        />
      );

    case "removeSubtypes_DepthLimit":
      return (
        <ShowTypeLimit<EventChecktypes__RemoveSubtypes_DepthLimit>
          key={awardId}
          awardId={awardId}
          inlineBarGraph={(current, first) => (
            <InlineBarGraph
              label={`~${current.args.estimatedCount.toLocaleString()} comparisons`}
              width={getWidth(
                current.args.estimatedCount,
                first.args.estimatedCount,
              )}
            />
          )}
          getKey={current => `${current.args.estimatedCount}:${current.ts}`}
        />
      );

    case "traceUnionsOrIntersectionsTooLarge_DepthLimit":
      return (
        <ShowTypeLimit<EventChecktypes__TraceUnionsOrIntersectionsTooLarge_DepthLimit>
          key={awardId}
          awardId={awardId}
          inlineBarGraph={(current, first) => (
            <InlineBarGraph
              label={`${(current.args.sourceSize * current.args.targetSize).toLocaleString()} size`}
              width={getWidth(
                current.args.sourceSize * current.args.targetSize,
                first.args.sourceSize * first.args.targetSize,
              )}
            />
          )}
          getKey={current =>
            `${current.args.sourceId}-${current.args.targetId}:${current.ts}`
          }
          getListItemTypeId={current => current.args.sourceId}
          tabs={event => [
            { tabName: "Source", content: event.args.sourceId },
            { tabName: "Target", content: event.args.targetId },
          ]}
        />
      );

    default:
      throw new Error(`Unknown awardId: ${awardId}`);
  }
};
