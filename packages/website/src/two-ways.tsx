import { Box, Link, Stack, Typography } from "@mui/material";
import {
  AgentIcon,
  agentFrame,
  codeStyles,
  CopyButton,
  metal,
} from "@typeslayer/common";
import type { ReactNode } from "react";

const COMMAND = "npx typeslayer";
const QUESTION = "ask TypeSlayer why my types are slow";

const Way = ({
  label,
  prompt,
  value,
  copyLabel,
  isForAgent = false,
}: {
  label: ReactNode;
  prompt: string;
  value: string;
  copyLabel: string;
  isForAgent?: boolean;
}) => (
  <Stack sx={{ gap: 0.5 }}>
    <Typography color="textSecondary">{label}</Typography>
    <Stack
      direction="row"
      sx={{
        gap: { xs: 0.5, md: 1.5 },
        alignItems: "center",
        minHeight: 60,
        py: 1,
        pl: { xs: 1.5, md: 2 },
        pr: { xs: 0.5, md: 1 },
        ...(isForAgent
          ? agentFrame(metal[0])
          : {
              border: 1,
              borderColor: metal[5],
              backgroundColor: metal[0],
            }),
        // the question fits on one line of a phone
        fontSize: { xs: "min(1.3rem, 4.1vw)", md: "1.3rem" },
        lineHeight: 1.35,
      }}
    >
      <Stack
        direction="row"
        sx={{
          gap: { xs: 1, md: 1.5 },
          flexGrow: 1,
          alignItems: "baseline",
        }}
      >
        {/* it's not a part of what you type */}
        <Box
          aria-hidden
          sx={{ ...codeStyles, color: "text.disabled", userSelect: "none" }}
        >
          {prompt}
        </Box>
        <Box sx={isForAgent ? undefined : codeStyles}>{value}</Box>
      </Stack>
      <CopyButton value={value} label={copyLabel} />
    </Stack>
  </Stack>
);

/** How to start: on your own, or with an agent */
export const TwoWays = () => (
  <Stack sx={{ gap: 2, width: "min(100%, 460px)", textAlign: "left" }}>
    <Way
      label="CLI and UI"
      prompt="$"
      value={COMMAND}
      copyLabel="copy the command"
    />
    <Way
      label={
        <Link
          href="/#agents"
          color="inherit"
          underline="hover"
          sx={{
            display: "inline-flex",
            gap: 0.75,
            alignItems: "center",
            fontWeight: "inherit",
          }}
        >
          <AgentIcon fontSize="small" />
          agent
        </Link>
      }
      prompt=">"
      value={QUESTION}
      copyLabel="copy what to ask your agent"
      isForAgent
    />
  </Stack>
);
