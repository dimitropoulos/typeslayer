import { PackageManagerIcon } from "../components/package-manager-icon";
import {
  Grid,
  Page,
  Panel,
  QueryView,
  RangePicker,
  SourcePicker,
} from "../components/page";
import {
  OutcomeList,
  SpreadTile,
  StatTiles,
  SuccessTile,
} from "../components/stats";
import { useSource, useStats } from "../hooks";
import { formatBytes, formatDuration, formatNumber } from "../utils";
import { BiggestPanel, FailuresPanel, OutcomesPanel } from "./shared";

export const ExploreGenerateTracePage = () => (
  <Page
    title="Generating traces"
    actions={
      <>
        <SourcePicker />
        <RangePicker />
      </>
    }
  >
    <QueryView query={useStats("generate-trace", useSource())}>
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
              <OutcomeList
                items={packageManagers.map(item => ({
                  ...item,
                  icon: <PackageManagerIcon packageManager={item.label} />,
                }))}
              />
            </Panel>
          </Grid>
        </>
      )}
    </QueryView>
  </Page>
);
