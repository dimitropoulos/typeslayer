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
  pull-requests: write # to comment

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
          # fail if type checking is more than 10% more work than on main
          max-increase: 10%
          # don't fail for what's on main already
          only-new: true
          # comment on every pull request, and not only if something changed
          comment: always`;

export const CiGitHub = () => (
  <Stack sx={{ gap: 2 }}>
    <Typography>
      add this workflow, and install your dependencies the way you always do:
    </Typography>
    <Code lang="yaml" title=".github/workflows/types.yml" value={workflow} />
    <Typography>
      it fails if the compiler gave up on something, and shows where in the pull
      request. if type checking became a lot more or less work, then it comments
      with what changed and which files and packages the types are from.
    </Typography>
    <GitHubComment />
    <Section title="more options">
      <Code lang="yaml" value={workflowOptions} />
    </Section>
    <Typography>
      the first pull request has nothing to compare with. that starts once the
      workflow has run on the main branch. a pull request from a fork gets no
      comment, because GitHub doesn't allow that, but the same report is in the
      summary of the job.
    </Typography>
  </Stack>
);

const gitlab = `include:
  - remote: https://raw.githubusercontent.com/dimitropoulos/typeslayer/v0/ci/gitlab/templates/typeslayer.yml
    inputs:
      install: npm ci
      options: "--only-new --max-increase 10%"`;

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
      it can comment too. GitLab doesn't let a job do that by itself, so make an
      access token with the scope <InlineCode>api</InlineCode>, and save it as
      the CI/CD variable <InlineCode>TYPESLAYER_GITLAB_TOKEN</InlineCode>. mask
      it, but don't protect it, or merge requests can't use it.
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
typeslayer-cli check --baseline typeslayer-baseline.json --only-new --max-increase 10%`}
      />
      <Typography>
        the increase is about instantiations, which are how often the compiler
        filled in a generic type. they're always the same for the same code, so
        a busy CI machine can't make it fail. <InlineCode>types=10%</InlineCode>
        , <InlineCode>memory=10%</InlineCode> and{" "}
        <InlineCode>check-time=30%</InlineCode> work too.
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
      one. Award Winners has what your project hits, under Type-Level Limits.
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
        an action that comments on pull requests
      </Definition>
      <Definition term={<DocLink id="ci-gitlab">on GitLab</DocLink>}>
        a template that shows it in the merge request
      </Definition>
      <Definition term={<DocLink id="ci-package-json">anywhere else</DocLink>}>
        a command for your package.json, or any other CI
      </Definition>
      <Section title="what it fails for">
        <CiLimits />
      </Section>
      <Section title="if you're responsible for more than one team" id="teams">
        <Typography>
          start with <InlineCode>--only-new</InlineCode>. it accepts what's
          there already, so nobody has to stop what they're doing, and it makes
          sure that it doesn't get worse. then add a{" "}
          <InlineCode>--max-increase</InlineCode>, so that a pull request that
          makes type checking much slower for everybody is a decision and not an
          accident. nothing leaves your CI: it's one command, and it doesn't
          send analytics.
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
    "a GitHub action that fails when TypeScript gives up on a type, and comments on the pull request with what got slower.",
  body: <CiGitHub />,
};

export const ciGitLab: Doc = {
  id: "ci-gitlab",
  title: "how do I use it on GitLab?",
  name: "GitLab",
  summary:
    "a GitLab template that shows hidden TypeScript limits and slower type checking right in the merge request.",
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
