import AutoAwesome from "@mui/icons-material/AutoAwesome";
import AutoStories from "@mui/icons-material/AutoStories";
import Biotech from "@mui/icons-material/Biotech";
import Dashboard from "@mui/icons-material/Dashboard";
import Description from "@mui/icons-material/Description";
import Dvr from "@mui/icons-material/Dvr";
import Hub from "@mui/icons-material/Hub";
import Insights from "@mui/icons-material/Insights";
import MilitaryTech from "@mui/icons-material/MilitaryTech";
import PlayCircle from "@mui/icons-material/PlayCircle";
import Search from "@mui/icons-material/Search";
import Settings from "@mui/icons-material/Settings";
import Speed from "@mui/icons-material/Speed";
import type { ReactNode } from "react";

export interface Page {
  title: string;
  to: string;
  /** Everything below this belongs to the page */
  root: string;
  icon: ReactNode;
}

const page = (title: string, to: string, icon: ReactNode): Page => ({
  title,
  to,
  root: `/${to.split("/")[1]}`,
  icon,
});

/** What's in the outputs of a run */
export const views = [
  page("Start", "/start", <PlayCircle />),
  page("Findings", "/findings", <Insights />),
  page("Search Types", "/search", <Search />),
  page("Type Graph", "/type-graph", <Hub />),
  page("Treemap", "/treemap", <Dashboard />),
  page("Perfetto", "/perfetto", <Speed />),
  page("SpeedScope", "/speedscope", <Biotech />),
  page("Raw Data", "/raw-data/analyze-trace", <Description />),
];

export const integrations = [
  page("Agents", "/mcp/setup", <AutoAwesome />),
  page("CI", "/cicd-integration/github", <Dvr />),
  page("Leaderboard", "/leaderboard", <MilitaryTech />),
  page("Docs", "/docs", <AutoStories />),
  page("Settings", "/settings", <Settings />),
];
