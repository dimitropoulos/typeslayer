import ArrowBack from "@mui/icons-material/ArrowBack";
import Cake from "@mui/icons-material/Cake";
import Search from "@mui/icons-material/Search";
import {
  Box,
  Button,
  InputAdornment,
  List,
  ListItemText,
  Stack,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Tooltip,
  Typography,
} from "@mui/material";
import { Outlet, useNavigate, useParams } from "@tanstack/react-router";
import { InlineCode } from "@typeslayer/common";
import { useEffect, useState } from "react";
import {
  type EventName,
  type EventSummary,
  isEventName,
  type McpTool,
} from "../../shared/api";
import { ButtonLink, ListItemLink } from "../components/links";
import { PackageManagerIcon } from "../components/package-manager-icon";
import { QueryView, useTitle } from "../components/page";
import { PlatformIcon } from "../components/platform-detection";
import { EVENT_KINDS } from "../event-kinds";
import { useEventCounts, useEvents, useTool } from "../hooks";
import { HEADER_HEIGHT } from "../layout";
import { baseName, formatAgo, formatNumber, formatTime } from "../utils";
import { NotFoundPage } from "./not-found";

const EventRow = ({
  event,
  tool,
}: {
  event: EventSummary;
  tool: McpTool | undefined;
}) => {
  const { id, name, timestamp, platform, packageManager, version } = event;
  const project = event.projectRoot
    ? baseName(event.projectRoot)
    : event.sessionId;
  return (
    <ListItemLink
      to="/events/$name/$id"
      params={{ name, id: String(id) }}
      search={tool ? { tool } : {}}
      activeOptions={{ includeSearch: false }}
      activeProps={{ selected: true }}
      sx={{ px: 1 }}
    >
      <ListItemText
        disableTypography
        primary={
          <Stack
            direction="row"
            sx={{ gap: 1, justifyContent: "space-between" }}
          >
            <Typography noWrap>
              {event.tool && !tool ? `${event.tool} · ${project}` : project}
            </Typography>
            <Typography
              variant="body2"
              color="textSecondary"
              title={formatTime(timestamp)}
              sx={{ flexShrink: 0, lineHeight: 1.7 }}
            >
              {formatAgo(timestamp)}
            </Typography>
          </Stack>
        }
        secondary={
          <Stack direction="row" sx={{ gap: 1, alignItems: "center" }}>
            <PlatformIcon platform={platform} />
            {packageManager && (
              <PackageManagerIcon packageManager={packageManager} />
            )}
            <Typography variant="body2" color="textSecondary">
              {event.mode} · v{version} · <InlineCode>{id}</InlineCode>
            </Typography>
            {event.firstOpen && (
              <Tooltip title="the first time somebody opened TypeSlayer">
                <Cake sx={{ color: "secondary.light" }} />
              </Tooltip>
            )}
          </Stack>
        }
      />
    </ListItemLink>
  );
};

/** Waits until somebody stops typing */
const useDebounced = (value: string) => {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timeout = setTimeout(() => setDebounced(value), 300);
    return () => clearTimeout(timeout);
  }, [value]);
  return debounced;
};

const CALLS = [
  { name: "mcp_tool_call_success", outcome: "success", label: "worked" },
  { name: "mcp_tool_call_fail", outcome: "fail", label: "failed" },
] as const;

/** For tool calls, because the menu has a row for each tool instead of these two */
const OutcomePicker = ({
  name,
  tool,
}: {
  name: EventName;
  tool: McpTool | undefined;
}) => {
  const navigate = useNavigate();
  const { data } = useEventCounts();
  return (
    <ToggleButtonGroup
      exclusive
      fullWidth
      size="small"
      aria-label="outcome"
      value={name}
      onChange={(_event, value: EventName | null) => {
        if (value !== null) {
          navigate({
            to: "/events/$name",
            params: { name: value },
            search: tool ? { tool } : {},
          });
        }
      }}
      sx={{ px: 2, pt: 2 }}
    >
      {CALLS.map(({ name: value, outcome, label }) => {
        const count = tool
          ? data?.tools[tool][outcome]
          : (data?.events[value] ?? 0);
        return (
          <ToggleButton
            key={value}
            value={value}
            sx={{ textTransform: "none", borderRadius: 0 }}
          >
            {data && count !== undefined
              ? `${label} (${formatNumber(count)})`
              : label}
          </ToggleButton>
        );
      })}
    </ToggleButtonGroup>
  );
};

const EventList = ({
  name,
  tool,
}: {
  name: EventName;
  tool: McpTool | undefined;
}) => {
  const [search, setSearch] = useState("");
  const query = useEvents(name, useDebounced(search.trim()), tool);
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = query;

  return (
    <Stack>
      <Box sx={{ p: 2, pb: 1 }}>
        <TextField
          fullWidth
          type="search"
          placeholder="project, session, platform, version…"
          value={search}
          onChange={event => setSearch(event.target.value)}
          slotProps={{
            htmlInput: { "aria-label": "search these events" },
            input: {
              startAdornment: (
                <InputAdornment position="start">
                  <Search />
                </InputAdornment>
              ),
            },
          }}
        />
      </Box>
      <QueryView query={query}>
        {({ pages }) => {
          const events = pages.flatMap(page => page.events);
          return events.length === 0 ? (
            <Typography color="textSecondary" sx={{ p: 2 }}>
              {search ? "nothing matches that." : "none so far."}
            </Typography>
          ) : (
            <>
              <List aria-label="events">
                {events.map(event => (
                  <EventRow key={event.id} event={event} tool={tool} />
                ))}
              </List>
              {hasNextPage && (
                <Button
                  variant="outlined"
                  sx={{ m: 2 }}
                  disabled={isFetchingNextPage}
                  onClick={() => fetchNextPage()}
                >
                  {isFetchingNextPage ? "loading…" : "show more"}
                </Button>
              )}
            </>
          );
        }}
      </QueryView>
    </Stack>
  );
};

const PANE_HEIGHT = `calc(100dvh - ${HEADER_HEIGHT}px)`;

/** The list and an event next to each other. On a phone, there's only one of them at a time. */
export const EventsPage = () => {
  const { name = "", id } = useParams({ strict: false });
  const isKnown = isEventName(name);
  const isToolCall = isKnown && EVENT_KINDS[name].page === "mcp";
  const selectedTool = useTool();
  const tool = isToolCall ? selectedTool : undefined;
  useTitle(tool ?? (isKnown ? EVENT_KINDS[name].title : "not found"));

  if (!isKnown) {
    return <NotFoundPage />;
  }
  const { page } = EVENT_KINDS[name];
  const title = tool ?? EVENT_KINDS[name].title;

  return (
    <Box sx={{ display: "flex" }}>
      <Box
        sx={{
          display: { xs: id === undefined ? "block" : "none", lg: "block" },
          width: { xs: "100%", lg: 380 },
          flexShrink: 0,
          borderRight: { lg: 1 },
          borderColor: { lg: "divider" },
          backgroundColor: "common.black",
          position: { lg: "sticky" },
          top: { lg: HEADER_HEIGHT },
          height: { lg: PANE_HEIGHT },
          overflowY: { lg: "auto" },
        }}
      >
        <Stack
          direction="row"
          sx={{
            alignItems: "center",
            justifyContent: "space-between",
            px: 2,
            pt: 2,
          }}
        >
          <Typography variant="h5" component="h1">
            {title}
          </Typography>
          <ButtonLink to={`/explore/${page}`} size="small" variant="text">
            statistics
          </ButtonLink>
        </Stack>
        {isToolCall && <OutcomePicker name={name} tool={tool} />}
        <EventList key={`${name} ${tool}`} name={name} tool={tool} />
      </Box>
      <Box
        sx={{
          display: { xs: id === undefined ? "none" : "block", lg: "block" },
          flexGrow: 1,
          minWidth: 0,
        }}
      >
        {id !== undefined && (
          <ButtonLink
            to="/events/$name"
            params={{ name }}
            search={tool ? { tool } : {}}
            variant="text"
            startIcon={<ArrowBack />}
            sx={{ display: { lg: "none" }, m: 1, mb: 0 }}
          >
            {title}
          </ButtonLink>
        )}
        <Outlet />
      </Box>
    </Box>
  );
};

export const NoEventSelected = () => (
  <Typography color="textSecondary" sx={{ p: 3 }}>
    select an event to see what's in it.
  </Typography>
);
