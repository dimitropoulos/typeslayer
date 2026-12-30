import { Box, Stack, Typography } from "@mui/material";
import { Code, InlineCode } from "@typeslayer/common";
import type { Doc } from "./doc";
import { Definition, Text } from "./layout";
import { DocLink } from "./platform";

export const CiIntroduction = () => (
  <Typography>
    When a type gets too deep or too large, the compiler gives up on it. A{" "}
    <InlineCode>@ts-ignore</InlineCode> or{" "}
    <InlineCode>@ts-expect-error</InlineCode> only hides the message: the
    compiler still does all of the work, and the type is still wrong. Your CI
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
      Add this workflow, and install your dependencies the way you always do:
    </Typography>
    <Code lang="yaml" title=".github/workflows/types.yml" value={workflow} />
    <Typography>
      It fails if the compiler gave up on something, and shows where in the pull
      request. If type checking became a lot more or less work, then it comments
      with what changed and which files and packages the types are from.
    </Typography>
    <Typography variant="h4">More options</Typography>
    <Code lang="yaml" value={workflowOptions} />
    <Typography>
      The first pull request has nothing to compare with. That starts once the
      workflow has run on the main branch. A pull request from a fork gets no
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
    <Typography>Add this to your pipeline. The inputs are optional:</Typography>
    <Code lang="yaml" title=".gitlab-ci.yml" value={gitlab} />
    <Typography>
      The job runs in merge requests and on the default branch, which is what
      they're compared with. What it finds is in the merge request, as Code
      Quality.
    </Typography>
    <Typography>
      It can comment too. GitLab doesn't let a job do that by itself, so make an
      access token with the scope <InlineCode>api</InlineCode>, and save it as
      the CI/CD variable <InlineCode>TYPESLAYER_GITLAB_TOKEN</InlineCode>. Mask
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
      It's a normal command, so any CI can run it, and so can you:
    </Typography>
    <Code
      disableSyntaxHighlighting
      value="npm install --save-dev @typeslayer/cli"
    />
    <Code title="package.json" value={packageJson} />
    <Typography>
      It exits with 1 if there's something wrong with the types, and with 2 if
      it couldn't check them. Type errors don't matter for it, because{" "}
      <InlineCode>tsc</InlineCode> is there for those.
    </Typography>
    <Typography variant="h4">Compare without the action</Typography>
    <Typography>
      Save the results once, and compare with them later. The file doesn't
      depend on the computer, so you can also commit it:
    </Typography>
    <Code
      disableSyntaxHighlighting
      value={`typeslayer-cli check --save typeslayer-baseline.json
typeslayer-cli check --baseline typeslayer-baseline.json --only-new --max-increase 10%`}
    />
    <Typography>
      The increase is about instantiations, which are how often the compiler
      filled in a generic type. They're always the same for the same code, so a
      busy CI machine can't make it fail. <InlineCode>types=10%</InlineCode>,{" "}
      <InlineCode>memory=10%</InlineCode> and{" "}
      <InlineCode>check-time=30%</InlineCode> work too.
    </Typography>
    <Typography>
      <InlineCode>typeslayer-cli check --help</InlineCode> has everything, and
      so does <DocLink id="cli-commands">the documentation</DocLink>.
    </Typography>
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
      These are the limits of the compiler, and what it tells you when it hits
      one. Award Winners has what your project hits, under Type-Level Limits.
    </Typography>
    {limits.map(({ name, message, isNormal }) => (
      <Box key={name}>
        <InlineCode>{name}</InlineCode>
        <Typography>{message}</Typography>
        {isNormal && (
          <Typography color="textSecondary">
            A normal part of comparing types, so it only fails with{" "}
            <InlineCode>--strict</InlineCode>
          </Typography>
        )}
      </Box>
    ))}
    <Typography>
      If you can't do anything about one of them, then{" "}
      <InlineCode>--allow</InlineCode> accepts it.
    </Typography>
  </Stack>
);

export const ci: Doc = {
  id: "ci",
  title: "can it check my types in CI?",
  summary:
    "Fail a pull request that hides a limit of the compiler, or that makes type checking slower",
  body: (
    <Text>
      <CiIntroduction />
      <Definition term={<DocLink id="ci-github">On GitHub</DocLink>}>
        An action that comments on pull requests
      </Definition>
      <Definition term={<DocLink id="ci-gitlab">On GitLab</DocLink>}>
        A template that shows it in the merge request
      </Definition>
      <Definition term={<DocLink id="ci-package-json">Anywhere else</DocLink>}>
        A command for your package.json, or any other CI
      </Definition>
      <Typography variant="h4" component="h2">
        What it fails for
      </Typography>
      <CiLimits />
      <Typography variant="h4" component="h2">
        If you're responsible for more than one team
      </Typography>
      <Typography>
        Start with <InlineCode>--only-new</InlineCode>. It accepts what's there
        already, so nobody has to stop what they're doing, and it makes sure
        that it doesn't get worse. Then add a{" "}
        <InlineCode>--max-increase</InlineCode>, so that a pull request that
        makes type checking much slower for everybody is a decision and not an
        accident. Nothing leaves your CI: it's one command, and it doesn't send
        analytics.
      </Typography>
    </Text>
  ),
};

export const ciGitHub: Doc = {
  id: "ci-github",
  title: "how do I use it on GitHub?",
  summary:
    "An action that fails for hidden limits and comments on pull requests",
  body: <CiGitHub />,
};

export const ciGitLab: Doc = {
  id: "ci-gitlab",
  title: "how do I use it on GitLab?",
  summary: "A template that shows hidden limits in the merge request",
  body: <CiGitLab />,
};

export const ciPackageJson: Doc = {
  id: "ci-package-json",
  title: "how do I use it from my `package.json`?",
  summary: "A script for you and for any CI",
  body: <CiPackageJson />,
};
