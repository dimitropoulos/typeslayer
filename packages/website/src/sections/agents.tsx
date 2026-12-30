import { Box, Link, Slider, Stack, Typography } from "@mui/material";
import { Code, InlineCode } from "@typeslayer/common";
import { useId, useState } from "react";
import { DoomText } from "../doom/doom-text";
import { Columns, Section } from "../layout";
import { WORKING_DAYS, wastedHours } from "./loop";

const steps = [
  {
    title: "It benchmarks",
    text: "Checking takes 0.53 seconds, and 94% of that is one file. The likely cause is an intersection of 301 types.",
  },
  {
    title: "It fixes one thing",
    text: "It turns the chain of intersections into interfaces that extend each other. The types stay just as strict.",
  },
  {
    title: "It proves it",
    text: "It benchmarks again: 0.07 seconds, 87% less. If a change doesn't help, it undoes it.",
  },
];

const Setting = ({
  label,
  value,
  unit,
  max,
  onChange,
}: {
  label: string;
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
  const hours = wastedHours({ before, after, checksPerDay });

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
      <Typography variant="h5" component="h3">
        What the loop costs you
      </Typography>
      <Setting
        label="Type checking takes"
        value={before}
        unit=" s"
        max={120}
        onChange={setBefore}
      />
      <Setting
        label="It could take"
        value={after}
        unit=" s"
        max={120}
        onChange={setAfter}
      />
      <Setting
        label="Checks a day, by all of your agents and people"
        value={checksPerDay}
        unit=""
        max={2000}
        onChange={setChecksPerDay}
      />
      <Box aria-live="polite">
        <DoomText font="status-red" pixel={{ xs: 2, sm: 3 }}>
          {`${hours.toLocaleString("en-US")} hours`}
        </DoomText>
        <Typography color="textSecondary">
          of waiting in a year with {WORKING_DAYS} working days
        </Typography>
      </Box>
    </Stack>
  );
};

export const Agents = () => (
  <Section
    id="agents"
    title="Or let your agent do it"
    lead={
      <>
        TypeSlayer is an MCP server too. Your agent finds the types that make
        your project slow, fixes them one by one, and proves that it helped. And
        it's the one who gains the most from that, because agents type check all
        day long.
      </>
    }
  >
    <Columns>
      <Stack sx={{ gap: 3, minWidth: 0 }}>
        <Stack sx={{ gap: 1 }}>
          <Typography variant="h5" component="h3">
            Add it once
          </Typography>
          <Code
            value="claude mcp add typeslayer -- npx -y typeslayer mcp"
            disableSyntaxHighlighting
          />
          <Typography variant="body2" color="textSecondary">
            It works with{" "}
            <Link href="/docs/mcp">
              Codex, VS Code, Cursor and everything else
            </Link>{" "}
            that speaks MCP.
          </Typography>
        </Stack>
        <Stack sx={{ gap: 1 }}>
          <Typography variant="h5" component="h3">
            Then just ask
          </Typography>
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
            Use typeslayer to benchmark this project, and fix what makes type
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
          Those numbers are from an example that we measured.{" "}
          <Link href="/docs/fixes">
            There are more of them, with the code, in the docs
          </Link>
          .
        </Typography>
      </Stack>
      <Loop />
    </Columns>
  </Section>
);
