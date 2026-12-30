import { Box, Divider, Typography } from "@mui/material";
import { Headline } from "@typeslayer/common";
import { About, UsefulLinks } from "@typeslayer/docs";
import { Page } from "../components/page";

export const AboutPage = () => (
  <Page width={960}>
    <Box>
      <Headline variant="h2">about TypeSlayer</Headline>
      <Typography color="textSecondary" sx={{ mt: 1 }}>
        who needs this stupid thing, anyway?
      </Typography>
    </Box>
    <About />
    <Divider />
    <UsefulLinks showGithub />
  </Page>
);
