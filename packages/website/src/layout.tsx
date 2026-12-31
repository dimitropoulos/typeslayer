import GitHub from "@mui/icons-material/GitHub";
import {
  Box,
  Container,
  IconButton,
  Link,
  Stack,
  Typography,
} from "@mui/material";
import { headingStyles, metal, selectedTab } from "@typeslayer/common";
import { DimitropoulosAvatar, HeadingLink, toId } from "@typeslayer/docs";
import type { ReactNode } from "react";
import { PixelLogo } from "./doom/doom-text";

export const REPOSITORY = "https://github.com/dimitropoulos/typeslayer";

export const HEADER_HEIGHT = 60;

export const Logo = () => (
  <Box component="a" href="/" sx={{ display: "flex" }}>
    <PixelLogo pixel={{ xs: 1, sm: 2 }} />
  </Box>
);

/** The groups of the docs that have their own link, with the same names as in the docs */
const pages = [
  { title: "the app", href: "/docs/the-app" },
  { title: "agents and MCP", href: "/docs/mcp" },
  { title: "CI", href: "/docs/ci" },
  { title: "command line", href: "/docs/cli" },
];

/** As wide as what's below it. The docs have a list on the left too. */
export const PAGE_WIDTH = { landing: 1200, docs: 1400 };

export const Header = ({
  children,
  docGroup,
}: {
  /** left of the logo */
  children?: ReactNode;
  /** Which part of the docs this is, if it is one */
  docGroup?: string;
}) => (
  <Box
    component="header"
    sx={{
      position: "sticky",
      top: 0,
      zIndex: "appBar",
      backgroundColor: `${metal[0]}F2`,
      borderBottom: 1,
      borderColor: "divider",
    }}
  >
    <Stack
      direction="row"
      sx={{
        height: HEADER_HEIGHT - 1,
        maxWidth: docGroup ? PAGE_WIDTH.docs : PAGE_WIDTH.landing,
        mx: "auto",
        px: { xs: 2, md: 3 },
        gap: 0.5,
        alignItems: "center",
      }}
    >
      {children}
      <Logo />
      <Stack
        component="nav"
        aria-label="website"
        direction="row"
        sx={{
          ml: "auto",
          alignItems: "center",
          gap: 0.5,
          "& > a": {
            ...headingStyles,
            px: 1.5,
            py: 0.5,
            fontSize: "1.1rem",
            fontWeight: 600,
            color: "text.secondary",
            textDecoration: "none",
            "&:hover": { color: "text.primary", backgroundColor: metal[3] },
            ...selectedTab,
          },
        }}
      >
        {pages.map(({ title, href }) => (
          <Link
            key={href}
            href={href}
            aria-current={title === docGroup ? "page" : undefined}
            // there's no space for them on a phone, and the docs have a list of all pages
            sx={{ display: { xs: "none", md: "block" } }}
          >
            {title}
          </Link>
        ))}
        <Link
          href="/docs"
          aria-current={
            docGroup && !pages.some(({ title }) => title === docGroup)
              ? "page"
              : undefined
          }
        >
          docs
        </Link>
      </Stack>
      <IconButton
        component="a"
        href={REPOSITORY}
        aria-label="TypeSlayer on GitHub"
        sx={{ color: "text.secondary", "&:hover": { color: "text.primary" } }}
      >
        <GitHub />
      </IconButton>
    </Stack>
  </Box>
);

const footerLinks = [
  { title: "docs", href: "/docs" },
  { title: "agents and MCP", href: "/docs/mcp" },
  { title: "CI", href: "/docs/ci" },
  { title: "CLI", href: "/docs/cli" },
  { title: "what it sends", href: "/docs/data-tracking" },
  { title: "GitHub", href: REPOSITORY },
  { title: "npm", href: "https://www.npmjs.com/package/typeslayer" },
];

export const Footer = () => (
  <Stack
    component="footer"
    sx={{
      borderTop: 1,
      borderColor: "divider",
      px: 3,
      py: 4,
      gap: 2,
      alignItems: "center",
      textAlign: "center",
    }}
  >
    <Stack
      component="nav"
      aria-label="more"
      direction="row"
      sx={{ gap: 3, flexWrap: "wrap", justifyContent: "center" }}
    >
      {footerLinks.map(({ title, href }) => (
        <Link key={href} href={href}>
          {title}
        </Link>
      ))}
    </Stack>
    <Link
      href="/#why-i-made-it"
      sx={{ display: "inline-flex", alignItems: "center", gap: 1 }}
    >
      <DimitropoulosAvatar size={28} />
      by dimitropoulos
    </Link>
    <Typography variant="body2" color="textSecondary">
      not made by, or connected with, id Software.
    </Typography>
  </Stack>
);

const SECTION_SPACE = { xs: 7, md: 11 };

export const Section = ({
  id,
  title,
  lead,
  children,
}: {
  id: string;
  title: ReactNode;
  lead: ReactNode;
  children: ReactNode;
}) => (
  <Container
    component="section"
    id={id}
    maxWidth="lg"
    sx={{
      py: SECTION_SPACE,
      px: { xs: 2, md: 3 },
      // a link goes to the heading, and not to the empty space above it
      scrollMarginTop: {
        xs: `-${SECTION_SPACE.xs * 8}px`,
        md: `-${SECTION_SPACE.md * 8}px`,
      },
    }}
  >
    <Stack sx={{ gap: { xs: 3, md: 4 } }}>
      <Stack sx={{ gap: 2 }}>
        <Typography
          variant="h2"
          sx={{ fontSize: { xs: "2rem", md: "2.7rem" } }}
        >
          <HeadingLink id={id}>{title}</HeadingLink>
        </Typography>
        <Typography
          component="div"
          sx={{
            maxWidth: 780,
            color: "text.secondary",
            fontSize: { xs: "1.05rem", md: "1.15rem" },
            lineHeight: 1.6,
          }}
        >
          {lead}
        </Typography>
      </Stack>
      {children}
    </Stack>
  </Container>
);

/** A part of a section. It can be linked to as well. */
export const Subheading = ({
  children,
  id = toId(children),
  isLarge = false,
}: {
  children: string;
  id?: string;
  /** Almost a section of its own */
  isLarge?: boolean;
}) => (
  <Typography variant={isLarge ? "h2" : "h5"} component="h3" id={id}>
    <HeadingLink id={id}>{children}</HeadingLink>
  </Typography>
);

/** A number, and what it is */
export const Figure = ({
  value,
  children,
}: {
  value: ReactNode;
  children: ReactNode;
}) => (
  <Box>
    <Typography component="div" variant="h1" sx={{ lineHeight: 1.1 }}>
      {value}
    </Typography>
    <Typography component="div" color="textSecondary">
      {children}
    </Typography>
  </Box>
);

/** With `rows`, every column has that many parts, and each is next to the same part of the other */
export const Columns = ({
  rows,
  children,
}: {
  rows?: number;
  children: ReactNode;
}) => (
  <Box
    sx={{
      display: "grid",
      ...(rows && {
        "& > *": {
          display: "grid",
          gridRow: `span ${rows}`,
          gridTemplateRows: "subgrid",
          alignContent: "start",
        },
      }),
      gridTemplateColumns: {
        xs: "minmax(0, 1fr)",
        md: "repeat(2, minmax(0, 1fr))",
      },
      gap: 4,
      alignItems: "start",
    }}
  >
    {children}
  </Box>
);
