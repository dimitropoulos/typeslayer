import { Typography } from "@mui/material";
import type { VisitCounts } from "../../shared/api";
import { COLORS } from "../colors";
import { BarList } from "../components/bar-list";
import { TextLink } from "../components/links";
import { Grid, Panel, QueryView } from "../components/page";
import { SpreadTile, StatTile, StatTiles } from "../components/stats";
import { TimeChart } from "../components/time-chart";
import { useFilters, useRange, useVisits } from "../hooks";
import {
  formatDuration,
  formatNumber,
  formatShare,
  RANGE_LABELS,
} from "../utils";
import { FilterPanel, WebsitePage } from "./website-shared";

/** Compared with the equally long time before it */
const Change = ({
  counts,
  previous,
  of,
}: {
  counts: VisitCounts;
  previous: VisitCounts | null;
  of: (counts: VisitCounts) => number;
}) => {
  const range = useRange();
  if (!previous) {
    return null;
  }
  const before = of(previous);
  if (before === 0) {
    return `none in the ${RANGE_LABELS[range]} before`;
  }
  const change = Math.round((of(counts) / before - 1) * 100);
  return `${change > 0 ? "+" : ""}${change}% from ${formatNumber(before)} before`;
};

const perVisit = ({ views, visits }: VisitCounts) =>
  visits === 0 ? "–" : (views / visits).toFixed(1);

export const WebsiteOverviewPage = () => {
  const filters = useFilters();
  return (
    <WebsitePage title="Website">
      <QueryView query={useVisits("overview")}>
        {({
          counts,
          previous,
          length,
          duration,
          notFound,
          bots,
          overTime,
          now,
          hours,
          pages,
          sources,
          countries,
        }) => (
          <>
            <StatTiles>
              <StatTile
                label="right now"
                value={formatNumber(now)}
                note="visitors in the last 30 minutes, on any page"
              />
              <StatTile
                label="visitors"
                value={formatNumber(counts.visitors)}
                note={
                  <Change
                    counts={counts}
                    previous={previous}
                    of={({ visitors }) => visitors}
                  />
                }
              />
              <StatTile
                label="visits"
                value={formatNumber(counts.visits)}
                note={
                  <Change
                    counts={counts}
                    previous={previous}
                    of={({ visits }) => visits}
                  />
                }
              />
              <StatTile
                label="views"
                value={formatNumber(counts.views)}
                note={
                  <Change
                    counts={counts}
                    previous={previous}
                    of={({ views }) => views}
                  />
                }
              />
              <StatTile
                label="pages in a visit"
                value={perVisit(counts)}
                note={previous && `${perVisit(previous)} before`}
              />
              <StatTile
                label="left after one page"
                value={formatShare(counts.bounces, counts.visits)}
                note={
                  previous &&
                  `${formatShare(previous.bounces, previous.visits)} before`
                }
              />
              <SpreadTile
                label="usual visit"
                spread={length}
                format={formatDuration}
              />
              <SpreadTile
                label="time to answer"
                spread={duration}
                format={formatDuration}
              />
              <StatTile
                label="pages that don't exist"
                value={formatNumber(notFound)}
                note={
                  <TextLink to="/website/pages" search={filters}>
                    which ones
                  </TextLink>
                }
              />
              <StatTile
                label="views by bots"
                value={formatNumber(bots)}
                note={
                  <TextLink to="/website/bots" search={filters}>
                    which ones
                  </TextLink>
                }
              />
            </StatTiles>
            <Grid min={420}>
              <Panel title="visitors">
                <TimeChart
                  series={overTime}
                  keys={[
                    { key: "visitors", label: "visitors", color: COLORS.GUI },
                  ]}
                />
              </Panel>
              <Panel title="views">
                <TimeChart
                  series={overTime}
                  keys={[{ key: "views", label: "views", color: COLORS.GUI }]}
                />
              </Panel>
            </Grid>
            <Panel title="views in the last 24 hours">
              <TimeChart
                series={hours}
                keys={[{ key: "views", label: "views", color: COLORS.GUI }]}
              />
            </Panel>
            <Grid>
              <FilterPanel
                title="pages"
                note="views"
                dimension="path"
                items={pages}
                total={counts.views}
              />
              <Panel title="where visits come from" note="visits">
                <BarList items={sources} isExpandable total={counts.visits} />
              </Panel>
              <FilterPanel
                title="countries"
                note="visitors"
                dimension="country"
                items={countries}
                total={counts.visitors}
              />
            </Grid>
            <Panel title="what these numbers mean">
              <Typography component="div" variant="body2" color="textSecondary">
                the server counts these itself. there's no script on the
                website, no cookie, and no address of anybody gets stored. so a{" "}
                <b>visitor</b> is a browser on one day: somebody who comes back
                tomorrow is a new one, and a whole office with the same browser
                can be only one. a <b>visit</b> ends after 30 minutes without
                another page, and how long somebody read the last one can't be
                known. bots aren't in any of these, except for the ones that
                pretend well enough. days are in UTC.
              </Typography>
            </Panel>
          </>
        )}
      </QueryView>
    </WebsitePage>
  );
};
