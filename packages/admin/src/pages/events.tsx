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
  COMMAND_SOURCES,
  type EventName,
  type EventSummary,
  isEventName,
  type Outcome,
  isMcpTool,
  isCliCommand,
  type Source,
  type Tool,
} from "../../shared/api";
import { ButtonLink, ListItemLink } from "../components/links";
import { PackageManagerIcon } from "../components/package-manager-icon";
import { QueryView, useTitle } from "../components/page";
import { PlatformIcon } from "../components/platform-detection";
import { EVENT_KINDS } from "../event-kinds";
import { useEventCounts, useEvents, useSource, useTool } from "../hooks";
import { HEADER_HEIGHT } from "../layout";
import {
  baseName,
  formatAgo,
  formatNumber,
  formatTime,
  SOURCE_LABELS,
} from "../utils";
import { NotFoundPage } from "./not-found";

/** Tool calls and commands can be only the ones of one tool, or from one source */
export interface ToolFilter {
  tool?: Tool;
  source?: Source;
}

const EventRow = ({
  event,
  filter,
}: {
  event: EventSummary;
  filter: ToolFilter;
}) => {
  const { id, name, timestamp, platform, packageManager, version } = event;
  const project = event.projectRoot
    ? baseName(event.projectRoot)
    : event.sessionId;
  return (
    <ListItemLink
      to="/events/$name/$id"
      params={{ name, id: String(id) }}
      search={filter}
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
              {event.tool && !filter.tool
                ? `${event.tool} · ${project}`
                : project}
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

const OUTCOMES = [
  { outcome: "success", label: "worked" },
  { outcome: "fail", label: "failed" },
] as const;

/** For tool calls and commands, because the menu has a row for each tool instead of these two */
const OutcomePicker = ({
  name,
  filter: { tool, source },
}: {
  name: EventName;
  filter: ToolFilter;
}) => {
  const navigate = useNavigate();
  const { data } = useEventCounts();
  const { page } = EVENT_KINDS[name];

  const countOf = (value: EventName, outcome: Outcome) => {
    if (!data) {
      return undefined;
    }
    if (page === "mcp") {
      return isMcpTool(tool)
        ? data.tools[tool][outcome]
        : (data.events[value] ?? 0);
    }
    return COMMAND_SOURCES.filter(
      candidate => source === undefined || candidate === source,
    )
      .flatMap(candidate =>
        isCliCommand(tool)
          ? [data.commands[candidate][tool]]
          : Object.values(data.commands[candidate]),
      )
      .reduce((sum, outcomes) => sum + outcomes[outcome], 0);
  };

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
            search: { tool, source },
          });
        }
      }}
      sx={{ px: 2, pt: 2 }}
    >
      {OUTCOMES.map(({ outcome, label }) => {
        const value: EventName =
          page === "mcp"
            ? `mcp_tool_call_${outcome}`
            : `cli_command_${outcome}`;
        const count = countOf(value, outcome);
        return (
          <ToggleButton
            key={value}
            value={value}
            sx={{ textTransform: "none", borderRadius: 0 }}
          >
            {count === undefined ? label : `${label} (${formatNumber(count)})`}
          </ToggleButton>
        );
      })}
    </ToggleButtonGroup>
  );
};

const EventList = ({
  name,
  filter,
}: {
  name: EventName;
  filter: ToolFilter;
}) => {
  const [search, setSearch] = useState("");
  const query = useEvents(
    name,
    useDebounced(search.trim()),
    filter.tool,
    filter.source,
  );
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
                  <EventRow key={event.id} event={event} filter={filter} />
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
  const kind = isKnown ? EVENT_KINDS[name] : undefined;
  const selectedTool = useTool();
  const selectedSource = useSource();
  const isCommand = kind?.page === "cli";
  const isToolCall = kind?.page === "mcp";
  const filter: ToolFilter = {
    ...((isCommand ? isCliCommand : isToolCall ? isMcpTool : () => false)(
      selectedTool,
    ) && { tool: selectedTool }),
    ...(isCommand && selectedSource && { source: selectedSource }),
  };
  const where =
    filter.source === undefined ? "" : ` · ${SOURCE_LABELS[filter.source]}`;
  const title = `${filter.tool ?? kind?.title ?? "not found"}${where}`;
  useTitle(title);

  if (!isKnown) {
    return <NotFoundPage />;
  }
  const page = filter.source === "CI" ? "ci" : EVENT_KINDS[name].page;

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
        {(isToolCall || isCommand) && (
          <OutcomePicker name={name} filter={filter} />
        )}
        <EventList
          key={`${name} ${filter.tool} ${filter.source}`}
          name={name}
          filter={filter}
        />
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
            search={filter}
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
