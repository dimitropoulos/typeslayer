import { Box, Stack, Typography } from "@mui/material";
import { FireCanvas } from "../canvas/fire-canvas";
import { DoomText } from "../doom/doom-text";
import { TwoWays } from "../two-ways";

export const End = () => (
  <Box component="section" sx={{ position: "relative", overflow: "hidden" }}>
    <Box sx={{ position: "absolute", inset: 0 }}>
      <FireCanvas />
    </Box>
    <Stack
      sx={{
        position: "relative",
        pointerEvents: "none",
        "& button, & a, & div": { pointerEvents: "auto" },
        alignItems: "center",
        textAlign: "center",
        gap: 3,
        px: 2,
        pt: 8,
        // so that the fire is below the boxes
        pb: 40,
      }}
    >
      <Typography variant="h2" sx={{ lineHeight: 1 }}>
        <DoomText font="nightmare" pixel={{ xs: 2, sm: 4, md: 5 }}>
          rip and tear
        </DoomText>
      </Typography>
      <TwoWays />
    </Stack>
  </Box>
);
