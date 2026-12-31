import { Box, Button, Stack, Typography } from "@mui/material";
import { Code } from "@typeslayer/common";
import { Footer, Header } from "./layout";

const PIXELS = `
....######..########......######
...#######.##########....#######
..###.####.####..####...###.####
.###..####.####..####..###..####
###...####.####..####.###...####
##########.####..####.##########
##########.####..####.##########
......####.####..####.......####
......####.##########.......####
......####..########........####
.......###...##.####.........###
.......##....##..##...........##
.......#..........#...........##
...............................#`
  .trim()
  .split("\n");

const TOP = [255, 90, 43];
const BOTTOM = [110, 16, 8];

const colorOf = (row: number) =>
  `rgb(${TOP.map((from, index) =>
    Math.round(from + ((BOTTOM[index] - from) * row) / (PIXELS.length - 1)),
  ).join(" ")})`;

/** 404, in pixels that begin to melt */
const MeltingNumber = () => (
  <Box
    component="svg"
    aria-hidden
    viewBox={`0 0 ${PIXELS[0].length} ${PIXELS.length}`}
    shapeRendering="crispEdges"
    sx={{ width: "min(100%, 480px)", display: "block" }}
  >
    {PIXELS.map((line, row) => (
      <path
        key={row}
        fill={colorOf(row)}
        d={[...line.matchAll(/#+/g)]
          .map(
            ({ 0: { length }, index }) =>
              `M${index} ${row}h${length}v1h-${length}z`,
          )
          .join("")}
      />
    ))}
  </Box>
);

export const NotFound = () => (
  <>
    <Header />
    <Stack
      component="main"
      sx={{
        minHeight: "75svh",
        width: "min(100%, 620px)",
        mx: "auto",
        justifyContent: "center",
        alignItems: "flex-start",
        gap: 3,
        p: 3,
      }}
    >
      <MeltingNumber />
      <Box>
        <Typography variant="h1">this page hides from TypeSlayer</Typography>
        <Typography color="textSecondary">or it was never here.</Typography>
      </Box>
      <Code
        lang="typescript"
        hideCopyButton
        value={`// @ts-expect-error it was here yesterday
import { page } from "./this-page";`}
        sx={{ width: "100%" }}
      />
      <Stack direction="row" sx={{ gap: 1.5, flexWrap: "wrap" }}>
        <Button component="a" href="/" variant="contained">
          back to the start
        </Button>
        <Button component="a" href="/docs" variant="outlined">
          docs
        </Button>
        <Button component="a" href="/docs/feedback" variant="outlined">
          tell me what's missing
        </Button>
      </Stack>
    </Stack>
    <Footer />
  </>
);
