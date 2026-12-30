import { Box } from "@mui/material";
import { cold, heat } from "./mui-theme";

/** How much of the largest value this is, from 0 to 1. It only glows if it's a problem. The end is straight, so that it can be compared. */
export const Bar = ({
  share,
  isHot = false,
  height = 12,
}: {
  share: number;
  isHot?: boolean;
  height?: number;
}) => (
  <Box
    aria-hidden
    sx={{
      width: `max(${Math.min(1, Math.max(0, share)) * 100}%, 2px)`,
      height,
      background: isHot
        ? `linear-gradient(90deg, ${heat.low}, ${heat.high})`
        : cold,
    }}
  />
);

/** Whether something is worth a look. Always next to text that says so too. */
export const Mark = ({
  kind,
  size = 10,
}: {
  kind: "problem" | "fine" | "nothing";
  size?: number;
}) => (
  <Box
    aria-hidden
    component="span"
    sx={{
      display: "inline-block",
      flexShrink: 0,
      width: size,
      height: size,
      transform: "rotate(45deg)",
      ...(kind === "problem"
        ? { backgroundColor: heat.high, boxShadow: `0 0 10px ${heat.high}` }
        : {
            border: 2,
            borderColor: kind === "fine" ? "success.main" : "text.disabled",
          }),
    }}
  />
);
