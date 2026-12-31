import type { Dimension, Tally, VisitVisitors } from "../../shared/api";
import { BarList } from "../components/bar-list";
import { Grid, Panel, QueryView } from "../components/page";
import { useVisits } from "../hooks";
import { FilterPanel, WebsitePage } from "./website-shared";

const PANELS: {
  title: string;
  note?: string;
  dimension?: Dimension;
  itemsOf: (visitors: VisitVisitors) => Tally[];
}[] = [
  {
    title: "countries",
    dimension: "country",
    itemsOf: ({ countries }) => countries,
  },
  {
    title: "cities",
    note: "a guess from their address, and often only the nearest big one.",
    dimension: "city",
    itemsOf: ({ cities }) => cities,
  },
  {
    title: "networks",
    note: "who gives them their internet. for some, that's the company they work at.",
    dimension: "network",
    itemsOf: ({ networks }) => networks,
  },
  {
    title: "languages",
    note: "the first one that their browser asks for.",
    dimension: "language",
    itemsOf: ({ languages }) => languages,
  },
  {
    title: "browsers",
    dimension: "browser",
    itemsOf: ({ browsers }) => browsers,
  },
  { title: "versions of browsers", itemsOf: ({ versions }) => versions },
  {
    title: "operating systems",
    dimension: "os",
    itemsOf: ({ systems }) => systems,
  },
  { title: "devices", dimension: "device", itemsOf: ({ devices }) => devices },
  {
    title: "data centers",
    note: "the one of Cloudflare that answered, named after its airport.",
    itemsOf: ({ colos }) => colos,
  },
];

export const WebsiteVisitorsPage = () => (
  <WebsitePage title="Visitors of the website">
    <QueryView query={useVisits("visitors")}>
      {visitors => (
        <Grid>
          {PANELS.map(({ title, note, dimension, itemsOf }) => {
            const list = {
              items: itemsOf(visitors),
              total: visitors.visitors,
            };
            return dimension ? (
              <FilterPanel
                key={title}
                title={title}
                note={note}
                dimension={dimension}
                {...list}
              />
            ) : (
              <Panel key={title} title={title} note={note}>
                <BarList isExpandable {...list} />
              </Panel>
            );
          })}
        </Grid>
      )}
    </QueryView>
  </WebsitePage>
);
