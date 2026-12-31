import {
  Box,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  Typography,
} from "@mui/material";
import {
  RELEASE_STEPS,
  type Release,
  type ReleaseOutcomes,
  type ReleaseStep,
} from "../../shared/api";
import { BarList } from "../components/bar-list";
import { Page, Panel, QueryView, RangePicker } from "../components/page";
import { StatTile, StatTiles, WarningBadge } from "../components/stats";
import { useStats } from "../hooks";
import { formatNumber, formatShare } from "../utils";
import { EventLink } from "./shared";

const STEPS = Object.keys(RELEASE_STEPS) as ReleaseStep[];

const worseSteps = ({ steps }: Release) =>
  STEPS.filter(step => steps[step]?.isWorse);

const Outcome = ({ outcomes }: { outcomes: ReleaseOutcomes | null }) => {
  if (!outcomes) {
    return <Typography color="textSecondary">–</Typography>;
  }
  const { success, fail, isWorse } = outcomes;
  const share = formatShare(success, success + fail);
  return (
    <Box
      title={`${formatNumber(success)} worked, ${formatNumber(fail)} failed`}
      sx={{ fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}
    >
      {isWorse ? <WarningBadge>{share}, worse</WarningBadge> : share}
      <Typography variant="body2" color="textSecondary">
        of {formatNumber(success + fail)}
      </Typography>
    </Box>
  );
};

export const ExploreReleasesPage = () => (
  <Page title="Releases" actions={<RangePicker />}>
    <QueryView query={useStats("releases")}>
      {({ releases, newFailures }) => {
        const [newest] = releases;
        if (!newest) {
          return <Typography>nothing in this time.</Typography>;
        }
        const worse = worseSteps(newest);
        const sessions = STEPS.reduce((most, step) => {
          const { success = 0, fail = 0 } = newest.steps[step] ?? {};
          return Math.max(most, success + fail);
        }, 0);
        return (
          <>
            <StatTiles>
              <StatTile
                label="the newest"
                value={newest.version}
                note={`first seen on ${new Date(newest.firstSeen).toLocaleDateString("en-US", { month: "long", day: "numeric" })}`}
              />
              <StatTile
                label="is it okay?"
                value={
                  worse.length > 0
                    ? "no"
                    : sessions < 20
                      ? "too early"
                      : "looks like it"
                }
                note={
                  worse.length > 0
                    ? `fails more often than before: ${worse.map(step => RELEASE_STEPS[step]).join(", ")}`
                    : sessions < 20
                      ? "there aren't enough sessions yet to be sure"
                      : "nothing fails clearly more often than before"
                }
              />
              <StatTile
                label="errors that are new"
                value={formatNumber(newFailures.length)}
                note="never seen with an older version, in this time"
              />
            </StatTiles>
            <Panel
              title="what worked in every version"
              note="of the sessions that got to it. a session where something failed counts as failed, however often. it's marked if it's clearly worse than in the version before it, with at least 20 sessions in both."
            >
              <Box sx={{ overflowX: "auto" }}>
                <Table size="small">
                  <TableHead>
                    <TableRow>
                      <TableCell>version</TableCell>
                      {STEPS.map(step => (
                        <TableCell key={step} align="right">
                          {RELEASE_STEPS[step]}
                        </TableCell>
                      ))}
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {releases.map(({ version, steps }) => (
                      <TableRow key={version}>
                        <TableCell component="th" scope="row">
                          {version}
                        </TableCell>
                        {STEPS.map(step => (
                          <TableCell key={step} align="right">
                            <Outcome outcomes={steps[step]} />
                          </TableCell>
                        ))}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </Box>
            </Panel>
            <Panel
              title={`errors that are new in ${newest.version}`}
              note="each one opens its latest example."
            >
              {newFailures.length === 0 ? (
                <Typography>there are none.</Typography>
              ) : (
                <BarList
                  limit={20}
                  items={newFailures.map(
                    ({ label, count, latestId, name }) => ({
                      label,
                      count,
                      content: (
                        <EventLink name={name} id={latestId}>
                          {label}
                        </EventLink>
                      ),
                    }),
                  )}
                />
              )}
            </Panel>
          </>
        );
      }}
    </QueryView>
  </Page>
);
