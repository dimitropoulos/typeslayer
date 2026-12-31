import Checklist from "@mui/icons-material/Checklist";
import GeneratingTokens from "@mui/icons-material/GeneratingTokens";
import Hub from "@mui/icons-material/Hub";
import PowerSettingsNew from "@mui/icons-material/PowerSettingsNew";
import SmartToy from "@mui/icons-material/SmartToy";
import Terminal from "@mui/icons-material/Terminal";
import ZoomIn from "@mui/icons-material/ZoomIn";

export const EXPLORE_PAGES = [
  { page: "app-started", title: "App launches", Icon: PowerSettingsNew },
  {
    page: "generate-trace",
    title: "Generating traces",
    Icon: GeneratingTokens,
  },
  { page: "analyze-trace", title: "Analyzing traces", Icon: ZoomIn },
  { page: "type-graph", title: "Type graphs", Icon: Hub },
  { page: "mcp", title: "MCP tool calls", Icon: SmartToy },
  { page: "cli", title: "Command line", Icon: Terminal },
  { page: "ci", title: "CI", Icon: Checklist },
] as const;
