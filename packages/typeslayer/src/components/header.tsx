import Replay from "@mui/icons-material/Replay";
import SearchIcon from "@mui/icons-material/Search";
import {
  Box,
  Button,
  ButtonBase,
  CircularProgress,
  InputBase,
  Stack,
} from "@mui/material";
import { createLink, useLocation, useNavigate } from "@tanstack/react-router";
import { headingStyles, heat, metal } from "@typeslayer/common";
import { type FormEvent, useEffect, useRef, useState } from "react";
import typeslayerLogo from "../assets/typeslayer.png";
import { useRun } from "../contexts/run-context";
import { useProjectRoot, useTaskProgressEvents } from "../hooks/tauri-hooks";
import {
  times,
  useHasOutputs,
  useLimitSummary,
  useProblemCount,
  useTotals,
} from "../pages/findings/use-findings";
import { CountBadge } from "./count-badge";
import { integrations, type Page, views } from "./navigation";
import { ProjectPicker } from "./project-picker";
import { compactNumber, formatElapsed } from "./utils";

export const LinkButton = createLink(ButtonBase);

const tabStyles = {
  ...headingStyles,
  position: "relative",
  flexShrink: 0,
  gap: 1,
  px: 1.75,
  height: "100%",
  fontSize: "1.12rem",
  fontWeight: 600,
  color: "text.secondary",
  "& .MuiSvgIcon-root": { fontSize: "1.1rem", opacity: 0.75 },
  "&:hover": { color: "text.primary", backgroundColor: metal[3] },
  '&[aria-current="page"]': {
    color: "common.white",
    background: `linear-gradient(transparent, #A31D0EA0)`,
    "&::after": {
      content: '""',
      position: "absolute",
      inset: "auto 0 0 0",
      height: 3,
      backgroundColor: heat.high,
      boxShadow: `0 0 14px 1px ${heat.high}`,
    },
  },
} as const;

const isIn = (path: string, { root }: Page) =>
  path === root || path.startsWith(`${root}/`);

const Problems = () => {
  const count = useProblemCount();
  return count > 0 ? (
    <CountBadge isProblem title={`${count} of them are worth a look`}>
      {count}
    </CountBadge>
  ) : null;
};

/** The numbers of the last run, on every page */
const Summary = () => {
  const { elapsed, types } = useTotals();
  const limits = useLimitSummary();
  return (
    <Stack
      direction="row"
      sx={{
        ml: "auto",
        flexShrink: 0,
        alignItems: "center",
        gap: 1.75,
        display: { xs: "none", lg: "flex" },
        color: "text.secondary",
        whiteSpace: "nowrap",
      }}
    >
      {elapsed !== undefined && (
        <span title="how long the compiler took">{formatElapsed(elapsed)}</span>
      )}
      {types !== undefined && types > 0 && (
        <span title={`${types.toLocaleString()} types`}>
          {compactNumber.format(types)} types
        </span>
      )}
      {limits && limits.count > 0 && (
        <LinkButton
          to={limits.to}
          title="the compiler gave up on a type. click to see where"
          sx={{ fontSize: "inherit" }}
        >
          <CountBadge isProblem>gave up {times(limits.count)}</CountBadge>
        </LinkButton>
      )}
    </Stack>
  );
};

/** Types by what they're called, or by their id */
const TypeSearch = () => {
  const navigate = useNavigate();
  const [text, setText] = useState("");
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const isTyping =
        event.target instanceof Element &&
        event.target.closest("input, textarea, select, [contenteditable]");
      if (event.key === "/" && !isTyping) {
        event.preventDefault();
        input.current?.select();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const search = (event: FormEvent) => {
    event.preventDefault();
    const query = text.trim();
    if (/^\d+$/.test(query)) {
      void navigate({ to: "/search/$typeId", params: { typeId: query } });
    } else if (query) {
      void navigate({ to: "/search", search: { name: query } });
    }
  };

  return (
    <Box
      component="form"
      role="search"
      onSubmit={search}
      sx={{
        display: "flex",
        alignItems: "center",
        gap: 1,
        px: 1.25,
        flex: "1 1 240px",
        minWidth: 140,
        maxWidth: 460,
        height: 32,
        backgroundColor: metal[0],
        border: 1,
        borderColor: metal[4],
        "&:focus-within": { borderColor: "secondary.main" },
      }}
    >
      <SearchIcon fontSize="small" color="disabled" />
      <InputBase
        fullWidth
        value={text}
        onChange={event => setText(event.target.value)}
        inputRef={input}
        placeholder="search types by name or id"
        inputProps={{
          "aria-label": "search for a type by its name or id",
          autoCapitalize: "off",
          autoCorrect: "off",
          spellCheck: false,
        }}
        sx={{ fontSize: "0.92rem" }}
      />
      <Box
        component="kbd"
        title="press / to search"
        sx={{
          px: 0.75,
          lineHeight: "18px",
          color: "text.disabled",
          border: 1,
          borderColor: metal[5],
        }}
      >
        /
      </Box>
    </Box>
  );
};

const RunAgain = () => {
  const { startedAt, run } = useRun();
  const { data: projectRoot } = useProjectRoot();
  const { hasOutputs } = useHasOutputs();
  const isRunning = startedAt !== null;
  return (
    <Button
      variant="contained"
      size="small"
      startIcon={
        isRunning ? <CircularProgress size={14} color="inherit" /> : <Replay />
      }
      disabled={!projectRoot}
      title="Ctrl/Cmd + Enter"
      onClick={run}
      sx={{ flexShrink: 0, alignSelf: "center", mx: 1.5 }}
    >
      {isRunning ? "running" : hasOutputs ? "run again" : "run"}
    </Button>
  );
};

export const Header = () => {
  useTaskProgressEvents();
  const { pathname } = useLocation();
  const { startedAt } = useRun();
  const navigate = useNavigate();
  const isRunning = startedAt !== null;

  // that's where it says what's going on
  useEffect(() => {
    if (isRunning) {
      void navigate({ to: "/start" });
    }
  }, [isRunning, navigate]);

  const tab = (page: Page, isCompact = false) => (
    <LinkButton
      key={page.to}
      to={page.to}
      aria-current={isIn(pathname, page) ? "page" : undefined}
      title={page.title}
      sx={
        isCompact
          ? tabStyles
          : {
              ...tabStyles,
              // the names are what matters, so in a small window there's only space for them
              px: { xs: 1.25, lg: 1.75 },
              "& > .MuiSvgIcon-root": {
                display: { xs: "none", lg: "inline-block" },
                fontSize: "1.1rem",
                opacity: 0.75,
              },
            }
      }
    >
      {page.icon}
      <Box
        component="span"
        sx={{ display: isCompact ? { xs: "none", lg: "inline" } : undefined }}
      >
        {page.title}
      </Box>
      {page.root === "/start" && isRunning && (
        <CircularProgress size={16} color="inherit" aria-label="running" />
      )}
      {page.root === "/findings" && <Problems />}
    </LinkButton>
  );

  return (
    <Box
      component="header"
      sx={{
        flexShrink: 0,
        background: `linear-gradient(${metal[3]}, ${metal[1]})`,
        borderBottom: `1px solid ${metal[4]}`,
      }}
    >
      <Stack
        direction="row"
        sx={{
          height: 48,
          alignItems: "center",
          gap: 1,
          pl: 2,
          borderBottom: `1px solid ${metal[0]}`,
        }}
      >
        <LinkButton to="/start" title="Start" sx={{ flexShrink: 0 }}>
          <img
            src={typeslayerLogo}
            alt="TypeSlayer"
            style={{ height: 24, display: "block" }}
          />
        </LinkButton>
        <ProjectPicker />
        <TypeSearch />
        <Stack
          component="nav"
          aria-label="more"
          direction="row"
          sx={{ height: "100%", flexShrink: 0, ml: "auto" }}
        >
          {integrations.map(page => tab(page, true))}
        </Stack>
      </Stack>
      <Stack direction="row" sx={{ height: 44 }}>
        <Stack
          component="nav"
          aria-label="pages"
          direction="row"
          sx={{
            overflowX: "auto",
            scrollbarWidth: "none",
            pl: 0.5,
            mr: "auto",
          }}
        >
          {views.map(page => tab(page))}
        </Stack>
        <Summary />
        <RunAgain />
      </Stack>
    </Box>
  );
};
