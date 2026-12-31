import Close from "@mui/icons-material/Close";
import Replay from "@mui/icons-material/Replay";
import Timer from "@mui/icons-material/Timer";
import { Box, Button, Stack, Typography } from "@mui/material";
import { CellText, heat, InlineCode, metal, Molten } from "@typeslayer/common";
import { useEffect, useState } from "react";
import { CenterLoader } from "../../components/center-loader";
import { OpenablePath } from "../../components/openable-path";
import { CopyPromptButton, Page } from "../../components/page";
import { tableStyles } from "../../components/table-styles";
import { fileName } from "../../components/utils";
import { useRun } from "../../contexts/run-context";
import {
  type CheckedFile,
  type Checker,
  type Checkers as Measured,
  type Metrics,
  useCancelGeneration,
  useCheckers,
  useMeasureCheckers,
  useTaskProgress,
} from "../../hooks/tauri-hooks";
import { CategoryHeader } from "./category-header";

/** With less than this, nobody notices that a checker has to wait */
const IDLE_SHARE = 0.2;
const MAX_FILES = 8;
/** Files that take a smaller part than this are drawn together, because nobody can see or hit them */
const SMALL = 0.004;

const formatMs = (ms: number) =>
  ms >= 1_000 ? `${(ms / 1_000).toFixed(2)} s` : `${Math.round(ms)} ms`;

const formatPercent = (share: number) => `${Math.round(share * 100)}%`;

const count = (number: number, what: string) =>
  `${number.toLocaleString()} ${what}${number === 1 ? "" : "s"}`;

interface Segment {
  start: number;
  end: number;
  files: CheckedFile[];
}

/** Files that come after each other, with the small ones together */
export const segmentsOf = (files: CheckedFile[], total: number) => {
  const isSmall = ({ duration }: CheckedFile) => duration < total * SMALL;
  const segments: Segment[] = [];
  for (const file of files) {
    const end = file.start + file.duration;
    const last = segments.at(-1);
    if (last && isSmall(file) && last.files.every(isSmall)) {
      last.end = end;
      last.files.push(file);
    } else {
      segments.push({ start: file.start, end, files: [file] });
    }
  }
  return segments;
};

const Lane = ({
  checker: { id, files, end, types },
  total,
  blamed,
}: {
  checker: Checker;
  total: number;
  blamed: ReadonlySet<string>;
}) => {
  const waited = total - end;
  return (
    <Box
      component="li"
      sx={{
        display: "grid",
        gridTemplateColumns: "170px minmax(0, 1fr)",
        gap: 2,
        alignItems: "center",
      }}
    >
      <Box>
        <Typography sx={{ fontWeight: 600 }}>checker {id}</Typography>
        <Typography variant="body2" color="textSecondary">
          {count(files.length, "file")}, {count(types, "type")}
        </Typography>
      </Box>
      <Box sx={{ position: "relative", height: 46, backgroundColor: metal[1] }}>
        {segmentsOf(files, total).map(segment => {
          const [first] = segment.files;
          const width = (segment.end - segment.start) / total;
          const isBlamed = segment.files.length === 1 && blamed.has(first.path);
          const name =
            segment.files.length === 1
              ? fileName(first.path)
              : count(segment.files.length, "small file");
          return (
            <Box
              key={first.path}
              title={`${segment.files.length === 1 ? first.path : name}\n${formatMs(segment.end - segment.start)}`}
              sx={{
                position: "absolute",
                insetBlock: 0,
                left: `${(segment.start / total) * 100}%`,
                width: `${width * 100}%`,
                overflow: "hidden",
                whiteSpace: "nowrap",
                textOverflow: "ellipsis",
                fontSize: "0.9rem",
                lineHeight: "46px",
                backgroundColor: isBlamed ? heat.low : metal[4],
                ...(width > SMALL && {
                  borderRight: `2px solid ${metal[0]}`,
                }),
                ...(width > 0.06 && { px: 1 }),
                "&:hover": { filter: "brightness(1.25)" },
              }}
            >
              {width > 0.06 && name}
            </Box>
          );
        })}
        {waited / total > 0.12 && (
          <Typography
            variant="body2"
            color="textSecondary"
            sx={{
              position: "absolute",
              insetBlock: 0,
              left: `calc(${(end / total) * 100}% + 10px)`,
              lineHeight: "46px",
              whiteSpace: "nowrap",
            }}
          >
            waits {formatMs(waited)}
          </Typography>
        )}
      </Box>
    </Box>
  );
};

const metrics: { name: string; format: (metrics: Metrics) => string }[] = [
  { name: "check time", format: ({ check }) => `${check.toFixed(2)} s` },
  { name: "total time", format: ({ total }) => `${total.toFixed(2)} s` },
  { name: "types", format: ({ types }) => types.toLocaleString() },
  {
    name: "instantiations",
    format: ({ instantiations }) => instantiations.toLocaleString(),
  },
  {
    name: "memory",
    format: ({ memoryKb }) =>
      `${Math.round(memoryKb / 1024).toLocaleString()} MB`,
  },
];

const promptFor = (
  { checkers, single, parallel }: Measured,
  slowest: CheckedFile[],
) =>
  `TypeScript 7 checks this project with ${checkers.length} checkers at the same time. That takes ${parallel.check.toFixed(2)} s, and with one checker it takes ${single.check.toFixed(2)} s. A file is always checked by one checker, so the others have to wait if one of them has a slow file. These took the last checker the longest:\n${slowest
    .map(({ path, duration }) => `- ${path}: ${formatMs(duration)}`)
    .join(
      "\n",
    )}\n\nFind out with the \`inspect\` tool of TypeSlayer what makes them slow, and fix that. If it's evenly spread out over a file, see if it makes sense to split it. Then check with the \`checkers\` tool that it's faster, and that type checking still works.`;

const MeasureButton = ({
  measure,
  isAgain = false,
}: {
  measure: () => void;
  isAgain?: boolean;
}) => {
  const { startedAt } = useRun();
  return (
    <Button
      variant={isAgain ? "outlined" : "contained"}
      size={isAgain ? "medium" : "large"}
      startIcon={isAgain ? <Replay /> : <Timer />}
      disabled={startedAt !== null}
      onClick={measure}
    >
      {isAgain ? "measure again" : "measure it"}
    </Button>
  );
};

const Results = ({
  measured,
  measure,
}: {
  measured: Measured;
  measure: () => void;
}) => {
  const { checkers, repeated, single, parallel } = measured;
  const total = Math.max(1, ...checkers.map(({ end }) => end));
  const idleShare =
    checkers.reduce((sum, { end }) => sum + total - end, 0) /
    (total * checkers.length);
  const isWaiting = idleShare >= IDLE_SHARE;
  const last = checkers.reduce((a, b) => (b.end > a.end ? b : a));
  const slowest = [...last.files]
    .sort((a, b) => b.duration - a.duration)
    .slice(0, MAX_FILES);
  const blamed = new Set(
    isWaiting
      ? slowest
          .filter(({ duration }) => duration > total * 0.1)
          .map(({ path }) => path)
      : [],
  );
  const speedup = parallel.check > 0 ? single.check / parallel.check : 1;
  const again = repeated.reduce((sum, { again }) => sum + again, 0);

  return (
    <>
      <Stack
        direction="row"
        sx={{ gap: 3, alignItems: "flex-start", flexWrap: "wrap" }}
      >
        <Box sx={{ flex: "1 1 460px" }}>
          <CategoryHeader
            title={
              speedup < 1.1 ? (
                <>
                  {checkers.length} checkers are{" "}
                  <Molten>no faster than one</Molten>
                </>
              ) : (
                <>
                  {checkers.length} checkers are{" "}
                  <Molten>{speedup.toFixed(1)} times</Molten> as fast as one
                </>
              )
            }
          >
            <strong>
              the checkers had nothing to do for {formatPercent(idleShare)} of
              the time.
            </strong>{" "}
            the compiler divides the files over them before it starts, and a
            file can't be divided.{" "}
            {isWaiting
              ? `so the others had to wait for checker ${last.id}.`
              : "here, that went well: all of them were done at about the same time."}
          </CategoryHeader>
        </Box>
        <Stack direction="row" sx={{ gap: 1.5, flexWrap: "wrap" }}>
          <MeasureButton measure={measure} isAgain />
          {isWaiting && (
            <CopyPromptButton prompt={promptFor(measured, slowest)} />
          )}
        </Stack>
      </Stack>

      <Box>
        <Stack
          component="ul"
          aria-label="what each checker did"
          sx={{ m: 0, p: 0, gap: 1, listStyle: "none" }}
        >
          {checkers.map(checker => (
            <Lane
              key={checker.id}
              checker={checker}
              total={total}
              blamed={blamed}
            />
          ))}
        </Stack>
        <Stack
          direction="row"
          sx={{ justifyContent: "space-between", mt: 0.5, ml: "186px" }}
        >
          <Typography variant="body2" color="textSecondary">
            0
          </Typography>
          <Typography variant="body2" color="textSecondary">
            {formatMs(total)}, with a trace
          </Typography>
        </Stack>
      </Box>

      <Box
        sx={{
          display: "grid",
          gridTemplateColumns: { xs: "1fr", lg: "1fr 1fr" },
          gap: 5,
          alignItems: "start",
        }}
      >
        <Box sx={{ minWidth: 0 }}>
          <Typography variant="h4" component="h2" gutterBottom>
            what checker {last.id} was busy with
          </Typography>
          <Box component="table" sx={tableStyles}>
            <thead>
              <tr>
                <th>file</th>
                <th className="number">time</th>
                <th className="number">of all the time</th>
              </tr>
            </thead>
            <tbody>
              {slowest.map(({ path, duration }) => (
                <tr key={path}>
                  <td>
                    <OpenablePath absolutePath={path} />
                  </td>
                  <td className="number">
                    <CellText>{formatMs(duration)}</CellText>
                  </td>
                  <td className="number">
                    <CellText>{formatPercent(duration / total)}</CellText>
                  </td>
                </tr>
              ))}
            </tbody>
          </Box>
        </Box>
        <Box sx={{ minWidth: 0 }}>
          <Typography variant="h4" component="h2" gutterBottom>
            without a trace
          </Typography>
          <Box component="table" sx={tableStyles}>
            <thead>
              <tr>
                <th />
                <th className="number">1 checker</th>
                <th className="number">{checkers.length} checkers</th>
              </tr>
            </thead>
            <tbody>
              {metrics.map(({ name, format }) => (
                <tr key={name}>
                  <th scope="row">
                    <CellText>{name}</CellText>
                  </th>
                  <td className="number">
                    <CellText>{format(single)}</CellText>
                  </td>
                  <td className="number">
                    <CellText>{format(parallel)}</CellText>
                  </td>
                </tr>
              ))}
            </tbody>
          </Box>
          <Typography variant="body2" color="textSecondary" sx={{ mt: 1 }}>
            everything else in TypeSlayer is from a run with{" "}
            <InlineCode>--checkers 1</InlineCode>, because then every type is
            counted once.
          </Typography>
        </Box>
      </Box>

      {repeated.length > 0 && (
        <Box>
          <Typography variant="h4" component="h2">
            made more than once
          </Typography>
          <Typography color="textSecondary" sx={{ mb: 1.5, maxWidth: 800 }}>
            the checkers don't share types: each one makes all that it needs.
            that's {count(again, "type")} that another checker had made already,
            out of the ones that are declared somewhere. so a type that's
            expensive to make is paid for more than once.
          </Typography>
          <Box component="table" sx={{ ...tableStyles, maxWidth: 800 }}>
            <thead>
              <tr>
                <th>declared in</th>
                <th className="number">types</th>
                <th className="number">made again</th>
              </tr>
            </thead>
            <tbody>
              {repeated.map(({ package: name, types, again }) => (
                <tr key={name}>
                  <th scope="row">
                    <CellText>{name ?? "not a package"}</CellText>
                  </th>
                  <td className="number">
                    <CellText>{types.toLocaleString()}</CellText>
                  </td>
                  <td className="number">
                    <CellText>{again.toLocaleString()}</CellText>
                  </td>
                </tr>
              ))}
            </tbody>
          </Box>
        </Box>
      )}
    </>
  );
};

const Running = ({
  startedAt,
  cancel,
}: {
  startedAt: number;
  cancel: () => void;
}) => {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const interval = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(interval);
  }, []);
  const seconds = Math.max(0, Math.round((now - startedAt) / 1_000));
  return (
    <>
      <CategoryHeader
        title={
          <>
            measuring, <Molten>{count(seconds, "second")}</Molten>
          </>
        }
      >
        the compiler checks the project a few times: with a trace, with one
        checker, and with four. you can look at something else in the meantime,
        but don't change the project.
      </CategoryHeader>
      <Box>
        <Button variant="outlined" startIcon={<Close />} onClick={cancel}>
          cancel
        </Button>
      </Box>
    </>
  );
};

/** What TypeScript does with several checkers at once. That's a measurement of its own. */
export const Checkers = () => {
  const { data: measured, isLoading } = useCheckers();
  const { data: progress } = useTaskProgress("measure_checkers");
  const { mutate, error } = useMeasureCheckers();
  const { mutateAsync: cancelGeneration } = useCancelGeneration();
  const [isCanceled, setIsCanceled] = useState(false);

  if (isLoading) {
    return <CenterLoader />;
  }

  const measure = () => {
    setIsCanceled(false);
    mutate();
  };

  if (progress && !progress.done) {
    return (
      <Page>
        <Running
          startedAt={progress.start}
          cancel={() => {
            setIsCanceled(true);
            void cancelGeneration();
          }}
        />
      </Page>
    );
  }

  const failure = error && !isCanceled && (
    <Box role="alert">
      <Typography color="error" sx={{ fontWeight: 600 }}>
        that didn't work
      </Typography>
      <Typography sx={{ whiteSpace: "pre-wrap" }}>
        {error instanceof Error ? error.message : String(error)}
      </Typography>
    </Box>
  );

  return (
    <Page width={1240}>
      {failure}
      {measured ? (
        <Results measured={measured} measure={measure} />
      ) : (
        <>
          <CategoryHeader title="where the checkers wait">
            TypeScript 7 checks with 4 checkers at the same time.{" "}
            <strong>
              if one of them has a slow file, the others have to wait for it.
            </strong>{" "}
            TypeSlayer uses one, because then every type is counted once. so
            this is a measurement of its own: it runs the compiler a few times,
            and shows how much faster it is with four, and what kept them
            waiting.
          </CategoryHeader>
          <Box>
            <MeasureButton measure={measure} />
          </Box>
        </>
      )}
    </Page>
  );
};
