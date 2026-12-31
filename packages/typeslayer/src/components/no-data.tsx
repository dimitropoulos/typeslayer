import { Alert, Box } from "@mui/material";
import { PageLink } from "./page";

export const NoData = () => (
  <Box sx={{ p: 4 }}>
    <Alert severity="info">
      it looks like you haven't run diagnostics yet. go to{" "}
      <PageLink to="/start">Start</PageLink>.
    </Alert>
  </Box>
);
