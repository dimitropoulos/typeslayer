import {
  Box,
  ButtonBase,
  Link,
  Slider,
  Stack,
  Typography,
} from "@mui/material";
import {
  AgentIcon,
  agentCorners,
  Bar,
  CopyButton,
  headingStyles,
  InlineCode,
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
import { Columns, Figure, Section, Subheading } from "../layout";
import { savedHours } from "./loop";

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
        backgroundColor: metal[1],
      }}
    >
      <Subheading>what you could save</Subheading>
      <Box
        sx={{
          display: "grid",
          gridTemplateColumns: { md: "minmax(0, 1fr) 260px" },
          gap: { xs: 2, md: 6 },
          alignItems: "center",
        }}
      >
        <Box>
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
        </Box>
        <Box aria-live="polite">
          <Figure value={`${hours.toLocaleString("en-US")} hours`}>
            of waiting, every week
          </Figure>
        </Box>
      </Box>
    </Stack>
  );
};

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
