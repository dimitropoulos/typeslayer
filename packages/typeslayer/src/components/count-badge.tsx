import { Box } from "@mui/material";
import { headingStyles } from "@typeslayer/common";
import type { ReactNode } from "react";

/** A number next to a name. It's only filled if it isn't like the others, so that there's somewhere to look. */
export const CountBadge = ({
  children,
  isProblem = false,
  title,
}: {
  children: ReactNode;
  isProblem?: boolean;
  title?: string;
}) => (
  <Box
    component="span"
    title={title}
    sx={{
      ...headingStyles,
      flexShrink: 0,
      px: 0.75,
      lineHeight: "20px",
      fontSize: "0.98rem",
      fontWeight: 600,
      fontVariantNumeric: "tabular-nums",
      whiteSpace: "nowrap",
      ...(isProblem && {
        fontWeight: 700,
        color: "common.white",
        backgroundColor: "primary.main",
      }),
    }}
  >
    {children}
  </Box>
);
