import { Box } from "@mui/material";
import type { ReactNode } from "react";

/**
 * WebKit also fills the space around the text when it's selected, which looks broken in the cells of a table. This and
 * `CellText` around text that's directly in a cell make it fill only the text.
 */
export const cellSelectionStyles = {
  // without anything in it, the text would have this too
  "& td:has(> *)::selection, & th:has(> *)::selection": {
    backgroundColor: "transparent",
  },
} as const;

/** All text that's directly in a cell has to be in one of these, if the table has `cellSelectionStyles` */
export const CellText = ({ children }: { children: ReactNode }) => (
  <Box
    component="span"
    sx={{
      display: "inline-block",
      maxWidth: "100%",
      verticalAlign: "top",
      // the one of the cell doesn't work for what's in here
      overflow: "hidden",
      textOverflow: "ellipsis",
    }}
  >
    {children}
  </Box>
);
