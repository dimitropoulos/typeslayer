import { Alert } from "@mui/material";
import { useNavigate, useParams } from "@tanstack/react-router";
import { McpSetup, McpToolList, McpTroubleshooting } from "@typeslayer/docs";
import { TabsPage } from "../components/tabs-page";
import { useAvailableTools } from "../hooks/tauri-hooks";

const tabs = [
  { label: "setup", key: "setup" },
  { label: "tools", key: "tools" },
  { label: "troubleshooting", key: "troubleshooting" },
] as const;

export const Mcp = () => {
  const navigate = useNavigate();
  const params = useParams({ from: "/mcp/$tab" as const });
  const { data: tools } = useAvailableTools();
  const { key: selected } =
    tabs.find(({ key }) => key === params.tab) ?? tabs[0];

  return (
    <TabsPage
      title="let your agent do it"
      lead="your agent can use TypeSlayer by itself, because it's an MCP server too. it benchmarks your project, finds out which types make it slow, fixes them, and benchmarks again to prove that it worked. this window doesn't have to be open for that."
      tabs={tabs.map(tab => ({
        ...tab,
        count: tab.key === "tools" ? tools?.length : undefined,
      }))}
      selected={selected}
      onSelect={tab => navigate({ to: "/mcp/$tab", params: { tab } })}
    >
      {selected === "setup" && <McpSetup />}
      {selected === "tools" && <McpTools />}
      {selected === "troubleshooting" && <McpTroubleshooting />}
    </TabsPage>
  );
};

const McpTools = () => {
  const { data: tools, error } = useAvailableTools();

  if (error) {
    return <Alert severity="error">{String(error)}</Alert>;
  }

  return tools ? <McpToolList tools={tools} /> : null;
};
