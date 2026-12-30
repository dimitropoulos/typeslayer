import { Box, ButtonBase, Stack, Typography } from "@mui/material";
import { createLink } from "@tanstack/react-router";
import { metal } from "@typeslayer/common";
import type { ReactNode } from "react";

/** The list at the left of a page. All of it is always there, and it scrolls on its own. */
export const SideNav = ({
  label,
  width = 280,
  children,
}: {
  label: string;
  width?: number;
  children: ReactNode;
}) => (
  <Stack
    component="nav"
    aria-label={label}
    sx={{
      width,
      flexShrink: 0,
      height: "100%",
      overflowY: "auto",
      gap: 2,
      py: 2,
      borderRight: 1,
      borderColor: "divider",
      backgroundColor: `${metal[1]}B0`,
    }}
  >
    {children}
  </Stack>
);

export const SideNavGroup = ({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) => (
  <Box>
    <Typography
      variant="h6"
      component="h2"
      sx={{ px: 2, pb: 0.5, color: "text.primary" }}
    >
      {title}
    </Typography>
    {children}
  </Box>
);

export const sideNavRowStyles = {
  font: "inherit",
  width: "100%",
  justifyContent: "flex-start",
  gap: 1.25,
  px: 2,
  py: 0.6,
  color: "text.secondary",
  "& .MuiSvgIcon-root": { fontSize: 17, opacity: 0.7 },
  "&:hover": { backgroundColor: metal[3], color: "text.primary" },
  "&[aria-current]": {
    color: "common.white",
    fontWeight: 600,
    background: "linear-gradient(90deg, #A31D0E90, transparent)",
    boxShadow: "inset 3px 0 #FF5A2B",
  },
} as const;

export const SideNavLink = createLink(ButtonBase);

/** The name in a row. It's cut off if there's no room, and then its title has all of it. */
export const SideNavLabel = ({ children }: { children: string }) => (
  <Box
    component="span"
    title={children}
    sx={{
      flexGrow: 1,
      textAlign: "left",
      whiteSpace: "nowrap",
      overflow: "hidden",
      textOverflow: "ellipsis",
    }}
  >
    {children}
  </Box>
);
