import type { Theme } from "@mui/material";
import { cellSelectionStyles } from "@typeslayer/common";

/** For tables with numbers in them. Text that's directly in a cell has to be in a `CellText`. Rows that can be picked have `aria-selected`. */
export const tableStyles = {
  width: "100%",
  borderCollapse: "collapse",
  fontVariantNumeric: "tabular-nums",
  ...cellSelectionStyles,
  "& th, & td": {
    px: 1.25,
    py: 0.75,
    borderBottom: 1,
    borderColor: "divider",
  },
  "& th": { textAlign: "left" },
  "& thead th": {
    position: "sticky",
    top: 0,
    zIndex: 1,
    py: 0.75,
    fontWeight: 400,
    fontSize: "0.9rem",
    whiteSpace: "nowrap",
    color: "text.secondary",
    backgroundColor: "background.default",
  },
  "& .number": { textAlign: "right", whiteSpace: "nowrap" },
  // which row it is. that's not worth copying along with the others.
  "& .index": { userSelect: "none", color: "text.secondary" },
  "& tbody tr[aria-selected]": { cursor: "pointer" },
  "& tbody tr:hover": { backgroundColor: "action.hover" },
  '& tbody tr[aria-selected="true"]': {
    backgroundColor: "action.selected",
    boxShadow: ({ palette }: Theme) => `inset 3px 0 ${palette.primary.light}`,
  },
} as const;
