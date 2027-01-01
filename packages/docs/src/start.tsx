import { Alert, Stack, Typography } from "@mui/material";
import { Code, InlineCode, Step } from "@typeslayer/common";
import type { Doc } from "./doc";
import { Heading, Section, Text } from "./layout";
import { AppLink, DocLink } from "./platform";

/** `level` is the one of its heading */
export const mindset = (level: 2 | 3) => (
  <Step step={4}>
    <Stack
      sx={{
        gap: 0.5,
      }}
    >
      <Heading
        level={level}
        id="mindset"
        title={<>mindset: after a build, all code is "your code"</>}
      />
      <Typography>
        the point of a tool like this is to diagnose performance problems...{" "}
        <em>and it's perfectly possible your project doesn't have any!</em> but
        if there <em>are</em> problems, those problems can come from anywhere in
        your total build.{" "}
      </Typography>
      <Typography>
        so, if you find yourself thinking "but I just want to look at{" "}
        <em>my types</em> not all any of the 3rd party types": consider that
        when building and/or typechecking your project there literally is no
        such thing as "3rd party". if you pull in a dependency that has
        problems.. <em>now it's your problem, too</em>. try to think about
        things holistically.
      </Typography>
    </Stack>
  </Step>
);

export const prerequisites = (
  <Stack sx={{ gap: 2 }}>
    <Step step={1}>
      <Stack
        sx={{
          gap: 0.5,
        }}
      >
        <Heading
          level={3}
          id="tsc-can-run"
          title={
            <>
              plain ol' <InlineCode>tsc</InlineCode> can run
            </>
          }
        />
        <Typography>
          lots of projects do lots of fancy things. sure. that's fine. that's
          normal... but ultimately you need to provide TypeSlayer{" "}
          <em>some way</em> to run <InlineCode>tsc --generateTrace</InlineCode>{" "}
          from <em>some place</em> in your project.
        </Typography>
        <Typography>
          if you need to customize, click "customize flags" in{" "}
          <AppLink to="/start">Start</AppLink>. there you will find an example
          of exactly one command that TypeSlayer will construct and run. make
          sure it works normally.
        </Typography>
        <Typography>
          <em>be wary:</em> caching mechanisms like{" "}
          <InlineCode>--build</InlineCode> mode,{" "}
          <InlineCode>--incremental</InlineCode> mode, and composite projects
          can complicate things. conceptually, you want to do a{" "}
          <em>cold typecheck</em> (like your CI might, for example) without any
          of that stuff so you can really see where the time is being spent.
          otherwise, it won't be very useful.
        </Typography>
      </Stack>
    </Step>
    <Step step={2}>
      <Stack
        sx={{
          gap: 0.5,
        }}
      >
        <Heading
          level={3}
          id="prepare"
          title={
            <>
              prepare <em>your project's</em> prerequisites
            </>
          }
        />
        <Typography>
          you need to do all the things like{" "}
          <InlineCode>npm install</InlineCode> or prebuild any required assets.
        </Typography>
      </Stack>
    </Step>
    <Step step={3}>
      <Stack
        sx={{
          gap: 0.5,
        }}
      >
        <Heading level={3} id="no-type-errors" title={<>no type errors</>} />
        <Typography>
          TypeScript's internal tooling simply can't do a full type analysis if
          there are errors. counter-intuitively, though, ignoring the error via{" "}
          <InlineCode>@ts-expect-error</InlineCode> is fine because it's marked
          and handled separately.
        </Typography>
      </Stack>
    </Step>
    <Alert severity="info">
      did you notice all three of the above steps are basically saying the same
      thing in three different ways? your project needs to have some place where
      you can run <InlineCode>tsc --generateTrace</InlineCode> and process all
      your code without errors.
    </Alert>
    {mindset(3)}
  </Stack>
);

export const start: Doc = {
  id: "start",
  title: "getting started",
  name: "getting started",
  summary:
    "one command opens the whole thing: npx typeslayer. here's what you need, and what happens after that.",
  body: (
    <Text>
      <Typography>
        go to the package that you want to look at (where its{" "}
        <InlineCode>package.json</InlineCode> is), and run:
      </Typography>
      <Code value="npx typeslayer" disableSyntaxHighlighting />
      <Typography>
        that opens the app. there's nothing to configure, and nothing to add to
        your project. any version of TypeScript is fine. it runs on Linux (x64),
        macOS (Apple Silicon) and Windows (x64).
      </Typography>
      <Typography>
        some projects only allow pnpm, and then <InlineCode>npx</InlineCode>{" "}
        stops with an error like <InlineCode>EBADDEVENGINES</InlineCode>. use{" "}
        <InlineCode>pnpm dlx typeslayer</InlineCode> there.
      </Typography>
      <Typography>
        there's nothing to install either: <InlineCode>npx</InlineCode> gets you
        the newest version every time. but if you did install it with npm once,
        then <InlineCode>npx</InlineCode> keeps using that old one. to get rid
        of it, run <InlineCode>npm uninstall --global typeslayer</InlineCode>,
        or without <InlineCode>--global</InlineCode> if it's in your project.
      </Typography>
      <Section title="what happens then">
        <Typography>
          press the button in <AppLink to="/start">Start</AppLink>. TypeSlayer
          runs your own compiler on your project, and records what it does: a
          trace, every type it made, and a CPU profile. a few seconds later (or
          minutes, if it's bad) you can walk around in all of that.
        </Typography>
        <Typography>
          not sure where to look first?{" "}
          <DocLink id="overwhelmed">start here</DocLink>. rather have your agent
          do it? <DocLink id="mcp">that works too</DocLink>, and so does{" "}
          <DocLink id="cli">the command line</DocLink>.
        </Typography>
      </Section>
      <Section title="what your computer needs" id="system-requirements">
        <Typography>
          on macOS (Apple Silicon) and Windows (x64), nothing else. on Linux
          (x64) the app needs:
        </Typography>
        <Typography component="ul" sx={{ m: 0, pl: 3 }}>
          <li>glibc 2.39 or later, like in Ubuntu 24.04 or Debian 13.</li>
          <li>
            the library WebKitGTK 4.1. a lot of desktops have it already, but a
            new Ubuntu or WSL may not:
          </li>
        </Typography>
        <Code
          value="sudo apt install libwebkit2gtk-4.1-0"
          disableSyntaxHighlighting
        />
        <Typography>
          <DocLink id="cli">the command line</DocLink> needs neither of those,
          so that one also works on a server, or on an older Linux.
        </Typography>
      </Section>
      <Section title="what your project needs">{prerequisites}</Section>
    </Text>
  ),
};
