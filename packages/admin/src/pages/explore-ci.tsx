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
import { SinceNote } from "./explore-cli";
import { ChecksTile, FailuresPanel, OutcomesPanel } from "./shared";

export const ExploreCiPage = () => (
  <Page title="CI" actions={<RangePicker />}>
    <QueryView query={useStats("ci")}>
      {({
        outcomes,
        overTime,
        failures,
        commands,
        versions,
        providers,
        checks,
      }) => {
        const runs = outcomes.success + outcomes.fail;
        const checked = checks.outcomes.success + checks.outcomes.fail;
        return (
          <>
            <StatTiles>
              <StatTile label="commands" value={formatNumber(runs)} />
              <SuccessTile label="commands that worked" outcomes={outcomes} />
              <ChecksTile outcomes={checks.outcomes} />
              <StatTile
                label="checks with a baseline"
                value={formatShare(checks.withBaseline, checked)}
                note={`${formatNumber(checks.withBaseline)} of ${formatNumber(checked)}`}
              />
              <SpreadTile
                label="usual check"
                spread={checks.duration}
                format={formatDuration}
              />
              <SpreadTile
                label="usual number of types"
                spread={checks.typeCount}
                format={formatNumber}
              />
            </StatTiles>
            <SinceNote />
            <OutcomesPanel series={overTime} />
            <Grid>
              <Panel title="which CI" note="of each command.">
                <BarList total={runs} items={providers} />
              </Panel>
              <Panel
                title="limits"
                note="how many checks failed for each of them."
              >
                <BarList total={checked} items={checks.limits} />
              </Panel>
              <Panel
                title="too much work"
                note="how many checks failed because this increased too much."
              >
                <BarList total={checked} items={checks.tooMuch} />
              </Panel>
              <Panel title="commands" note="how often each of them worked.">
                <OutcomeList items={commands} />
              </Panel>
              <FailuresPanel name="cli_command_fail" failures={failures} />
              <Panel title="TypeSlayer versions" note="of each command.">
                <BarList total={runs} items={versions} />
              </Panel>
            </Grid>
          </>
        );
      }}
    </QueryView>
  </Page>
);
