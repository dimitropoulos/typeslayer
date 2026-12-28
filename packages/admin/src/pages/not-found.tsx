import { Box } from "@mui/material";
import { ButtonLink } from "../components/links";
import { Page } from "../components/page";

export const NotFoundPage = () => (
  <Page title="There's nothing here">
    <Box>
      <ButtonLink to="/" variant="contained">
        Go to the overview
      </ButtonLink>
    </Box>
  </Page>
);
