import { SvgIcon } from "@mui/material";
import { heat, plate } from "./mui-theme";

/**
 * An orange frame, with the same corners as a button. It's only for what somebody can give to an agent, so that people
 * know what to look for.
 */
export const agentFrame = (surface: string) =>
  ({
    ...plate(9),
    position: "relative",
    // so that the surface stays below what's inside, and not below the frame
    isolation: "isolate",
    border: 0,
    "&, &:hover": { backgroundColor: heat.top },
    "&::before": {
      ...plate(8),
      content: '""',
      position: "absolute",
      inset: "2px",
      zIndex: -1,
      backgroundColor: surface,
    },
  }) as const;

/** The robot, for everything that has to do with an agent. It always has these colors, so that it's easy to find. */
export const AgentIcon = ({
  fontSize,
}: {
  fontSize?: "small" | "medium" | "large";
}) => (
  <SvgIcon {...(fontSize && { fontSize })}>
    {/* the antenna and the ears */}
    <path
      fill={heat.mid}
      d="M10.25 0.75h3.5v3h-3.5zM0.75 11h2v5.5h-2zM21.25 11h2v5.5h-2z"
    />
    <path fill="#8E8E94" d="M11.25 3.75h1.5V7h-1.5z" />
    {/* the head, with the same corners as a button */}
    <path fill="#D6D4D2" d="M4 6.5h12.75L20 9.75V21.5H7.25L4 18.25z" />
    <path fill="#1B0806" d="M5.75 9.75h12.5v5H5.75z" />
    <path fill={heat.top} d="M7.5 11h3v2.5h-3zM13.5 11h3v2.5h-3z" />
    <path
      fill="#8E8E94"
      d="M8.5 17h1.5v2H8.5zM11.25 17h1.5v2h-1.5zM14 17h1.5v2H14z"
    />
  </SvgIcon>
);
