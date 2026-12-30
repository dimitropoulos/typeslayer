import GitHub from "@mui/icons-material/GitHub";
import {
  Box,
  Container,
  IconButton,
  Link,
  Stack,
  Typography,
} from "@mui/material";
import type { ReactNode } from "react";
import { DoomText } from "./doom/doom-text";

export const REPOSITORY = "https://github.com/dimitropoulos/typeslayer";

export const HEADER_HEIGHT = 60;

export const Header = ({ children }: { children?: ReactNode }) => (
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
    {children}
    <Box component="a" href="/" sx={{ display: "flex", mr: "auto" }}>
      <DoomText font="nightmare" pixel={{ xs: 1, sm: 2 }}>
        TypeSlayer
      </DoomText>
    </Box>
    <Link href="/docs" sx={{ color: "text.primary" }}>
      Docs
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
  { title: "Docs", href: "/docs" },
  { title: "Agents", href: "/docs/mcp" },
  { title: "CI", href: "/docs/ci" },
  { title: "CLI", href: "/docs/cli" },
  { title: "What it sends", href: "/docs/data-tracking" },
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
      aria-label="More"
      direction="row"
      sx={{ gap: 3, flexWrap: "wrap", justifyContent: "center" }}
    >
      {footerLinks.map(({ title, href }) => (
        <Link key={href} href={href}>
          {title}
        </Link>
      ))}
    </Stack>
    <Typography variant="body2" color="textSecondary">
      Made by <Link href="https://github.com/dimitropoulos">dimitropoulos</Link>
      . Not made by, or connected with, id Software.
    </Typography>
  </Stack>
);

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
    sx={{ py: { xs: 7, md: 11 }, px: { xs: 2, md: 3 } }}
  >
    <Stack sx={{ gap: { xs: 3, md: 4 } }}>
      <Stack sx={{ gap: 2 }}>
        <Typography variant="h2" sx={{ lineHeight: 1 }}>
          <DoomText pixel={{ xs: 2, md: 3 }}>{title}</DoomText>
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

export const Columns = ({ children }: { children: ReactNode }) => (
  <Box
    sx={{
      display: "grid",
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
