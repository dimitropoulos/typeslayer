import { Box } from "@mui/material";
import { metal } from "@typeslayer/common";
import { type Group, type Measure, totalsOf } from "./groups";
import { formatMeasure, formatShare } from "./format";

/** How much of everything each group is */
export const ShareBar = ({
  groups,
  measure,
  onPick,
}: {
  groups: Group[];
  measure: Measure;
  onPick: (id: string) => void;
}) => {
  const parts = groups
    .map(({ id, name, files }) => ({
      id,
      name,
      value: totalsOf(files)[measure],
    }))
    .filter(({ value }) => value > 0)
    .sort((a, b) => b.value - a.value);
  const total = parts.reduce((sum, { value }) => sum + value, 0);

  return total === 0 ? null : (
    <Box
      role="group"
      aria-label="where they come from"
      sx={{
        display: "flex",
        flexShrink: 0,
        height: 46,
        backgroundColor: metal[1],
      }}
    >
      {parts.map(({ id, name, value }) => {
        const share = value / total;
        const label = `${name}: ${formatMeasure(value, measure)}, ${formatShare(share)}`;
        return (
          <Box
            key={id}
            component="button"
            type="button"
            title={label}
            aria-label={label}
            onClick={() => onPick(id)}
            // the widths have to stay the shares, also for hundreds of packages
            sx={{
              all: "unset",
              boxSizing: "border-box",
              width: `${share * 100}%`,
              minWidth: 0,
              overflow: "hidden",
              cursor: "pointer",
              display: "flex",
              flexDirection: "column",
              justifyContent: "center",
              whiteSpace: "nowrap",
              lineHeight: 1.25,
              fontSize: "0.9rem",
              backgroundColor: metal[4],
              ...(share > 0.004 && {
                borderRight: `2px solid ${metal[0]}`,
              }),
              ...(share > 0.05 && { px: 1 }),
              "&:hover": { filter: "brightness(1.25)" },
              "&:focus-visible": {
                outline: 2,
                outlineColor: "secondary.main",
                outlineOffset: -2,
              },
              "& span": { overflow: "hidden", textOverflow: "ellipsis" },
            }}
          >
            {share > 0.05 && (
              <>
                <Box component="span" sx={{ fontWeight: 600 }}>
                  {name}
                </Box>
                <span>{formatShare(share)}</span>
              </>
            )}
          </Box>
        );
      })}
    </Box>
  );
};
