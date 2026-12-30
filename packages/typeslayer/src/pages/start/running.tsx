import Close from "@mui/icons-material/Close";
import Done from "@mui/icons-material/Done";
import {
  Box,
  Button,
  CircularProgress,
  Stack,
  Typography,
} from "@mui/material";
import { Headline, headingStyles, heat, Molten } from "@typeslayer/common";
import { useEffect, useState } from "react";
import { Code } from "../../components/code";
import { Page, PageLink } from "../../components/page";
import { processTscExample } from "../../components/utils";
import { useRun } from "../../contexts/run-context";
import {
  type TaskId,
  useProjectRoot,
  useTaskProgress,
  useTscExample,
} from "../../hooks/tauri-hooks";
import { Embers } from "./embers";

const useNow = () => {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const interval = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(interval);
  }, []);
  return now;
};

const seconds = (ms: number) => Math.max(0, Math.round(ms / 1000));

const formatClock = (ms: number) => {
  const total = seconds(ms);
  const minutes = Math.floor(total / 60);
  const rest = `${total % 60} second${total % 60 === 1 ? "" : "s"}`;
  return minutes === 0
    ? rest
    : `${minutes} minute${minutes === 1 ? "" : "s"}, ${rest}`;
};

const tasks: {
  taskId: TaskId;
  title: string;
  description: string;
  waitsFor?: string;
  opens: { title: string; to: string }[];
}[] = [
  {
    taskId: "generate_trace",
    title: "types and trace",
    description:
      "every type that the compiler makes while it checks your code, and an event for everything it does",
    opens: [
      { title: "Search Types", to: "/search" },
      { title: "Perfetto", to: "/perfetto" },
    ],
  },
  {
    taskId: "generate_cpu_profile",
    title: "CPU profile",
    description:
      "where the compiler itself spends its time (a critical tool for identifying bottlenecks)",
    opens: [{ title: "SpeedScope", to: "/speedscope" }],
  },
  {
    taskId: "generate_analyze_trace",
    title: "hot spots, limits and duplicates",
    description:
      "the code that's slow to check, where the compiler gave up, packages that are in there more than once, and events that never ended",
    waitsFor: "the trace",
    opens: [
      { title: "Findings", to: "/findings" },
      { title: "Treemap", to: "/treemap" },
    ],
  },
  {
    taskId: "generate_type_graph",
    title: "type graph",
    description:
      "all types and how they're related, to see what depends on what",
    waitsFor: "the types",
    opens: [{ title: "Type Graph", to: "/type-graph" }],
  },
];

const Task = ({
  task: { taskId, title, description, waitsFor, opens },
  now,
}: {
  task: (typeof tasks)[number];
  now: number;
}) => {
  const { data: progress } = useTaskProgress(taskId);
  const isDone = progress?.done === true;
  const isRunning = progress !== null && progress !== undefined && !isDone;

  return (
    <Stack
      component="li"
      direction="row"
      sx={{
        gap: 2,
        alignItems: "center",
        px: 2,
        py: 1.75,
        borderBottom: 1,
        borderColor: "divider",
        position: "relative",
        ...(isRunning && {
          background: "linear-gradient(90deg, #A31D0E45, transparent 70%)",
          boxShadow: `inset 3px 0 ${heat.high}`,
        }),
      }}
    >
      <Box sx={{ width: 24, flexShrink: 0, display: "flex" }}>
        {isDone ? (
          <Done color="success" />
        ) : isRunning ? (
          <CircularProgress size={20} />
        ) : null}
      </Box>
      <Box sx={{ flexGrow: 1, minWidth: 0 }}>
        <Typography
          variant="h5"
          component="h2"
          color={isDone || isRunning ? "textPrimary" : "textSecondary"}
        >
          {title}
        </Typography>
        <Typography variant="body2" color="textSecondary">
          {description}
        </Typography>
      </Box>
      <Typography
        variant="body2"
        color="textSecondary"
        sx={{ width: 190, flexShrink: 0 }}
      >
        opens{" "}
        {opens.map(({ title, to }, index) => (
          <span key={to}>
            {index > 0 && ", "}
            {isDone ? <PageLink to={to}>{title}</PageLink> : title}
          </span>
        ))}
      </Typography>
      <Box
        sx={{
          ...headingStyles,
          width: 130,
          flexShrink: 0,
          textAlign: "right",
          fontSize: "1.15rem",
          fontWeight: 600,
          color: isRunning ? "primary.light" : "text.secondary",
        }}
      >
        {isRunning
          ? `${seconds(now - progress.start)} s`
          : isDone
            ? progress.end === undefined
              ? "done"
              : `${((progress.end - progress.start) / 1000).toFixed(1)} s`
            : waitsFor && `waits for ${waitsFor}`}
      </Box>
    </Stack>
  );
};

export const RunningPage = ({ startedAt }: { startedAt: number }) => {
  const { cancel, isStopping } = useRun();
  const { data: tscExample } = useTscExample();
  const { data: projectRoot } = useProjectRoot();
  const now = useNow();

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented) {
        void cancel();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [cancel]);

  return (
    <>
      <Embers />
      <Page width={980} sx={{ position: "relative" }}>
        <Box>
          <Headline>
            running, <Molten>{formatClock(now - startedAt)}</Molten>
          </Headline>
          <Typography color="textSecondary" sx={{ mt: 1 }}>
            the compiler doesn't say how far it is, so there's no percentage.
            you can open each view as soon as it's ready.
          </Typography>
        </Box>
        <Stack component="ul" sx={{ m: 0, p: 0, listStyle: "none" }}>
          {tasks.map(task => (
            <Task key={task.taskId} task={task} now={now} />
          ))}
        </Stack>
        <Box>
          <Button
            variant="outlined"
            size="large"
            startIcon={<Close />}
            loading={isStopping}
            loadingPosition="start"
            onClick={cancel}
          >
            cancel (esc)
          </Button>
        </Box>
        <Stack sx={{ gap: 1 }}>
          <Typography variant="h5" component="h2">
            what's running
          </Typography>
          <Code
            value={processTscExample({ tscExample, projectRoot })}
            copyThisInstead={tscExample}
            lang="bash"
          />
        </Stack>
      </Page>
    </>
  );
};
