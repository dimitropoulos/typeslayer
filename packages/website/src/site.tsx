import CssBaseline from "@mui/material/CssBaseline";
import { ThemeProvider } from "@mui/material/styles";
import { muiTheme } from "@typeslayer/common";
import { type Platform, PlatformProvider } from "@typeslayer/docs";
import type { Page } from "./pages";

const platform: Platform = {
  externalLinkProps: () => ({}),
  // The app's pages aren't here, so this goes to where we say what they are
  appHref: path =>
    path === "/start"
      ? "/docs"
      : path === "/about"
        ? "https://github.com/dimitropoulos"
        : path === "/award-winners"
          ? "/docs/awards"
          : "/docs/the-app",
};

export const Site = ({ page }: { page: Page }) => (
  <ThemeProvider theme={muiTheme}>
    <CssBaseline />
    <PlatformProvider value={platform}>{page.content}</PlatformProvider>
  </ThemeProvider>
);
