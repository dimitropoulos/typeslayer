import { Alert, Box, Stack, Tab, Tabs, Typography } from "@mui/material";
import { useNavigate, useParams } from "@tanstack/react-router";
import { McpSetup, McpToolList, McpTroubleshooting } from "@typeslayer/docs";
import type { SyntheticEvent } from "react";
import { TabLabel } from "../components/tab-label";
import { useAvailableTools } from "../hooks/tauri-hooks";

const tabDefinitions = [
  { label: "setup", key: "setup" },
  { label: "tools", key: "tools" },
  { label: "troubleshooting", key: "troubleshooting" },
];

export const Mcp = () => {
  const navigate = useNavigate();
  const params = useParams({ from: "/mcp/$tab" as const });
  const { data: tools } = useAvailableTools();

  const currentTabIndex = tabDefinitions.findIndex(t => t.key === params.tab);
  const tabIndex = currentTabIndex >= 0 ? currentTabIndex : 0;
  const currentTab = tabDefinitions[tabIndex].key;

  const handleTabChange = (_event: SyntheticEvent, newValue: number) => {
    navigate({ to: `/mcp/${tabDefinitions[newValue].key}` });
  };

  return (
    <Box sx={{ overflow: "auto", p: 4, height: "100%" }}>
      <Stack sx={{ gap: 2, maxWidth: "900px" }}>
        <Typography variant="h2">AI MCP Server</Typography>
        <Typography>
          your agent can use TypeSlayer by itself. it benchmarks your project,
          finds out which types make it slow, fixes them, and benchmarks again
          to prove that it worked. this window doesn't have to be open for that.
        </Typography>

        <Tabs
          value={tabIndex}
          onChange={handleTabChange}
          aria-label="MCP server tabs"
          sx={{ borderBottom: 1, borderColor: "divider" }}
        >
          {tabDefinitions.map(({ key, label }) => (
            <Tab
              key={key}
              label={
                <TabLabel
                  label={label}
                  count={key === "tools" ? (tools?.length ?? null) : null}
                />
              }
            />
          ))}
        </Tabs>

        {currentTab === "setup" && <McpSetup />}
        {currentTab === "tools" && <McpTools />}
        {currentTab === "troubleshooting" && <McpTroubleshooting />}
      </Stack>
    </Box>
  );
};

const McpTools = () => {
  const { data: tools, error } = useAvailableTools();

  if (error) {
    return <Alert severity="error">{String(error)}</Alert>;
  }

  return tools ? <McpToolList tools={tools} /> : null;
};
