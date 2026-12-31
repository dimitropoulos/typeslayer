import Article from "@mui/icons-material/Article";
import CallMerge from "@mui/icons-material/CallMerge";
import CheckCircleOutlined from "@mui/icons-material/CheckCircleOutlined";
import ErrorOutlineOutlined from "@mui/icons-material/ErrorOutlineOutlined";
import Feedback from "@mui/icons-material/Feedback";
import Group from "@mui/icons-material/Group";
import Insights from "@mui/icons-material/Insights";
import Language from "@mui/icons-material/Language";
import Menu from "@mui/icons-material/Menu";
import Public from "@mui/icons-material/Public";
import SmartToy from "@mui/icons-material/SmartToy";
import Visibility from "@mui/icons-material/Visibility";
import {
  Alert,
  AppBar,
  Box,
  Button,
  Drawer,
  IconButton,
  List,
  ListItemIcon,
  ListItemText,
  ListSubheader,
  Stack,
  Toolbar,
  Tooltip,
  useMediaQuery,
  useTheme,
} from "@mui/material";
import { Link, Outlet, useParams } from "@tanstack/react-router";
import { InlineCode } from "@typeslayer/common";
import { Fragment, type ReactNode, useState } from "react";
import {
  CLI_COMMANDS,
  EVENT_NAMES,
  MCP_TOOLS,
  type EventCounts,
  type Outcomes,
  type Source,
  type Tool,
} from "../shared/api";
import { ApiError } from "./api";
import logo from "./assets/doom-nightmare-admin.png";
import { PersonAvatar } from "./components/avatar";
import { ListItemLink } from "./components/links";
import { WarningBadge } from "./components/stats";
import { EVENT_KINDS, TOOL_ICONS } from "./event-kinds";
import {
  useEventCounts,
  useFeedbackCounts,
  useFilters,
  useMe,
  useSource,
  useStats,
  useTool,
} from "./hooks";
import { HEADER_HEIGHT } from "./layout";
import { EXPLORE_PAGES } from "./pages/explore-pages";
import { SIGN_OUT_URL } from "./pages/user";
import { formatNumber } from "./utils";

const DRAWER_WIDTH = 272;
const COLLAPSED_WIDTH = 57;

interface NavItem {
  to: string;
  /** only the calls of this one */
  tool?: Tool;
  /** only what came from there */
  source?: Source;
  title: string;
  /** if the title is too long for the menu */
  label?: string;
  icon: ReactNode;
  exact?: boolean;
  count?: ReactNode;
  /** what is being looked at stays the same between these */
  keepsFilters?: boolean;
  /** only for the ones that belong to the item above them */
  child?: { label: string };
}

const EventCount = ({ name }: { name: (typeof EVENT_NAMES)[number] }) => {
  const { data } = useEventCounts();
  return data ? (
    <InlineCode>{(data.events[name] ?? 0).toLocaleString("en-US")}</InlineCode>
  ) : null;
};

const OutcomesCount = ({ of }: { of: (counts: EventCounts) => Outcomes }) => {
  const { data } = useEventCounts();
  if (!data) {
    return null;
  }
  const { success, fail } = of(data);
  return (
    <Stack direction="row" sx={{ gap: 1.5, alignItems: "center" }}>
      {fail > 0 && (
        <Stack
          direction="row"
          title={`${formatNumber(fail)} failed`}
          sx={{ gap: 0.5, alignItems: "center" }}
        >
          <ErrorOutlineOutlined color="error" sx={{ fontSize: 14 }} />
          <InlineCode>{fail.toLocaleString("en-US")}</InlineCode>
        </Stack>
      )}
      <InlineCode>{success.toLocaleString("en-US")}</InlineCode>
    </Stack>
  );
};

/** What nobody has looked at yet */
const OpenFeedbackCount = () => {
  const { data } = useFeedbackCounts();
  return data && data.open > 0 ? (
    <InlineCode>{data.open.toLocaleString("en-US")}</InlineCode>
  ) : null;
};

/** The tools do very different things, so each has its own row. Both outcomes are in the list that it opens. */
const TOOL_ITEMS = MCP_TOOLS.map((tool): NavItem => {
  const Icon = TOOL_ICONS[tool];
  return {
    to: "/events/mcp_tool_call_success",
    tool,
    title: `MCP tool calls: ${tool}`,
    icon: <Icon />,
    count: <OutcomesCount of={({ tools }) => tools[tool]} />,
    child: { label: tool },
  };
});

/** People use all of them, and in CI it's nearly always `check` */
const commandItems = (source: "CLI" | "CI", title: string) =>
  CLI_COMMANDS.filter(command => source === "CLI" || command === "check").map(
    (tool): NavItem => {
      const Icon = TOOL_ICONS[tool];
      return {
        to: "/events/cli_command_success",
        tool,
        source,
        title: `${title}: ${tool}`,
        icon: <Icon />,
        count: <OutcomesCount of={({ commands }) => commands[source][tool]} />,
        child: { label: tool },
      };
    },
  );

/** Something's wrong with the newest version, so somebody has to look at that */
const ReleaseWarning = () => {
  const { data } = useStats("releases");
  const steps = Object.values(data?.releases[0]?.steps ?? {});
  return steps.some(step => step?.isWorse) ? (
    <WarningBadge>worse</WarningBadge>
  ) : null;
};

const childrenOf = (page: (typeof EXPLORE_PAGES)[number]["page"]) => {
  switch (page) {
    case "mcp":
      return TOOL_ITEMS;
    case "cli":
      return commandItems("CLI", "Command line");
    case "ci":
      return commandItems("CI", "CI");
    default:
      return undefined;
  }
};

const NAVIGATION: { title: string; items: NavItem[] }[] = [
  {
    title: "Explore",
    items: [
      { to: "/", title: "Overview", icon: <Insights />, exact: true },
      ...EXPLORE_PAGES.flatMap(({ page, title, Icon }): NavItem[] => [
        {
          to: `/explore/${page}`,
          title,
          icon: <Icon />,
          ...(page === "releases" && { count: <ReleaseWarning /> }),
        },
        ...(childrenOf(page) ??
          EVENT_NAMES.filter(name => EVENT_KINDS[name].page === page).map(
            (name): NavItem => {
              const worked = EVENT_KINDS[name].outcome === "success";
              const label = worked ? "Worked" : "Failed";
              return {
                to: `/events/${name}`,
                title: `${title}: ${label}`,
                icon: worked ? (
                  <CheckCircleOutlined color="success" />
                ) : (
                  <ErrorOutlineOutlined color="error" />
                ),
                count: <EventCount name={name} />,
                child: { label },
              };
            },
          )),
      ]),
    ],
  },
  {
    title: "Website",
    items: [
      {
        to: "/website",
        title: "Website: Overview",
        label: "Overview",
        icon: <Language />,
        exact: true,
      },
      {
        to: "/website/pages",
        title: "Website: Pages",
        label: "Pages",
        icon: <Article />,
      },
      {
        to: "/website/sources",
        title: "Website: Sources",
        label: "Sources",
        icon: <CallMerge />,
      },
      {
        to: "/website/visitors",
        title: "Website: Visitors",
        label: "Visitors",
        icon: <Public />,
      },
      {
        to: "/website/bots",
        title: "Website: Bots",
        label: "Bots",
        icon: <SmartToy />,
      },
      {
        to: "/website/views",
        title: "Website: Every view",
        label: "Every view",
        icon: <Visibility />,
      },
    ].map((item): NavItem => ({ ...item, keepsFilters: true })),
  },
  {
    title: "Feedback",
    items: [
      {
        to: "/feedback",
        title: "Feedback",
        icon: <Feedback />,
        count: <OpenFeedbackCount />,
      },
    ],
  },
  {
    title: "Settings",
    items: [{ to: "/people", title: "People", icon: <Group /> }],
  },
];

const Navigation = ({
  collapsed,
  onNavigate,
}: {
  collapsed: boolean;
  onNavigate: () => void;
}) => {
  const { name } = useParams({ strict: false });
  const currentTool = useTool();
  const filters = useFilters();
  const currentSource = useSource();
  const showsToolCalls = name?.startsWith("mcp_tool_call_") ?? false;
  const showsCommands = name?.startsWith("cli_command_") ?? false;
  /** Undefined if the address is enough to know it */
  const isSelected = ({ to, tool, source }: NavItem) => {
    if (tool) {
      return source
        ? showsCommands && tool === currentTool && source === currentSource
        : showsToolCalls && tool === currentTool;
    }
    const isAboveIt =
      !currentTool &&
      ((to === "/explore/mcp" && showsToolCalls) ||
        (to === "/explore/ci" && showsCommands && currentSource === "CI") ||
        (to === "/explore/cli" && showsCommands && currentSource !== "CI"));
    return isAboveIt ? true : undefined;
  };

  return (
    <List component="nav" aria-label="main" sx={{ py: 1 }}>
      {NAVIGATION.map(({ title: section, items }) => (
        <Fragment key={section}>
          {!collapsed && (
            <ListSubheader component="div" disableSticky>
              {section}
            </ListSubheader>
          )}
          {items.map(item => {
            const {
              to,
              tool,
              source,
              title,
              icon,
              count,
              child,
              exact = false,
            } = item;
            const label = child?.label ?? item.label ?? title;
            const selected = isSelected(item);
            return (
              <Tooltip
                key={title}
                title={collapsed ? title : ""}
                placement="right"
              >
                <ListItemLink
                  to={to}
                  search={
                    tool ? { tool, source } : item.keepsFilters ? filters : {}
                  }
                  onClick={onNavigate}
                  activeOptions={{ exact, includeSearch: false }}
                  {...(selected === undefined
                    ? { activeProps: { selected: true } }
                    : { selected })}
                  aria-label={title}
                  sx={{
                    px: 1,
                    pl: child && !collapsed ? 5 : 1,
                    py: child ? { xs: 0.5, md: 0 } : { xs: 0.75, md: 0.25 },
                    mx: collapsed ? 0.5 : 1,
                  }}
                >
                  <ListItemIcon
                    sx={{ minWidth: collapsed ? 30 : child ? 32 : 38 }}
                  >
                    {icon}
                  </ListItemIcon>
                  {!collapsed && (
                    <>
                      <ListItemText primary={label} />
                      {count}
                    </>
                  )}
                </ListItemLink>
              </Tooltip>
            );
          })}
        </Fragment>
      ))}
    </List>
  );
};

const NoAccess = ({ message }: { message: string }) => (
  <Stack sx={{ alignItems: "center", p: 3, pt: 8, gap: 2 }}>
    <img src={logo} alt="TypeSlayer Admin" width={150} height={39} />
    <Alert severity="error" sx={{ maxWidth: 480 }}>
      {message} Ask an owner of this site to add you.
    </Alert>
    <Button variant="contained" href={SIGN_OUT_URL}>
      sign out
    </Button>
  </Stack>
);

export const App = () => {
  const theme = useTheme();
  const isDesktop = useMediaQuery(theme.breakpoints.up("md"), { noSsr: true });
  const [isOpen, setIsOpen] = useState(false);
  const [isCollapsed, setIsCollapsed] = useState(false);
  const { data: me, error } = useMe();

  if (!me && error instanceof ApiError && error.status === 403) {
    return <NoAccess message={error.message} />;
  }

  const collapsed = isDesktop && isCollapsed;
  const width = collapsed ? COLLAPSED_WIDTH : DRAWER_WIDTH;

  return (
    <>
      <AppBar
        position="fixed"
        elevation={0}
        sx={{
          zIndex: theme.zIndex.drawer + 1,
          backgroundColor: "common.black",
          backgroundImage: "none",
          borderBottom: 1,
          borderColor: "divider",
        }}
      >
        <Toolbar
          disableGutters
          sx={{
            minHeight: `${HEADER_HEIGHT - 1}px !important`,
            px: 1,
            gap: 1,
          }}
        >
          <IconButton
            aria-label={isDesktop ? "make the menu smaller" : "open the menu"}
            aria-expanded={isDesktop ? !isCollapsed : isOpen}
            onClick={() =>
              isDesktop
                ? setIsCollapsed(value => !value)
                : setIsOpen(value => !value)
            }
          >
            <Menu />
          </IconButton>
          <Link to="/" style={{ display: "flex" }}>
            <img src={logo} alt="TypeSlayer Admin" width={100} height={26} />
          </Link>
          <Box sx={{ flexGrow: 1 }} />
          {me && (
            <Tooltip title={me.name || me.email}>
              <Link
                to="/user"
                aria-label="your page"
                style={{ display: "flex", padding: 4, textDecoration: "none" }}
              >
                <PersonAvatar person={me} />
              </Link>
            </Tooltip>
          )}
        </Toolbar>
      </AppBar>

      <Box sx={{ display: "flex", pt: `${HEADER_HEIGHT}px` }}>
        <Drawer
          variant={isDesktop ? "permanent" : "temporary"}
          open={isDesktop || isOpen}
          onClose={() => setIsOpen(false)}
          sx={{ width: isDesktop ? width : undefined, flexShrink: 0 }}
          slotProps={{
            paper: {
              sx: {
                width,
                maxWidth: "85vw",
                boxSizing: "border-box",
                top: HEADER_HEIGHT,
                height: `calc(100dvh - ${HEADER_HEIGHT}px)`,
                overflowX: "hidden",
              },
            },
          }}
        >
          <Navigation
            collapsed={collapsed}
            onNavigate={() => setIsOpen(false)}
          />
        </Drawer>
        <Box component="main" sx={{ flexGrow: 1, minWidth: 0 }}>
          <Outlet />
        </Box>
      </Box>
    </>
  );
};
