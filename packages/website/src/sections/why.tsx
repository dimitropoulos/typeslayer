import { Box } from "@mui/material";
import { About } from "@typeslayer/docs";
import { Section } from "../layout";

export const Why = () => (
  <Section
    id="why-i-made-it"
    title="why I made TypeSlayer"
    lead="who needs this stupid thing, anyway?"
  >
    <Box sx={{ maxWidth: 780 }}>
      <About />
    </Box>
  </Section>
);
