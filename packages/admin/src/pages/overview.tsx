import { Box, Stack } from "@mui/material";
import type { ReactNode } from "react";
import type { Source, Usage } from "../../shared/api";
import { COLORS } from "../colors";
import { Grid, Page, Panel, QueryView, RangePicker } from "../components/page";
import { StatTile, StatTiles, SuccessTile } from "../components/stats";
import { TimeChart } from "../components/time-chart";
import { useRange, useStats } from "../hooks";
import { formatNumber, RANGE_LABELS, SOURCE_LABELS } from "../utils";
import { PlatformsPanel } from "./platforms";
import { FailuresPanel, SOURCE_KEYS } from "./shared";

/** What was done in the app, or through MCP. They have the same tiles, to compare them. */
const UsagePanel = ({
  source,
  usage: { launches, used, projects, traces },
  before,
  children,
}: {
  source: Source;
  usage: Usage;
  before: number | undefined;
  children: ReactNode;
}) => {
  const range = useRange();
  return (
    <Panel
      title={
        <Stack direction="row" sx={{ gap: 1, alignItems: "center" }}>
          <Box
            sx={{ width: 12, height: 12, backgroundColor: COLORS[source] }}
          />
          {SOURCE_LABELS[source]}
        </Stack>
      }
    >
      <StatTiles>
        <StatTile
          label="Sessions that used it"
          value={formatNumber(used)}
          note={
            <>
              of the {formatNumber(launches)} where it was started
              {before !== undefined && (
                <div>
                  {formatNumber(before)} in the {RANGE_LABELS[range]} before
                </div>
              )}
            </>
          }
        />
        <StatTile label="Projects" value={formatNumber(projects)} />
        <SuccessTile label="Traces generated" outcomes={traces} />
        {children}
      </StatTiles>
    </Panel>
  );
};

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
      }) => (
        <>
          <Panel
            title="Sessions that used it"
            note="Something was done: a trace, an analysis, a type graph or an MCP tool call. Just starting it doesn't count, because agents start the MCP server with every session."
          >
            <TimeChart series={usedOverTime} keys={SOURCE_KEYS} />
          </Panel>
          <Grid min={480}>
            <UsagePanel
              source="GUI"
              usage={usage.GUI}
              before={previouslyUsed?.GUI}
            >
              <SuccessTile label="Traces analyzed" outcomes={analyzeTrace} />
              <SuccessTile label="Type graphs built" outcomes={typeGraph} />
            </UsagePanel>
            <UsagePanel
              source="MCP"
              usage={usage.MCP}
              before={previouslyUsed?.MCP}
            >
              <SuccessTile label="Tool calls" outcomes={toolCalls} />
            </UsagePanel>
          </Grid>
        </>
      )}
    </QueryView>
    <Grid>
      <QueryView query={useStats("generate-trace")}>
        {({ failures }) => (
          <FailuresPanel
            title="Why generating traces failed"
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
