import { Alert, Box, Button, Stack, Typography } from "@mui/material";
import {
  CellText,
  codeStyles,
  Bar,
  headingStyles,
  heat,
  metal,
} from "@typeslayer/common";
import { lowercaseSentences } from "@typeslayer/docs";
import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { CenterLoader } from "../../components/center-loader";
import { NoData } from "../../components/no-data";
import { OpenablePath } from "../../components/openable-path";
import {
  CopyPromptButton,
  CopyTextButton,
  Page,
  PageButton,
  PageLink,
} from "../../components/page";
import { tableStyles } from "../../components/table-styles";
import { fileName, formatMicroseconds } from "../../components/utils";
import { useToast } from "../../contexts/toast-context";
import {
  useAnalyzeTrace,
  useFriendlyPackageName,
  useOpenFile,
  useTypeDescriptions,
  useWhy,
} from "../../hooks/tauri-hooks";
import type { AnalyzeTraceResult, HotSpot } from "../../types/analyze-trace";
import { addsUp, NORMAL_LIMIT } from "./use-findings";
import { CategoryHeader } from "./category-header";
import { categories } from "./categories";
import { DataPanel, SlowCallsPanel } from "./patterns";
import { type LimitId, typeLevelLimits } from "./sidebar";

const nameOf = ({ path, description }: HotSpot) =>
  path ? fileName(path) : lowercaseSentences(description);

/** Jumps to the time that it happened */
export const PerfettoButton = ({
  start,
  end,
  path,
}: {
  start: number;
  end: number;
  path?: string | undefined;
}) => {
  const navigate = useNavigate();
  const { showToast } = useToast();
  return (
    <Button
      variant="outlined"
      size="small"
      onClick={async () => {
        if (path) {
          await navigator.clipboard.writeText(path).catch(console.error);
          showToast({
            message:
              "path copied to clipboard. you can also search for it in Perfetto to explore further.",
            severity: "success",
          });
        }
        void navigate({ to: "/perfetto", search: { start, end } });
      }}
    >
      find it in Perfetto
    </Button>
  );
};

/** The compiler gave up in the code of this hot spot, and that's what took so long */
const findLimit = (
  { path, startLine, endLine }: HotSpot,
  { depthLimits }: AnalyzeTraceResult,
): { id: LimitId; count: number } | undefined =>
  typeLevelLimits
    .filter(id => id !== NORMAL_LIMIT)
    .map(id => ({
      id,
      count: depthLimits[id].filter(
        hit =>
          path !== undefined &&
          hit.path === path &&
          // not every hit has a line
          (hit.startLine === undefined ||
            startLine === undefined ||
            endLine === undefined ||
            (hit.startLine >= startLine && hit.startLine <= endLine)),
      ).length,
    }))
    .filter(({ count }) => count > 0)
    .sort((a, b) => b.count - a.count)[0];

/** As far down as one thing takes most of the time */
const findDeepest = (hotSpot: HotSpot): HotSpot => {
  const largest = [...hotSpot.children].sort(
    (a, b) => b.duration - a.duration,
  )[0];
  return largest && largest.duration >= hotSpot.duration * 0.5
    ? findDeepest(largest)
    : hotSpot;
};

const LikelyCause = ({
  hotSpot,
  analyzeTrace,
}: {
  hotSpot: HotSpot;
  analyzeTrace: AnalyzeTraceResult;
}) => {
  const deepest = findDeepest(hotSpot);
  const limit = findLimit(hotSpot, analyzeTrace);
  const types = deepest.types ?? [];
  const { data: names } = useTypeDescriptions(types);

  return (
    <Stack sx={{ gap: 1 }}>
      <Typography variant="h5" component="h4">
        likely cause
      </Typography>
      {limit ? (
        <Typography>
          the compiler gave up on a type in here,{" "}
          {limit.count === 1 ? "once" : `${limit.count.toLocaleString()} times`}
          . it does a lot of work before it does that:{" "}
          <PageLink
            to="/findings/$categoryId"
            params={{ categoryId: categories[limit.id].route }}
          >
            look at the limit
          </PageLink>
        </Typography>
      ) : deepest === hotSpot ? (
        <Typography>
          nothing in there stands out, so it's the sum of many things. it could
          just legit be a big big file with lots going on.
        </Typography>
      ) : (
        <>
          <Typography>
            {formatMicroseconds(deepest.duration)} of it (
            {Math.round((deepest.duration / hotSpot.duration) * 100)}%) is one
            thing: {lowercaseSentences(deepest.description)}
          </Typography>
          {deepest.path && (
            <OpenablePath
              absolutePath={deepest.path}
              {...(deepest.startLine !== undefined &&
              deepest.startChar !== undefined
                ? { line: deepest.startLine, character: deepest.startChar }
                : {})}
            />
          )}
        </>
      )}
      {types.map(id => (
        <Typography key={id} noWrap title={names?.[id]}>
          <PageLink to="/search/$typeId" params={{ typeId: String(id) }}>
            type {id}
          </PageLink>{" "}
          {names?.[id]}
        </Typography>
      ))}
    </Stack>
  );
};

const Span = ({
  span,
  parent,
  selected,
  onSelect,
}: {
  span: HotSpot;
  parent: HotSpot;
  selected: HotSpot;
  onSelect: (span: HotSpot) => void;
}) => (
  <Box
    sx={{
      position: "absolute",
      left: `${((span.start - parent.start) / parent.duration) * 100}%`,
      width: `${(span.duration / parent.duration) * 100}%`,
    }}
  >
    <Box
      component="button"
      onClick={() => onSelect(span)}
      title={`${lowercaseSentences(span.description)}, ${formatMicroseconds(span.duration)}`}
      sx={{
        display: "block",
        width: "100%",
        height: 26,
        px: 1,
        font: "inherit",
        fontSize: "0.82rem",
        textAlign: "left",
        color: "common.white",
        cursor: "pointer",
        whiteSpace: "nowrap",
        overflow: "hidden",
        textOverflow: "ellipsis",
        border: 1,
        borderColor: "background.default",
        backgroundColor: selected === span ? heat.mid : metal[4],
        "&:hover": {
          backgroundColor: selected === span ? heat.mid : metal[5],
        },
      }}
    >
      {lowercaseSentences(span.description)}
    </Box>
    <Box sx={{ position: "relative" }}>
      {span.children.map((child, index) => (
        <Span
          key={index}
          span={child}
          parent={span}
          selected={selected}
          onSelect={onSelect}
        />
      ))}
    </Box>
  </Box>
);

const depthOf = ({ children }: HotSpot): number =>
  1 + Math.max(0, ...children.map(depthOf));

const ExecutionTree = ({ root }: { root: HotSpot }) => {
  const [selected, setSelected] = useState(root);
  const { data: names } = useTypeDescriptions(selected.types ?? []);
  const { path, types, startLine, startChar, duration } = selected;
  return (
    <Stack sx={{ gap: 1 }}>
      <Typography variant="h5" component="h4">
        execution tree
      </Typography>
      <Box sx={{ position: "relative", height: depthOf(root) * 26 }}>
        <Span
          span={root}
          parent={root}
          selected={selected}
          onSelect={setSelected}
        />
      </Box>
      <Typography>
        <strong>{formatMicroseconds(duration)}</strong>{" "}
        {lowercaseSentences(selected.description)}
      </Typography>
      {path && (
        <Stack direction="row" sx={{ gap: 1, alignItems: "center" }}>
          <OpenablePath
            absolutePath={path}
            {...(startLine !== undefined && startChar !== undefined
              ? { line: startLine, character: startChar }
              : {})}
          />
          <CopyTextButton size="small" variant="text" text={path}>
            copy path
          </CopyTextButton>
        </Stack>
      )}
      {types && types.length > 0 && (
        <Typography color="textSecondary">
          types:{" "}
          {types.map((id, index) => (
            <span key={id}>
              {index > 0 && ", "}
              <PageLink
                to="/search/$typeId"
                params={{ typeId: String(id) }}
                title={names?.[id]}
              >
                {id}
              </PageLink>
            </span>
          ))}
        </Typography>
      )}
    </Stack>
  );
};

const HotSpotCard = ({
  hotSpot,
  analyzeTrace,
}: {
  hotSpot: HotSpot;
  analyzeTrace: AnalyzeTraceResult;
}) => {
  const { mutate: openFile } = useOpenFile();
  const { path, start, end, duration, startLine, startChar } = hotSpot;
  const place =
    path && startLine !== undefined && startChar !== undefined
      ? `${path}:${startLine}:${startChar}`
      : path;
  return (
    <Stack
      component="section"
      sx={{ gap: 2, pt: 2, borderTop: 2, borderColor: metal[5] }}
    >
      <Stack direction="row" sx={{ gap: 2, alignItems: "baseline" }}>
        <Typography variant="h3" component="h3" sx={{ flexGrow: 1 }}>
          {nameOf(hotSpot)}
        </Typography>
        <Box sx={{ ...headingStyles, fontSize: "1.4rem", fontWeight: 600 }}>
          {formatMicroseconds(duration)}
        </Box>
      </Stack>
      <ExecutionTree root={hotSpot} />
      <LikelyCause hotSpot={hotSpot} analyzeTrace={analyzeTrace} />
      <Stack direction="row" sx={{ gap: 1, flexWrap: "wrap" }}>
        {place && (
          <Button
            variant="outlined"
            size="small"
            onClick={() => openFile(place)}
          >
            open the file
          </Button>
        )}
        <PerfettoButton start={start} end={end} path={path} />
        <CopyPromptButton
          size="small"
          prompt={`Type checking ${place ?? hotSpot.description} takes ${formatMicroseconds(duration)}, much longer than the rest of this project. Find out which type or expression in there is slow, and make it faster without changing what the code accepts. Check with the \`benchmark\` and \`inspect\` tools of TypeSlayer.`}
        />
      </Stack>
    </Stack>
  );
};

export const HotSpots = () => {
  const { data: analyzeTrace, isLoading } = useAnalyzeTrace();
  const { data: why } = useWhy();
  const friendlyPackageName = useFriendlyPackageName();

  if (isLoading) {
    return <CenterLoader />;
  }
  if (!analyzeTrace) {
    return <NoData />;
  }

  const { hotSpots, warnings } = analyzeTrace;
  const explanation =
    "this is a list of files that took longer than other files (relatively speaking) for TypeScript to analyze. it's not always a guarantee that something's wrong (it could just legit be a big big file with lots going on), but it's something to look into to confirm.";
  const notes = warnings.length > 0 && (
    <Alert severity="info">
      {warnings.map(warning => (
        <Typography key={warning}>{lowercaseSentences(warning)}</Typography>
      ))}
    </Alert>
  );

  const data = why?.data ?? [];
  const slowCalls = why?.slowCalls ?? [];
  const patterns = (
    <>
      {data.length > 0 && <DataPanel data={data} />}
      {slowCalls.length > 0 && <SlowCallsPanel calls={slowCalls} />}
    </>
  );

  if (hotSpots.length === 0) {
    const problems = addsUp(why);
    const isGood = problems.data.length + problems.slowCalls.length === 0;
    return (
      <Page {...(isGood ? {} : { width: 1240 })}>
        <CategoryHeader
          title={isGood ? "no hot spots found" : "no single hot spot"}
          {...(isGood ? { color: "success.main" } : {})}
        >
          {isGood ? (
            <strong>that's a good thing!</strong>
          ) : (
            <strong>but there's something that adds up.</strong>
          )}{" "}
          {explanation}
        </CategoryHeader>
        {notes}
        {patterns}
        <Box>
          <PageButton to="/treemap" variant="outlined">
            see how long every file took
          </PageButton>
        </Box>
      </Page>
    );
  }

  const [slowest, next] = hotSpots;
  const factor = next && slowest.duration / next.duration;
  return (
    <Page width={1240}>
      <CategoryHeader title="Hot Spots">
        <strong>
          {nameOf(slowest)} takes {formatMicroseconds(slowest.duration)} to
          check
          {factor && factor >= 1.5
            ? `, that's ${factor.toFixed(1)} times as long as the next one`
            : ""}
          .
        </strong>{" "}
        {explanation}
      </CategoryHeader>
      {notes}
      {patterns}
      <Box component="table" sx={tableStyles}>
        <thead>
          <tr>
            <th>file</th>
            <th>from</th>
            <th className="number">time</th>
            <Box component="th" sx={{ width: "45%" }} aria-label="compared" />
          </tr>
        </thead>
        <tbody>
          {hotSpots.map((hotSpot, index) => (
            <tr key={index}>
              <Box component="td" sx={{ ...codeStyles, fontSize: "0.9rem" }}>
                <CellText>{nameOf(hotSpot)}</CellText>
              </Box>
              <Box component="td" sx={{ color: "text.secondary" }}>
                <CellText>
                  {hotSpot.path && friendlyPackageName(hotSpot.path)}
                </CellText>
              </Box>
              <Box component="td" className="number" sx={{ fontWeight: 600 }}>
                <CellText>{formatMicroseconds(hotSpot.duration)}</CellText>
              </Box>
              <td>
                <Bar
                  share={hotSpot.duration / slowest.duration}
                  isHot={hotSpot.duration >= slowest.duration / 2}
                  height={16}
                />
              </td>
            </tr>
          ))}
        </tbody>
      </Box>
      <Box
        sx={{
          display: "grid",
          gridTemplateColumns: {
            xs: "minmax(0, 1fr)",
            lg: "repeat(2, minmax(0, 1fr))",
          },
          gap: 5,
        }}
      >
        {hotSpots.map((hotSpot, index) => (
          <HotSpotCard
            key={index}
            hotSpot={hotSpot}
            analyzeTrace={analyzeTrace}
          />
        ))}
      </Box>
    </Page>
  );
};
