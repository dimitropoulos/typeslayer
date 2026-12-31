import {
  Button,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from "@mui/material";
import { useNavigate, useSearch } from "@tanstack/react-router";
import {
  AUDIENCES,
  type Audience,
  isAudience,
  type View,
} from "../../shared/api";
import { Panel, QueryView } from "../components/page";
import { useViews } from "../hooks";
import { formatAgo, formatTime } from "../utils";
import {
  BOT_KIND_LABELS,
  countryOf,
  FilterLink,
  flagOf,
  WebsitePage,
  Wide,
} from "./website-shared";

const AUDIENCE_LABELS: Record<Audience, string> = {
  people: "people",
  bots: "bots",
  all: "both",
};

const AudiencePicker = ({ audience }: { audience: Audience }) => {
  const search = useSearch({ strict: false });
  const navigate = useNavigate();
  return (
    <ToggleButtonGroup
      exclusive
      size="small"
      aria-label="who it was"
      value={audience}
      onChange={(_event, value: unknown) => {
        if (isAudience(value)) {
          navigate({
            to: ".",
            search: { ...search, audience: value },
            replace: true,
          });
        }
      }}
    >
      {AUDIENCES.map(value => (
        <ToggleButton
          key={value}
          value={value}
          sx={{ textTransform: "none", px: 1.25, borderRadius: 0 }}
        >
          {AUDIENCE_LABELS[value]}
        </ToggleButton>
      ))}
    </ToggleButtonGroup>
  );
};

const join = (...parts: (string | null)[]) =>
  parts.filter(part => part !== null).join(", ") || "–";

const ViewRow = ({ view }: { view: View }) => {
  const { country, region, city, browser, version, bot, botKind } = view;
  // a city can be a region of its own
  const place = join(
    city,
    region === city ? null : region,
    country && countryOf(country),
  );
  return (
    <TableRow sx={{ verticalAlign: "top" }}>
      <TableCell title={formatTime(view.time)} sx={{ whiteSpace: "nowrap" }}>
        {formatAgo(view.time)}
      </TableCell>
      <TableCell sx={{ minWidth: 160 }}>
        <FilterLink dimension="path" value={view.path} />
        {view.status !== 200 && (
          <>
            {" "}
            <FilterLink dimension="status" value={String(view.status)}>
              <Typography component="span" color="error">
                {view.status}
              </Typography>
            </FilterLink>
          </>
        )}
      </TableCell>
      <TableCell sx={{ minWidth: 140, overflowWrap: "anywhere" }}>
        {view.from ?? join(view.referrer, view.campaign)}
      </TableCell>
      <TableCell sx={{ minWidth: 140 }}>
        {bot ? (
          <>
            <FilterLink dimension="bot" value={bot} />
            {botKind && (
              <Typography variant="body2" color="textSecondary">
                {BOT_KIND_LABELS[botKind]}
              </Typography>
            )}
          </>
        ) : (
          view.visitor && (
            <FilterLink dimension="visitor" value={view.visitor} />
          )
        )}
      </TableCell>
      <TableCell sx={{ minWidth: 160 }}>
        {country && flagOf(country)} {place}
        <Typography variant="body2" color="textSecondary">
          {view.network}
        </Typography>
      </TableCell>
      <TableCell sx={{ minWidth: 140 }}>
        {join(browser && [browser, version].filter(Boolean).join(" "), view.os)}
        <Typography variant="body2" color="textSecondary">
          {view.device}
        </Typography>
      </TableCell>
    </TableRow>
  );
};

export const WebsiteViewsPage = () => {
  const { audience = "people" } = useSearch({ strict: false });
  const query = useViews(audience);
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = query;
  return (
    <WebsitePage
      title="Every view"
      actions={<AudiencePicker audience={audience} />}
    >
      <QueryView query={query}>
        {({ pages }) => {
          const views = pages.flatMap(page => page.views);
          return (
            <Panel
              title="the latest first"
              note="click on a visitor to see everything they looked at that day."
            >
              {views.length === 0 ? (
                <Typography color="textSecondary">
                  nothing in this time.
                </Typography>
              ) : (
                <Wide>
                  <Table size="small">
                    <TableHead>
                      <TableRow>
                        <TableCell>when</TableCell>
                        <TableCell>page</TableCell>
                        <TableCell>from</TableCell>
                        <TableCell>who</TableCell>
                        <TableCell>where</TableCell>
                        <TableCell>with</TableCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {views.map(view => (
                        <ViewRow key={view.id} view={view} />
                      ))}
                    </TableBody>
                  </Table>
                </Wide>
              )}
              {hasNextPage && (
                <Button
                  variant="outlined"
                  sx={{ mt: 2 }}
                  disabled={isFetchingNextPage}
                  onClick={() => fetchNextPage()}
                >
                  {isFetchingNextPage ? "loading…" : "show more"}
                </Button>
              )}
            </Panel>
          );
        }}
      </QueryView>
    </WebsitePage>
  );
};
