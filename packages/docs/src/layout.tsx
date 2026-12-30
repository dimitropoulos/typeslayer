import { Box, Stack, Typography } from "@mui/material";
import type { ReactNode } from "react";

/** The paragraphs of a page */
export const Text = ({ children }: { children: ReactNode }) => (
  <Stack sx={{ gap: 2, minWidth: 0 }}>{children}</Stack>
);

export const Section = ({
  title,
  icon,
  children,
}: {
  title: ReactNode;
  icon?: ReactNode;
  children: ReactNode;
}) => (
  <Stack sx={{ gap: 1, minWidth: 0 }}>
    <Stack direction="row" sx={{ gap: 1, alignItems: "center" }}>
      {icon}
      <Typography
        variant="h4"
        component="h2"
        sx={{ overflowWrap: "anywhere", minWidth: 0 }}
      >
        {title}
      </Typography>
    </Stack>
    {children}
  </Stack>
);

/** What something is called, and what it is */
export const Definition = ({
  term,
  children,
}: {
  term: ReactNode;
  children: ReactNode;
}) => (
  <Box sx={{ minWidth: 0 }}>
    <Box sx={{ overflowWrap: "anywhere" }}>{term}</Box>
    <Typography component="div">{children}</Typography>
  </Box>
);
