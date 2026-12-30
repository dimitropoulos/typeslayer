import { Box } from "@mui/material";
import type { LeaderboardNumber } from "@typeslayer/analytics";
import { cold, heat, metal } from "@typeslayer/common";
import { formatNumber } from "./format";

/**
 * Where you are between the others. Only the ten highest and lowest are known,
 * and they're so far apart that every step has to be a multiple.
 */
export const StripPlot = ({
  number,
  own,
  isProblem,
}: {
  number: LeaderboardNumber;
  own: number | undefined;
  isProblem: boolean;
}) => {
  const { format, median, top10, bottom10 } = number;
  const others = [...new Set([...bottom10, ...top10])];
  const all = [...others, median, ...(own === undefined ? [] : [own])];
  const positive = all.filter(value => value > 0);
  if (positive.length === 0) {
    return null;
  }

  const base = format === "bytes" ? 1024 : 10;
  const step = (value: number) => Math.log(value) / Math.log(base);
  const first = Math.floor(step(Math.min(...positive)));
  const last = Math.max(first + 1, Math.ceil(step(Math.max(...positive))));
  const hasZero = all.some(value => value <= 0);
  // zero is infinitely far away, so it gets a place of its own
  const start = hasZero ? first - 1 : first;
  const position = (value: number) =>
    `${((value > 0 ? step(value) - start : 0) / (last - start)) * 100}%`;

  const every = Math.ceil((last - first + 1) / 9);
  const ticks = [
    ...(hasZero ? [0] : []),
    ...Array.from(
      { length: last - first + 1 },
      (_, index) => base ** (first + index),
    ).filter((_, index) => index % every === 0),
  ];

  // names that would be on top of each other go on the other side
  const isOwnRight =
    own !== undefined && (own > 0 ? step(own) : start) > (start + last) / 2;
  const isMedianLeft = own !== undefined && own >= median;

  return (
    <Box
      role="img"
      aria-label={`the median is ${formatNumber(format, median)}${own === undefined ? "" : `, and yours is ${formatNumber(format, own)}`}`}
      sx={{ position: "relative", height: 128, mx: 4 }}
    >
      {ticks.map((tick, index) => (
        <Box
          key={tick}
          sx={{
            position: "absolute",
            left: position(tick),
            top: 0,
            bottom: 24,
            borderLeft: 1,
            borderColor: metal[4],
          }}
        >
          <Box
            sx={{
              position: "absolute",
              top: "100%",
              left: 0,
              pt: 0.5,
              transform: "translateX(-50%)",
              whiteSpace: "nowrap",
              fontSize: "0.85rem",
              color: "text.secondary",
            }}
          >
            {hasZero && index === 0 ? "0" : formatNumber(format, tick)}
          </Box>
        </Box>
      ))}
      <Box
        sx={{
          position: "absolute",
          left: 0,
          right: 0,
          bottom: 24,
          borderTop: 1,
          borderColor: metal[5],
        }}
      />
      {others.map(value => (
        <Box
          key={value}
          title={formatNumber(format, value)}
          sx={{
            position: "absolute",
            left: position(value),
            bottom: 34,
            width: 11,
            height: 11,
            ml: "-5.5px",
            borderRadius: "50%",
            backgroundColor: cold,
            boxShadow: `0 0 0 2px ${metal[0]}`,
          }}
        />
      ))}
      <Box
        sx={{
          position: "absolute",
          left: position(median),
          bottom: 24,
          height: 66,
          borderLeft: "2px solid",
          borderColor: "text.primary",
        }}
      >
        <Box
          sx={{
            position: "absolute",
            top: -4,
            ...(isMedianLeft && position(median) !== "0%"
              ? { right: 8 }
              : { left: 6 }),
            whiteSpace: "nowrap",
            fontSize: "0.92rem",
          }}
        >
          median {formatNumber(format, median)}
        </Box>
      </Box>
      {own !== undefined && (
        <Box
          sx={{
            position: "absolute",
            left: position(own),
            bottom: 24,
            height: 80,
            borderLeft: "2px solid",
            borderColor: isProblem ? heat.high : "secondary.main",
          }}
        >
          <Box
            sx={{
              position: "absolute",
              top: -18,
              ...(isOwnRight ? { right: 8 } : { left: 6 }),
              whiteSpace: "nowrap",
              fontWeight: 700,
            }}
          >
            you {formatNumber(format, own)}
          </Box>
        </Box>
      )}
    </Box>
  );
};
