import {
  Box,
  type BoxProps,
  Button,
  Link,
  Stack,
  Typography,
} from "@mui/material";
import { Bar, Code, InlineCode, metal } from "@typeslayer/common";
import { GitHubComment, WithCode } from "@typeslayer/docs";
import type { ReactNode } from "react";
import { Columns, Figure, Section, Subheading } from "../layout";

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

const notes = [
  {
    line: 7,
    text: "@ts-expect-error",
    isNote: true,
    message: "this only hides the message",
  },
];

const LINE = 2;
/** On a phone, how far the line that connects them is next to the boxes */
const RAIL = 9;
/** On a phone, between the two */
const GAP = 72;
/** How much of a corner is cut off */
const CUT = 12;
/** From the middle to each of the two arrows */
const ARROW = 24;

/** A line in pixels, and what doesn't fit is cut off */
const Line = ({ path, sx }: { path: string; sx: BoxProps["sx"] }) => (
  <Box aria-hidden sx={sx}>
    <Box
      component="svg"
      sx={{
        display: "block",
        width: "100%",
        height: "100%",
        overflow: "hidden",
        fill: "none",
        stroke: theme => theme.palette.primary.main,
        strokeWidth: LINE,
      }}
    >
      <path d={path} />
    </Box>
  </Box>
);

const Words = ({ children }: { children: string }) => (
  <Typography
    variant="h5"
    component="div"
    sx={{ textAlign: "center", lineHeight: 1.2 }}
  >
    {children}
  </Typography>
);

const Scenario = ({
  title,
  badge,
  isHidden = false,
  children,
}: {
  title: string;
  badge: string;
  isHidden?: boolean;
  children: ReactNode;
}) => (
  <Box
    sx={{
      position: "relative",
      rowGap: 2,
      minWidth: 0,
      mt: { xs: isHidden ? `${GAP - 32}px` : 0, md: 0 },
      // on a phone, the line of the one above goes past this one
      "&::before": {
        content: isHidden ? '""' : "none",
        display: { md: "none" },
        position: "absolute",
        left: -RAIL,
        top: -GAP,
        bottom: 0,
        borderLeft: `${LINE}px solid`,
        borderColor: "primary.main",
      },
    }}
  >
    {isHidden && (
      <Stack
        sx={{
          display: { md: "none" },
          position: "absolute",
          insetInline: 0,
          top: -GAP,
          height: GAP,
          justifyContent: "center",
        }}
      >
        <Words>or</Words>
      </Stack>
    )}
    <Stack
      direction="row"
      sx={{ gap: 1.5, alignItems: "center", flexWrap: "wrap" }}
    >
      <Subheading>{title}</Subheading>
      <Typography
        variant="body2"
        sx={{
          px: 1,
          fontWeight: 600,
          color: isHidden ? "text.primary" : "common.white",
          backgroundColor: isHidden ? metal[4] : "primary.main",
        }}
      >
        {badge}
      </Typography>
    </Stack>
    <Box
      sx={{
        position: "relative",
        alignSelf: "stretch",
        minWidth: 0,
        // both are as high as the higher one, so that the arrows start next to each other
        "& > div:first-of-type": {
          height: "100%",
          display: "flex",
          flexDirection: "column",
        },
        "& > div:first-of-type > div:last-of-type": { flexGrow: 1 },
      }}
    >
      {children}
      {!isHidden && (
        <Line
          path={`M${RAIL} 1L1 ${RAIL}V5000`}
          sx={{
            display: { md: "none" },
            position: "absolute",
            left: -RAIL,
            width: RAIL,
            top: "50%",
            bottom: 0,
          }}
        />
      )}
    </Box>
  </Box>
);

/** From the outside to an arrow in the middle. The other one is the same, mirrored. */
const Arrow = ({ isRight = false }: { isRight?: boolean }) => {
  const down = 52;
  const start = isRight
    ? { xs: "40%", md: "calc(50% - 8px)" }
    : { xs: `${-RAIL}px`, md: "calc(50% - 8px)" };
  return (
    <Box
      sx={{
        position: "absolute",
        insetBlock: 0,
        width: "50%",
        ...(isRight ? { right: 0, transform: "scaleX(-1)" } : { left: 0 }),
      }}
    >
      <Line
        path={`M1 0V${down - CUT}L${1 + CUT} ${down}H5000`}
        sx={{
          position: "absolute",
          insetBlock: 0,
          left: start,
          right: ARROW + CUT,
        }}
      />
      <Line
        path={`M0 ${down}L${CUT} ${down + CUT}V88`}
        sx={{
          position: "absolute",
          top: 0,
          bottom: 10,
          right: ARROW - 1,
          width: CUT + 1,
        }}
      />
      <Box
        aria-hidden
        sx={{
          position: "absolute",
          bottom: 0,
          right: ARROW - 9,
          borderInline: "9px solid transparent",
          borderTop: "12px solid",
          borderTopColor: "primary.main",
        }}
      />
    </Box>
  );
};

/** From both of them to what's below */
const Arrows = () => (
  <Box sx={{ position: "relative", height: 96, pt: 1.5 }}>
    <Words>either way..</Words>
    <Arrow />
    <Arrow isRight />
  </Box>
);

/**
 * Measured with TypeScript 7.1: the same file takes 0.2 s and 33,996 instantiations without `Routes`, and 4.1 s and
 * 5,033,996 with it. The comment doesn't change either of them.
 */
const Work = () => (
  <Stack
    sx={{
      gap: 2,
      width: "100%",
      maxWidth: 860,
      mx: "auto",
      p: { xs: 2, md: 3 },
      border: 1,
      borderColor: "primary.main",
      backgroundColor: metal[1],
    }}
  >
    <Subheading>the compiler does the same work</Subheading>
    <Stack sx={{ gap: 1 }}>
      <Stack
        direction="row"
        sx={{ justifyContent: "space-between", gap: 2, alignItems: "flex-end" }}
      >
        <Figure value="+3.9 s">for every check</Figure>
        <Box sx={{ textAlign: "right" }}>
          <Figure value="+5,000,000">instantiations</Figure>
        </Box>
      </Stack>
      <Bar share={1} isHot height={14} />
    </Stack>
    <Typography>
      <strong>hiding the error doesn't stop the work.</strong> we measured both,
      and without <InlineCode>Routes</InlineCode> the whole check takes 0.2
      seconds. the type is still wrong too, and everybody who works on this
      project waits for it, every time.
    </Typography>
  </Stack>
);

export const Ci = () => (
  <Section
    id="ci"
    title={<WithCode>{"`ts-ignore` isn't a fix!"}</WithCode>}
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
    <Box>
      <Columns rows={2}>
        <Scenario title="the compiler gives up" badge="you see an error">
          <Code
            lang="typescript"
            hideCopyButton
            title="src/routes.ts"
            errors={errors}
            value={`${TYPE}

export type Routes = Paths<"home">;`}
          />
        </Scenario>
        <Scenario
          title="somebody tries to hide it"
          badge="you see nothing"
          isHidden
        >
          <Code
            lang="typescript"
            hideCopyButton
            title="src/routes.ts"
            errors={notes}
            value={`${TYPE}
// @ts-expect-error it works fine
export type Routes = Paths<"home">;`}
          />
        </Scenario>
      </Columns>
      <Arrows />
      <Work />
    </Box>

    <Stack sx={{ gap: { xs: 3, md: 4 }, mt: { xs: 2, md: 4 } }}>
      <Stack sx={{ gap: 2, maxWidth: 780 }}>
        <Subheading id="ci-can-stop-it" isLarge>
          and now CI can stop it
        </Subheading>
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
          <Subheading>an app and one step in your workflow</Subheading>
          <Code
            lang="yaml"
            title=".github/workflows/types.yml"
            value={`- uses: dimitropoulos/typeslayer@v0
  with:
    app: true`}
          />
          <Typography>
            the app can't read your code, it only gets the report. or{" "}
            <Link href="/docs/ci-github#roll-your-own">roll your own</Link>,
            without it.
          </Typography>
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
            your CI, and your code stays there.{" "}
            <Link href="/docs/ci">here's everything it does</Link>.
          </Typography>
        </Stack>
      </Columns>
    </Stack>
  </Section>
);
