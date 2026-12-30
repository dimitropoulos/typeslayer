import { Box, Stack, Typography } from "@mui/material";
import { InlineCode } from "@typeslayer/common";
import avatar from "./assets/dimitropoulos.webp";
import { ExternalLink } from "./platform";

export const DISCORD = "https://discord.michigantypescript.com";

export const DimitropoulosAvatar = ({ size }: { size: number }) => (
  <img
    src={avatar}
    alt=""
    width={size}
    height={size}
    style={{ borderRadius: "50%", flexShrink: 0 }}
  />
);

/** Why there is a TypeSlayer, by who made it */
export const About = () => (
  <Stack sx={{ gap: 3 }}>
    <Typography>
      TypeSlayer is one of those things that most developers don't need. others
      might just find it lulzy to play around with.
    </Typography>
    <Typography>
      but then there's the power users. the library authors. the people
      attending SquiggleConf. you know the kind.
    </Typography>
    <Typography>
      for the people pushing the boundaries of TypeScript (or at companies doing
      so intentionally or not), a tool like this is something we haven't seen
      before. there were ways to trash <em>hours</em> messing with
      multi-hundred-megabyte JSON files. and that's not even counting the time
      required to learn how the TypeScript compiler works so you can understand
      the problem... it's a lot.
    </Typography>
    <Typography>
      consider the fact that this can sometimes feel like an impossible task for
      a library author because the code that actually exercises the library
      isn't directly accessible - it's in the <em>library user</em>'s code
      (which is usually private).
    </Typography>
    <Typography>
      I made TypeSlayer because I learned delulu-levels-of-detail about
      TypeScript performance tuning{" "}
      <ExternalLink href="https://youtu.be/0mCsluv5FXA">
        while getting Doom to run in TypeScript types
      </ExternalLink>
      , yet many of those techniques are still opaque to most people.
    </Typography>
    <Typography>
      I wanted to make it easy for others to put up PRs at their companies all
      like "I increased type-checking perf on this file by 380,000x and shaved
      23 seconds off every CI run" (real story btw lol). I took what I learned
      about how to debug type performance and wrapped it all up into this tool.
    </Typography>
    <Typography>hope you enjoy,</Typography>
    <Stack
      direction="row"
      sx={{ alignItems: "center", gap: 1, mt: "-20px !important" }}
    >
      <DimitropoulosAvatar size={32} />
      <Box>
        <Typography sx={{ lineHeight: 1.25 }}>Dimitri Mitropoulos</Typography>
        <Typography variant="body2">
          <InlineCode>dimitropoulos</InlineCode> on{" "}
          <ExternalLink href="https://github.com/dimitropoulos">
            GitHub
          </ExternalLink>{" "}
          and <ExternalLink href={DISCORD}>Discord</ExternalLink>
        </Typography>
      </Box>
    </Stack>
  </Stack>
);
