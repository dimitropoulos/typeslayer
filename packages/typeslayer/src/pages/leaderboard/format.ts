import type { LeaderboardNumber } from "@typeslayer/analytics";
import { formatBytesSize } from "../../components/utils";

export const formatNumber = (
  format: LeaderboardNumber["format"],
  value: number,
): string => {
  switch (format) {
    case "bytes":
      return formatBytesSize(value);
    case "milliseconds": {
      // it's sent in microseconds
      const milliseconds = value / 1000;
      if (milliseconds < 1000) {
        return `${milliseconds.toFixed(1)} ms`;
      }
      return milliseconds < 60_000
        ? `${(milliseconds / 1000).toFixed(1)} s`
        : `${(milliseconds / 60_000).toFixed(1)} m`;
    }
    default:
      return value.toLocaleString(undefined, { maximumFractionDigits: 1 });
  }
};
