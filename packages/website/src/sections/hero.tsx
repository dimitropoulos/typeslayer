import { Box, Button, Stack, Typography } from "@mui/material";
import { metal } from "@typeslayer/common";
import corridorPhone from "../assets/corridor-phone.webp";
import corridor from "../assets/corridor.webp";
import { HEADER_HEIGHT, PAGE_WIDTH } from "../layout";
import { TwoWays } from "../two-ways";

/** The way in. The text is where the picture is dark, or below it on a phone. */
export const Hero = () => (
  <Box
    component="section"
    sx={{
      position: "relative",
      display: "flex",
      alignItems: "center",
      minHeight: { md: `min(860px, calc(100svh - ${HEADER_HEIGHT}px))` },
      overflow: "hidden",
    }}
  >
    <Box
      component="picture"
      sx={{
        position: "absolute",
        inset: 0,
        "& > img": {
          display: "block",
          width: "100%",
          height: "100%",
          objectFit: "cover",
          objectPosition: { xs: "50% 0", md: "70% 45%" },
        },
        "&::after": {
          content: '""',
          position: "absolute",
          inset: 0,
          background: {
            xs: `linear-gradient(transparent 25%, ${metal[0]}C0 48%, ${metal[0]} 92%)`,
            md: `linear-gradient(90deg, ${metal[0]}B0 25%, transparent 60%), linear-gradient(transparent 75%, ${metal[0]})`,
          },
        },
      }}
    >
      <source media="(max-width: 899px)" srcSet={corridorPhone} />
      <img src={corridor} alt="" width={1920} height={1200} />
    </Box>
    <Stack
      sx={{
        position: "relative",
        width: "100%",
        maxWidth: PAGE_WIDTH.landing,
        mx: "auto",
        px: { xs: 2, md: 3 },
        pt: { xs: 34, sm: 44, md: 8 },
        pb: { xs: 6, md: 10 },
        gap: 3,
        alignItems: "flex-start",
      }}
    >
      <Typography
        variant="h1"
        sx={{
          // each of the two sentences fits on one line, also on a phone
          fontSize: "min(3.3rem, 7.4vw)",
          lineHeight: 1.12,
          "& > span": { display: "block" },
        }}
      >
        <span>your TypeScript is suddenly slow.</span>{" "}
        <span>find out which types did it.</span>
      </Typography>
      <TwoWays />
      <Stack direction="row" sx={{ gap: 1.5, flexWrap: "wrap" }}>
        <Button component="a" href="#app" size="large" variant="contained">
          see what it shows
        </Button>
        <Button component="a" href="#agents" size="large" variant="outlined">
          let your agent do it
        </Button>
      </Stack>
    </Stack>
  </Box>
);
