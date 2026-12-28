import GeneratingTokens from "@mui/icons-material/GeneratingTokens";
import Hub from "@mui/icons-material/Hub";
import PowerSettingsNew from "@mui/icons-material/PowerSettingsNew";
import SmartToy from "@mui/icons-material/SmartToy";
import ZoomIn from "@mui/icons-material/ZoomIn";
import type { SvgIconComponent } from "@mui/icons-material";
import type { EventName, Outcome, StatsPage } from "../shared/api";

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
    "App started",
    "success",
    PowerSettingsNew,
    "app-started",
  ),
  app_started_fail: kind(
    "App start failed",
    "fail",
    PowerSettingsNew,
    "app-started",
  ),
  generate_trace_success: kind(
    "Trace generated",
    "success",
    GeneratingTokens,
    "generate-trace",
  ),
  generate_trace_fail: kind(
    "Trace failed",
    "fail",
    GeneratingTokens,
    "generate-trace",
  ),
  analyze_trace_success: kind(
    "Trace analyzed",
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

export const EventIcon = ({ name }: { name: EventName }) => {
  const { Icon, outcome } = EVENT_KINDS[name];
  return <Icon color={outcome === "success" ? "success" : "error"} />;
};
