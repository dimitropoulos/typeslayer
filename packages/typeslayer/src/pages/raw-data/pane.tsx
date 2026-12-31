import { Box, Stack, Typography } from "@mui/material";
import { Headline } from "@typeslayer/common";
import type { ReactNode } from "react";

/** One file: what it is, what can be done with it, and what's in it */
export const Pane = ({
  title,
  size,
  description,
  children,
}: {
  title: string;
  size: number | null | undefined;
  description: ReactNode;
  children: ReactNode;
}) => (
  <Stack
    sx={{
      gap: 2.5,
      flex: "1 1 0",
      minWidth: 0,
      px: 5,
      py: 4,
      overflowY: "auto",
    }}
  >
    <Box>
      <Stack direction="row" sx={{ alignItems: "baseline", gap: 2 }}>
        <Headline variant="h2">{title}</Headline>
        {typeof size === "number" && (
          <Typography color="textSecondary">
            {size.toLocaleString()} bytes
          </Typography>
        )}
      </Stack>
      <Typography color="textSecondary" sx={{ mt: 0.5, maxWidth: 900 }}>
        {description}
      </Typography>
    </Box>
    {children}
  </Stack>
);
