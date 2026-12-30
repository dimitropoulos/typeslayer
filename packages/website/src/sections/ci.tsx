import { Box, Button, Link, Stack, Typography } from "@mui/material";
import { Code, InlineCode } from "@typeslayer/common";
import { GitHubComment } from "@typeslayer/docs";
import { DoomText } from "../doom/doom-text";
import { Columns, Section, Subheading } from "../layout";

const TYPE = `type Paths<T, Depth extends 0[] = []> =
  Depth["length"] extends 21
    ? T
    : | Paths<[T, "left"], [...Depth, 0]>
      | Paths<[T, "right"], [...Depth, 0]>;
`;

const errors = [
  {
    line: 8,
    text: 'Paths<"home">',
    message:
      "Type instantiation is excessively deep and possibly infinite. (2589)",
  },
];

const Measurements = ({ seconds }: { seconds: string }) => (
  <Stack direction="row" sx={{ gap: 4, flexWrap: "wrap" }}>
    <Box>
      <DoomText font="status-red" pixel={2}>
        {seconds}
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
);

export const Ci = () => (
  <Section
    id="ci"
    title="you can't hide from TypeSlayer"
    lead={
      <>
        when a type gets too large, the compiler gives up on it. then somebody
        adds a{" "}
        <Box component="span" sx={{ whiteSpace: "nowrap" }}>
          <InlineCode>@ts-expect-error</InlineCode>
        </Box>
        , the message is gone, and nobody talks about it again.
      </>
    }
  >
    <Columns rows={3}>
      <Stack sx={{ gap: 2, minWidth: 0 }}>
        <Subheading>the compiler gives up</Subheading>
        <Code
          lang="typescript"
          hideCopyButton
          title="src/routes.ts"
          errors={errors}
          value={`${TYPE}

export type Routes = Paths<"home">;`}
        />
        <Measurements seconds="4.1 s" />
      </Stack>
      <Stack sx={{ gap: 2, minWidth: 0 }}>
        <Subheading>somebody hides it</Subheading>
        <Code
          lang="typescript"
          hideCopyButton
          title="src/routes.ts"
          value={`${TYPE}
// @ts-expect-error it works fine
export type Routes = Paths<"home">;`}
        />
        <Measurements seconds="4.2 s" />
      </Stack>
    </Columns>
    <Typography sx={{ maxWidth: 780 }}>
      we measured both. the error is gone, and nothing else is: it's just as
      slow, the type is still wrong, and everybody who works on this project
      waits for it, every time.
    </Typography>

    <Stack sx={{ gap: { xs: 3, md: 4 }, mt: { xs: 2, md: 4 } }}>
      <Stack sx={{ gap: 2, maxWidth: 780 }}>
        <Subheading id="ci-can-stop-it">and now CI can stop it</Subheading>
        <Typography>
          TypeSlayer sees every type that the compiler gave up on, no matter
          what's written above it, and it knows how much work every pull request
          adds. if that's within your thresholds, then you only get a 👍. if it
          isn't, then it says what's wrong, where, and how to fix it, with a
          prompt for your agent:
        </Typography>
      </Stack>
      <Box sx={{ maxWidth: 920 }}>
        <GitHubComment />
      </Box>
      <Columns>
        <Stack sx={{ gap: 2, minWidth: 0 }}>
          <Subheading>one step in your workflow</Subheading>
          <Code
            lang="yaml"
            title=".github/workflows/types.yml"
            value="- uses: dimitropoulos/typeslayer@v0"
          />
          <Typography>
            up to 10% more is fine, unless you say something else:
          </Typography>
          <Code
            lang="toml"
            title="typeslayer.toml"
            value={`[check.max-increase]
instantiations = "5%"`}
          />
          <Stack direction="row" sx={{ gap: 2, flexWrap: "wrap" }}>
            <Button component="a" href="/docs/ci-github" variant="contained">
              set it up on GitHub
            </Button>
            <Button component="a" href="/docs/ci-gitlab" variant="outlined">
              on GitLab
            </Button>
            <Button
              component="a"
              href="/docs/ci-package-json"
              variant="outlined"
            >
              anywhere else
            </Button>
          </Stack>
        </Stack>
        <Stack sx={{ gap: 2 }}>
          <Subheading id="teams">
            if you're responsible for more than one team
          </Subheading>
          <Typography>
            accept what's there today, and don't let it get worse. nobody has to
            stop what they're doing, and nobody can add a new limit without
            somebody noticing.
          </Typography>
          <Typography>
            it counts how much work the compiler does, and that's the same on
            every computer. so a busy CI machine never makes it fail. it runs in
            your CI and it doesn't send analytics.{" "}
            <Link href="/docs/ci">here's everything it does</Link>.
          </Typography>
        </Stack>
      </Columns>
    </Stack>
  </Section>
);
