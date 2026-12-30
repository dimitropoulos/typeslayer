import {
  Box,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  Tooltip,
  Typography,
} from "@mui/material";
import type { Series } from "../../shared/api";
import { formatBucket, formatNumber } from "../utils";

export interface ChartKey<K extends string> {
  key: K;
  label: string;
  color: string;
}

/** Round numbers from 0 up to at least `max` */
export const getTicks = (max: number) => {
  const rough = Math.max(max, 1) / 4;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = Math.max(
    1,
    [1, 2, 5, 10].map(n => n * power).find(n => n >= rough) ?? rough,
  );
  const count = Math.ceil(Math.max(max, 1) / step);
  return Array.from({ length: count + 1 }, (_, i) => i * step);
};

const HEIGHT = 200;

const Legend = <K extends string>({ keys }: { keys: ChartKey<K>[] }) => (
  <Stack direction="row" sx={{ gap: 2, flexWrap: "wrap", mb: 1.5 }}>
    {keys.map(({ key, label, color }) => (
      <Stack key={key} direction="row" sx={{ gap: 0.75, alignItems: "center" }}>
        <Box sx={{ width: 10, height: 10, backgroundColor: color }} />
        <Typography variant="body2">{label}</Typography>
      </Stack>
    ))}
  </Stack>
);

/** Stacked columns, one for each day, week or month */
export const TimeChart = <K extends string>({
  series: { unit, buckets },
  keys,
}: {
  series: Series<K>;
  /** from the bottom to the top */
  keys: ChartKey<K>[];
}) => {
  const totalOf = (values: Record<K, number>) =>
    keys.reduce((sum, { key }) => sum + values[key], 0);
  const ticks = getTicks(
    Math.max(...buckets.map(({ values }) => totalOf(values))),
  );
  const top = ticks[ticks.length - 1];
  const labelEvery = Math.ceil(buckets.length / 6);
  // a label is wider than its bar, so close to the end it wouldn't fit
  const hasSpace = (index: number) => buckets.length - index >= labelEvery / 2;

  return (
    <Box>
      {keys.length > 1 && <Legend keys={keys} />}
      <Stack direction="row" sx={{ gap: 1 }}>
        <Box
          aria-hidden
          sx={{
            position: "relative",
            width: 36,
            height: HEIGHT,
            flexShrink: 0,
          }}
        >
          {ticks.map(tick => (
            <Typography
              key={tick}
              variant="caption"
              color="textSecondary"
              sx={{
                position: "absolute",
                right: 0,
                bottom: `${(tick / top) * 100}%`,
                transform: "translateY(50%)",
                lineHeight: 1,
                fontVariantNumeric: "tabular-nums",
              }}
            >
              {formatNumber(tick)}
            </Typography>
          ))}
        </Box>

        <Box sx={{ flexGrow: 1, minWidth: 0 }}>
          <Box sx={{ position: "relative", height: HEIGHT }}>
            {ticks.map(tick => (
              <Box
                key={tick}
                aria-hidden
                sx={{
                  position: "absolute",
                  left: 0,
                  right: 0,
                  bottom: `${(tick / top) * 100}%`,
                  borderBottom: 1,
                  borderColor: "divider",
                }}
              />
            ))}
            <Stack
              direction="row"
              sx={{ position: "absolute", inset: 0, alignItems: "stretch" }}
            >
              {buckets.map(({ start, values }) => {
                const present = keys.filter(({ key }) => values[key] > 0);
                const lines = keys.map(
                  ({ key, label }) => `${label}: ${formatNumber(values[key])}`,
                );
                const when = formatBucket(start, unit, true);
                return (
                  <Tooltip
                    key={start}
                    enterTouchDelay={0}
                    title={
                      <>
                        <b>{when}</b>
                        {lines.map(line => (
                          <div key={line}>{line}</div>
                        ))}
                      </>
                    }
                  >
                    <Stack
                      role="img"
                      tabIndex={0}
                      aria-label={`${when}. ${lines.join(", ")}`}
                      sx={{
                        flex: "1 1 0",
                        minWidth: 0,
                        px: "1px",
                        flexDirection: "column-reverse",
                        alignItems: "center",
                        gap: "2px",
                        "&:hover, &:focus-visible": {
                          backgroundColor: "action.hover",
                          outline: "none",
                        },
                      }}
                    >
                      {present.map(({ key, color }, index) => (
                        <Box
                          key={key}
                          sx={{
                            width: "100%",
                            maxWidth: 24,
                            minHeight: 2,
                            height: `${(values[key] / top) * 100}%`,
                            backgroundColor: color,
                            borderRadius:
                              index === present.length - 1 ? "4px 4px 0 0" : 0,
                          }}
                        />
                      ))}
                    </Stack>
                  </Tooltip>
                );
              })}
            </Stack>
          </Box>
          <Stack direction="row" aria-hidden sx={{ height: 24, pt: 0.75 }}>
            {buckets.map(({ start }, index) => (
              <Box key={start} sx={{ flex: "1 1 0", minWidth: 0 }}>
                {index % labelEvery === 0 && hasSpace(index) && (
                  <Typography
                    variant="caption"
                    color="textSecondary"
                    sx={{ whiteSpace: "nowrap", lineHeight: 1 }}
                  >
                    {formatBucket(start, unit)}
                  </Typography>
                )}
              </Box>
            ))}
          </Stack>
        </Box>
      </Stack>

      <Box component="details" sx={{ mt: 1 }}>
        <Typography
          component="summary"
          variant="body2"
          color="textSecondary"
          sx={{ cursor: "pointer", width: "fit-content" }}
        >
          show as a table
        </Typography>
        <Box sx={{ maxHeight: 320, overflow: "auto", mt: 1 }}>
          <Table>
            <TableHead>
              <TableRow>
                <TableCell>When</TableCell>
                {keys.map(({ key, label }) => (
                  <TableCell key={key} align="right">
                    {label}
                  </TableCell>
                ))}
              </TableRow>
            </TableHead>
            <TableBody>
              {buckets.toReversed().map(({ start, values }) => (
                <TableRow key={start}>
                  <TableCell>{formatBucket(start, unit, true)}</TableCell>
                  {keys.map(({ key }) => (
                    <TableCell key={key} align="right">
                      {values[key].toLocaleString("en-US")}
                    </TableCell>
                  ))}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Box>
      </Box>
    </Box>
  );
};
