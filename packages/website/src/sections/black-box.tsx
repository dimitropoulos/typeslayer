import { Box, Stack } from "@mui/material";
import { heat, metal } from "@typeslayer/common";
import type { ReactNode } from "react";
import { Section, Subheading } from "../layout";

/** A made up project, in which three types are what makes it slow */
const types = [
  { name: "RouterOutput", seconds: 11, color: heat.mid },
  { name: "DeepPartial", seconds: 6, color: "#A8200E" },
  { name: "ThemeProps", seconds: 4, color: "#7A170A" },
];
const OTHERS = 9;

/** How large the others are: a few that are small, and then more and more that hardly take any time */
const OTHER_SIZES = Array.from(
  { length: 70 },
  (_, index) => 100 * (index + 6) ** -1.5,
);

/** Both boxes are the same 30 seconds, so they always have to be the same size */
const barStyles = {
  display: "flex",
  gap: "2px",
  // side by side, there's no space for the names on a phone
  flexDirection: { xs: "column", md: "row" },
  height: { xs: 330, md: 76 },
} as const;

/** The part that repeats. A phone only shows one of it, and in the flat box on a wide screen there are two rows. */
const PATTERN = { columns: 14, rows: 9, cell: 38 };

/** Scattered at random, but the same every time, because the page is rendered before it gets to the browser */
const questionMarks = Array.from(
  { length: PATTERN.columns * PATTERN.rows },
  (_, index) => {
    const random = (salt: number) => {
      const value = Math.sin((index + 1) * 127.1 + salt * 311.7) * 43758.5453;
      return value - Math.floor(value);
    };
    const { columns, cell } = PATTERN;
    return {
      x: ((index % columns) + 0.35 + random(1) * 0.3) * cell,
      y: (Math.floor(index / columns) + 0.35 + random(2) * 0.3) * cell,
      size: 14 + random(3) * 20,
      angle: random(4) * 70 - 35,
      opacity: 0.035 + random(5) * 0.05,
    };
  },
);

type Mark = (typeof questionMarks)[number];
const isBehindText = ({ x, y }: Mark) => x < 125 && y < 42;

const QuestionMark = ({ x, y, size, angle, opacity }: Mark) => (
  <text
    x={x}
    y={y}
    fontSize={size}
    fill="#fff"
    fillOpacity={opacity}
    textAnchor="middle"
    dominantBaseline="central"
    transform={`rotate(${angle} ${x} ${y})`}
  >
    ?
  </text>
);

/** What's in the black box */
const QuestionMarks = () => (
  <Box
    component="svg"
    aria-hidden
    sx={{
      position: "absolute",
      inset: 0,
      width: "100%",
      height: "100%",
      typography: "h2",
    }}
  >
    <pattern
      id="question-marks"
      width={PATTERN.columns * PATTERN.cell}
      height={PATTERN.rows * PATTERN.cell}
      patternUnits="userSpaceOnUse"
    >
      {questionMarks
        .filter(mark => !isBehindText(mark))
        .map(mark => (
          <QuestionMark key={`${mark.x} ${mark.y}`} {...mark} />
        ))}
    </pattern>
    <rect width="100%" height="100%" fill="url(#question-marks)" />
    {/* the text is only in the first one, so the others don't need a gap for it */}
    {[1, 2].flatMap(repeat =>
      questionMarks.filter(isBehindText).map(mark => {
        const x = mark.x + repeat * PATTERN.columns * PATTERN.cell;
        return <QuestionMark key={x} {...mark} x={x} />;
      }),
    )}
  </Box>
);

const Part = ({
  name,
  seconds,
  color,
  children,
}: {
  name?: string;
  seconds: number;
  color: string;
  children?: ReactNode;
}) => (
  <Box
    sx={{
      position: "relative",
      flex: `${seconds} 1 0`,
      minWidth: 0,
      minHeight: 0,
      overflow: "hidden",
      whiteSpace: "nowrap",
      backgroundColor: color,
    }}
  >
    {children}
    <Box
      sx={{
        position: "relative",
        display: "flex",
        flexDirection: { md: "column" },
        gap: { xs: 1.5, md: 0 },
        px: 1.5,
        py: 1,
        color: "common.white",
      }}
    >
      {name && (
        <Box component="code" sx={{ font: "inherit", fontWeight: 600 }}>
          {name}
        </Box>
      )}
      <span>{seconds} seconds</span>
    </Box>
  </Box>
);

interface Rectangle {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** A treemap: fills it from the largest to the smallest, with rectangles that are as square as they can be */
const fill = (sizes: readonly number[], space: Rectangle): Rectangle[] => {
  if (sizes.length === 0) {
    return [];
  }
  const total = sizes.reduce((sum, size) => sum + size, 0);
  const isWide = space.width > space.height;
  const [long, short] = isWide
    ? [space.width, space.height]
    : [space.height, space.width];

  // how far from a square the worst one is, if this many of them share a row along the short side
  const worst = (count: number) => {
    const row = sizes.slice(0, count);
    const sum = row.reduce((a, b) => a + b, 0);
    const thickness = (sum / total) * long;
    return Math.max(
      ...row.map(size => {
        const length = (size / sum) * short;
        return Math.max(length / thickness, thickness / length);
      }),
    );
  };
  let count = 1;
  while (count < sizes.length && worst(count + 1) <= worst(count)) {
    count++;
  }

  const row = sizes.slice(0, count);
  const sum = row.reduce((a, b) => a + b, 0);
  const thickness = (sum / total) * long;
  let offset = 0;
  const rectangles = row.map(size => {
    const length = (size / sum) * short;
    const rectangle = isWide
      ? { x: space.x, y: space.y + offset, width: thickness, height: length }
      : { x: space.x + offset, y: space.y, width: length, height: thickness };
    offset += length;
    return rectangle;
  });
  return [
    ...rectangles,
    ...fill(
      sizes.slice(count),
      isWide
        ? { ...space, x: space.x + thickness, width: long - thickness }
        : { ...space, y: space.y + thickness, height: long - thickness },
    ),
  ];
};

/** About as wide and high as it is on a phone */
const PHONE = { x: 0, y: 0, width: 358, height: 100 };
const phoneRectangles = fill(OTHER_SIZES, PHONE);

const shade = (index: number) =>
  `color-mix(in srgb, ${metal[5]}, ${metal[3]} ${Math.min(100, index * 2)}%)`;

/** It's as long as the others together, but none of them is worth a look */
const Others = () => (
  <Box
    sx={{
      position: "relative",
      flex: `${OTHERS} 1 0`,
      minWidth: 0,
      minHeight: 0,
    }}
  >
    <Box
      sx={{ display: { xs: "none", md: "flex" }, gap: "1px", height: "100%" }}
    >
      {OTHER_SIZES.map((size, index) => (
        <Box
          key={size}
          sx={{
            flex: `${size} 1 0`,
            minWidth: 0,
            backgroundColor: shade(index),
          }}
        />
      ))}
    </Box>
    <Box
      component="svg"
      aria-hidden
      viewBox={`0 0 ${PHONE.width} ${PHONE.height}`}
      preserveAspectRatio="none"
      sx={{
        display: { xs: "block", md: "none" },
        width: "100%",
        height: "100%",
      }}
    >
      {phoneRectangles.map((rectangle, index) => (
        <rect
          key={index}
          {...rectangle}
          fill={shade(index)}
          stroke={metal[0]}
          vectorEffect="non-scaling-stroke"
        />
      ))}
    </Box>
    <Box sx={{ position: "absolute", top: "100%", left: 0, pt: 1 }}>
      <Box component="strong" sx={{ display: "block" }}>
        everything else
      </Box>
      <Box component="span" sx={{ color: "text.secondary" }}>
        {OTHERS} seconds, but it's hundreds of small ones
      </Box>
    </Box>
  </Box>
);

export const BlackBox = () => (
  <Section
    id="why"
    title="without TypeSlayer, type checking is a black box"
    lead={
      <>
        all you get is <em>time</em>. not which type took it, or where it is.
      </>
    }
  >
    <Stack sx={{ gap: 1.5 }}>
      <Subheading>what TypeScript tells you</Subheading>
      <Box sx={barStyles}>
        <Part
          seconds={types.reduce((sum, { seconds }) => sum + seconds, OTHERS)}
          color={metal[4]}
        >
          <QuestionMarks />
        </Part>
      </Box>
    </Stack>
    <Stack sx={{ gap: 1.5 }}>
      <Subheading>what TypeSlayer tells you</Subheading>
      {/* with space for what's below the others */}
      <Box sx={{ ...barStyles, mb: 7 }}>
        {types.map(type => (
          <Part key={type.name} {...type} />
        ))}
        <Others />
      </Box>
    </Stack>
  </Section>
);
