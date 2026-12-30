import { Box, Divider, Stack, Typography } from "@mui/material";
import { About, UsefulLinks } from "@typeslayer/docs";

export function AboutPage() {
  return (
    <Box sx={{ px: 4, py: 4, maxWidth: 960, margin: "0 auto" }}>
      <Stack
        sx={{
          gap: 3,
          overflow: "auto",
        }}
      >
        <Box>
          <Typography variant="h3">about TypeSlayer</Typography>
          <Typography
            variant="subtitle1"
            sx={{
              color: "text.secondary",
            }}
          >
            who needs this stupid thing, anyway?
          </Typography>
        </Box>

        <Divider />
        <About />
        <Divider />
        <UsefulLinks showGithub />
      </Stack>
    </Box>
  );
}
