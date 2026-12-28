import { BarList } from "../components/bar-list";
import { Grid, Page, Panel, QueryView, RangePicker } from "../components/page";
import {
  SpreadTile,
  StatTile,
  StatTiles,
  SuccessTile,
} from "../components/stats";
import { useStats } from "../hooks";
import { formatDuration, formatNumber, formatShare } from "../utils";
import { FailuresPanel, OutcomesPanel } from "./shared";

export const ExploreAnalyzeTracePage = () => (
  <Page title="Analyzing traces" actions={<RangePicker />}>
    <QueryView query={useStats("analyze-trace")}>
      {({
        outcomes,
        overTime,
        failures,
        duration,
        files,
        withHotspots,
        withDuplicatePackages,
        depthLimits,
      }) => (
        <>
          <StatTiles>
            <SuccessTile label="Worked" outcomes={outcomes} />
            <SpreadTile
              label="Usual duration"
              spread={duration}
              format={formatDuration}
            />
            <SpreadTile
              label="Usual number of files"
              spread={files}
              format={formatNumber}
            />
            <StatTile
              label="With hotspots"
              value={formatShare(withHotspots, outcomes.success)}
              note={`${formatNumber(withHotspots)} traces`}
            />
            <StatTile
              label="With duplicate packages"
              value={formatShare(withDuplicatePackages, outcomes.success)}
              note={`${formatNumber(withDuplicatePackages)} traces`}
            />
          </StatTiles>
          <OutcomesPanel series={overTime} />
          <Grid>
            <Panel
              title="TypeScript's limits"
              note="How many traces ran into each of them."
            >
              <BarList total={outcomes.success} items={depthLimits} />
            </Panel>
            <FailuresPanel name="analyze_trace_fail" failures={failures} />
          </Grid>
        </>
      )}
    </QueryView>
  </Page>
);
