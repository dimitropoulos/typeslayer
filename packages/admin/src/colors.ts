/**
 * Checked for color blindness and for contrast on the black background. So green and red have a
 * different lightness on purpose.
 */
export const COLORS = {
  GUI: "#c98500",
  MCP: "#9085e9",
  success: "#4fae66",
  fail: "#b02e2e",
} as const;

export const BAR_COLOR = COLORS.GUI;
