import { Box, Button, Stack, Typography } from "@mui/material";
import { Code, metal } from "@typeslayer/common";
import corridorPhone from "../assets/corridor-phone.webp";
import corridor from "../assets/corridor.webp";
import { PixelLogo } from "../doom/doom-text";
import { HEADER_HEIGHT, PAGE_WIDTH } from "../layout";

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
      <Box sx={{ lineHeight: 0 }}>
        <PixelLogo pixel={{ xs: 2, sm: 3, md: 4 }} />
      </Box>
      <Typography
        variant="h1"
        sx={{
          maxWidth: "15em",
          fontSize: { xs: "2.1rem", md: "3.3rem" },
          lineHeight: 1.08,
          textWrap: "balance",
        }}
      >
        your TypeScript is suddenly slow. find out which types did it.
      </Typography>
      <Code
        value="npx typeslayer"
        disableSyntaxHighlighting
        sx={{
          width: "min(100%, 460px)",
          fontSize: { xs: "1.2rem", md: "1.4rem" },
          "& > div": { backgroundColor: metal[0], borderColor: metal[5] },
        }}
      />
      <Typography sx={{ maxWidth: 460 }}>
        it runs your own compiler, and opens an app that shows you everything it
        did.
      </Typography>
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
