import type { Range, Series, Source } from "../shared/api";

const timeFormat = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

export const formatTime = (epoch: number) => timeFormat.format(epoch);

const relativeFormat = new Intl.RelativeTimeFormat("en-US", {
  numeric: "auto",
});

const UNITS = [
  ["year", 365 * 24 * 60 * 60],
  ["month", 30 * 24 * 60 * 60],
  ["day", 24 * 60 * 60],
  ["hour", 60 * 60],
  ["minute", 60],
] as const;

/** Like "3 days ago" */
export const formatAgo = (epoch: number, now = Date.now()) => {
  const seconds = (epoch - now) / 1000;
  for (const [unit, size] of UNITS) {
    if (Math.abs(seconds) >= size) {
      return relativeFormat.format(Math.trunc(seconds / size), unit);
    }
  }
  return "just now";
};

const compactFormat = new Intl.NumberFormat("en-US", {
  notation: "compact",
  maximumFractionDigits: 1,
});

/** Like 9,131 or 12.9K */
export const formatNumber = (value: number) =>
  Math.abs(value) < 10_000
    ? value.toLocaleString("en-US", { maximumFractionDigits: 0 })
    : compactFormat.format(value);

export const formatDuration = (ms: number) => {
  if (ms < 1000) {
    return `${Math.round(ms)} ms`;
  }
  const seconds = ms / 1000;
  if (seconds < 60) {
    return `${seconds.toFixed(1)} s`;
  }
  const whole = Math.round(seconds);
  return `${Math.floor(whole / 60)} min ${whole % 60} s`;
};

export const formatBytes = (bytes: number) => {
  const units = ["B", "KB", "MB", "GB"];
  let value = bytes;
  let unit = 0;
  while (value >= 1000 && unit < units.length - 1) {
    value /= 1000;
    unit += 1;
  }
  return `${value.toFixed(unit === 0 || value >= 100 ? 0 : 1)} ${units[unit]}`;
};

export const formatShare = (part: number, whole: number) => {
  if (whole === 0) {
    return "–";
  }
  const percent = (part / whole) * 100;
  return percent > 0 && percent < 1 ? "<1%" : `${Math.round(percent)}%`;
};

export const RANGE_LABELS: Record<Range, string> = {
  "7d": "7 days",
  "30d": "30 days",
  "90d": "90 days",
  "1y": "1 year",
  all: "all time",
};

export const SOURCE_LABELS: Record<Source, string> = {
  GUI: "app",
  MCP: "MCP",
  CLI: "command line",
  CI: "CI",
};

/** Hours are in your own time zone. The others are in UTC, see `worker/numbers.ts`. */
export const formatBucket = (
  start: string,
  unit: Series<string>["unit"],
  long = false,
) => {
  const format = (options: Intl.DateTimeFormatOptions) =>
    new Date(start).toLocaleDateString("en-US", {
      ...options,
      timeZone: "UTC",
    });
  if (unit === "hour") {
    return new Date(start).toLocaleTimeString("en-US", {
      ...(long && { weekday: "long" }),
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    });
  }
  if (unit === "month") {
    return long
      ? format({ month: "long", year: "numeric" })
      : `${format({ month: "short" })} ’${start.slice(2, 4)}`;
  }
  if (!long) {
    return format({ month: "short", day: "numeric" });
  }
  const day = format({ month: "short", day: "numeric", year: "numeric" });
  return unit === "week" ? `week of ${day}` : day;
};

/** The last part of a path, on any operating system */
export const baseName = (path: string) =>
  path.split(/[\\/]/).findLast(part => part !== "") ?? path;
