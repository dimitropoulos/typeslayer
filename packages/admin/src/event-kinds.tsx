import AccountTree from "@mui/icons-material/AccountTree";
import Bolt from "@mui/icons-material/Bolt";
import BugReport from "@mui/icons-material/BugReport";
import EmojiEvents from "@mui/icons-material/EmojiEvents";
import Feedback from "@mui/icons-material/Feedback";
import GeneratingTokens from "@mui/icons-material/GeneratingTokens";
import Hub from "@mui/icons-material/Hub";
import ManageSearch from "@mui/icons-material/ManageSearch";
import MenuBook from "@mui/icons-material/MenuBook";
import OpenInNew from "@mui/icons-material/OpenInNew";
import PowerSettingsNew from "@mui/icons-material/PowerSettingsNew";
import SmartToy from "@mui/icons-material/SmartToy";
import Speed from "@mui/icons-material/Speed";
import TableChart from "@mui/icons-material/TableChart";
import ViewQuilt from "@mui/icons-material/ViewQuilt";
import ZoomIn from "@mui/icons-material/ZoomIn";
import type { SvgIconComponent } from "@mui/icons-material";
import type { EventName, McpTool, Outcome, StatsPage } from "../shared/api";

interface EventKind {
  title: string;
  outcome: Outcome;
  Icon: SvgIconComponent;
  page: Exclude<StatsPage, "overview">;
}

const kind = (
  title: string,
  outcome: Outcome,
  Icon: SvgIconComponent,
  page: EventKind["page"],
): EventKind => ({ title, outcome, Icon, page });

export const EVENT_KINDS: Record<EventName, EventKind> = {
  app_started_success: kind(
    "app started",
    "success",
    PowerSettingsNew,
    "app-started",
  ),
  app_started_fail: kind(
    "app start failed",
    "fail",
    PowerSettingsNew,
    "app-started",
  ),
  generate_trace_success: kind(
    "trace generated",
    "success",
    GeneratingTokens,
    "generate-trace",
  ),
  generate_trace_fail: kind(
    "trace failed",
    "fail",
    GeneratingTokens,
    "generate-trace",
  ),
  analyze_trace_success: kind(
    "trace analyzed",
    "success",
    ZoomIn,
    "analyze-trace",
  ),
  analyze_trace_fail: kind("Analysis failed", "fail", ZoomIn, "analyze-trace"),
  type_graph_success: kind("Graph built", "success", Hub, "type-graph"),
  type_graph_fail: kind("Graph failed", "fail", Hub, "type-graph"),
  mcp_tool_call_success: kind("MCP tool used", "success", SmartToy, "mcp"),
  mcp_tool_call_fail: kind("MCP tool failed", "fail", SmartToy, "mcp"),
};

export const TOOL_ICONS: Record<McpTool, SvgIconComponent> = {
  benchmark: Speed,
  inspect: ManageSearch,
  awards: EmojiEvents,
  treemap: ViewQuilt,
  query: TableChart,
  find_projects: AccountTree,
  open_in_app: OpenInNew,
  guide: MenuBook,
  bug_report: BugReport,
  feedback: Feedback,
  slay: Bolt,
};

export const EventIcon = ({ name }: { name: EventName }) => {
  const { Icon, outcome } = EVENT_KINDS[name];
  return <Icon color={outcome === "success" ? "success" : "error"} />;
};
