/**
 * Checked for color blindness and for contrast on the black background. So green and red have a
 * different lightness on purpose.
 */
export const COLORS = {
  GUI: "#c98500",
  MCP: "#9085e9",
  CLI: "#199e70",
  CI: "#3987e5",
  success: "#4fae66",
  fail: "#b02e2e",
} as const;

/** For up to three things that have nothing to do with each other, always in this order, and then the rest */
export const GROUP_COLORS = {
  first: "#c98500",
  second: "#9085e9",
  third: "#199e70",
  rest: "#8c8c8c",
} as const;

export const BAR_COLOR = COLORS.GUI;
