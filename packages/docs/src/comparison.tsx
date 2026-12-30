import { Box, Stack, Typography } from "@mui/material";
import { cold, metal } from "@typeslayer/common";

/** Measured with packages/cli/benchmarks/compare.ts. The README of the CLI says how. */
const traces = [
  {
    size: "3 MB, with its types",
    seconds: { original: 4.18, typeslayer: 0.14 },
    megabytes: { original: 378, typeslayer: 14 },
  },
  {
    size: "52 MB",
    seconds: { original: 2.13, typeslayer: 0.38 },
    megabytes: { original: 156, typeslayer: 32 },
  },
  {
    size: "519 MB",
    seconds: { original: 18.83, typeslayer: 3.86 },
    megabytes: { original: 573, typeslayer: 233 },
  },
];

const Bar = ({
  name,
  value,
  unit,
  share,
  isOurs = false,
}: {
  name: string;
  value: number;
  unit: string;
  share: number;
  isOurs?: boolean;
}) => (
  <Stack direction="row" sx={{ alignItems: "center", gap: 1 }}>
    <Typography
      variant="body2"
      sx={{
        width: 98,
        flexShrink: 0,
        textAlign: "right",
        color: isOurs ? "text.primary" : "text.secondary",
      }}
    >
      {name}
    </Typography>
    <Box sx={{ flexGrow: 1, minWidth: 0, mr: "70px" }}>
      <Box
        sx={{
          position: "relative",
          width: `${Math.max(share * 100, 0.8)}%`,
          height: 14,
          backgroundColor: isOurs ? "primary.main" : cold,
        }}
      >
        <Typography
          variant="body2"
          sx={{
            position: "absolute",
            left: "100%",
            top: "50%",
            transform: "translateY(-50%)",
            pl: 1,
            whiteSpace: "nowrap",
            fontWeight: isOurs ? 700 : 400,
          }}
        >
          {value} {unit}
        </Typography>
      </Box>
    </Box>
  </Stack>
);

const Chart = ({
  title,
  unit,
  measure,
}: {
  title: string;
  unit: string;
  measure: "seconds" | "megabytes";
}) => {
  const most = Math.max(...traces.map(trace => trace[measure].original));
  return (
    <Stack
      component="figure"
      sx={{
        m: 0,
        p: 2,
        gap: 2,
        minWidth: 0,
        border: 1,
        borderColor: "divider",
        backgroundColor: metal[1],
      }}
    >
      <Typography component="figcaption" variant="h6">
        {title}
      </Typography>
      {traces.map(({ size, [measure]: { original, typeslayer } }) => (
        <Stack key={size} sx={{ gap: 0.5 }}>
          <Stack
            direction="row"
            sx={{ justifyContent: "space-between", gap: 2 }}
          >
            <Typography variant="body2" color="textSecondary">
              {size}
            </Typography>
            <Typography variant="body2" sx={{ fontWeight: 700 }}>
              {Math.round((original / typeslayer) * 10) / 10}× less
            </Typography>
          </Stack>
          <Bar
            name="analyze-trace"
            value={original}
            unit={unit}
            share={original / most}
          />
          <Bar
            name="TypeSlayer"
            value={typeslayer}
            unit={unit}
            share={typeslayer / most}
            isOurs
          />
        </Stack>
      ))}
    </Stack>
  );
};

/** How long analyze-trace takes, and how long we do */
export const AnalyzeTraceComparison = () => (
  <Stack sx={{ gap: 1 }}>
    <Box
      sx={{
        display: "grid",
        gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 320px), 1fr))",
        gap: 2,
      }}
    >
      <Chart title="time" unit="s" measure="seconds" />
      <Chart title="memory" unit="MB" measure="megabytes" />
    </Box>
    <Typography variant="body2" color="textSecondary">
      the same trace files for both, and both found the same number of hot
      spots. with types, the original follows them further than TypeSlayer does,
      so that one isn't exactly the same work.
    </Typography>
  </Stack>
);

/** What analyze-trace doesn't do */
export const analyzeTraceExtras: { title: string; text: string }[] = [
  {
    title: "every limit of the compiler",
    text: "where it gave up on a type, with the file and the line, and also when there was no error.",
  },
  {
    title: "duplicate packages, with TypeScript 7 too",
    text: "which packages are in there more than once, and where each of them is.",
  },
  {
    title: "how long every file took",
    text: "to parse, to bind and to check, and not only for the slow ones.",
  },
  {
    title: "traces that aren't complete",
    text: "it tells you when the compiler was stopped halfway, instead of showing you half of the truth.",
  },
  {
    title: "every type checker on its own",
    text: "TypeScript 7 has several of them, and the same id is another type in each. it keeps them apart.",
  },
];
