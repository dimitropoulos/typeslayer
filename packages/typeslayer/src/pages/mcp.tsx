import ExpandMore from "@mui/icons-material/ExpandMore";
import {
  Accordion,
  AccordionDetails,
  AccordionSummary,
  Alert,
  Box,
  Link,
  Stack,
  Tab,
  Tabs,
  Typography,
} from "@mui/material";
import { useNavigate, useParams } from "@tanstack/react-router";
import { InlineCode } from "@typeslayer/common";
import type { ReactNode, SyntheticEvent } from "react";
import { Code } from "../components/code";
import { TabLabel } from "../components/tab-label";
import { createOpenHandler } from "../components/utils";
import { type ToolDefinition, useAvailableTools } from "../hooks/tauri-hooks";

const tabDefinitions = [
  { label: "Setup", key: "setup" },
  { label: "Tools", key: "tools" },
  { label: "Troubleshooting", key: "troubleshooting" },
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
          Your agent can use TypeSlayer by itself. It benchmarks your project,
          finds out which types make it slow, fixes them, and benchmarks again
          to prove that it worked. This window doesn't have to be open for that.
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

        {currentTab === "setup" && <Setup />}
        {currentTab === "tools" && <McpTools />}
        {currentTab === "troubleshooting" && <Troubleshooting />}
      </Stack>
    </Box>
  );
};

const server = { command: "npx", args: ["-y", "typeslayer", "mcp"] };
const commandLine = [server.command, ...server.args].join(" ");
const toJson = (config: unknown) => JSON.stringify(config, null, 2);

const clients = [
  {
    name: "Claude Code",
    url: "https://code.claude.com/docs/en/mcp",
    code: `claude mcp add typeslayer -- ${commandLine}`,
    fileName: undefined,
  },
  {
    name: "Codex",
    url: "https://developers.openai.com/codex/mcp",
    code: `codex mcp add typeslayer -- ${commandLine}`,
    fileName: undefined,
  },
  {
    name: "VS Code",
    url: "https://code.visualstudio.com/docs/copilot/customization/mcp-servers",
    code: toJson({ servers: { typeslayer: server } }),
    fileName: ".vscode/mcp.json",
  },
  {
    name: "Cursor and most others",
    url: "https://cursor.com/docs/context/mcp",
    code: toJson({ mcpServers: { typeslayer: server } }),
    fileName: ".cursor/mcp.json",
  },
];

const Setup = () => (
  <Stack sx={{ gap: 3 }}>
    <Stack sx={{ gap: 2 }}>
      <Typography variant="h4">1. Add it to your agent</Typography>
      {clients.map(({ name, url, code, fileName }) => (
        <Stack key={name} sx={{ gap: 1, alignItems: "flex-start" }}>
          <Link href={url} onClick={createOpenHandler(url)}>
            {name}
          </Link>
          <Code
            value={code}
            disableSyntaxHighlighting={!fileName}
            {...(fileName ? { fileName, hideFileNameIcon: true } : {})}
          />
        </Stack>
      ))}
    </Stack>

    <Stack sx={{ gap: 2, alignItems: "flex-start" }}>
      <Typography variant="h4">2. Ask it</Typography>
      <Typography>Open your project in your agent, and say:</Typography>
      <Code
        disableSyntaxHighlighting
        value="Use typeslayer to benchmark this project, and fix what makes type checking slow."
      />
      <Typography>
        In a monorepo you can say which package you mean, or ask it to find the
        slowest one first. Clients that support MCP prompts also have this one
        ready to use, as <InlineCode>slay</InlineCode>.
      </Typography>
    </Stack>
  </Stack>
);

const McpTools = () => {
  const { data: tools, error } = useAvailableTools();

  if (error) {
    return <Alert severity="error">{String(error)}</Alert>;
  }

  return (
    <Stack sx={{ gap: 2 }}>
      <Typography>
        You don't have to know these: your agent picks them by itself.
      </Typography>
      {tools?.map(tool => (
        <ToolCard key={tool.name} tool={tool} />
      ))}
    </Stack>
  );
};

const ToolCard = ({
  tool: { name, title, description, inputSchema },
}: {
  tool: ToolDefinition;
}) => {
  const parameters = Object.entries(inputSchema.properties ?? {});

  return (
    <Accordion>
      <AccordionSummary expandIcon={<ExpandMore />}>
        <Stack sx={{ gap: 2, alignItems: "center", flexDirection: "row" }}>
          <Typography variant="h4">
            <InlineCode>{name}</InlineCode>
          </Typography>
          <Typography color="textSecondary">{title}</Typography>
        </Stack>
      </AccordionSummary>
      <AccordionDetails>
        <Stack sx={{ gap: 2 }}>
          <Typography sx={{ whiteSpace: "pre-wrap" }}>{description}</Typography>
          {parameters.length > 0 && (
            <Typography variant="h6">Parameters</Typography>
          )}
          {parameters.map(([parameter, { description }]) => (
            <Stack key={parameter}>
              <Stack direction="row" sx={{ gap: 1 }}>
                <InlineCode>{parameter}</InlineCode>
                <Typography color="textSecondary">
                  {inputSchema.required?.includes(parameter)
                    ? "required"
                    : "optional"}
                </Typography>
              </Stack>
              <Typography>{description}</Typography>
            </Stack>
          ))}
        </Stack>
      </AccordionDetails>
    </Accordion>
  );
};

const problems: { title: string; answer: ReactNode }[] = [
  {
    title: "The agent doesn't see TypeSlayer",
    answer: (
      <>
        Restart the agent after adding it. Then run{" "}
        <InlineCode>{commandLine}</InlineCode> in a terminal: if that says that
        it's TypeSlayer's MCP server, then it works, and the problem is in the
        configuration of the agent.
      </>
    ),
  },
  {
    title: "It takes too long to start",
    answer: (
      <>
        The first time, <InlineCode>npx</InlineCode> has to download TypeSlayer.
        Run <InlineCode>{commandLine}</InlineCode> once in a terminal, and try
        again.
      </>
    ),
  },
  {
    title: "It says that TypeScript is too old",
    answer:
      "TypeSlayer needs TypeScript 7.1 or later in the project that you want to benchmark.",
  },
  {
    title: "It benchmarks the wrong project",
    answer: (
      <>
        Tell the agent which directory or which{" "}
        <InlineCode>tsconfig.json</InlineCode> you mean.
      </>
    ),
  },
];

const Troubleshooting = () => (
  <Stack sx={{ gap: 3 }}>
    {problems.map(({ title, answer }) => (
      <Box key={title}>
        <Typography variant="h6">{title}</Typography>
        <Typography>{answer}</Typography>
      </Box>
    ))}
  </Stack>
);
