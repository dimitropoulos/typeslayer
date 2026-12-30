import { Typography } from "@mui/material";
import { GROUP_COLORS } from "../colors";
import { BarList } from "../components/bar-list";
import { Grid, Panel, QueryView } from "../components/page";
import { TimeChart } from "../components/time-chart";
import { useVisits } from "../hooks";
import { formatAgo, formatNumber } from "../utils";
import {
  BOT_KIND_LABELS,
  FilterLink,
  FilterPanel,
  WebsitePage,
} from "./website-shared";

export const WebsiteBotsPage = () => (
  <WebsitePage title="Bots and AI agents">
    <QueryView query={useVisits("bots")}>
      {({ views, kinds, overTime, bots, pages, aiPages, files }) => (
        <>
          <Panel title="over time" note={`${formatNumber(views)} views.`}>
            <TimeChart
              series={overTime}
              keys={[
                {
                  key: "answers",
                  label: BOT_KIND_LABELS["ai-answers"],
                  color: GROUP_COLORS.first,
                },
                {
                  key: "training",
                  label: BOT_KIND_LABELS["ai-training"],
                  color: GROUP_COLORS.second,
                },
                {
                  key: "search",
                  label: BOT_KIND_LABELS.search,
                  color: GROUP_COLORS.third,
                },
                {
                  key: "rest",
                  label: "everything else",
                  color: GROUP_COLORS.rest,
                },
              ]}
            />
          </Panel>
          <Grid>
            <FilterPanel
              title="what they're for"
              dimension="bot_kind"
              total={views}
              items={kinds.map(({ kind, count }) => ({ label: kind, count }))}
            />
            <Panel title="who they are" note="with when they were last here.">
              <BarList
                isExpandable
                total={views}
                items={bots.map(({ bot, kind, count, lastTime }) => ({
                  label: `${bot} ${kind}`,
                  count,
                  content: (
                    <>
                      <FilterLink dimension="bot" value={bot} />{" "}
                      <Typography
                        component="span"
                        variant="body2"
                        color="textSecondary"
                      >
                        {formatAgo(lastTime)}
                      </Typography>
                    </>
                  ),
                }))}
              />
            </Panel>
            <FilterPanel
              title="what AI reads"
              note="to answer a question or to train a model."
              dimension="path"
              items={aiPages}
            />
            <FilterPanel
              title="what all of them read"
              dimension="path"
              items={pages}
              total={views}
            />
            <Panel
              title="files for bots"
              note="who looked at robots.txt, the sitemap, and llms.txt."
            >
              <BarList
                isExpandable
                items={files.map(({ path, bot, count }) => ({
                  label: `${path}, ${bot}`,
                  count,
                }))}
              />
            </Panel>
          </Grid>
          <Typography variant="body2" color="textSecondary">
            bots say who they are, and nobody checks if that's true.
          </Typography>
        </>
      )}
    </QueryView>
  </WebsitePage>
);
