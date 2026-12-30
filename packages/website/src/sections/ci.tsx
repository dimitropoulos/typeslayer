import {
  Box,
  Button,
  FormControlLabel,
  Link,
  Stack,
  Switch,
  Typography,
} from "@mui/material";
import { Code, InlineCode } from "@typeslayer/common";
import { useState } from "react";
import { DoomText } from "../doom/doom-text";
import { Columns, Section } from "../layout";

const TYPE = `type Paths<T, Depth extends 0[] = []> = Depth["length"] extends 21
  ? T
  : Paths<[T, "left"], [...Depth, 0]> | Paths<[T, "right"], [...Depth, 0]>;
`;

const HidingALimit = () => {
  const [isHidden, setIsHidden] = useState(false);

  return (
    <Stack sx={{ gap: 2, minWidth: 0 }}>
      <Typography variant="h5" component="h3">
        A comment doesn't make it faster
      </Typography>
      <FormControlLabel
        control={
          <Switch
            checked={isHidden}
            onChange={(_event, checked) => setIsHidden(checked)}
          />
        }
        label={
          <>
            Add a <InlineCode>@ts-expect-error</InlineCode>
          </>
        }
        sx={{ gap: 1, ml: 0 }}
      />
      <Code
        lang="typescript"
        hideCopyButton
        title="src/routes.ts"
        value={`${TYPE}
${isHidden ? "// @ts-expect-error it works fine" : ""}
export type Routes = Paths<"home">;`}
      />
      <Box aria-live="polite">
        <Typography
          sx={{
            fontFamily: "monospace",
            minHeight: "4.5em",
            mb: 1,
            color: isHidden ? "success.light" : "error.light",
          }}
        >
          {isHidden
            ? "✔ no errors"
            : "✘ TS2589: Type instantiation is excessively deep and possibly infinite."}
        </Typography>
        <Stack direction="row" sx={{ gap: 4, flexWrap: "wrap" }}>
          <Box>
            <DoomText font="status-red" pixel={2}>
              {isHidden ? "4.2 s" : "4.1 s"}
            </DoomText>
            <Typography color="textSecondary">to check it</Typography>
          </Box>
          <Box>
            <DoomText font="status-red" pixel={2}>
              5,002,703
            </DoomText>
            <Typography color="textSecondary">instantiations</Typography>
          </Box>
        </Stack>
      </Box>
      <Typography color="textSecondary">
        We measured both. The error is gone, and nothing else is. Everybody who
        works on this project waits for it, every time.
      </Typography>
    </Stack>
  );
};

const changes = [
  ["Instantiations", "1,280", "5,001,303"],
  ["Types", "3,745", "1,157,886"],
  ["Memory", "8 MB", "383 MB"],
  ["Check time", "0.04 s", "4.43 s"],
];

const PullRequestComment = () => (
  <Stack sx={{ gap: 2, minWidth: 0 }}>
    <Typography variant="h5" component="h3">
      So your pull requests say it
    </Typography>
    <Box
      sx={{
        border: 1,
        borderColor: "divider",
        p: { xs: 2, md: 3 },
        background: t => t.palette.background.paper,
      }}
    >
      <Typography variant="h6" component="p" gutterBottom>
        ❌ The compiler gave up 9 times, and that's new
      </Typography>
      <Typography sx={{ overflowWrap: "anywhere" }}>
        <InlineCode>src/routes.ts</InlineCode>:{" "}
        <InlineCode>instantiateType</InlineCode> (instantiationCount:
        5,000,000), 9 times, <strong>new</strong>
      </Typography>
      <Typography color="textSecondary" gutterBottom>
        This means that a generic type recursed too deep, or was filled in too
        many times for a single expression. Give the recursion a limit or make
        it tail-recursive, or give it smaller input.
      </Typography>
      <Box
        component="table"
        sx={{
          width: "100%",
          mt: 2,
          borderCollapse: "collapse",
          "& th, & td": {
            p: 0.75,
            borderBottom: 1,
            borderColor: "divider",
            textAlign: "right",
          },
          "& th:first-of-type": { textAlign: "left" },
        }}
      >
        <thead>
          <tr>
            <th>
              <span className="visually-hidden">What</span>
            </th>
            <th>Before</th>
            <th>Now</th>
          </tr>
        </thead>
        <tbody>
          {changes.map(([name, before, now]) => (
            <tr key={name}>
              <th scope="row">{name}</th>
              <td>{before}</td>
              <td>{now}</td>
            </tr>
          ))}
        </tbody>
      </Box>
    </Box>
  </Stack>
);

export const Ci = () => (
  <Section
    id="ci"
    title="You can't hide from TypeSlayer"
    lead={
      <>
        When a type gets too large, the compiler gives up on it. Then somebody
        adds a{" "}
        <Box component="span" sx={{ whiteSpace: "nowrap" }}>
          <InlineCode>@ts-ignore</InlineCode>
        </Box>
        , and nobody talks about it again. Let your CI fail for that, and for
        pull requests that make type checking slower for everyone.
      </>
    }
  >
    <Columns>
      <HidingALimit />
      <PullRequestComment />
    </Columns>
    <Columns>
      <Stack sx={{ gap: 2, minWidth: 0 }}>
        <Typography variant="h5" component="h3">
          One step in your workflow
        </Typography>
        <Code
          lang="yaml"
          title=".github/workflows/types.yml"
          value={`- uses: dimitropoulos/typeslayer@v0
  with:
    max-increase: 10%
    only-new: true`}
        />
        <Stack direction="row" sx={{ gap: 2, flexWrap: "wrap" }}>
          <Button component="a" href="/docs/ci-github" variant="contained">
            Set it up on GitHub
          </Button>
          <Button component="a" href="/docs/ci-gitlab" variant="outlined">
            On GitLab
          </Button>
          <Button component="a" href="/docs/ci-package-json" variant="outlined">
            Anywhere else
          </Button>
        </Stack>
      </Stack>
      <Stack sx={{ gap: 2 }}>
        <Typography variant="h5" component="h3">
          If you're responsible for more than one team
        </Typography>
        <Typography>
          Accept what's there today, and don't let it get worse. Nobody has to
          stop what they're doing, and nobody can add a new limit without
          somebody noticing.
        </Typography>
        <Typography>
          It counts how much work the compiler does, and that's the same on
          every computer. So a busy CI machine never makes it fail. It runs in
          your CI and it doesn't send analytics.{" "}
          <Link href="/docs/ci">Here's everything it does</Link>.
        </Typography>
      </Stack>
    </Columns>
  </Section>
);
