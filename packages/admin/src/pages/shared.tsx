import { Box, Typography } from "@mui/material";
import type { ReactNode } from "react";
import type {
  BigOne,
  EventName,
  FailureKind,
  Outcome,
  Series,
  Source,
} from "../../shared/api";
import { COLORS } from "../colors";
import { BarList } from "../components/bar-list";
import { TextLink } from "../components/links";
import { Panel } from "../components/page";
import { type ChartKey, TimeChart } from "../components/time-chart";
import { baseName, SOURCE_LABELS } from "../utils";

export const SOURCE_KEYS: ChartKey<Source>[] = [
  { key: "GUI", label: SOURCE_LABELS.GUI, color: COLORS.GUI },
  { key: "MCP", label: SOURCE_LABELS.MCP, color: COLORS.MCP },
];

const OUTCOME_KEYS: ChartKey<Outcome>[] = [
  { key: "success", label: "worked", color: COLORS.success },
  { key: "fail", label: "failed", color: COLORS.fail },
];

export const OutcomesPanel = ({ series }: { series: Series<Outcome> }) => (
  <Panel title="over time">
    <TimeChart series={series} keys={OUTCOME_KEYS} />
  </Panel>
);

const EventLink = ({
  name,
  id,
  children,
}: {
  name: EventName;
  id: number;
  children: ReactNode;
}) => (
  <TextLink
    to="/events/$name/$id"
    params={{ name, id: String(id) }}
    sx={{
      color: "text.primary",
      fontWeight: 400,
      textDecorationColor: theme => theme.palette.text.disabled,
      "&:hover": { textDecorationColor: "currentColor" },
    }}
  >
    {children}
  </TextLink>
);

export const FailuresPanel = ({
  title = "why it failed",
  name,
  failures,
  limit = 12,
}: {
  title?: string;
  limit?: number;
  name: EventName;
  failures: FailureKind[];
}) => (
  <Panel title={title} note="each one opens its latest example.">
    {failures.length === 0 ? (
      <Typography>nothing failed.</Typography>
    ) : (
      <BarList
        limit={limit}
        total={failures.reduce((sum, { count }) => sum + count, 0)}
        items={failures.map(({ label, count, latestId }) => ({
          label,
          count,
          content: (
            <EventLink name={name} id={latestId}>
              {label}
            </EventLink>
          ),
        }))}
      />
    )}
  </Panel>
);

export const BiggestPanel = ({
  title,
  name,
  items,
}: {
  title: string;
  name: EventName;
  items: BigOne[];
}) => (
  <Panel title={title} note="only the biggest one of each project.">
    <BarList
      items={items.map(({ id, projectRoot, value }) => ({
        label: String(id),
        count: value,
        content: (
          <Box title={projectRoot ?? undefined}>
            <EventLink name={name} id={id}>
              {projectRoot ? baseName(projectRoot) : "unknown project"}
            </EventLink>
          </Box>
        ),
      }))}
    />
  </Panel>
);
