import type { ChannelGroup } from "../../shared/api";
import { GROUP_COLORS } from "../colors";
import { BarList } from "../components/bar-list";
import { Grid, Panel, QueryView } from "../components/page";
import { type ChartKey, TimeChart } from "../components/time-chart";
import { useVisits } from "../hooks";
import { CHANNEL_LABELS, FilterPanel, WebsitePage } from "./website-shared";

const KEYS: ChartKey<ChannelGroup>[] = [
  { key: "links", label: "links from somewhere", color: GROUP_COLORS.first },
  { key: "search", label: "search engines", color: GROUP_COLORS.second },
  { key: "ai", label: "AI chats", color: GROUP_COLORS.third },
  { key: "direct", label: "direct or unknown", color: GROUP_COLORS.rest },
];

export const WebsiteSourcesPage = () => (
  <WebsitePage title="Where visits come from">
    <QueryView query={useVisits("sources")}>
      {({
        visits,
        channels,
        overTime,
        referrers,
        referrerPages,
        campaigns,
        landings,
      }) => (
        <>
          <Panel title="over time" note="visits, by what they began with.">
            <TimeChart series={overTime} keys={KEYS} />
          </Panel>
          <Grid>
            <Panel
              title="kinds"
              note="direct is also every app and website that doesn't say where a link was."
            >
              <BarList
                total={visits}
                items={channels.map(({ channel, count }) => ({
                  label: CHANNEL_LABELS[channel],
                  count,
                }))}
              />
            </Panel>
            <FilterPanel
              title="websites"
              dimension="referrer_host"
              items={referrers}
              total={visits}
            />
            <Panel
              title="exact pages"
              note="most websites only say who they are, and not which page it was."
            >
              <BarList items={referrerPages} isExpandable total={visits} />
            </Panel>
            <Panel
              title="what they came for"
              note="the first page, for each website or campaign."
            >
              <BarList
                isExpandable
                total={visits}
                items={landings.map(({ referrer, path, count }) => ({
                  label: `${referrer} → ${path}`,
                  count,
                }))}
              />
            </Panel>
            <FilterPanel
              title="campaign sources"
              note="utm_source or ref in the link."
              dimension="utm_source"
              items={campaigns.utm_source}
            />
            <FilterPanel
              title="campaign mediums"
              note="utm_medium in the link."
              dimension="utm_medium"
              items={campaigns.utm_medium}
            />
            <FilterPanel
              title="campaigns"
              note="utm_campaign in the link."
              dimension="utm_campaign"
              items={campaigns.utm_campaign}
            />
          </Grid>
        </>
      )}
    </QueryView>
  </WebsitePage>
);
