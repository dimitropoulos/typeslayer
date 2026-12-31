import Close from "@mui/icons-material/Close";
import { Box, Button, Chip, Stack, Typography } from "@mui/material";
import { useNavigate, useSearch } from "@tanstack/react-router";
import type { BotKind } from "@typeslayer/website/agent";
import type { ReactNode } from "react";
import {
  type Channel,
  DIMENSIONS,
  type Dimension,
  type Tally,
} from "../../shared/api";
import { BarList } from "../components/bar-list";
import { TextLink } from "../components/links";
import { Page, Panel, RangePicker } from "../components/page";
import { useFilters } from "../hooks";

const countryNames = new Intl.DisplayNames("en-US", { type: "region" });
const languageNames = new Intl.DisplayNames("en-US", { type: "language" });

/** The browser throws for what isn't a country, like the T1 that Cloudflare has for Tor */
const nameOf = (names: Intl.DisplayNames, code: string) => {
  try {
    return names.of(code) ?? code;
  } catch {
    return code;
  }
};

export const countryOf = (code: string) =>
  code === "T1"
    ? "Tor"
    : code === "XX"
      ? "unknown"
      : nameOf(countryNames, code);

/** Like 🇳🇱, which is made of the two letters */
export const flagOf = (code: string) =>
  /^[A-Z]{2}$/.test(code) && code !== "XX"
    ? String.fromCodePoint(
        ...[...code].map(letter => 0x1f1a5 + letter.charCodeAt(0)),
      )
    : "";

export const BOT_KIND_LABELS: Record<BotKind, string> = {
  "ai-answers": "AI, for somebody's question",
  "ai-training": "AI, to train a model",
  search: "search engines",
  preview: "previews of links",
  seo: "SEO tools",
  tool: "scripts and tools",
  pretends: "pretend to be a browser",
  other: "other bots",
};

export const CHANNEL_LABELS: Record<Channel, string> = {
  direct: "direct or unknown",
  search: "search engines",
  ai: "AI chats",
  social: "social media and chats",
  code: "GitHub, npm and so on",
  website: "other websites",
  campaign: "links with a campaign",
};

const DIMENSION_LABELS: Record<Dimension, string> = {
  path: "page",
  status: "status",
  referrer_host: "from",
  utm_source: "campaign source",
  utm_medium: "campaign medium",
  utm_campaign: "campaign",
  country: "country",
  city: "city",
  network: "network",
  language: "language",
  browser: "browser",
  os: "operating system",
  device: "device",
  bot_kind: "kind of bot",
  bot: "bot",
  visitor: "visitor",
};

export const formatValue = (dimension: Dimension, value: string) => {
  switch (dimension) {
    case "country":
      return `${flagOf(value)} ${countryOf(value)}`.trim();
    case "language":
      return nameOf(languageNames, value);
    case "bot_kind":
      return BOT_KIND_LABELS[value as BotKind] ?? value;
    case "visitor":
      return value.slice(-6);
    default:
      return value;
  }
};

/** Shows only what has this value, on all of these pages */
export const FilterLink = ({
  dimension,
  value,
  children = formatValue(dimension, value),
}: {
  dimension: Dimension;
  value: string;
  children?: ReactNode;
}) => {
  const search = useSearch({ strict: false });
  return (
    <TextLink
      to="."
      search={{ ...search, [dimension]: value }}
      title={`only show this ${DIMENSION_LABELS[dimension]}`}
      sx={{
        color: "text.primary",
        fontWeight: 400,
        overflowWrap: "anywhere",
        textDecorationColor: theme => theme.palette.text.disabled,
        "&:hover": { textDecorationColor: "currentColor" },
      }}
    >
      {children}
    </TextLink>
  );
};

/** What each of them can be filtered by */
export const FilterList = ({
  dimension,
  items,
  total,
}: {
  dimension: Dimension;
  items: Tally[];
  total?: number;
}) => (
  <BarList
    isExpandable
    total={total}
    items={items.map(({ label, count }) => ({
      label,
      count,
      content: <FilterLink dimension={dimension} value={label} />,
    }))}
  />
);

export const FilterPanel = ({
  title,
  note,
  ...list
}: {
  title: string;
  note?: string;
  dimension: Dimension;
  items: Tally[];
  total?: number;
}) => (
  <Panel title={title} note={note}>
    <FilterList {...list} />
  </Panel>
);

const Filters = () => {
  const filters = useFilters();
  const search = useSearch({ strict: false });
  const navigate = useNavigate();
  const used = DIMENSIONS.filter(dimension => filters[dimension] !== undefined);
  if (used.length === 0) {
    return null;
  }
  const remove = (dimensions: readonly Dimension[]) =>
    navigate({
      to: ".",
      search: {
        ...search,
        ...Object.fromEntries(
          dimensions.map(dimension => [dimension, undefined]),
        ),
      },
    });
  return (
    <Stack
      direction="row"
      role="group"
      aria-label="filters"
      sx={{ gap: 1, flexWrap: "wrap", alignItems: "center" }}
    >
      <Typography color="textSecondary">only</Typography>
      {used.map(dimension => (
        <Chip
          key={dimension}
          label={`${DIMENSION_LABELS[dimension]}: ${formatValue(dimension, filters[dimension] ?? "")}`}
          onDelete={() => remove([dimension])}
          deleteIcon={
            <Close
              aria-label={`remove the filter for ${DIMENSION_LABELS[dimension]}`}
            />
          }
          sx={{ borderRadius: 0 }}
        />
      ))}
      {used.length > 1 && (
        <Button size="small" variant="text" onClick={() => remove(DIMENSIONS)}>
          show everything
        </Button>
      )}
    </Stack>
  );
};

export const WebsitePage = ({
  title,
  actions,
  children,
}: {
  title: string;
  actions?: ReactNode;
  children: ReactNode;
}) => (
  <Page
    title={title}
    actions={
      <>
        {actions}
        <RangePicker />
      </>
    }
  >
    <Filters />
    {children}
  </Page>
);

/** For tables that are wider than a phone */
export const Wide = ({ children }: { children: ReactNode }) => (
  <Box sx={{ overflowX: "auto" }}>{children}</Box>
);
