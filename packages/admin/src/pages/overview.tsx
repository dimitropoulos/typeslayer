import { Grid, Page, Panel, QueryView, RangePicker } from "../components/page";
import { StatTile, StatTiles, SuccessTile } from "../components/stats";
import { TimeChart } from "../components/time-chart";
import { useRange, useStats } from "../hooks";
import { formatNumber, RANGE_LABELS } from "../utils";
import { PlatformsPanel } from "./platforms";
import { FailuresPanel, LAUNCH_KEYS } from "./shared";

export const OverviewPage = () => {
  const query = useStats("overview");
  const range = useRange();

  const compare = (before: number | undefined) =>
    before === undefined
      ? undefined
      : `${formatNumber(before)} in the ${RANGE_LABELS[range]} before`;

  return (
    <Page title="Overview" actions={<RangePicker />}>
      <QueryView query={query}>
        {({
          launches,
          projects,
          previous,
          launchesOverTime,
          generateTrace,
          analyzeTrace,
          typeGraph,
        }) => (
          <>
            <StatTiles>
              <StatTile
                label="Launches"
                value={formatNumber(launches)}
                note={compare(previous?.launches)}
              />
              <StatTile
                label="Projects"
                value={formatNumber(projects)}
                note={compare(previous?.projects)}
              />
              <SuccessTile label="Traces generated" outcomes={generateTrace} />
              <SuccessTile label="Traces analyzed" outcomes={analyzeTrace} />
              <SuccessTile label="Type graphs built" outcomes={typeGraph} />
            </StatTiles>
            <Panel title="Launches">
              <TimeChart series={launchesOverTime} keys={LAUNCH_KEYS} />
            </Panel>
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
};
