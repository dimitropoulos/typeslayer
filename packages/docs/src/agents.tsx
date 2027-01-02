import ExpandMore from "@mui/icons-material/ExpandMore";
import MoreHoriz from "@mui/icons-material/MoreHoriz";
import {
  Accordion,
  AccordionDetails,
  AccordionSummary,
  Box,
  ButtonBase,
  Stack,
  Typography,
} from "@mui/material";
import { Code, InlineCode, metal } from "@typeslayer/common";
import { type ReactNode, useEffect, useId, useState } from "react";
import { AgentLogo, type AgentLogoName } from "./agent-logos";
import type { Doc } from "./doc";
import mcpTools from "./generated/mcp-tools.json";
import { Section, Text, toId } from "./layout";
import { lowercaseSentences } from "./lowercase";
import { DocLink, ExternalLink } from "./platform";

/** As the MCP server describes it to an agent */
export interface ToolDefinition {
  name: string;
  title?: string | null;
  description?: string | null;
  inputSchema: {
    properties?: Record<string, { description?: string }>;
    required?: string[];
  };
}

const server = { command: "npx", args: ["-y", "typeslayer", "mcp"] };
const commandLine = [server.command, ...server.args].join(" ");
const toJson = (config: unknown) => JSON.stringify(config, null, 2);

interface Agent {
  name: string;
  logo: AgentLogoName;
  url: string;
  /** What to run in a terminal */
  command?: string;
  /** What to write into which file, for the agents that don't have a command, or for one project */
  file?: { name: string; content: string };
  note?: ReactNode;
}

const standardConfig = toJson({ mcpServers: { typeslayer: server } });

export const agents: Agent[] = [
  {
    name: "Claude Code",
    logo: "claudeCode",
    url: "https://code.claude.com/docs/en/mcp",
    command: `claude mcp add typeslayer -- ${commandLine}`,
  },
  {
    name: "Codex",
    logo: "codex",
    url: "https://developers.openai.com/codex/mcp",
    command: `codex mcp add typeslayer -- ${commandLine}`,
  },
  {
    name: "Cursor",
    logo: "cursor",
    url: "https://cursor.com/docs/context/mcp",
    file: { name: ".cursor/mcp.json", content: standardConfig },
  },
  {
    name: "VS Code",
    logo: "vsCode",
    url: "https://code.visualstudio.com/docs/copilot/customization/mcp-servers",
    file: {
      name: ".vscode/mcp.json",
      content: toJson({ servers: { typeslayer: server } }),
    },
  },
  {
    name: "OpenCode",
    logo: "openCode",
    url: "https://opencode.ai/docs/mcp-servers/",
    command: `opencode mcp add typeslayer -- ${commandLine}`,
    note: (
      <>
        that's for this project. <InlineCode>--global</InlineCode> adds it to
        all of them.
      </>
    ),
  },
  {
    name: "Pi",
    logo: "pi",
    url: "https://github.com/earendil-works/pi/blob/main/packages/coding-agent/docs/mcp.md",
    command: `pi mcp add typeslayer -- ${commandLine}`,
    note: (
      <>
        that's for all of your projects. <InlineCode>pi mcp add -l</InlineCode>{" "}
        only adds it to this one. if Pi is running already,{" "}
        <InlineCode>/reload</InlineCode> finds it.
      </>
    ),
  },
  {
    name: "omp",
    logo: "omp",
    url: "https://github.com/can1357/oh-my-pi/blob/main/docs/mcp-config.md",
    file: { name: ".omp/mcp.json", content: standardConfig },
    note: (
      <>
        for all of your projects, that's{" "}
        <InlineCode>~/.omp/agent/mcp.json</InlineCode>. then run{" "}
        <InlineCode>/mcp reload</InlineCode>.
      </>
    ),
  },
  {
    name: "Zed",
    logo: "zed",
    url: "https://zed.dev/docs/ai/mcp",
    file: {
      name: "settings.json",
      content: toJson({ context_servers: { typeslayer: server } }),
    },
    note: (
      <>
        <InlineCode>zed: open settings file</InlineCode> in the command palette
        opens that file.
      </>
    ),
  },
  {
    name: "Grok Build",
    logo: "grokBuild",
    url: "https://docs.grok.com/build/features/mcp-servers",
    command: `grok mcp add typeslayer -- ${commandLine}`,
    note: (
      <>
        it also reads <InlineCode>.cursor/mcp.json</InlineCode>, so if you've
        added TypeSlayer to Cursor in this project, you're done already.
      </>
    ),
  },
];

const anythingElse = "MCP Server";

/** What to do so that this one has TypeSlayer */
export const AgentInstructions = ({ name }: { name: string }) => {
  const agent = agents.find(agent => agent.name === name);
  if (!agent) {
    return (
      <>
        <Typography>
          anything that speaks MCP works. most agents have a file like this one:
        </Typography>
        <Code title="mcp.json" value={standardConfig} />
      </>
    );
  }
  const { command, file, note } = agent;
  return (
    <>
      <Typography>
        {command ? "run this in your project" : "put this into this file"}
      </Typography>
      {command && <Code value={command} disableSyntaxHighlighting />}
      {file && <Code title={file.name} value={file.content} />}
      {note && <Typography color="textSecondary">{note}</Typography>}
    </>
  );
};

/** All agents are always there, and what to do is shown for one of them. A link can say which one, e.g. `#codex`. */
export const AgentPicker = () => {
  const [selected, setSelected] = useState(agents[0].name);
  const panelId = useId();
  const url = agents.find(({ name }) => name === selected)?.url;
  const options = [
    ...agents.map(({ name, logo }) => ({
      name,
      icon: <AgentLogo name={logo} />,
    })),
    { name: anythingElse, icon: <MoreHoriz sx={{ fontSize: 20 }} /> },
  ];

  useEffect(() => {
    const names = [...agents.map(({ name }) => name), anythingElse];
    const select = () => {
      const name = names.find(
        name => `#${toId(name)}` === window.location.hash,
      );
      if (name) {
        setSelected(name);
      }
    };
    select();
    window.addEventListener("hashchange", select);
    return () => window.removeEventListener("hashchange", select);
  }, []);

  return (
    <Box
      sx={{
        display: "grid",
        gridTemplateColumns: {
          xs: "minmax(0, 1fr)",
          sm: "190px minmax(0, 1fr)",
        },
        border: 1,
        borderColor: "divider",
        backgroundColor: metal[1],
      }}
    >
      <Box
        role="group"
        aria-label="your agent"
        sx={{
          display: "flex",
          flexDirection: { xs: "row", sm: "column" },
          flexWrap: { xs: "wrap", sm: "nowrap" },
          borderRight: { sm: 1 },
          borderBottom: { xs: 1, sm: 0 },
          borderColor: { xs: "divider", sm: "divider" },
        }}
      >
        {options.map(({ name, icon }) => (
          <ButtonBase
            key={name}
            id={toId(name)}
            aria-pressed={name === selected}
            aria-controls={panelId}
            onClick={() => setSelected(name)}
            sx={{
              font: "inherit",
              justifyContent: "flex-start",
              gap: 1.25,
              px: 1.75,
              minHeight: 40,
              fontWeight: 600,
              color: "text.secondary",
              "&:hover": { color: "text.primary", backgroundColor: metal[3] },
              '&[aria-pressed="true"]': {
                color: "common.white",
                backgroundColor: metal[4],
                boxShadow: ({ palette }) =>
                  `inset 3px 0 ${palette.primary.light}`,
              },
            }}
          >
            {icon}
            {name}
          </ButtonBase>
        ))}
      </Box>
      <Stack
        id={panelId}
        aria-live="polite"
        sx={{ gap: 1.5, p: { xs: 2, sm: 3 }, minWidth: 0, minHeight: 250 }}
      >
        <AgentInstructions name={selected} />
        {url && (
          <Typography>
            <ExternalLink href={url}>
              what {selected}'s docs say about it
            </ExternalLink>
          </Typography>
        )}
      </Stack>
    </Box>
  );
};

export const askForIt =
  "use TypeSlayer to benchmark this project, and fix what makes type checking slow.";

export const McpSetup = () => (
  <Stack sx={{ gap: 4 }}>
    <Section title="1. add it to your agent" id="add">
      <AgentPicker />
      <Typography color="textSecondary">
        to see if it worked, ask your agent which tools TypeSlayer has. it
        should find {mcpTools.length}.{" "}
        <DocLink id="mcp-troubleshooting">it doesn't work</DocLink>
      </Typography>
    </Section>

    <Section title="2. ask it" id="ask">
      <Typography>open your project in your agent, and say:</Typography>
      <Code disableSyntaxHighlighting value={askForIt} />
      <Typography>
        in a monorepo you can say which package you mean, or ask it to find the
        slowest one first. clients that support MCP prompts also have this one
        ready to use, as <InlineCode>slay</InlineCode>.
      </Typography>
    </Section>
  </Stack>
);

export const McpToolList = ({ tools }: { tools: ToolDefinition[] }) => (
  <Stack sx={{ gap: 2 }}>
    <Typography>
      you don't have to know these: your agent picks them by itself.
    </Typography>
    {tools.map(tool => (
      <ToolCard key={tool.name} tool={tool} />
    ))}
  </Stack>
);

const ToolCard = ({
  tool: { name, title, description, inputSchema },
}: {
  tool: ToolDefinition;
}) => {
  const parameters = Object.entries(inputSchema.properties ?? {});

  return (
    <Section id={name} title={<InlineCode>{name}</InlineCode>}>
      <Typography color="textSecondary">
        {lowercaseSentences(title ?? "")}
      </Typography>
      <Typography sx={{ whiteSpace: "pre-wrap" }}>
        {lowercaseSentences(description ?? "")}
      </Typography>
      {parameters.length > 0 && (
        <Accordion disableGutters>
          <AccordionSummary expandIcon={<ExpandMore />}>
            {parameters.length === 1
              ? "1 parameter"
              : `${parameters.length} parameters`}
          </AccordionSummary>
          <AccordionDetails>
            <Stack sx={{ gap: 2 }}>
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
                  <Typography>
                    {lowercaseSentences(description ?? "")}
                  </Typography>
                </Stack>
              ))}
            </Stack>
          </AccordionDetails>
        </Accordion>
      )}
    </Section>
  );
};

const problems: { title: string; answer: ReactNode }[] = [
  {
    title: "the agent doesn't see TypeSlayer",
    answer: (
      <>
        restart the agent after adding it. then run{" "}
        <InlineCode>{commandLine}</InlineCode> in a terminal: if that says that
        it's TypeSlayer's MCP server, then it works, and the problem is in the
        configuration of the agent.
      </>
    ),
  },
  {
    title: "it takes too long to start",
    answer: (
      <>
        the first time, <InlineCode>npx</InlineCode> has to download TypeSlayer.
        run <InlineCode>{commandLine}</InlineCode> once in a terminal, and try
        again.
      </>
    ),
  },
  {
    title: "it says that TypeScript is too old",
    answer:
      "TypeSlayer brings its own TypeScript 7 for projects with an older one. if it says this anyway, then it's an older version of TypeSlayer, or it wasn't started with npx.",
  },
  {
    title: "npx stops with EBADDEVENGINES",
    answer: (
      <>
        the project only allows another package manager. with pnpm, the command
        is <InlineCode>pnpm dlx typeslayer mcp</InlineCode>.
      </>
    ),
  },
  {
    title: "the app can't run on this computer",
    answer: (
      <>
        it needs libraries that servers and containers often don't have. the
        same MCP server works without those:{" "}
        <InlineCode>npx -y @typeslayer/cli mcp</InlineCode>.
      </>
    ),
  },
  {
    title: "it benchmarks the wrong project",
    answer: (
      <>
        tell the agent which directory or which{" "}
        <InlineCode>tsconfig.json</InlineCode> you mean.
      </>
    ),
  },
];

export const McpTroubleshooting = () => (
  <Stack sx={{ gap: 3 }}>
    {problems.map(({ title, answer }) => (
      <Section key={title} title={title}>
        <Typography>{answer}</Typography>
      </Section>
    ))}
  </Stack>
);

export const mcp: Doc = {
  id: "mcp",
  title: "how do I use this with my AI agent?",
  name: "setup",
  summary:
    "add TypeSlayer to Claude Code, Codex, Cursor, VS Code, OpenCode, Pi, Zed or Grok Build, and let your agent fix slow types.",
  body: (
    <Text>
      <Typography>
        TypeSlayer is an MCP server too. your agent benchmarks your project,
        finds out which types make it slow, fixes them, and benchmarks again to
        prove that it worked. the app doesn't have to be open for that.
      </Typography>
      <McpSetup />
      <Typography>
        this is <DocLink id="mcp-tools">what it can do then</DocLink>.
      </Typography>
    </Text>
  ),
};

export const mcpToolsDoc: Doc = {
  id: "mcp-tools",
  title: "what can my agent do with it?",
  name: "tools",
  summary:
    "the tools of TypeSlayer's MCP server and their parameters: benchmark, inspect, findings, treemap, files, query, and more.",
  body: <McpToolList tools={mcpTools as unknown as ToolDefinition[]} />,
};

export const mcpTroubleshooting: Doc = {
  id: "mcp-troubleshooting",
  title: "what if my agent can't use it?",
  name: "troubleshooting",
  summary:
    "what usually helps when your agent can't start TypeSlayer's MCP server, or can't find your project.",
  body: <McpTroubleshooting />,
};
