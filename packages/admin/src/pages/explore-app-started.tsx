import type { ReactNode } from "react";
import type { Tally } from "../../shared/api";
import { BarList } from "../components/bar-list";
import { Typography } from "@mui/material";
import { Grid, Page, Panel, QueryView, RangePicker } from "../components/page";
import { StatTile, StatTiles, SuccessTile } from "../components/stats";
import { TimeChart } from "../components/time-chart";
import { useStats } from "../hooks";
import { formatNumber, formatShare } from "../utils";
import { groupPlatforms, PlatformsPanel } from "./platforms";
import { APP_SOURCE_KEYS, FailuresPanel } from "./shared";

const FailedPanel = ({
  title,
  items,
}: {
  title: string;
  items: (Tally & { icon?: ReactNode })[];
}) => (
  <Panel title={title}>
    {items.length === 0 ? (
      <Typography>nothing failed.</Typography>
    ) : (
      <BarList
        total={items.reduce((sum, { count }) => sum + count, 0)}
        items={items}
      />
    )}
  </Panel>
);

export const ExploreAppStartedPage = () => (
  <Page title="App launches" actions={<RangePicker />}>
    <QueryView query={useStats("app-started")}>
      {({
        launches: { GUI, MCP },
        openedByMcp,
        projects,
        firstOpens,
        overTime,
        platforms,
        versions,
        editors,
        compilers,
        failed,
      }) => (
        <>
          <StatTiles>
            <StatTile
              label="app launches"
              value={formatNumber(GUI)}
              note={
                openedByMcp > 0
                  ? `${formatNumber(openedByMcp)} by an agent`
                  : undefined
              }
            />
            <StatTile
              label="MCP server launches"
              value={formatNumber(MCP)}
              note="agents start it with every session"
            />
            <StatTile label="projects" value={formatNumber(projects)} />
            <StatTile
              label="first opens"
              value={formatNumber(firstOpens)}
              note={`${formatShare(firstOpens, GUI)} of the app launches`}
            />
            <SuccessTile
              label="app launches that worked"
              outcomes={failed.outcomes.GUI}
            />
            <SuccessTile
              label="MCP server launches that worked"
              outcomes={failed.outcomes.MCP}
            />
          </StatTiles>
          <Typography variant="body2" color="textSecondary">
            up to version 0.3.0 we didn't hear about launches that failed, so
            how many worked is only about the versions after that.
          </Typography>
          <Panel title="over time">
            <TimeChart series={overTime} keys={APP_SOURCE_KEYS} />
          </Panel>
          <Panel title="failed launches over time">
            <TimeChart series={failed.overTime} keys={APP_SOURCE_KEYS} />
          </Panel>
          <Grid>
            <FailuresPanel name="app_started_fail" failures={failed.reasons} />
            <FailedPanel title="how far they got" items={failed.stages} />
            <FailedPanel
              title="where they failed"
              items={groupPlatforms(
                failed.platforms,
                platform => platform.name,
                true,
              )}
            />
            <FailedPanel title="versions that failed" items={failed.versions} />
          </Grid>
          <Grid>
            <PlatformsPanel projects={projects} platforms={platforms} />
            <Panel title="operating system versions">
              <BarList
                total={projects}
                items={groupPlatforms(
                  platforms,
                  platform => platform.name,
                  true,
                )}
              />
            </Panel>
            <Panel title="TypeSlayer versions">
              <BarList total={projects} items={versions} />
            </Panel>
            <Panel title="editors">
              <BarList total={projects} items={editors} />
            </Panel>
            <Panel title="TypeScript compilers">
              <BarList total={projects} items={compilers} />
            </Panel>
          </Grid>
        </>
      )}
    </QueryView>
  </Page>
);
