import { Box, Button, Stack, Typography } from "@mui/material";
import { headingStyles, heat, metal } from "@typeslayer/common";
import { useState } from "react";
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

const barStyles = {
  display: "flex",
  // side by side, there's no space for the names on a phone
  flexDirection: { xs: "column", md: "row" },
  height: { xs: 330, md: 76 },
} as const;

const Part = ({
  name,
  seconds,
  color,
  isGone = false,
}: {
  name?: string;
  seconds: number;
  color: string;
  isGone?: boolean;
}) => (
  <Box
    aria-hidden={isGone}
    sx={{
      flex: `${isGone ? 0 : seconds} 1 0`,
      minWidth: 0,
      minHeight: 0,
      // not a gap of the bar, which would stay when this is gone
      mr: { md: isGone ? 0 : "2px" },
      mb: { xs: isGone ? 0 : "2px", md: 0 },
      overflow: "hidden",
      whiteSpace: "nowrap",
      backgroundColor: color,
      transition: "flex-grow 0.35s ease-out",
      "@media (prefers-reduced-motion: reduce)": { transition: "none" },
    }}
  >
    <Box
      sx={{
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

export const BlackBox = () => {
  const [slain, setSlain] = useState<readonly string[]>([]);
  const isSlain = (name: string) => slain.includes(name);
  const saved = types
    .filter(({ name }) => isSlain(name))
    .reduce((sum, { seconds }) => sum + seconds, 0);
  const all = types.reduce((sum, { seconds }) => sum + seconds, OTHERS);

  return (
    <Section
      id="why"
      title="the compiler is a black box"
      lead={
        <>
          one type somewhere can bring down the type checking of your whole app,
          and all you see is that everything is slow. TypeScript 7 does the same
          work faster, but it's still work, and it still doesn't tell you what
          it was for.
        </>
      }
    >
      <Stack sx={{ gap: 1.5 }}>
        <Subheading>what the compiler tells you</Subheading>
        <Box sx={{ ...barStyles, height: 76 }}>
          <Part seconds={all - saved} color={metal[4]} />
          <Box sx={{ flex: `${saved} 1 0`, minWidth: 0, minHeight: 0 }} />
        </Box>
      </Stack>
      <Stack sx={{ gap: 1.5 }}>
        <Subheading>what TypeSlayer tells you</Subheading>
        <Box sx={{ ...barStyles, mb: 7 }}>
          {types.map(({ name, ...type }) => (
            <Part key={name} name={name} {...type} isGone={isSlain(name)} />
          ))}
          <Others />
          <Box
            sx={{
              flex: `${saved} 1 0`,
              minWidth: 0,
              minHeight: 0,
              transition: "flex-grow 0.35s ease-out",
              "@media (prefers-reduced-motion: reduce)": { transition: "none" },
            }}
          />
        </Box>
      </Stack>
      <Stack
        direction="row"
        sx={{
          gap: 3,
          flexWrap: "wrap",
          alignItems: "flex-end",
          justifyContent: "space-between",
        }}
      >
        <Stack sx={{ gap: 1.5 }}>
          <Typography>
            usually it's only a few types. go on, slay these three.
          </Typography>
          <Stack direction="row" sx={{ gap: 1, flexWrap: "wrap" }}>
            {types.map(({ name }) => (
              <Button
                key={name}
                variant={isSlain(name) ? "outlined" : "contained"}
                onClick={() =>
                  setSlain(names =>
                    names.includes(name)
                      ? names.filter(other => other !== name)
                      : [...names, name],
                  )
                }
                sx={{ minWidth: 200 }}
              >
                {isSlain(name) ? "bring back" : "slay"} {name}
              </Button>
            ))}
          </Stack>
        </Stack>
        <Box aria-live="polite" sx={{ minWidth: 230 }}>
          <Typography color="textSecondary">type checking takes</Typography>
          <Typography
            component="div"
            sx={{
              ...headingStyles,
              fontSize: { xs: "2.8rem", md: "3.6rem" },
              fontWeight: 800,
              lineHeight: 1,
            }}
          >
            {all - saved} seconds
          </Typography>
        </Box>
      </Stack>
      <Typography variant="body2" color="textSecondary">
        this project is made up. in yours, TypeSlayer shows you which ones they
        are.
      </Typography>
    </Section>
  );
};
