import { InlineCode } from "@typeslayer/common";
import { lowercaseSentences } from "@typeslayer/docs";
import { type TypeId, typeRelationInfo } from "@typeslayer/validate";
import type { ReactNode } from "react";
import { CenterLoader } from "../../components/center-loader";
import { NoData } from "../../components/no-data";
import { madeOf } from "../../components/type-relations";
import { formatBytesSize } from "../../components/utils";
import {
  useGetResolvedTypesByIds,
  useLargestDisplayValues,
  useTypeGraphLimitedNodeAndLinkStats,
} from "../../hooks/tauri-hooks";
import type { LinkKind, NodeStatKind } from "../../types/type-graph";
import { CategoryHeader } from "./category-header";
import { Page } from "../../components/page";
import { Ranking } from "./ranking";

/** Why it matters, where there's more to say than what's counted */
const whyLarge: Partial<Record<NodeStatKind, ReactNode>> = {
  unionTypes:
    "a large union only hurts when it's compared with another large one: that can take all of them times all of them.",
  intersectionTypes: (
    <>
      an intersection is compared part by part, every time. an{" "}
      <InlineCode>interface</InlineCode> that <InlineCode>extends</InlineCode>{" "}
      the same types is only looked at once.
    </>
  ),
};

const NoneFound = ({ title, unit }: { title: string; unit: string }) => (
  <Page>
    <CategoryHeader title={title}>
      <strong>your codebase has no {unit}.</strong> that's not necessarily a
      good or bad thing. just.. a thing.
    </CategoryHeader>
  </Page>
);

/** The types that are made of the most others */
export const LargestTypes = ({ kind }: { kind: NodeStatKind }) => {
  const { data: typeGraph, isLoading } = useTypeGraphLimitedNodeAndLinkStats();
  const { title, unit, description } = typeRelationInfo[kind].source;
  const nodes = typeGraph?.nodeStats[kind].nodes ?? [];
  const { data: types } = useGetResolvedTypesByIds(nodes.map(({ id }) => id));

  if (isLoading) {
    return <CenterLoader />;
  }
  if (!typeGraph) {
    return <NoData />;
  }
  if (nodes.length === 0) {
    return <NoneFound title={title} unit={unit} />;
  }
  return (
    <Ranking
      title={title}
      description={
        <>
          {lowercaseSentences(description)} {whyLarge[kind]}
        </>
      }
      unit={unit}
      total={typeGraph.nodeStats[kind].count}
      items={nodes.map(({ id, value, path }) => ({ id, value, path }))}
      getList={({ id }) => {
        const type = types?.[id];
        const ids = type && madeOf(type).find(group => group.kind === kind);
        return ids && { title: unit, ids: ids.ids };
      }}
    />
  );
};

/** The types that most others are made of */
export const MostUsedTypes = ({ kind }: { kind: LinkKind }) => {
  const { data: typeGraph, isLoading } = useTypeGraphLimitedNodeAndLinkStats();
  const { title, unit, description } = typeRelationInfo[kind].target;

  if (isLoading) {
    return <CenterLoader />;
  }
  if (!typeGraph) {
    return <NoData />;
  }
  const stats = typeGraph.linkStats[kind]?.byTarget;
  const targets = stats?.targetToSources ?? [];
  if (targets.length === 0) {
    return <NoneFound title={title} unit={unit} />;
  }
  const sources = new Map<TypeId, TypeId[]>(targets);
  return (
    <Ranking
      title={title}
      description={lowercaseSentences(description)}
      unit={unit}
      total={stats.count}
      items={targets.map(([id, sourceIds]) => ({
        id,
        value: sourceIds.length,
        path: typeGraph.pathMap[id],
      }))}
      getList={({ id }) => ({ title: unit, ids: sources.get(id) ?? [] })}
    />
  );
};

export const LargestDisplay = () => {
  const { data: entries, isLoading } = useLargestDisplayValues();
  if (isLoading) {
    return <CenterLoader />;
  }
  if (!entries || entries.length === 0) {
    return <NoData />;
  }
  return (
    <Ranking
      title="Largest Display Values"
      description="types with the largest string representation. while this isn't always bad, if you see them getting into the kilobytes in size you should prolly take a look."
      unit="of text"
      format={formatBytesSize}
      items={entries.map(({ typeId, displayBytes, path }) => ({
        id: typeId,
        value: displayBytes,
        path: path ?? undefined,
      }))}
    />
  );
};
