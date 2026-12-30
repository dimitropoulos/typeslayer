import { Box, Link, Stack, Typography } from "@mui/material";
import { Code, InlineCode } from "@typeslayer/common";
import { AnalyzeTraceComparison, analyzeTraceExtras } from "@typeslayer/docs";
import { Columns, Output, Section, Subheading } from "../layout";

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
    <Columns>
      <Stack sx={{ gap: 2, minWidth: 0 }}>
        <Code
          value={`npx @typeslayer/cli benchmark
npx @typeslayer/cli inspect src/users.ts:304
npx @typeslayer/cli find-projects --measure
npx @typeslayer/cli check
npx @typeslayer/cli analyze-trace traces`}
          disableSyntaxHighlighting
        />
        <Typography>
          <Link href="/docs/cli#commands">all of its commands</Link>
        </Typography>
      </Stack>
      <Stack sx={{ gap: 1, minWidth: 0 }}>
        <Output title="npx @typeslayer/cli benchmark">
          {`Checking took 0.53s, out of 0.55s in total.
4,648 types, 1,280 instantiations, 70 files, 13 MB.

Slowest code:
- 161ms src/users.ts:304  \`u299 = u300;\`
- 27ms src/users.ts:305  \`u296 = u297;\`

Likely causes:
1. Intersections of many types. Those are checked
   member by member, every time again.
   - 301 members: User300 (src/users.ts:302)
   - 300 members: User299 (src/users.ts:301)`}
        </Output>
        <Typography variant="body2" color="textSecondary">
          shortened. the whole report also says what to do about it.
        </Typography>
      </Stack>
    </Columns>
    <Stack sx={{ gap: 2 }}>
      <Subheading id="analyze-trace">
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
