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

/** How often each of them worked */
export const OutcomeList = ({
  items,
}: {
  items: ({ label: string; icon?: ReactNode } & Outcomes)[];
}) =>
  items.length === 0 ? (
    <Typography color="textSecondary">nothing in this time.</Typography>
  ) : (
    <Stack sx={{ gap: 1.5 }}>
      {items.map(({ label, icon, success, fail }) => (
        <Box key={label}>
          <Stack direction="row" sx={{ gap: 1, alignItems: "center", mb: 0.5 }}>
            {icon}
            <Typography sx={{ flexGrow: 1 }}>{label}</Typography>
            <Typography variant="body2" color="textSecondary">
              {formatNumber(success)} of {formatNumber(success + fail)}
            </Typography>
            <Typography sx={{ minWidth: 44, textAlign: "right" }}>
              {formatShare(success, success + fail)}
            </Typography>
          </Stack>
          <OutcomeBar success={success} fail={fail} />
        </Box>
      ))}
    </Stack>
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

/** For what somebody has to look at */
export const WarningBadge = ({ children }: { children: ReactNode }) => (
  <Box
    component="span"
    sx={{
      display: "inline-block",
      px: 0.75,
      fontSize: "0.9rem",
      lineHeight: 1.5,
      fontWeight: 600,
      color: "common.white",
      backgroundColor: "primary.main",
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
        : "nothing in this time"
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
