import { Box, Link, Stack, Typography } from "@mui/material";
import { codeStyles, Code, InlineCode } from "@typeslayer/common";
import { AnalyzeTraceComparison, analyzeTraceExtras } from "./comparison";
import { type Doc, WithCode } from "./doc";
import generatedCommands from "./generated/cli-commands.json";
import { Definition, Section, Text } from "./layout";
import { lowercaseSentences } from "./lowercase";
import { DocLink, ExternalLink } from "./platform";

/** In the order that you'd meet them, and not all in one pile */
const commandGroups = [
  {
    title: "find out what's slow",
    names: ["benchmark", "checkers", "find-projects", "guide"],
  },
  {
    title: "look at the last benchmark",
    names: ["inspect", "findings", "treemap", "files", "query", "open"],
  },
  { title: "in CI, and for trace files", names: ["check", "analyze-trace"] },
  { title: "tell somebody", names: ["bug-report", "feedback"] },
];

const commands = new Map(
  generatedCommands.map(command => [command.name, command]),
);

const isGrouped = new Set(commandGroups.flatMap(({ names }) => names));

// so that a new command can't be missing here
const allGroups = [
  ...commandGroups,
  {
    title: "more",
    names: [...commands.keys()].filter(name => !isGrouped.has(name)),
  },
]
  .map(({ title, names }) => ({
    title,
    commands: names.flatMap(name => commands.get(name) ?? []),
  }))
  .filter(({ commands }) => commands.length > 0);

const CommandOverview = () => (
  <Stack sx={{ gap: 2 }}>
    {allGroups.map(({ title, commands }) => (
      <Box key={title}>
        <Typography color="textSecondary" sx={{ mb: 0.5 }}>
          {title}
        </Typography>
        <Box
          component="dl"
          sx={{
            m: 0,
            display: "grid",
            gridTemplateColumns: { xs: "1fr", sm: "160px 1fr" },
            borderTop: 1,
            borderColor: "divider",
            "& > *": { m: 0, py: 1 },
            "& > dd": { borderBottom: 1, borderColor: "divider" },
            "& > dt": { borderBottom: { xs: 0, sm: 1 } },
            "& > dt, & > dd": { borderColor: "divider" },
          }}
        >
          {commands.map(({ name, summary }) => [
            <Box component="dt" key={name}>
              <Link href={`#${name}`} sx={{ ...codeStyles }}>
                {name}
              </Link>
            </Box>,
            <Box component="dd" key={`${name}-summary`}>
              <WithCode>{lowercaseSentences(summary ?? "")}</WithCode>
            </Box>,
          ])}
        </Box>
      </Box>
    ))}
  </Stack>
);

const Command = ({
  command: { name, summary, description, arguments: options },
}: {
  command: (typeof generatedCommands)[number];
}) => (
  <Section id={name} title={<InlineCode>{name}</InlineCode>}>
    <Typography sx={{ whiteSpace: "pre-wrap" }}>
      <WithCode>{lowercaseSentences(description ?? summary ?? "")}</WithCode>
    </Typography>
    <Stack sx={{ gap: 1.5, pl: 2, borderLeft: 1, borderColor: "divider" }}>
      {options.map(option => (
        <Definition
          key={option.name}
          term={<InlineCode>{option.name}</InlineCode>}
        >
          <Box sx={{ whiteSpace: "pre-wrap" }}>
            <WithCode>{lowercaseSentences(option.description ?? "")}</WithCode>
          </Box>
          {option.values.length > 0 && (
            <Typography color="textSecondary" variant="body2">
              {option.values.join(", ")}
            </Typography>
          )}
        </Definition>
      ))}
    </Stack>
  </Section>
);

export const cli: Doc = {
  id: "cli",
  title: "is there a CLI?",
  name: "all commands",
  summary:
    "every command of TypeSlayer's CLI, for scripts, for CI, and for people who like terminals: benchmark, inspect, check, and more.",
  body: (
    <Text>
      <Typography>
        the CLI is a package of its own, because it doesn't need the app:
      </Typography>
      <Code value="npx @typeslayer/cli benchmark" disableSyntaxHighlighting />
      <Typography>
        that type checks the project in this directory with its own compiler,
        and says where the time goes, which types are the likely cause, and what
        to do about it. run it again after a change, and it compares the two.
      </Typography>
      <Typography>
        to have it in a project, run{" "}
        <InlineCode>npm install --save-dev @typeslayer/cli</InlineCode>. then
        the command is <InlineCode>typeslayer-cli</InlineCode>. it needs
        TypeScript 7.1 or later. it sends anonymous statistics about which
        commands are used, and every command has{" "}
        <InlineCode>--disable-analytics</InlineCode> to turn that off.{" "}
        <DocLink id="data-tracking">here's what's in them</DocLink>.
      </Typography>
      <Section title="all of its commands" id="commands">
        <CommandOverview />
      </Section>
      {allGroups.flatMap(({ commands }) =>
        commands.map(command => (
          <Command key={command.name} command={command} />
        )),
      )}
    </Text>
  ),
};

export const analyzeTrace: Doc = {
  id: "analyze-trace",
  title: "does it replace `analyze-trace`?",
  name: "does it replace `analyze-trace`",
  summary:
    "yes. it finds the same hot spots as analyze-trace, and more of them, 5 to 30 times as fast, and it knows TypeScript 7.",
  body: (
    <Text>
      <Typography>
        yes.{" "}
        <ExternalLink href="https://github.com/microsoft/typescript-analyze-trace">
          Microsoft's analyze-trace
        </ExternalLink>{" "}
        is what people have used for years to find out what's slow in the files
        that <InlineCode>tsc --generateTrace</InlineCode> makes. this finds the
        same hot spots, and it's 5 to 30 times as fast:
      </Typography>
      <Code
        disableSyntaxHighlighting
        value={`tsc --generateTrace traces
npx @typeslayer/cli analyze-trace traces`}
      />
      <Section title="how much faster is it?" id="speed">
        <AnalyzeTraceComparison />
        <Typography>
          <ExternalLink href="https://github.com/dimitropoulos/typeslayer/blob/main/packages/cli/README.md#how-fast-it-is">
            here's how we measured that
          </ExternalLink>
          , and how you can do it yourself.
        </Typography>
      </Section>
      <Section title="what does it find that analyze-trace doesn't?" id="more">
        {analyzeTraceExtras.map(({ title, text }) => (
          <Section key={title} level={3} title={title}>
            <Typography>{text}</Typography>
          </Section>
        ))}
      </Section>
      <Section title="what's different?" id="differences">
        <Typography>
          the thresholds are the same: <InlineCode>--forceMillis</InlineCode>{" "}
          and <InlineCode>--skipMillis</InlineCode> work here too. the output is
          always JSON, and its shape is different. it's for TypeScript 7.1 and
          later, and for one project at a time.
        </Typography>
        <Typography>
          and if you don't have any trace files yet, you don't need them:{" "}
          <DocLink id="cli">
            <InlineCode>benchmark</InlineCode>
          </DocLink>{" "}
          makes them for you, and explains what it found.
        </Typography>
      </Section>
    </Text>
  ),
};
