import { Typography } from "@mui/material";
import { BarList } from "../components/bar-list";
import { Grid, Page, Panel, QueryView, RangePicker } from "../components/page";
import {
  OutcomeList,
  SpreadTile,
  StatTile,
  StatTiles,
  SuccessTile,
} from "../components/stats";
import { useStats } from "../hooks";
import { formatDuration, formatNumber, formatShare } from "../utils";
import { FailuresPanel, OutcomesPanel } from "./shared";

export const ExploreMcpPage = () => (
  <Page title="MCP tool calls" actions={<RangePicker />}>
    <QueryView query={useStats("mcp")}>
      {({
        launches,
        used,
        outcomes,
        overTime,
        failures,
        tools,
        clients,
        benchmarkDuration,
        compared,
      }) => (
        <>
          <StatTiles>
            <StatTile
              label="sessions that used it"
              value={formatNumber(used)}
              note={`of the ${formatNumber(launches)} where it was started`}
            />
            <SuccessTile label="tool calls that worked" outcomes={outcomes} />
            <SpreadTile
              label="usual benchmark"
              spread={benchmarkDuration}
              format={formatDuration}
            />
            <StatTile
              label="sessions that made it faster"
              value={formatShare(compared.faster, compared.sessions)}
              note={
                compared.sessions === 0
                  ? "nobody benchmarked twice"
                  : `${formatNumber(compared.faster)} of the ${formatNumber(compared.sessions)} that benchmarked again`
              }
            />
            <StatTile
              label="usual improvement"
              value={
                compared.medianGain === null
                  ? "–"
                  : `${Math.round(compared.medianGain * 100)}%`
              }
              note="less time to check, if it got faster"
            />
          </StatTiles>
          <Typography variant="body2" color="textSecondary">
            up to version 0.1.32, TypeSlayer only recorded that the MCP server
            was started, and not what it was used for.
          </Typography>
          <OutcomesPanel series={overTime} />
          <Grid>
            <Panel title="tools" note="how often each of them worked.">
              <OutcomeList items={tools} />
            </Panel>
            <Panel title="clients" note="sessions that used it.">
              <BarList items={clients} />
            </Panel>
            <FailuresPanel name="mcp_tool_call_fail" failures={failures} />
          </Grid>
        </>
      )}
    </QueryView>
  </Page>
);
