import { Box, Stack, Typography } from "@mui/material";
import { Code, InlineCode } from "@typeslayer/common";
import type { Doc } from "./doc";
import { GitHubComment } from "./github-comment";
import { Definition, Section, Text } from "./layout";
import { DocLink } from "./platform";

export const CiIntroduction = () => (
  <Typography>
    when a type gets too deep or too large, the compiler gives up on it. a{" "}
    <InlineCode>@ts-ignore</InlineCode> or{" "}
    <InlineCode>@ts-expect-error</InlineCode> only hides the message: the
    compiler still does all of the work, and the type is still wrong. your CI
    can catch that, along with pull requests that make type checking slower for
    everyone.
  </Typography>
);

const workflow = `name: Types

on:
  pull_request:
  push:
    branches: [main] # what the pull requests are compared with

permissions:
  contents: read
  pull-requests: write # to comment, or to give it a thumbs-up

jobs:
  types:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
      - uses: actions/setup-node@v7
        with:
          node-version: 24
      - run: npm ci
      - uses: dimitropoulos/typeslayer@v0`;

const workflowOptions = `      - uses: dimitropoulos/typeslayer@v0
        with:
          # several projects, in a monorepo
          projects: packages/api packages/web
          # comment with the numbers too if everything is fine
          comment: always
          # only comment, and never fail
          fail: false`;

const thresholds = `[check]
allow = ["removeSubtypes"] # limits that are fine
only-new = true            # false: also fail for what was wrong before

# how much more than on the main branch is fine
[check.max-increase]
instantiations = "10%"
types = "10%"
check-time = "50%"         # not checked if it isn't here, like memory

# and how much is fine at all
[check.max]
instantiations = 5_000_000
memory = 2_000             # MB
check-time = 20            # seconds

# one project can be different
[check.projects."packages/legacy"]
max-increase.instantiations = "25%"`;

/** Links to it are in the comments on pull requests, so its id has to stay the same */
const Thresholds = () => (
  <Section title="thresholds" id="thresholds">
    <Typography>
      you don't need any settings. without them, a pull request can add up to
      10% to the instantiations and the types, and it's fine if the compiler
      gave up on something before already. to change that, put this file in your
      repository. everything in it is optional, and it works in every CI and on
      your own computer:
    </Typography>
    <Code lang="toml" title="typeslayer.toml" value={thresholds} />
    <Typography>
      instantiations are how often the compiler filled in a generic type.
      they're always the same for the same code, so a busy CI machine can't make
      it fail. the time and the memory depend on the computer, so give those
      some room. an increase that nobody would notice doesn't count, no matter
      how many percent it is.
    </Typography>
    <Typography>
      if a pull request is worth more than that, then change the file in that
      same pull request. so it's a decision, and everybody can see who made it.
    </Typography>
  </Section>
);

export const CiGitHub = () => (
  <Stack sx={{ gap: 2 }}>
    <Typography>
      add this workflow, and install your dependencies the way you always do:
    </Typography>
    <Code lang="yaml" title=".github/workflows/types.yml" value={workflow} />
    <Typography>
      if everything is within{" "}
      <DocLink id="ci#thresholds">your thresholds</DocLink>, then the pull
      request gets a 👍 and that's it. if something isn't, then the 👍 goes away
      and there's a comment: what's wrong, where it is, how to fix it, and a
      prompt that you can give to your agent. once it's fixed, the comment goes
      away too.
    </Typography>
    <GitHubComment />
    <Section title="more options">
      <Code lang="yaml" value={workflowOptions} />
    </Section>
    <Typography>
      the first pull request has nothing to compare with. that starts once the
      workflow has run on the main branch. a pull request from a fork gets no
      comment and no 👍, because GitHub doesn't allow that, but the same report
      is in the summary of the job.
    </Typography>
  </Stack>
);

const gitlab = `include:
  - remote: https://raw.githubusercontent.com/dimitropoulos/typeslayer/v0/ci/gitlab/templates/typeslayer.yml
    inputs:
      install: npm ci`;

export const CiGitLab = () => (
  <Stack sx={{ gap: 2 }}>
    <Typography>add this to your pipeline. the inputs are optional:</Typography>
    <Code lang="yaml" title=".gitlab-ci.yml" value={gitlab} />
    <Typography>
      the job runs in merge requests and on the default branch, which is what
      they're compared with. what it finds is in the merge request, as Code
      Quality.
    </Typography>
    <Typography>
      it can give a 👍 too, or comment with what's wrong and how to fix it.
      GitLab doesn't let a job do that by itself, so make an access token with
      the scope <InlineCode>api</InlineCode>, and save it as the CI/CD variable{" "}
      <InlineCode>TYPESLAYER_GITLAB_TOKEN</InlineCode>. mask it, but don't
      protect it, or merge requests can't use it.
    </Typography>
  </Stack>
);

const packageJson = JSON.stringify(
  {
    scripts: {
      typecheck: "tsc --noEmit",
      "typecheck:limits": "typeslayer-cli check",
    },
    devDependencies: { "@typeslayer/cli": "^0.4.0" },
  },
  null,
  2,
);

export const CiPackageJson = () => (
  <Stack sx={{ gap: 2 }}>
    <Typography>
      it's a normal command, so any CI can run it, and so can you:
    </Typography>
    <Code
      disableSyntaxHighlighting
      value="npm install --save-dev @typeslayer/cli"
    />
    <Code title="package.json" value={packageJson} />
    <Typography>
      it exits with 1 if there's something wrong with the types, and with 2 if
      it couldn't check them. type errors don't matter for it, because{" "}
      <InlineCode>tsc</InlineCode> is there for those.
    </Typography>
    <Section title="compare without the action">
      <Typography>
        save the results once, and compare with them later. the file doesn't
        depend on the computer, so you can also commit it:
      </Typography>
      <Code
        disableSyntaxHighlighting
        value={`typeslayer-cli check --save typeslayer-baseline.json
typeslayer-cli check --baseline typeslayer-baseline.json`}
      />
      <Typography>
        it only fails for what's new, or for more than{" "}
        <DocLink id="ci#thresholds">your thresholds</DocLink>.
      </Typography>
      <Typography>
        <InlineCode>typeslayer-cli check --help</InlineCode> has everything, and
        so does <DocLink id="cli">the documentation</DocLink>.
      </Typography>
    </Section>
  </Stack>
);

const limits: { name: string; message: string; isNormal?: true }[] = [
  {
    name: "checkCrossProductUnion",
    message: 'TS2590, "too complex to represent"',
  },
  { name: "removeSubtypes", message: 'TS2590, "too complex to represent"' },
  {
    name: "checkTypeRelatedTo",
    message: 'TS2859, "Excessive complexity comparing types"',
  },
  {
    name: "getTypeAtFlowNode",
    message: 'TS2563, "too large for control flow analysis"',
  },
  {
    name: "instantiateType",
    message: 'TS2589, "excessively deep and possibly infinite"',
  },
  {
    name: "typeRelatedToDiscriminatedType",
    message: "nothing at all, it assumes that the types don't match",
  },
  {
    name: "recursiveTypeRelatedTo",
    message: "nothing at all, it assumes that the types match",
    isNormal: true,
  },
  {
    name: "traceUnionsOrIntersectionsTooLarge",
    message: "nothing at all, it's only slow",
    isNormal: true,
  },
];

export const CiLimits = () => (
  <Stack sx={{ gap: 2 }}>
    <Typography>
      these are the limits of the compiler, and what it tells you when it hits
      one. Findings has what your project hits, under Type-Level Limits.
    </Typography>
    {limits.map(({ name, message, isNormal }) => (
      <Box key={name}>
        <InlineCode>{name}</InlineCode>
        <Typography>{message}</Typography>
        {isNormal && (
          <Typography color="textSecondary">
            a normal part of comparing types, so it only fails with{" "}
            <InlineCode>--strict</InlineCode>
          </Typography>
        )}
      </Box>
    ))}
    <Typography>
      if you can't do anything about one of them, then{" "}
      <InlineCode>--allow</InlineCode> accepts it.
    </Typography>
  </Stack>
);

export const ci: Doc = {
  id: "ci",
  title: "can it check my types in CI?",
  name: "CI functionality",
  summary:
    "fail a pull request that hides a limit of the TypeScript compiler, or that makes type checking slower for everyone.",
  body: (
    <Text>
      <CiIntroduction />
      <Definition term={<DocLink id="ci-github">on GitHub</DocLink>}>
        an action that gives a 👍, or comments with what to fix
      </Definition>
      <Definition term={<DocLink id="ci-gitlab">on GitLab</DocLink>}>
        a template that does the same for merge requests
      </Definition>
      <Definition term={<DocLink id="ci-package-json">anywhere else</DocLink>}>
        a command for your package.json, or any other CI
      </Definition>
      <Thresholds />
      <Section title="what it fails for">
        <CiLimits />
      </Section>
      <Section title="if you're responsible for more than one team" id="teams">
        <Typography>
          it accepts what's there already, so nobody has to stop what they're
          doing, and it makes sure that it doesn't get worse. a pull request
          that makes type checking much slower for everybody is a decision then,
          and not an accident. to try it without stopping anybody, use{" "}
          <InlineCode>fail: false</InlineCode>. it's one command that runs in
          your CI, and your code stays there. it only sends anonymous numbers,
          like how long it took and which limits it hit.{" "}
          <DocLink id="data-tracking">here's how to turn that off</DocLink>.
        </Typography>
      </Section>
    </Text>
  ),
};

export const ciGitHub: Doc = {
  id: "ci-github",
  title: "how do I use it on GitHub?",
  name: "GitHub",
  summary:
    "a GitHub action that gives a thumbs-up if the types are fine, and comments with what's wrong and how to fix it if they aren't.",
  body: <CiGitHub />,
};

export const ciGitLab: Doc = {
  id: "ci-gitlab",
  title: "how do I use it on GitLab?",
  name: "GitLab",
  summary:
    "a GitLab template that gives a thumbs-up if the types are fine, and says what's wrong right in the merge request if they aren't.",
  body: <CiGitLab />,
};

export const ciPackageJson: Doc = {
  id: "ci-package-json",
  title: "how do I use it from my `package.json`?",
  name: "`package.json` scripts",
  summary:
    "check for hidden TypeScript limits from a package.json script, on your computer and in any CI.",
  body: <CiPackageJson />,
};
