import GitHub from "@mui/icons-material/GitHub";
import {
  Box,
  Container,
  IconButton,
  Link,
  Stack,
  Typography,
} from "@mui/material";
import { DimitropoulosAvatar, HeadingLink, toId } from "@typeslayer/docs";
import type { ReactNode } from "react";
import { DoomText } from "./doom/doom-text";

export const REPOSITORY = "https://github.com/dimitropoulos/typeslayer";

export const HEADER_HEIGHT = 60;

export const Logo = () => (
  <Box component="a" href="/" sx={{ display: "flex" }}>
    <DoomText font="nightmare" pixel={{ xs: 1, sm: 2 }}>
      TypeSlayer
    </DoomText>
  </Box>
);

/** `children` replace the logo */
export const Header = ({ children = <Logo /> }: { children?: ReactNode }) => (
  <Stack
    component="header"
    direction="row"
    sx={{
      position: "sticky",
      top: 0,
      zIndex: "appBar",
      height: HEADER_HEIGHT,
      px: { xs: 2, md: 3 },
      gap: 2,
      alignItems: "center",
      backgroundColor: "black",
      borderBottom: 1,
      borderColor: "divider",
    }}
  >
    <Stack
      direction="row"
      sx={{ alignItems: "center", gap: 2, mr: "auto", minWidth: 0 }}
    >
      {children}
    </Stack>
    <Link href="/docs" sx={{ color: "text.primary" }}>
      docs
    </Link>
    <IconButton
      component="a"
      href={REPOSITORY}
      aria-label="TypeSlayer on GitHub"
    >
      <GitHub />
    </IconButton>
  </Stack>
);

const footerLinks = [
  { title: "docs", href: "/docs" },
  { title: "agents", href: "/docs/mcp" },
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
      backgroundColor: "black",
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
  title: string;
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
        <Typography variant="h2" sx={{ lineHeight: 1 }}>
          <HeadingLink id={id}>
            <DoomText pixel={{ xs: 2, md: 3 }}>{title}</DoomText>
          </HeadingLink>
        </Typography>
        <Typography
          component="div"
          sx={{
            maxWidth: 780,
            fontSize: { xs: "1.05rem", md: "1.2rem" },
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
}: {
  children: string;
  id?: string;
}) => (
  <Typography variant="h5" component="h3" id={id}>
    <HeadingLink id={id}>{children}</HeadingLink>
  </Typography>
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

/** What a program printed */
export const Output = ({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) => (
  <Box sx={{ border: 1, borderColor: "divider", minWidth: 0 }}>
    <Box
      sx={{
        px: 2,
        py: 1,
        borderBottom: 1,
        borderColor: "divider",
        backgroundColor: "background.paper",
        fontFamily: "monospace",
        fontWeight: "bold",
        overflowWrap: "anywhere",
      }}
    >
      {title}
    </Box>
    <Box
      component="pre"
      // it can be wider than a phone, and then somebody has to be able to scroll it with the keyboard
      tabIndex={0}
      sx={{
        m: 0,
        p: 2,
        overflowX: "auto",
        backgroundColor: "#000000b0",
        fontSize: "0.85rem",
        lineHeight: 1.6,
      }}
    >
      {children}
    </Box>
  </Box>
);
