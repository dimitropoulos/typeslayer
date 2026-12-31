import { Box, Link, Stack, Typography } from "@mui/material";
import { codeStyles, CopyButton, metal } from "@typeslayer/common";
import type { ReactNode } from "react";

const COMMAND = "npx typeslayer";
const QUESTION = "ask TypeSlayer why my types are slow";

const Way = ({
  label,
  prompt,
  value,
  copyLabel,
  isCode = false,
}: {
  label: ReactNode;
  prompt: string;
  value: string;
  copyLabel: string;
  isCode?: boolean;
}) => (
  <Stack sx={{ gap: 0.5 }}>
    <Typography color="textSecondary">{label}</Typography>
    <Stack
      direction="row"
      sx={{
        gap: 1.5,
        alignItems: "center",
        minHeight: 60,
        py: 1,
        pl: 2,
        pr: 1,
        border: 1,
        borderColor: metal[5],
        backgroundColor: metal[0],
        fontSize: { xs: "1.05rem", md: "1.3rem" },
        lineHeight: 1.35,
      }}
    >
      <Stack
        direction="row"
        sx={{ gap: 1.5, flexGrow: 1, alignItems: "baseline" }}
      >
        {/* it's not a part of what you type */}
        <Box
          aria-hidden
          sx={{ ...codeStyles, color: "text.disabled", userSelect: "none" }}
        >
          {prompt}
        </Box>
        <Box sx={{ textWrap: "balance", ...(isCode && codeStyles) }}>
          {value}
        </Box>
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
      isCode
    />
    <Way
      label={
        <Link
          href="/#agents"
          color="inherit"
          underline="hover"
          sx={{ fontWeight: "inherit" }}
        >
          agent
        </Link>
      }
      prompt=">"
      value={QUESTION}
      copyLabel="copy what to ask your agent"
    />
  </Stack>
);
