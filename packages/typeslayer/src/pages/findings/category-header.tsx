import { Box, Typography } from "@mui/material";
import { Headline } from "@typeslayer/common";
import type { ReactNode } from "react";

/** What it is, and what's the case in this project */
export const CategoryHeader = ({
  title,
  color,
  children,
}: {
  title: ReactNode;
  color?: "success.main";
  children: ReactNode;
}) => (
  <Box>
    <Headline variant="h2" {...(color && { sx: { color } })}>
      {title}
    </Headline>
    <Typography
      component="div"
      color="textSecondary"
      sx={{ mt: 1, maxWidth: 800, "& strong": { color: "text.primary" } }}
    >
      {children}
    </Typography>
  </Box>
);
