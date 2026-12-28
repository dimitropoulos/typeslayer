import { Box, Stack, Typography } from "@mui/material";
import { PackageManagerIcon } from "../components/package-manager-icon";
import { Grid, Page, Panel, QueryView, RangePicker } from "../components/page";
import {
  OutcomeBar,
  SpreadTile,
  StatTiles,
  SuccessTile,
} from "../components/stats";
import { useStats } from "../hooks";
import {
  formatBytes,
  formatDuration,
  formatNumber,
  formatShare,
} from "../utils";
import { BiggestPanel, FailuresPanel, OutcomesPanel } from "./shared";

export const ExploreGenerateTracePage = () => (
  <Page title="Generating traces" actions={<RangePicker />}>
    <QueryView query={useStats("generate-trace")}>
      {({
        outcomes,
        overTime,
        failures,
        packageManagers,
        duration,
        typeCount,
        traceSize,
        typesSize,
        mostTypes,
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
              spread={typeCount}
              format={formatNumber}
            />
            <SpreadTile
              label="Usual trace.json"
              spread={traceSize}
              format={formatBytes}
            />
            <SpreadTile
              label="Usual types.json"
              spread={typesSize}
              format={formatBytes}
            />
          </StatTiles>
          <OutcomesPanel series={overTime} />
          <Grid>
            <FailuresPanel name="generate_trace_fail" failures={failures} />
            <BiggestPanel
              title="Most types"
              name="generate_trace_success"
              items={mostTypes}
            />
            <Panel
              title="Package managers"
              note="How often it worked with each of them."
            >
              <Stack sx={{ gap: 1.5 }}>
                {packageManagers.map(({ label, success, fail }) => (
                  <Box key={label}>
                    <Stack
                      direction="row"
                      sx={{ gap: 1, alignItems: "center", mb: 0.5 }}
                    >
                      <PackageManagerIcon packageManager={label} />
                      <Typography sx={{ flexGrow: 1 }}>{label}</Typography>
                      <Typography variant="body2" color="textSecondary">
                        {formatNumber(success)} of{" "}
                        {formatNumber(success + fail)}
                      </Typography>
                      <Typography sx={{ minWidth: 44, textAlign: "right" }}>
                        {formatShare(success, success + fail)}
                      </Typography>
                    </Stack>
                    <OutcomeBar success={success} fail={fail} />
                  </Box>
                ))}
              </Stack>
            </Panel>
          </Grid>
        </>
      )}
    </QueryView>
  </Page>
);
