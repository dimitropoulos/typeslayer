import { Box, Button, Stack, Tooltip, Typography } from "@mui/material";
import { type ReactNode, useState } from "react";
import { BAR_COLOR } from "../colors";
import { formatNumber, formatShare } from "../utils";

export interface BarItem {
  /** has to be unique in its list */
  label: string;
  count: number;
  icon?: ReactNode;
  /** instead of just the label */
  content?: ReactNode;
}

export const BarList = ({
  items,
  total,
  limit = 10,
  format = formatNumber,
  isExpandable = false,
}: {
  items: BarItem[];
  /** what the shares are of. Without it, there are no shares. */
  total?: number;
  /** the rest gets added up */
  limit?: number;
  format?: (value: number) => string;
  /** a button shows the rest */
  isExpandable?: boolean;
}) => {
  const [isExpanded, setIsExpanded] = useState(false);
  if (items.length === 0) {
    return <Typography color="textSecondary">nothing in this time.</Typography>;
  }

  // no reason to add up a single one
  const shown =
    !isExpanded && items.length > limit + 1 ? items.slice(0, limit) : items;
  const rest = items.slice(shown.length);
  const rows =
    rest.length > 0
      ? [
          ...shown,
          {
            label: `${rest.length} others`,
            ...(isExpandable && {
              content: (
                <Button
                  variant="text"
                  size="small"
                  onClick={() => setIsExpanded(true)}
                  sx={{ p: 0, minWidth: 0, textTransform: "none" }}
                >
                  {rest.length} others
                </Button>
              ),
            }),
            count: rest.reduce((sum, { count }) => sum + count, 0),
          },
        ]
      : shown;
  const max = Math.max(...rows.map(({ count }) => count), 1);

  return (
    <Stack component="ul" sx={{ gap: 1.25, m: 0, p: 0, listStyle: "none" }}>
      {rows.map(({ label, count, icon, content }: BarItem) => (
        <Box component="li" key={label}>
          <Stack direction="row" sx={{ gap: 1, alignItems: "center" }}>
            {icon}
            <Box sx={{ flexGrow: 1, minWidth: 0, overflowWrap: "anywhere" }}>
              {content ?? label}
            </Box>
            <Tooltip
              title={total === undefined ? "" : formatShare(count, total)}
              enterTouchDelay={0}
            >
              <Typography
                component="span"
                sx={{ fontVariantNumeric: "tabular-nums", flexShrink: 0 }}
              >
                {format(count)}
              </Typography>
            </Tooltip>
          </Stack>
          <Box
            aria-hidden
            sx={{
              mt: 0.5,
              height: 6,
              width: `${(count / max) * 100}%`,
              minWidth: count > 0 ? 3 : 0,
              backgroundColor: BAR_COLOR,
              borderRadius: "0 3px 3px 0",
            }}
          />
        </Box>
      ))}
    </Stack>
  );
};
