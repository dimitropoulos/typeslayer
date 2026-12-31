import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
} from "@mui/material";
import type { PageVisits } from "../../shared/api";
import { BarList } from "../components/bar-list";
import { Grid, Panel, QueryView } from "../components/page";
import { useVisits } from "../hooks";
import { formatNumber, formatShare } from "../utils";
import { FilterLink, FilterPanel, WebsitePage, Wide } from "./website-shared";

const COLUMNS: { label: string; valueOf: (page: PageVisits) => string }[] = [
  { label: "views", valueOf: ({ views }) => formatNumber(views) },
  { label: "visitors", valueOf: ({ visitors }) => formatNumber(visitors) },
  {
    label: "visits began here",
    valueOf: ({ entries }) => formatNumber(entries),
  },
  {
    label: "and ended here too",
    valueOf: ({ entries, bounces }) => formatShare(bounces, entries),
  },
  { label: "visits ended here", valueOf: ({ exits }) => formatNumber(exits) },
  {
    label: "of its views",
    valueOf: ({ exits, views }) => formatShare(exits, views),
  },
];

const tallyOf = (pages: PageVisits[], key: "entries" | "exits") =>
  pages
    .map(page => ({ label: page.path, count: page[key] }))
    .filter(({ count }) => count > 0)
    .sort((a, b) => b.count - a.count);

export const WebsitePagesPage = () => (
  <WebsitePage title="Pages of the website">
    <QueryView query={useVisits("pages")}>
      {({ pages, steps, notFound }) => (
        <>
          <Panel title="every page">
            <Wide>
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell>page</TableCell>
                    {COLUMNS.map(({ label }) => (
                      <TableCell key={label} align="right">
                        {label}
                      </TableCell>
                    ))}
                  </TableRow>
                </TableHead>
                <TableBody>
                  {pages.map(page => (
                    <TableRow key={page.path}>
                      <TableCell>
                        <FilterLink dimension="path" value={page.path} />
                      </TableCell>
                      {COLUMNS.map(({ label, valueOf }) => (
                        <TableCell
                          key={label}
                          align="right"
                          sx={{ fontVariantNumeric: "tabular-nums" }}
                        >
                          {valueOf(page)}
                        </TableCell>
                      ))}
                    </TableRow>
                  ))}
                  {pages.length === 0 && (
                    <TableRow>
                      <TableCell colSpan={COLUMNS.length + 1}>
                        nothing in this time.
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </Wide>
          </Panel>
          <Grid>
            <FilterPanel
              title="where visits begin"
              dimension="path"
              items={tallyOf(pages, "entries")}
            />
            <FilterPanel
              title="where visits end"
              dimension="path"
              items={tallyOf(pages, "exits")}
            />
            <Panel title="where they go next" note="from page to page.">
              <BarList
                isExpandable
                items={steps.map(({ from, to, count }) => ({
                  label: `${from} → ${to}`,
                  count,
                }))}
              />
            </Panel>
            <Panel
              title="pages that don't exist"
              note="with where the latest one came from, so that the link can be fixed."
            >
              <BarList
                isExpandable
                items={notFound.map(({ path, count, from }) => ({
                  label: from ? `${path}, from ${from}` : path,
                  count,
                }))}
              />
            </Panel>
          </Grid>
        </>
      )}
    </QueryView>
  </WebsitePage>
);
