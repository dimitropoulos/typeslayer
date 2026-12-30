import { Link, Stack, Typography } from "@mui/material";
import { Code, InlineCode } from "@typeslayer/common";
import { Columns, Output, Section } from "../layout";

export const Cli = () => (
  <Section
    id="cli"
    title="Command line"
    lead={
      <>
        All of that is also in <InlineCode>@typeslayer/cli</InlineCode>, for
        scripts and for people who never leave their terminal.
      </>
    }
  >
    <Columns>
      <Stack sx={{ gap: 2, minWidth: 0 }}>
        <Code
          value={`npx @typeslayer/cli benchmark
npx @typeslayer/cli inspect src/users.ts:304
npx @typeslayer/cli find-projects --measure
npx @typeslayer/cli check`}
          disableSyntaxHighlighting
        />
        <Typography>
          See what's slow, look at one line, find the slowest package of a
          monorepo, or fail a build. It also{" "}
          <Link href="/docs/analyze-trace">
            replaces <InlineCode>@typescript/analyze-trace</InlineCode>
          </Link>
          , and it's about five times as fast.
        </Typography>
        <Typography>
          <Link href="/docs/cli-commands">All of its commands</Link>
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
          Shortened. The whole report also says what to do about it.
        </Typography>
      </Stack>
    </Columns>
  </Section>
);
