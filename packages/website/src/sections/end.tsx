import { Box, Stack, Typography } from "@mui/material";
import { Code } from "@typeslayer/common";
import { FireCanvas } from "../canvas/fire-canvas";
import { DoomText } from "../doom/doom-text";

export const End = () => (
  <Box component="section" sx={{ position: "relative", overflow: "hidden" }}>
    <Box sx={{ position: "absolute", inset: 0 }}>
      <FireCanvas />
    </Box>
    <Stack
      sx={{
        position: "relative",
        pointerEvents: "none",
        "& button, & pre": { pointerEvents: "auto" },
        alignItems: "center",
        textAlign: "center",
        gap: 3,
        px: 2,
        pt: 8,
        pb: 22,
      }}
    >
      <Typography variant="h2" sx={{ lineHeight: 1 }}>
        <DoomText font="nightmare" pixel={{ xs: 2, sm: 4, md: 5 }}>
          rip and tear
        </DoomText>
      </Typography>
      <Code
        value="npx typeslayer"
        disableSyntaxHighlighting
        sx={{
          width: "min(100%, 420px)",
          textAlign: "left",
          fontSize: "1.3rem",
          "& > div": {
            backgroundColor: "#000000d9",
            borderColor: "primary.main",
          },
        }}
      />
      <Typography sx={{ px: 1.5, py: 0.5, backgroundColor: "#000000b0" }}>
        it needs TypeScript 7.1 or later, and it's open source.
      </Typography>
    </Stack>
  </Box>
);
