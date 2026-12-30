import { Box, Link, Stack, Tab, Tabs, Typography } from "@mui/material";
import { useNavigate, useParams } from "@tanstack/react-router";
import { InlineCode } from "@typeslayer/common";
import type { SyntheticEvent } from "react";
import { Code } from "../components/code";
import { createOpenHandler } from "../components/utils";

const tabDefinitions = [
  { label: "GitHub", key: "github" },
  { label: "GitLab", key: "gitlab" },
  { label: "package.json", key: "package-json" },
  { label: "Limits", key: "limits" },
];

export const CiCdIntegration = () => {
  const navigate = useNavigate();
  const params = useParams({ from: "/cicd-integration/$tab" as const });
  const currentTabIndex = tabDefinitions.findIndex(t => t.key === params.tab);
  const tabIndex = currentTabIndex >= 0 ? currentTabIndex : 0;
  const currentTab = tabDefinitions[tabIndex].key;

  const handleTabChange = (_event: SyntheticEvent, newValue: number) => {
    navigate({ to: `/cicd-integration/${tabDefinitions[newValue].key}` });
  };

  return (
    <Box sx={{ overflow: "auto", p: 4, height: "100%" }}>
      <Stack sx={{ gap: 2, maxWidth: "900px" }}>
        <Typography variant="h2">CI/CD Integration</Typography>
        <Typography>
          When a type gets too deep or too large, the compiler gives up on it. A{" "}
          <InlineCode>@ts-ignore</InlineCode> or{" "}
          <InlineCode>@ts-expect-error</InlineCode> only hides the message: the
          compiler still does all of the work, and the type is still wrong. Your
          CI can catch that, along with pull requests that make type checking
          slower for everyone.
        </Typography>

        <Tabs
          value={tabIndex}
          onChange={handleTabChange}
          aria-label="CI/CD tabs"
          sx={{ borderBottom: 1, borderColor: "divider" }}
        >
          {tabDefinitions.map(({ key, label }) => (
            <Tab key={key} label={label} />
          ))}
        </Tabs>

        {currentTab === "github" && <GitHub />}
        {currentTab === "gitlab" && <GitLab />}
        {currentTab === "package-json" && <PackageJson />}
        {currentTab === "limits" && <Limits />}
      </Stack>
    </Box>
  );
};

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

const thresholds = `# how much more than on the main branch is fine
[check.max-increase]
instantiations = "10%"
types = "10%"
check-time = "50%"

# and how much is fine at all
[check.max]
instantiations = 5_000_000`;

const Thresholds = () => (
  <>
    <Typography variant="h4">Thresholds</Typography>
    <Typography>
      Without any settings, up to 10% more is fine. To change that, put this
      file in your repository. Instantiations are how often the compiler filled
      in a generic type. They're always the same for the same code, so a busy CI
      machine can't make it fail.
    </Typography>
    <Code
      lang="toml"
      fileName="typeslayer.toml"
      hideFileNameIcon
      value={thresholds}
    />
  </>
);

const GitHub = () => (
  <Stack sx={{ gap: 2 }}>
    <Typography>
      Add this workflow, and install your dependencies the way you always do:
    </Typography>
    <Code
      lang="yaml"
      fileName=".github/workflows/types.yml"
      hideFileNameIcon
      value={workflow}
    />
    <Typography>
      If everything is fine, then the pull request gets a 👍. If the compiler
      gave up on something new, or if type checking became too much more work,
      then it fails, and there's a comment instead: what's wrong, where it is,
      how to fix it, and a prompt for your agent.
    </Typography>
    <Thresholds />
    <Typography variant="h4">More options</Typography>
    <Code lang="yaml" value={workflowOptions} />
    <Typography>
      The first pull request has nothing to compare with. That starts once the
      workflow has run on the main branch. A pull request from a fork gets no
      comment and no 👍, because GitHub doesn't allow that, but the same report
      is in the summary of the job.
    </Typography>
  </Stack>
);

const gitlab = `include:
  - remote: https://raw.githubusercontent.com/dimitropoulos/typeslayer/v0/ci/gitlab/templates/typeslayer.yml
    inputs:
      install: npm ci`;

const GitLab = () => (
  <Stack sx={{ gap: 2 }}>
    <Typography>Add this to your pipeline. The inputs are optional:</Typography>
    <Code
      lang="yaml"
      fileName=".gitlab-ci.yml"
      hideFileNameIcon
      value={gitlab}
    />
    <Typography>
      The job runs in merge requests and on the default branch, which is what
      they're compared with. What it finds is in the merge request, as Code
      Quality.
    </Typography>
    <Typography>
      It can give a 👍 or comment too. GitLab doesn't let a job do that by
      itself, so make an access token with the scope{" "}
      <InlineCode>api</InlineCode>, and save it as the CI/CD variable{" "}
      <InlineCode>TYPESLAYER_GITLAB_TOKEN</InlineCode>. Mask it, but don't
      protect it, or merge requests can't use it.
    </Typography>
    <Thresholds />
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

const PackageJson = () => {
  const url =
    "https://github.com/dimitropoulos/typeslayer/blob/main/packages/cli/README.md";
  return (
    <Stack sx={{ gap: 2 }}>
      <Typography>
        It's a normal command, so any CI can run it, and so can you:
      </Typography>
      <Code
        disableSyntaxHighlighting
        value="npm install --save-dev @typeslayer/cli"
      />
      <Code fileName="package.json" hideFileNameIcon value={packageJson} />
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
typeslayer-cli check --baseline typeslayer-baseline.json`}
      />
      <Typography>
        It only fails for what's new, or too much more than before.
      </Typography>
      <Thresholds />
      <Typography>
        <InlineCode>typeslayer-cli check --help</InlineCode> has everything, and
        so does{" "}
        <Link href={url} onClick={createOpenHandler(url)}>
          the documentation
        </Link>
        .
      </Typography>
    </Stack>
  );
};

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

const Limits = () => (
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
