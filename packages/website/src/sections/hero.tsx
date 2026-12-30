import { Box, Button, Stack, Typography } from "@mui/material";
import { Code } from "@typeslayer/common";
import { FireCanvas } from "../canvas/fire-canvas";
import { DoomText } from "../doom/doom-text";
import { HEADER_HEIGHT } from "../layout";

export const Hero = () => (
  <Box
    component="section"
    sx={{
      position: "relative",
      minHeight: `calc(100svh - ${HEADER_HEIGHT}px)`,
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
      overflow: "hidden",
    }}
  >
    <Box
      sx={{
        position: "absolute",
        inset: "auto 0 0 0",
        height: "72%",
        // the text has to stay readable
        maskImage: "linear-gradient(transparent, black 60%)",
      }}
    >
      <FireCanvas />
    </Box>
    <Stack
      sx={{
        position: "relative",
        alignItems: "center",
        textAlign: "center",
        gap: 3,
        px: 2,
        pt: 4,
        pb: { xs: 14, md: 20 },
        width: "100%",
        // the fire is behind this, and it burns where the pointer is
        pointerEvents: "none",
        "& a, & button, & pre, & code": { pointerEvents: "auto" },
      }}
    >
      <Typography variant="h1" sx={{ lineHeight: 0 }}>
        <DoomText font="nightmare" pixel={{ xs: 2, sm: 4, md: 6, lg: 8 }}>
          TypeSlayer
        </DoomText>
        <span className="visually-hidden">
          : find out why your TypeScript is slow
        </span>
      </Typography>
      <Typography
        component="p"
        sx={{
          fontSize: { xs: "1.25rem", md: "1.7rem" },
          fontWeight: 700,
          textShadow: "0 2px 8px black",
        }}
      >
        your TypeScript is suddenly slow. find out which types did it.
      </Typography>
      <Code
        value="npx typeslayer"
        disableSyntaxHighlighting
        sx={{
          width: "min(100%, 480px)",
          textAlign: "left",
          fontSize: { xs: "1.3rem", md: "1.7rem" },
          "& > div": {
            backgroundColor: "#000000d9",
            borderColor: "primary.main",
          },
        }}
      />
      <Typography
        sx={{
          maxWidth: 560,
          textShadow: "0 1px 6px black",
          textWrap: "balance",
        }}
      >
        it runs your own compiler, and opens an app that shows you everything it
        did.
      </Typography>
      <Stack
        direction="row"
        sx={{ gap: 2, flexWrap: "wrap", justifyContent: "center" }}
      >
        <Button component="a" href="#app" size="large" variant="contained">
          see what it shows
        </Button>
        <Button
          component="a"
          href="#agents"
          size="large"
          variant="outlined"
          sx={{ backgroundColor: "#000000b0" }}
        >
          let your agent do it
        </Button>
      </Stack>
    </Stack>
  </Box>
);
