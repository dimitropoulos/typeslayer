import { Box, Stack, Typography } from "@mui/material";
import { panelBackground } from "@typeslayer/common";
import type { ReactNode } from "react";
import type { Outcomes, Spread } from "../../shared/api";
import { COLORS } from "../colors";
import { formatNumber, formatShare } from "../utils";

export const StatTile = ({
  label,
  value,
  note,
}: {
  label: string;
  value: ReactNode;
  note?: ReactNode;
}) => (
  <Box
    sx={{
      border: 1,
      borderColor: "divider",
      backgroundColor: panelBackground,
      px: 2,
      py: 1.5,
      minWidth: 0,
    }}
  >
    <Typography variant="body2" color="textSecondary">
      {label}
    </Typography>
    <Typography sx={{ fontSize: "1.75rem", fontWeight: 600, lineHeight: 1.3 }}>
      {value}
    </Typography>
    {note && (
      <Typography component="div" variant="body2" color="textSecondary">
        {note}
      </Typography>
    )}
  </Box>
);

/** Two next to each other on a phone */
export const StatTiles = ({ children }: { children: ReactNode }) => (
  <Box
    sx={{
      display: "grid",
      gap: { xs: 1, sm: 2 },
      gridTemplateColumns: {
        xs: "repeat(2, minmax(0, 1fr))",
        sm: "repeat(auto-fit, minmax(170px, 1fr))",
      },
    }}
  >
    {children}
  </Box>
);

/** The middle one, and what 9 of 10 stay below */
export const SpreadTile = ({
  label,
  spread,
  format,
}: {
  label: string;
  spread: Spread | null;
  format: (value: number) => string;
}) => (
  <StatTile
    label={label}
    value={spread ? format(spread.median) : "–"}
    note={
      spread
        ? `90% under ${format(spread.p90)}, most ${format(spread.max)}`
        : "Nothing in this time"
    }
  />
);

export const OutcomeBar = ({ success, fail }: Outcomes) => {
  const total = success + fail;
  if (total === 0) {
    return null;
  }
  return (
    <Stack
      direction="row"
      sx={{ height: 8, gap: "2px", overflow: "hidden", borderRadius: 1 }}
      aria-hidden
    >
      {success > 0 && (
        <Box sx={{ flexGrow: success, backgroundColor: COLORS.success }} />
      )}
      {fail > 0 && (
        <Box sx={{ flexGrow: fail, backgroundColor: COLORS.fail }} />
      )}
    </Stack>
  );
};

export const SuccessTile = ({
  label,
  outcomes,
}: {
  label: string;
  outcomes: Outcomes;
}) => {
  const { success, fail } = outcomes;
  return (
    <StatTile
      label={label}
      value={formatShare(success, success + fail)}
      note={
        <>
          <OutcomeBar {...outcomes} />
          <Box sx={{ mt: 0.75 }}>
            {formatNumber(success)} worked, {formatNumber(fail)} failed
          </Box>
        </>
      }
    />
  );
};
