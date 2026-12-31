import AccountTree from "@mui/icons-material/AccountTree";
import Bolt from "@mui/icons-material/Bolt";
import BugReport from "@mui/icons-material/BugReport";
import FolderCopy from "@mui/icons-material/FolderCopy";
import ViewStream from "@mui/icons-material/ViewStream";
import FactCheck from "@mui/icons-material/FactCheck";
import Feedback from "@mui/icons-material/Feedback";
import GeneratingTokens from "@mui/icons-material/GeneratingTokens";
import Hub from "@mui/icons-material/Hub";
import Insights from "@mui/icons-material/Insights";
import ManageSearch from "@mui/icons-material/ManageSearch";
import MenuBook from "@mui/icons-material/MenuBook";
import OpenInNew from "@mui/icons-material/OpenInNew";
import PowerSettingsNew from "@mui/icons-material/PowerSettingsNew";
import SmartToy from "@mui/icons-material/SmartToy";
import Speed from "@mui/icons-material/Speed";
import TableChart from "@mui/icons-material/TableChart";
import Terminal from "@mui/icons-material/Terminal";
import ViewQuilt from "@mui/icons-material/ViewQuilt";
import ZoomIn from "@mui/icons-material/ZoomIn";
import type { SvgIconComponent } from "@mui/icons-material";
import type { EventName, Outcome, StatsPage, Tool } from "../shared/api";

interface EventKind {
  title: string;
  outcome: Outcome;
  Icon: SvgIconComponent;
  /** CI has a page of its own, but its events are the ones of the command line */
  page: Exclude<StatsPage, "overview" | "ci" | "releases" | "ecosystem">;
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
  cli_command_success: kind("command worked", "success", Terminal, "cli"),
  cli_command_fail: kind("command failed", "fail", Terminal, "cli"),
};

export const TOOL_ICONS: Record<Tool, SvgIconComponent> = {
  check: FactCheck,
  "find-projects": AccountTree,
  "analyze-trace": ZoomIn,
  open: OpenInNew,
  "bug-report": BugReport,
  benchmark: Speed,
  inspect: ManageSearch,
  findings: Insights,
  treemap: ViewQuilt,
  files: FolderCopy,
  checkers: ViewStream,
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
