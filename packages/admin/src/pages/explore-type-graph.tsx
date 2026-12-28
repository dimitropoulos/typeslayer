import { BarList } from "../components/bar-list";
import { Grid, Page, Panel, QueryView, RangePicker } from "../components/page";
import { SpreadTile, StatTiles, SuccessTile } from "../components/stats";
import { useStats } from "../hooks";
import { formatDuration, formatNumber } from "../utils";
import { BiggestPanel, FailuresPanel, OutcomesPanel } from "./shared";

export const ExploreTypeGraphPage = () => (
  <Page title="Type graphs" actions={<RangePicker />}>
    <QueryView query={useStats("type-graph")}>
      {({
        outcomes,
        overTime,
        failures,
        duration,
        nodes,
        links,
        linkKinds,
        biggest,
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
              label="Usual number of types"
              spread={nodes}
              format={formatNumber}
            />
            <SpreadTile
              label="Usual number of links"
              spread={links}
              format={formatNumber}
            />
          </StatTiles>
          <OutcomesPanel series={overTime} />
          <Grid>
            <Panel
              title="How types are linked"
              note="All links of all graphs together."
            >
              <BarList
                items={linkKinds}
                total={linkKinds.reduce((sum, { count }) => sum + count, 0)}
              />
            </Panel>
            <BiggestPanel
              title="Biggest graphs"
              name="type_graph_success"
              items={biggest}
            />
            <FailuresPanel name="type_graph_fail" failures={failures} />
          </Grid>
        </>
      )}
    </QueryView>
  </Page>
);
