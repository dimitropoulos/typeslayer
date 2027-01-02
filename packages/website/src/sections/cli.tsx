import { Box, Link, Stack, Typography } from "@mui/material";
import { InlineCode } from "@typeslayer/common";
import { AnalyzeTraceComparison, analyzeTraceExtras } from "@typeslayer/docs";
import { Section, Subheading } from "../layout";
import { Terminal } from "../terminal/terminal";

/** One after the other, for the same project. All of the text is from the CLI, but there's more of it. */
const sessions = [
  {
    text: "which package is the slow one?",
    command: "npx @typeslayer/cli find-projects --measure",
    progress: "type checking packages/api/tsconfig.json…",
    output: `| project | check time |
|---|---|
| packages/api/tsconfig.json | 0.38s |
| packages/web/tsconfig.json | 0.04s |
| packages/shared/tsconfig.json | 0.03s |

Run \`benchmark\` with the slowest one as \`project\` to find out why.`,
  },
  {
    text: "what makes it slow?",
    command: "npx @typeslayer/cli benchmark packages/api",
    progress: "type checking the project, with a trace…",
    output: `# Benchmark 1 (the baseline): packages/api/tsconfig.json

Checking took **0.30s** (fastest of 3 runs), out of 0.35s in total. 1,486 types, 0 instantiations, 91 files, 34 MB.

## In short

This costs the most.

1. **86% of the time**, about 0.26s of 0.30s: comparing with an intersection of 701 types. Start at packages/api/src/users.ts:701

## Likely causes, the largest first

1. **Intersections of many types.** Those are checked member by member, every time again. An \`interface\` that \`extends\` the same types is checked once and compared by name, so prefer that where possible.
   - 701 members: \`User700\` (packages/api/src/users.ts:701) [id 1486]`,
  },
  {
    text: "what is that type?",
    command: "npx @typeslayer/cli inspect User700",
    output: `# \`User700\` (packages/api/src/users.ts:701) [id 1486]

Declared at packages/api/src/users.ts:701  \`export type User700 = User699 & { field700: string };\`

Made of:
- intersectionTypes (701):
  - \`User0\` (packages/api/src/users.ts:1)
  - \`{ field1: string; }\` (packages/api/src/users.ts:2)
  - \`{ field2: string; }\` (packages/api/src/users.ts:3)`,
  },
  {
    text: "did the compiler give up on something?",
    command: "npx @typeslayer/cli check packages/api",
    output: `packages/api/tsconfig.json: the compiler gave up 9 times.
It doesn't report an error, so that's easy to miss.

packages/api/src/routes.ts:5
  instantiateType (instantiationCount: 5,000,000, instantiationDepth: 38), 9 times
  This means that a generic type recursed too deep, or was filled in too many times for a single expression.`,
  },
];

export const Cli = () => (
  <Section
    id="cli"
    title="command line"
    lead={
      <>
        all of that is also in <InlineCode>@typeslayer/cli</InlineCode>, for
        scripts and for people who never leave their terminal. see what's slow,
        look at one line, find the slowest package of a monorepo, or fail a
        build.
      </>
    }
  >
    <Stack sx={{ gap: 2 }}>
      <Terminal sessions={sessions} />
      <Typography variant="body2" color="textSecondary">
        a small project that we made slow, and what it really printed, but
        shortened. there's more:{" "}
        <Link href="/docs/cli#commands">all of its commands</Link>
      </Typography>
    </Stack>
    <Stack sx={{ gap: 2 }}>
      <Subheading id="analyze-trace" isLarge>
        it's analyze-trace, but 5 to 30 times as fast
      </Subheading>
      <Typography sx={{ maxWidth: 780 }}>
        if you've looked at a trace of the compiler before, then you know{" "}
        <Link href="https://github.com/microsoft/typescript-analyze-trace">
          Microsoft's analyze-trace
        </Link>
        . this one finds the same hot spots, but it's written in Rust, and it
        needs a fraction of the time and the memory.
      </Typography>
      <AnalyzeTraceComparison />
      <Typography variant="h6" component="h4" sx={{ mt: 1 }}>
        and it finds what the original doesn't
      </Typography>
      <Box
        component="ul"
        sx={{
          m: 0,
          p: 0,
          listStyle: "none",
          display: "grid",
          gridTemplateColumns:
            "repeat(auto-fit, minmax(min(100%, 300px), 1fr))",
          gap: 2,
        }}
      >
        {analyzeTraceExtras.map(({ title, text }) => (
          <Box component="li" key={title}>
            <Typography sx={{ fontWeight: 700 }}>{title}</Typography>
            <Typography color="textSecondary">{text}</Typography>
          </Box>
        ))}
      </Box>
      <Typography>
        <Link href="/docs/analyze-trace">
          does it replace analyze-trace? here's what's different
        </Link>
      </Typography>
    </Stack>
  </Section>
);
