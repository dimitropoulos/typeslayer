import CssBaseline from "@mui/material/CssBaseline";
import { ThemeProvider } from "@mui/material/styles";
import { muiTheme } from "@typeslayer/common";
import { type Platform, PlatformProvider } from "@typeslayer/docs";
import { FeedbackForm } from "./feedback-form";
import type { Page } from "./pages";

const platform: Platform = {
  feedbackForm: <FeedbackForm />,
  externalLinkProps: () => ({}),
  // The app's pages aren't here, so this goes to where we say what they are
  appHref: path =>
    path === "/start"
      ? "/docs"
      : path === "/about"
        ? "/#why-i-made-it"
        : path === "/award-winners"
          ? "/docs/awards"
          : `/docs/the-app#${path.split("/")[1]}`,
};

export const Site = ({ page }: { page: Page }) => (
  <ThemeProvider theme={muiTheme}>
    <CssBaseline />
    <PlatformProvider value={platform}>{page.content}</PlatformProvider>
  </ThemeProvider>
);
