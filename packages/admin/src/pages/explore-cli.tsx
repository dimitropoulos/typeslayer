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
import { TOOL_ICONS } from "../event-kinds";
import { useStats } from "../hooks";
import { formatDuration, formatNumber } from "../utils";
import { isCliCommand } from "../../shared/api";
import { groupPlatforms } from "./platforms";
import { ChecksTile, FailuresPanel, OutcomesPanel } from "./shared";

const CommandIcon = ({ command }: { command: string }) => {
  if (!isCliCommand(command)) {
    return null;
  }
  const Icon = TOOL_ICONS[command];
  return <Icon fontSize="small" />;
};

/** Up to 0.3.0 there was nothing to count */
export const SinceNote = () => (
  <Typography variant="body2" color="textSecondary">
    up to version 0.3.0, the command line didn't send anything.
  </Typography>
);

export const ExploreCliPage = () => (
  <Page title="Command line" actions={<RangePicker />}>
    <QueryView query={useStats("cli")}>
      {({
        outcomes,
        overTime,
        failures,
        commands,
        platforms,
        versions,
        benchmarkDuration,
        checks,
      }) => {
        const runs = outcomes.success + outcomes.fail;
        return (
          <>
            <StatTiles>
              <StatTile
                label="commands"
                value={formatNumber(runs)}
                note="without the ones in CI"
              />
              <SuccessTile label="commands that worked" outcomes={outcomes} />
              <SpreadTile
                label="usual benchmark"
                spread={benchmarkDuration}
                format={formatDuration}
              />
              <ChecksTile outcomes={checks.outcomes} />
            </StatTiles>
            <SinceNote />
            <OutcomesPanel series={overTime} />
            <Grid>
              <Panel title="commands" note="how often each of them worked.">
                <OutcomeList
                  items={commands.map(command => ({
                    ...command,
                    icon: <CommandIcon command={command.label} />,
                  }))}
                />
              </Panel>
              <FailuresPanel name="cli_command_fail" failures={failures} />
              <Panel title="operating systems" note="of each command.">
                <BarList
                  total={runs}
                  items={groupPlatforms(
                    platforms,
                    platform => platform.operatingSystem,
                    false,
                  )}
                />
              </Panel>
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
