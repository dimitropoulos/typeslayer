import { Box, Button, Link, Slider, Stack, Typography } from "@mui/material";
import { Code, InlineCode } from "@typeslayer/common";
import { AgentLogo, agents, toId } from "@typeslayer/docs";
import { type ReactNode, useId, useState } from "react";
import { DoomText } from "../doom/doom-text";
import { Columns, Section, Subheading } from "../layout";
import { savedHours } from "./loop";

const steps = [
  {
    title: "it benchmarks",
    text: "checking takes 0.53 seconds, and 94% of that is one file. the likely cause is an intersection of 301 types.",
  },
  {
    title: "it fixes one thing",
    text: "it turns the chain of intersections into interfaces that extend each other. the types stay just as strict.",
  },
  {
    title: "it proves it",
    text: "it benchmarks again: 0.07 seconds, 87% less. if a change doesn't help, it undoes it.",
  },
];

const Setting = ({
  label,
  value,
  unit,
  max,
  onChange,
}: {
  label: ReactNode;
  value: number;
  unit: string;
  max: number;
  onChange: (value: number) => void;
}) => {
  const id = useId();
  return (
    <Box>
      <Stack direction="row" sx={{ justifyContent: "space-between", gap: 2 }}>
        <Typography id={id}>{label}</Typography>
        <InlineCode>{`${value.toLocaleString("en-US")}${unit}`}</InlineCode>
      </Stack>
      <Slider
        aria-labelledby={id}
        value={value}
        min={1}
        max={max}
        onChange={(_event, next) => onChange(next as number)}
      />
    </Box>
  );
};

const Loop = () => {
  const [before, setBefore] = useState(30);
  const [after, setAfter] = useState(9);
  const [checksPerDay, setChecksPerDay] = useState(200);
  const hours = savedHours({ before, after, checksPerDay });

  return (
    <Stack
      sx={{
        gap: 2,
        p: { xs: 2, md: 3 },
        border: 1,
        borderColor: "divider",
        background: t => t.palette.background.paper,
      }}
    >
      <Subheading>what you could save</Subheading>
      <Setting
        label="type checking takes"
        value={before}
        unit=" s"
        max={120}
        onChange={setBefore}
      />
      <Setting
        label={
          <>
            but it <em>could</em> take
          </>
        }
        value={after}
        unit=" s"
        max={120}
        onChange={setAfter}
      />
      <Setting
        label="checks a day, by all of your agents and people"
        value={checksPerDay}
        unit=""
        max={2000}
        onChange={setChecksPerDay}
      />
      <Box aria-live="polite">
        <DoomText font="status-red" pixel={{ xs: 2, sm: 3 }}>
          {`${hours.toLocaleString("en-US")} hours`}
        </DoomText>
        <Typography color="textSecondary">of waiting, every week</Typography>
      </Box>
    </Stack>
  );
};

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
      <Stack sx={{ gap: 3, minWidth: 0 }}>
        <Stack sx={{ gap: 1 }}>
          <Subheading>add it once</Subheading>
          <Code
            value="claude mcp add typeslayer -- npx -y typeslayer mcp"
            disableSyntaxHighlighting
          />
          <Typography>and it's just as short for the others:</Typography>
          <Stack
            component="ul"
            direction="row"
            sx={{ flexWrap: "wrap", gap: 1, m: 0, p: 0, listStyle: "none" }}
          >
            {agents.map(({ name, logo }) => (
              <li key={name}>
                <Button
                  component="a"
                  href={`/docs/mcp#${toId(name)}`}
                  size="small"
                  variant="outlined"
                  color="inherit"
                  startIcon={<AgentLogo name={logo} />}
                >
                  {name}
                </Button>
              </li>
            ))}
          </Stack>
          <Typography variant="body2" color="textSecondary">
            and{" "}
            <Link href="/docs/mcp#something-else">
              everything else that speaks MCP
            </Link>
            .
          </Typography>
        </Stack>
        <Stack sx={{ gap: 1 }}>
          <Subheading>then just ask</Subheading>
          <Typography
            component="blockquote"
            sx={{
              m: 0,
              pl: 2,
              borderLeft: 3,
              borderColor: "primary.main",
              fontSize: "1.1rem",
            }}
          >
            use typeslayer to benchmark this project, and fix what makes type
            checking slow.
          </Typography>
        </Stack>
        <Stack component="ol" sx={{ gap: 2, m: 0, p: 0, listStyle: "none" }}>
          {steps.map(({ title, text }, index) => (
            <Stack
              key={title}
              component="li"
              direction="row"
              sx={{ gap: 2, alignItems: "flex-start" }}
            >
              <Box sx={{ width: 28, flexShrink: 0 }}>
                <DoomText font="menu-gold" pixel={2}>
                  {String(index + 1)}
                </DoomText>
              </Box>
              <Box>
                <Typography variant="h6" component="h4">
                  {title}
                </Typography>
                <Typography color="textSecondary">{text}</Typography>
              </Box>
            </Stack>
          ))}
        </Stack>
        <Typography variant="body2" color="textSecondary">
          those numbers are from an example that we measured.{" "}
          <Link href="/docs/fixes">
            there are more of them, with the code, in the docs
          </Link>
          .
        </Typography>
      </Stack>
      <Loop />
    </Columns>
  </Section>
);
