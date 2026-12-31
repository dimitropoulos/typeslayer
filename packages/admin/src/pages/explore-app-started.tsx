import { BarList } from "../components/bar-list";
import { Grid, Page, Panel, QueryView, RangePicker } from "../components/page";
import { StatTile, StatTiles } from "../components/stats";
import { TimeChart } from "../components/time-chart";
import { useStats } from "../hooks";
import { formatNumber, formatShare } from "../utils";
import { groupPlatforms, PlatformsPanel } from "./platforms";
import { APP_SOURCE_KEYS } from "./shared";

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
          </StatTiles>
          <Panel title="over time">
            <TimeChart series={overTime} keys={APP_SOURCE_KEYS} />
          </Panel>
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
