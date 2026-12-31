import { Box, Stack } from "@mui/material";
import type { ReactNode } from "react";
import type { AppSource, Outcomes, Source, Usage } from "../../shared/api";
import { COLORS } from "../colors";
import { Grid, Page, Panel, QueryView, RangePicker } from "../components/page";
import { StatTile, StatTiles, SuccessTile } from "../components/stats";
import { TimeChart } from "../components/time-chart";
import { useRange, useStats } from "../hooks";
import { formatNumber, RANGE_LABELS, SOURCE_LABELS } from "../utils";
import { PlatformsPanel } from "./platforms";
import { ChecksTile, FailuresPanel, SOURCE_KEYS } from "./shared";

const SourcePanel = ({
  source,
  children,
}: {
  source: Source;
  children: ReactNode;
}) => (
  <Panel
    title={
      <Stack direction="row" sx={{ gap: 1, alignItems: "center" }}>
        <Box sx={{ width: 12, height: 12, backgroundColor: COLORS[source] }} />
        {SOURCE_LABELS[source]}
      </Stack>
    }
  >
    <StatTiles>{children}</StatTiles>
  </Panel>
);

const Before = ({ count }: { count: number | undefined }) => {
  const range = useRange();
  return count === undefined ? null : (
    <div>
      {formatNumber(count)} in the {RANGE_LABELS[range]} before
    </div>
  );
};

/** What was done in the app, or through MCP. They have the same tiles, to compare them. */
const UsagePanel = ({
  source,
  usage: { launches, used, projects, traces },
  before,
  children,
}: {
  source: AppSource;
  usage: Usage;
  before: number | undefined;
  children: ReactNode;
}) => (
  <SourcePanel source={source}>
    <StatTile
      label="sessions that used it"
      value={formatNumber(used)}
      note={
        <>
          of the {formatNumber(launches)} where it was started
          <Before count={before} />
        </>
      }
    />
    <StatTile label="projects" value={formatNumber(projects)} />
    <SuccessTile label="traces generated" outcomes={traces} />
    {children}
  </SourcePanel>
);

/** How many commands ran */
const RunsTile = ({
  outcomes: { success, fail },
  before,
}: {
  outcomes: Outcomes;
  before: number | undefined;
}) => (
  <StatTile
    label="commands"
    value={formatNumber(success + fail)}
    note={<Before count={before} />}
  />
);

export const OverviewPage = () => (
  <Page title="Overview" actions={<RangePicker />}>
    <QueryView query={useStats("overview")}>
      {({
        usage,
        previouslyUsed,
        usedOverTime,
        analyzeTrace,
        typeGraph,
        toolCalls,
        commands,
        checks,
      }) => (
        <>
          <Panel
            title="sessions that used it"
            note="something was done: a trace, an analysis, a type graph, an MCP tool call or a command. just starting it doesn't count, because agents start the MCP server with every session."
          >
            <TimeChart series={usedOverTime} keys={SOURCE_KEYS} />
          </Panel>
          <Grid min={480}>
            <UsagePanel
              source="GUI"
              usage={usage.GUI}
              before={previouslyUsed?.GUI}
            >
              <SuccessTile label="traces analyzed" outcomes={analyzeTrace} />
              <SuccessTile label="type graphs built" outcomes={typeGraph} />
            </UsagePanel>
            <UsagePanel
              source="MCP"
              usage={usage.MCP}
              before={previouslyUsed?.MCP}
            >
              <SuccessTile label="tool calls" outcomes={toolCalls} />
            </UsagePanel>
            <SourcePanel source="CLI">
              <RunsTile outcomes={commands.CLI} before={previouslyUsed?.CLI} />
              <SuccessTile
                label="commands that worked"
                outcomes={commands.CLI}
              />
            </SourcePanel>
            <SourcePanel source="CI">
              <RunsTile outcomes={commands.CI} before={previouslyUsed?.CI} />
              <SuccessTile
                label="commands that worked"
                outcomes={commands.CI}
              />
              <ChecksTile outcomes={checks} />
            </SourcePanel>
          </Grid>
        </>
      )}
    </QueryView>
    <Grid>
      <QueryView query={useStats("generate-trace")}>
        {({ failures }) => (
          <FailuresPanel
            title="why generating traces failed"
            name="generate_trace_fail"
            failures={failures}
            limit={6}
          />
        )}
      </QueryView>
      <QueryView query={useStats("app-started")}>
        {({ projects, platforms }) => (
          <PlatformsPanel projects={projects} platforms={platforms} />
        )}
      </QueryView>
    </Grid>
  </Page>
);
