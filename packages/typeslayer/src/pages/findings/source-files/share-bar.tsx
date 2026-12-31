import { Box } from "@mui/material";
import { cold, metal } from "@typeslayer/common";
import { type Group, type Measure, totalsOf } from "./groups";
import { formatMeasure, formatShare } from "./format";

const colors = {
  own: { backgroundColor: "#DAD7D5", color: metal[0] },
  library: { backgroundColor: cold, color: "#FFFFFF" },
  package: { backgroundColor: metal[4], color: "#EDEBEA" },
} as const;

/** How much of everything each group is. The project's own code always comes first. */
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
    .map(({ id, name, kind, files }) => ({
      id,
      name,
      kind,
      value: totalsOf(files)[measure],
    }))
    .filter(({ value }) => value > 0)
    .sort(
      (a, b) =>
        Number(b.kind === "own") - Number(a.kind === "own") ||
        b.value - a.value,
    );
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
      {parts.map(({ id, name, kind, value }) => {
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
              ...colors[kind],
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
