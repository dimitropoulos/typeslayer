import OpenInNew from "@mui/icons-material/OpenInNew";
import { Box, Button, Stack, Tab, Tabs, Typography } from "@mui/material";
import {
  codeStyles,
  Bar,
  Headline,
  headingStyles,
  heat,
  InlineCode,
  Mark,
  metal,
  Molten,
} from "@typeslayer/common";
import {
  limitDescriptions,
  lowercaseSentences,
  WithCode,
} from "@typeslayer/docs";
import type { TypeId } from "@typeslayer/validate";
import { type ReactNode, useState } from "react";
import { CenterLoader } from "../../components/center-loader";
import { Code } from "../../components/code";
import { DisplayRecursiveType } from "../../components/display-recursive-type";
import { NoData } from "../../components/no-data";
import { OpenablePath } from "../../components/openable-path";
import { CopyPromptButton, Page, PageLink } from "../../components/page";
import { SourceExcerpt } from "../../components/source-excerpt";
import { tableStyles } from "../../components/table-styles";
import { fileName } from "../../components/utils";
import {
  useAnalyzeTrace,
  useFriendlyPackageName,
  useLimitExplanations,
  useOpenFile,
  useTypeDescriptions,
} from "../../hooks/tauri-hooks";
import type { AnalyzeTraceResult, Located } from "../../types/analyze-trace";
import { NORMAL_LIMIT } from "./use-findings";
import { CategoryHeader } from "./category-header";
import { categories } from "./categories";
import { PerfettoButton } from "./hot-spots";
import { type LimitId, typeLevelLimits } from "./sidebar";

type Hit<Id extends LimitId> = AnalyzeTraceResult["depthLimits"][Id][number];

interface Meter {
  label: string;
  value: number;
  /** Where the compiler gives up, if that's one number */
  limit?: number;
}

interface LimitInfo<Id extends LimitId> {
  /** What gets too much, in a few words */
  about: string;
  givesUpAt: string;
  /** The codes of the errors that it can come with */
  errors: string[];
  /** The first one is what the list is about */
  meters: (args: Hit<Id>["args"]) => Meter[];
  types: (args: Hit<Id>["args"]) => { name: string; id: TypeId }[];
}

const sourceAndTarget = (args: { sourceId: TypeId; targetId: TypeId }) => [
  { name: "source", id: args.sourceId },
  { name: "target", id: args.targetId },
];

const limits: { [Id in LimitId]: LimitInfo<Id> } = {
  instantiateType_DepthLimit: {
    about: "a generic type is filled in over and over",
    givesUpAt: "5,000,000 times, or 100 deep",
    errors: ["TS2589", "TS5114", "TS5115"],
    meters: ({ instantiationDepth, instantiationCount }) => [
      { label: "depth", value: instantiationDepth, limit: 100 },
      { label: "instantiations", value: instantiationCount, limit: 5_000_000 },
    ],
    types: ({ typeId }) => [{ name: "type", id: typeId }],
  },
  recursiveTypeRelatedTo_DepthLimit: {
    about: "comparing two types leads to comparing two more, and so on",
    givesUpAt: "100 deep",
    errors: [],
    meters: ({ depth }) => [{ label: "depth", value: depth, limit: 100 }],
    types: sourceAndTarget,
  },
  typeRelatedToDiscriminatedType_DepthLimit: {
    about: "finding the right member of a union for an object",
    givesUpAt: "25 combinations",
    errors: [],
    meters: ({ numCombinations }) => [
      { label: "combinations", value: numCombinations, limit: 25 },
    ],
    types: sourceAndTarget,
  },
  checkCrossProductUnion_DepthLimit: {
    about: "unions that are multiplied with each other",
    givesUpAt: "100,000 members",
    errors: ["TS2590"],
    meters: ({ size }) => [{ label: "members", value: size, limit: 100_000 }],
    types: () => [],
  },
  checkTypeRelatedTo_DepthLimit: {
    about: "comparing two very large types",
    givesUpAt: "100 deep, or too many comparisons",
    errors: ["TS2321", "TS2859"],
    // TypeScript reports the depth, but only once it's back to (about) zero
    meters: () => [],
    types: sourceAndTarget,
  },
  getTypeAtFlowNode_DepthLimit: {
    about: "a function with thousands of branches",
    givesUpAt: "2,000 steps",
    errors: ["TS2563"],
    // the depth is always the same: it's the limit itself
    meters: () => [],
    types: () => [],
  },
  removeSubtypes_DepthLimit: {
    about: "throwing duplicates out of a large union",
    givesUpAt: "1,000,000 comparisons (estimated)",
    errors: ["TS2590"],
    meters: ({ estimatedCount }) => [
      { label: "comparisons", value: estimatedCount, limit: 1_000_000 },
    ],
    types: () => [],
  },
  traceUnionsOrIntersectionsTooLarge_DepthLimit: {
    about: "two large unions or intersections get compared",
    givesUpAt: "it goes on, but takes long",
    errors: [],
    meters: ({ sourceSize, targetSize }) => [
      { label: "comparisons", value: sourceSize * targetSize },
      { label: "size of the source", value: sourceSize },
      { label: "size of the target", value: targetSize },
    ],
    types: sourceAndTarget,
  },
};

const times = (count: number) =>
  count === 1 ? "once" : `${count.toLocaleString()} times`;

const AllLimits = ({
  depthLimits,
}: {
  depthLimits: AnalyzeTraceResult["depthLimits"];
}) => (
  <Box component="table" sx={tableStyles}>
    <thead>
      <tr>
        <th>limit</th>
        <th>it gives up at</th>
        <th>error</th>
        <th className="number">hit</th>
      </tr>
    </thead>
    <tbody>
      {typeLevelLimits.map(id => {
        const count = depthLimits[id].length;
        const isProblem = count > 0 && id !== NORMAL_LIMIT;
        return (
          <tr key={id}>
            <th scope="row">
              <PageLink
                to="/findings/$categoryId"
                params={{ categoryId: categories[id].route }}
                underline="hover"
                color="inherit"
              >
                {categories[id].title}
              </PageLink>
              <Typography variant="body2" color="textSecondary">
                {limits[id].about}
              </Typography>
            </th>
            <td>{limits[id].givesUpAt}</td>
            <td>
              {limits[id].errors.length > 0 ? (
                limits[id].errors.map(code => (
                  <Box key={code} component="span" sx={{ mr: 1 }}>
                    <InlineCode>{code}</InlineCode>
                  </Box>
                ))
              ) : (
                <Typography color="textSecondary">
                  it doesn't tell you
                </Typography>
              )}
            </td>
            <Box
              component="td"
              className="number"
              sx={{
                fontWeight: 700,
                color: isProblem ? "primary.light" : "success.main",
              }}
            >
              {count.toLocaleString()}
            </Box>
          </tr>
        );
      })}
    </tbody>
  </Box>
);

const MeterBar = ({ label, value, limit }: Meter) => (
  <Box>
    <Stack direction="row" sx={{ justifyContent: "space-between", mb: 0.5 }}>
      <Typography sx={{ fontWeight: 600 }}>{label}</Typography>
      <Typography color="textSecondary">
        {value.toLocaleString()}
        {limit !== undefined && ` of ${limit.toLocaleString()}`}
      </Typography>
    </Stack>
    {limit !== undefined && (
      <Box sx={{ backgroundColor: metal[2] }}>
        <Bar share={value / limit} isHot={value >= limit} />
      </Box>
    )}
  </Box>
);

const HitTabs = ({
  hit,
  types,
}: {
  hit: Located<object>;
  types: { name: string; id: TypeId }[];
}) => {
  const [tab, setTab] = useState("event");
  const type = types.find(({ name }) => name === tab);
  return (
    <Stack sx={{ gap: 1.5, minWidth: 0 }}>
      <Tabs
        value={type ? tab : "event"}
        onChange={(_, value: string) => setTab(value)}
      >
        <Tab label="trace event" value="event" />
        {types.map(({ name }) => (
          <Tab key={name} label={name} value={name} />
        ))}
      </Tabs>
      {type ? (
        <DisplayRecursiveType key={type.id} id={type.id} />
      ) : (
        <Code lang="json" value={JSON.stringify(hit, null, 2)} />
      )}
    </Stack>
  );
};

const HitList = <Id extends LimitId>({
  hits,
  info,
  selected,
  onSelect,
}: {
  hits: Hit<Id>[];
  info: LimitInfo<Id>;
  selected: number;
  onSelect: (index: number) => void;
}) => {
  const friendlyPackageName = useFriendlyPackageName();
  const typeOf = (hit: Hit<Id>) => info.types(hit.args)[0]?.id;
  const { data: names } = useTypeDescriptions([
    ...new Set(hits.map(typeOf).filter(id => id !== undefined)),
  ]);
  const label = info.meters(hits[0].args)[0]?.label;
  const max = Math.max(
    0,
    ...hits.map(({ args }) => info.meters(args)[0]?.value ?? 0),
  );
  const hasTypes = typeOf(hits[0]) !== undefined;

  return (
    <Box component="table" sx={tableStyles}>
      <thead>
        <tr>
          <th className="number">#</th>
          <th>where</th>
          {hasTypes && <th>type</th>}
          {hasTypes && <th className="number">id</th>}
          {label && <th className="number">{label}</th>}
          {label && (
            <Box component="th" sx={{ width: "22%" }} aria-label="compared" />
          )}
        </tr>
      </thead>
      <tbody>
        {hits.map((hit, index) => {
          const id = typeOf(hit);
          const value = info.meters(hit.args)[0]?.value;
          return (
            <tr
              key={index}
              tabIndex={0}
              aria-selected={index === selected}
              onClick={() => onSelect(index)}
              onKeyDown={event => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  onSelect(index);
                }
              }}
            >
              <td className="number">{index + 1}</td>
              <Box component="td" title={hit.path}>
                {hit.path ? (
                  <>
                    {fileName(hit.path)}
                    {hit.startLine !== undefined && `, line ${hit.startLine}`}
                    <Typography variant="body2" color="textSecondary">
                      {friendlyPackageName(hit.path)}
                    </Typography>
                  </>
                ) : (
                  <Typography color="textSecondary">
                    TypeScript doesn't say where this happened
                  </Typography>
                )}
              </Box>
              {id !== undefined && (
                <>
                  <Box
                    component="td"
                    sx={{
                      maxWidth: 260,
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                      ...codeStyles,
                      fontSize: "0.82rem",
                    }}
                    title={names?.[id]}
                  >
                    {names?.[id] ?? "…"}
                  </Box>
                  <td className="number">
                    <PageLink
                      to="/search/$typeId"
                      params={{ typeId: String(id) }}
                    >
                      {id}
                    </PageLink>
                  </td>
                </>
              )}
              {value !== undefined && (
                <>
                  <td className="number">
                    <strong>{value.toLocaleString()}</strong>
                  </td>
                  <td>
                    <Bar share={max > 0 ? value / max : 0} />
                  </td>
                </>
              )}
            </tr>
          );
        })}
      </tbody>
    </Box>
  );
};

const Section = ({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) => (
  <Stack component="section" sx={{ gap: 1.5, minWidth: 0 }}>
    <Typography variant="h4" component="h2">
      {title}
    </Typography>
    {children}
  </Stack>
);

const LimitHits = <Id extends LimitId>({
  id,
  hits,
}: {
  id: Id;
  hits: Hit<Id>[];
}) => {
  const [index, setIndex] = useState(0);
  const { mutate: openFile } = useOpenFile();
  const { data: explanations } = useLimitExplanations();
  const info: LimitInfo<Id> = limits[id];
  const hit = hits[index] ?? hits[0];
  const { path, startLine, startChar } = hit;
  const place =
    path && startLine !== undefined
      ? `${path}:${startLine}:${startChar ?? 1}`
      : path;
  const explanation = explanations?.find(({ kind }) => kind === id);
  const steps = explanation?.fix.split(/(?<=\.)\s+/) ?? [];
  const isNormal = id === NORMAL_LIMIT;
  const places = new Set(
    hits.map(({ path, startLine }) => `${path}:${startLine}`),
  );

  return (
    <Page width={1240}>
      <Box>
        <Headline variant="h2">
          {isNormal ? (
            `${categories[id].title}: ${times(hits.length)}`
          ) : (
            <>
              the compiler gave up, <Molten>{times(hits.length)}</Molten>
            </>
          )}
        </Headline>
        <Typography color="textSecondary" sx={{ mt: 1, maxWidth: 800 }}>
          <Box component="strong" sx={{ color: "text.primary" }}>
            {explanation && (
              <WithCode>{`${lowercaseSentences(explanation.what)}.`}</WithCode>
            )}{" "}
            {hits.length > 1 &&
              places.size === 1 &&
              path &&
              `all ${hits.length} are in the same place. `}
          </Box>
          {!isNormal &&
            "it assumes something then and carries on, so the type can be wrong, also if you don't see an error."}
        </Typography>
      </Box>

      <Box
        sx={{
          display: "grid",
          gridTemplateColumns: {
            xs: "minmax(0, 1fr)",
            lg: "minmax(0, 1fr) minmax(0, 1fr)",
          },
          gap: 5,
        }}
      >
        <Section title="where it happened">
          {path ? (
            <>
              <OpenablePath
                absolutePath={path}
                {...(startLine !== undefined && startChar !== undefined
                  ? { line: startLine, character: startChar }
                  : {})}
              />
              <SourceExcerpt path={path} line={startLine} />
            </>
          ) : (
            <Typography color="textSecondary">
              TypeScript doesn't say where this happened
            </Typography>
          )}
          <Stack direction="row" sx={{ gap: 1, flexWrap: "wrap" }}>
            {place && (
              <Button
                variant="contained"
                size="small"
                startIcon={<OpenInNew />}
                onClick={() => openFile(place)}
              >
                open in the editor
              </Button>
            )}
            <CopyPromptButton
              size="small"
              prompt={`TypeScript's checker hit its limit \`${id}\` ${times(hits.length)}${place ? `, in ${place}` : ""}: ${explanation?.what ?? info.about}. ${explanation?.fix ?? ""} Fix that without changing what the code accepts, and check with the \`benchmark\` tool of TypeSlayer that the limit isn't hit anymore.`}
            />
            <PerfettoButton
              start={hit.ts - 2_000}
              end={hit.ts + 2_000}
              path={path}
            />
          </Stack>
        </Section>
        <Section title="how to fix it">
          <Box component="ol" sx={{ m: 0, p: 0, listStyle: "none" }}>
            {steps.map((step, index) => (
              <Stack
                key={step}
                component="li"
                direction="row"
                sx={{ gap: 2, mb: 1.25 }}
              >
                <Box
                  sx={{
                    ...headingStyles,
                    fontSize: "1.4rem",
                    lineHeight: 1.1,
                    fontWeight: 700,
                    color: heat.high,
                  }}
                >
                  {index + 1}
                </Box>
                <Typography>
                  <WithCode>{lowercaseSentences(step)}</WithCode>
                </Typography>
              </Stack>
            ))}
          </Box>
          {info.meters(hit.args).map(meter => (
            <MeterBar key={meter.label} {...meter} />
          ))}
        </Section>
      </Box>

      <Section
        title={hits.length === 1 ? "the one time" : `all ${hits.length} times`}
      >
        <HitList hits={hits} info={info} selected={index} onSelect={setIndex} />
        <HitTabs
          key={index}
          hit={hit as Located<object>}
          types={info.types(hit.args)}
        />
      </Section>

      <Section title={`about this limit: ${categories[id].title}`}>
        {limitDescriptions[id]}
      </Section>
    </Page>
  );
};

export const LimitFindings = ({ id }: { id: LimitId }) => {
  const { data: analyzeTrace, isLoading } = useAnalyzeTrace();

  if (isLoading) {
    return <CenterLoader />;
  }
  if (!analyzeTrace) {
    return <NoData />;
  }

  const { depthLimits } = analyzeTrace;
  if (depthLimits[id].length > 0) {
    return <LimitHits key={id} id={id} hits={depthLimits[id]} />;
  }

  const hitOthers = typeLevelLimits.filter(
    other => other !== NORMAL_LIMIT && depthLimits[other].length > 0,
  );
  return (
    <Page>
      {hitOthers.length === 0 ? (
        <CategoryHeader title="no limits hit" color="success.main">
          when a type gets too large, the compiler gives up on it, and some of
          the time it doesn't even tell you.{" "}
          <strong>
            that didn't happen in this run, so there's nothing to do here.
          </strong>
        </CategoryHeader>
      ) : (
        <CategoryHeader title={categories[id].notFound}>
          <strong>that's a good thing!</strong> but{" "}
          {hitOthers.map((other, index) => (
            <span key={other}>
              {index > 0 && ", "}
              <Mark kind="problem" size={8} />{" "}
              <PageLink
                to="/findings/$categoryId"
                params={{ categoryId: categories[other].route }}
              >
                {categories[other].title}
              </PageLink>
            </span>
          ))}{" "}
          {hitOthers.length === 1 ? "was" : "were"} hit.
        </CategoryHeader>
      )}
      <AllLimits depthLimits={depthLimits} />
      <Section title={`about this limit: ${categories[id].title}`}>
        {limitDescriptions[id]}
      </Section>
    </Page>
  );
};
