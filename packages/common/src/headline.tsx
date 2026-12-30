import { Box, Typography, type TypographyProps } from "@mui/material";
import type { ReactNode } from "react";
import { moltenText } from "./mui-theme";

/** The part of a headline that matters */
export const Molten = ({ children }: { children: ReactNode }) => (
  <Box component="em" sx={{ fontStyle: "normal", ...moltenText }}>
    {children}
  </Box>
);

/** What a page has to say, in one sentence. With `Molten` around the part that matters. */
export const Headline = ({
  children,
  ...props
}: { children: ReactNode } & Pick<
  TypographyProps<"h1">,
  "variant" | "component" | "id" | "sx"
>) => (
  <Typography variant="h1" component="h1" {...props}>
    {children}
  </Typography>
);
