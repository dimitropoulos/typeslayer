import { Box, ButtonBase, Link, Stack, Typography } from "@mui/material";
import {
  AgentIcon,
  agentCorners,
  Bar,
  codeStyles,
  cold,
  CopyButton,
  headingStyles,
  heat,
  metal,
} from "@typeslayer/common";
import {
  AgentInstructions,
  AgentLogo,
  type AgentLogoName,
  agents,
  askForIt,
} from "@typeslayer/docs";
import { type ReactNode, useId, useState } from "react";
import { Columns, Section, Subheading } from "../layout";

/** Measured, with an example that's in the docs */
const steps = [
  {
    title: "it benchmarks",
    value: "0.53 s",
    share: 1,
    text: "94% of that is one file. the likely cause is an intersection of 301 types.",
  },
  {
    title: "it fixes one thing",
    value: "1 change",
    text: "the chain of intersections becomes interfaces that extend each other. the types stay just as strict.",
  },
  {
    title: "it proves it",
    value: "0.07 s",
    share: 0.07 / 0.53,
    text: "87% less. if a change doesn't help, it undoes it.",
  },
];

/** The last one is for everything else that speaks MCP */
const options: { name: string; logo: AgentLogoName }[] = [
  ...agents,
  { name: "MCP", logo: "mcp" },
];

/** One of them is always open, and the others are one click away */
const AddIt = () => {
  const [selected, setSelected] = useState(agents[0].name);
  const panel = useId();
  return (
    <Stack sx={{ gap: 2, minWidth: 0 }}>
      <Stack
        role="group"
        aria-label="your agent"
        direction="row"
        sx={{ flexWrap: "wrap", gap: 0.5 }}
      >
        {options.map(({ name, logo }) => (
          <ButtonBase
            key={name}
            aria-pressed={name === selected}
            aria-controls={panel}
            onClick={() => setSelected(name)}
            sx={{
              font: "inherit",
              fontWeight: 600,
              gap: 1,
              px: 1,
              height: 38,
              color: "text.secondary",
              "&:hover": { color: "text.primary", backgroundColor: metal[2] },
              '&[aria-pressed="true"]': {
                color: "common.white",
                backgroundColor: metal[4],
              },
            }}
          >
            <AgentLogo name={logo} />
            {name}
          </ButtonBase>
        ))}
      </Stack>
      <Stack
        id={panel}
        aria-live="polite"
        sx={{ gap: 1.5, minHeight: { md: 280 } }}
      >
        <AgentInstructions name={selected} />
      </Stack>
    </Stack>
  );
};

const Numbered = ({ number, title }: { number: number; title: string }) => (
  <Stack direction="row" sx={{ gap: 1.5, alignItems: "center" }}>
    <Box
      aria-hidden
      sx={{
        ...headingStyles,
        display: "grid",
        placeItems: "center",
        width: 30,
        height: 30,
        flexShrink: 0,
        fontSize: "1.2rem",
        fontWeight: 800,
        color: "common.white",
        backgroundColor: "primary.main",
      }}
    >
      {number}
    </Box>
    <Subheading>{title}</Subheading>
  </Stack>
);

/** What its checks look like with a type that costs 20 seconds, and without it */
const SECONDS_NEEDED = 10;
const SECONDS_WASTED = 20;
const CHECKS_PER_WEEK = 200;
const edits = ["cart.ts", "checkout.ts", "cart.test.ts"];

/** Like `1h 40m` */
const formatWeek = (secondsPerCheck: number) => {
  const minutes = Math.round((secondsPerCheck * CHECKS_PER_WEEK) / 60);
  const hours = Math.floor(minutes / 60);
  return `${hours > 0 ? `${hours}h ` : ""}${minutes % 60}m`;
};

const Log = ({ title, wasted }: { title: string; wasted: number }) => {
  const seconds = SECONDS_NEEDED + wasted;
  return (
    <Stack
      sx={{
        minWidth: 0,
        border: 1,
        borderColor: metal[5],
        backgroundColor: metal[1],
      }}
    >
      <Box sx={{ px: { xs: 1.25, md: 2.25 }, py: { xs: 1.25, md: 1.75 } }}>
        <Typography
          component="h4"
          sx={{
            mb: 0.75,
            fontWeight: 600,
            fontSize: { xs: "0.9rem", md: "1rem" },
          }}
        >
          {title}
        </Typography>
        <Box
          sx={{
            ...codeStyles,
            fontSize: { xs: "0.72rem", md: "0.86rem" },
            lineHeight: 1.75,
          }}
        >
          {edits.map(file => (
            <Box key={file}>
              <div>
                <Box component="span" sx={{ color: "text.secondary" }}>
                  edit
                </Box>{" "}
                {file}
              </div>
              <Box
                sx={{
                  display: "grid",
                  gridTemplateColumns: {
                    xs: "auto minmax(0, 1fr) 30px",
                    md: "auto minmax(0, 1fr) 44px",
                  },
                  gap: { xs: 0.75, md: 1.75 },
                  alignItems: "center",
                }}
              >
                <span>tsc</span>
                <Stack direction="row" sx={{ gap: "2px", height: 14 }}>
                  <Box
                    sx={{
                      flex: `${SECONDS_NEEDED} 1 0`,
                      backgroundColor: cold,
                    }}
                  />
                  {/* without it there's nothing, so that both have the same scale */}
                  <Box
                    sx={{
                      flex: `${SECONDS_WASTED} 1 0`,
                      backgroundColor: wasted > 0 ? heat.mid : undefined,
                    }}
                  />
                </Stack>
                <Box
                  component="span"
                  sx={{
                    textAlign: "right",
                    color: wasted > 0 ? heat.high : undefined,
                  }}
                >
                  {seconds} s
                </Box>
              </Box>
            </Box>
          ))}
          <Box sx={{ color: "text.secondary" }}>
            … {CHECKS_PER_WEEK - edits.length} more this week
          </Box>
        </Box>
      </Box>
      <Stack
        direction="row"
        sx={{
          flexGrow: 1,
          flexWrap: "wrap",
          alignItems: "baseline",
          columnGap: 2,
          rowGap: 0.5,
          px: { xs: 1.25, md: 2.25 },
          py: 1.5,
          borderTop: 1,
          borderColor: metal[5],
        }}
      >
        <Week>{formatWeek(seconds)}</Week>
        {wasted > 0 && <Week isWasted>{formatWeek(wasted)} wasted</Week>}
      </Stack>
    </Stack>
  );
};

const Week = ({
  isWasted = false,
  children,
}: {
  isWasted?: boolean;
  children: ReactNode;
}) => (
  <Box
    component="strong"
    sx={{
      ...headingStyles,
      fontSize: { xs: "1.6rem", md: "2.2rem" },
      fontWeight: 800,
      lineHeight: 1.1,
      whiteSpace: "nowrap",
      color: isWasted ? heat.high : undefined,
    }}
  >
    {children}
  </Box>
);

const Loop = () => (
  <Stack sx={{ gap: 2 }}>
    <Subheading>one bad type, again and again</Subheading>
    <Box
      sx={{
        display: "grid",
        gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
        gap: { xs: 1, md: 2 },
      }}
    >
      <Log title="without TypeSlayer" wasted={SECONDS_WASTED} />
      <Log title="with TypeSlayer" wasted={0} />
    </Box>
  </Stack>
);

const Prompt = () => (
  <Stack
    direction="row"
    sx={{
      gap: 2,
      p: 2,
      alignItems: "center",
      border: 1,
      borderColor: metal[5],
      background: agentCorners(metal[1]),
    }}
  >
    <AgentIcon fontSize="large" />
    <Typography sx={{ fontSize: "1.2rem", fontWeight: 600, flexGrow: 1 }}>
      {askForIt}
    </Typography>
    <CopyButton value={askForIt} label="copy what to ask" />
  </Stack>
);

export const Agents = () => (
  <Section
    id="agents"
    title="or let your agent do it"
    lead={
      <>
        TypeSlayer is an MCP server too. your agent finds the types that make
        your project slow, fixes them one by one, and proves that it helped. and
        it's the one who gains the most from that, because agents type check all
        day long.
      </>
    }
  >
    <Columns>
      <Stack sx={{ gap: 2, minWidth: 0 }}>
        <Numbered number={1} title="add it once" />
        <AddIt />
      </Stack>
      <Stack sx={{ gap: 2, minWidth: 0 }}>
        <Numbered number={2} title="then just ask" />
        <Prompt />
      </Stack>
    </Columns>
    <Stack sx={{ gap: 2 }}>
      <Subheading>what it does then</Subheading>
      <Box
        component="ol"
        sx={{
          m: 0,
          p: 0,
          listStyle: "none",
          display: "grid",
          gridTemplateColumns: { md: "repeat(3, minmax(0, 1fr))" },
          gap: 4,
        }}
      >
        {steps.map(({ title, value, share, text }) => (
          <Stack
            component="li"
            key={title}
            sx={{ gap: 1, pt: 2, borderTop: 1, borderColor: metal[5] }}
          >
            <Typography component="h4" color="textSecondary">
              {title}
            </Typography>
            <Typography component="div" variant="h1" sx={{ lineHeight: 1 }}>
              {value}
            </Typography>
            {/* the one without a bar has the same height */}
            <Box
              sx={{ height: 12, backgroundColor: share ? metal[2] : undefined }}
            >
              {share !== undefined && <Bar share={share} isHot={share === 1} />}
            </Box>
            <Typography color="textSecondary">{text}</Typography>
          </Stack>
        ))}
      </Box>
      <Typography variant="body2" color="textSecondary">
        those numbers are from an example that we measured.{" "}
        <Link href="/docs/fixes">
          there are more of them, with the code, in the docs
        </Link>
        .
      </Typography>
    </Stack>
    <Loop />
  </Section>
);
