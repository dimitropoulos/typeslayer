import { Box, Stack, Typography } from "@mui/material";
import { Code, InlineCode } from "@typeslayer/common";
import { type Doc, WithCode } from "./doc";
import commands from "./generated/cli-commands.json";
import { Definition, Section, Text } from "./layout";
import { DocLink, ExternalLink } from "./platform";

export const cli: Doc = {
  id: "cli",
  title: "is there a CLI?",
  summary:
    "Everything that the MCP server can do, for scripts and for people who like terminals",
  body: (
    <Text>
      <Typography>
        yep, in a package of its own, because it doesn't need the app:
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
        TypeScript 7.1 or later, and it never sends analytics.
      </Typography>
      <Section title="after a benchmark">
        <Code
          disableSyntaxHighlighting
          value={`typeslayer-cli inspect src/routes.ts:12
typeslayer-cli awards limits
typeslayer-cli treemap node_modules
typeslayer-cli open type-graph`}
        />
        <Typography>
          these are all about the last benchmark. the last one opens it in the
          app. <DocLink id="cli-commands">here are all of the commands</DocLink>
          .
        </Typography>
      </Section>
      <Section title="in CI">
        <Code value="typeslayer-cli check" disableSyntaxHighlighting />
        <Typography>
          fails if the compiler gave up on a type, even if a{" "}
          <InlineCode>@ts-expect-error</InlineCode> hides it.{" "}
          <DocLink id="ci">this is how to set it up</DocLink>.
        </Typography>
      </Section>
    </Text>
  ),
};

export const cliCommands: Doc = {
  id: "cli-commands",
  title: "what are all of its commands?",
  summary: "Every command of typeslayer-cli, with its options",
  body: (
    <Text>
      {commands.map(({ name, summary, description, arguments: options }) => (
        <Section key={name} title={<InlineCode>{name}</InlineCode>}>
          <Typography sx={{ whiteSpace: "pre-wrap" }}>
            <WithCode>{description ?? summary ?? ""}</WithCode>
          </Typography>
          <Stack
            sx={{ gap: 1.5, pl: 2, borderLeft: 1, borderColor: "divider" }}
          >
            {options.map(option => (
              <Definition
                key={option.name}
                term={<InlineCode>{option.name}</InlineCode>}
              >
                <Box sx={{ whiteSpace: "pre-wrap" }}>
                  <WithCode>{option.description ?? ""}</WithCode>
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
      ))}
    </Text>
  ),
};

export const analyzeTrace: Doc = {
  id: "analyze-trace",
  title: "does it replace `@typescript/analyze-trace`?",
  summary: "It finds the same hot spots, and more, in a fraction of the time",
  body: (
    <Text>
      <Code
        disableSyntaxHighlighting
        value={`tsc --generateTrace traces
typeslayer-cli analyze-trace traces`}
      />
      <Typography>
        that finds the same hot spots as{" "}
        <ExternalLink href="https://github.com/microsoft/typescript-analyze-trace">
          Microsoft's analyze-trace
        </ExternalLink>
        , with the same thresholds: <InlineCode>--forceMillis</InlineCode> and{" "}
        <InlineCode>--skipMillis</InlineCode> work here too. the output is
        always JSON, and its shape is different. it's for TypeScript 7.1 and
        later, and for one project at a time.
      </Typography>
      <Typography>
        it also finds every limit of the compiler that was hit, and packages
        that are there more than once, and it warns you if the trace isn't
        complete.
      </Typography>
      <Section title="how fast is it?">
        <Typography>
          for a trace of 52 MB it took 0.38 seconds and 32 MB of memory, and the
          original took 2.13 seconds and 156 MB. for one of 519 MB it was 3.86
          seconds instead of 18.83. both found the same number of hot spots.{" "}
          <ExternalLink href="https://github.com/dimitropoulos/typeslayer/blob/main/packages/cli/README.md#how-fast-it-is">
            here's how we measured that
          </ExternalLink>
          .
        </Typography>
      </Section>
    </Text>
  ),
};
