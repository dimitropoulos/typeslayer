import type { Bucket, Range, Series, Spread } from "../shared/api";

export const DAY = 24 * 60 * 60 * 1000;

const DAYS: Record<Range, number | null> = {
  "7d": 7,
  "30d": 30,
  "90d": 90,
  "1y": 365,
  all: null,
};

/** When a range starts, and when the equally long time before it does */
export const startOf = (range: Range, now: number) => {
  const days = DAYS[range];
  return days === null
    ? { since: 0, previousSince: null }
    : { since: now - days * DAY, previousSince: now - 2 * days * DAY };
};

export const spreadOf = (values: number[]): Spread | null => {
  if (values.length === 0) {
    return null;
  }
  const sorted = values.toSorted((a, b) => a - b);
  const at = (share: number) =>
    sorted[Math.max(0, Math.ceil(share * sorted.length) - 1)];
  return { median: at(0.5), p90: at(0.9), max: at(1) };
};

const toDay = (date: Date) => date.toISOString().slice(0, 10);

type Unit = "day" | "week" | "month";

const UNITS: Record<Range, Unit> = {
  "7d": "day",
  "30d": "day",
  "90d": "week",
  "1y": "month",
  all: "month",
};

/** The first day of the bucket that a day is in */
const bucketOf = (day: string, unit: Unit) => {
  if (unit === "month") {
    return `${day.slice(0, 7)}-01`;
  }
  if (unit === "day") {
    return day;
  }
  const date = new Date(day);
  // weeks start on Monday
  date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7));
  return toDay(date);
};

const nextBucket = (start: string, unit: Unit) => {
  const date = new Date(start);
  if (unit === "month") {
    date.setUTCMonth(date.getUTCMonth() + 1);
  } else {
    date.setUTCDate(date.getUTCDate() + (unit === "week" ? 7 : 1));
  }
  return toDay(date);
};

/** Also has the buckets where nothing happened, so that gaps in time look like gaps */
export const toSeries = <K extends string>(
  rows: { day: string; key: string; count: number }[],
  keys: readonly K[],
  range: Range,
  now: number,
): Series<K> => {
  const unit = UNITS[range];
  const { since } = startOf(range, now);
  const first =
    range === "all"
      ? rows.reduce(
          (min, { day }) => (day < min ? day : min),
          toDay(new Date(now)),
        )
      : toDay(new Date(since));

  const buckets = new Map<string, Bucket<K>>();
  const last = bucketOf(toDay(new Date(now)), unit);
  for (
    let start = bucketOf(first, unit);
    start <= last;
    start = nextBucket(start, unit)
  ) {
    const values = Object.fromEntries(keys.map(key => [key, 0]));
    buckets.set(start, { start, values: values as Record<K, number> });
  }

  for (const { day, key, count } of rows) {
    const values = buckets.get(bucketOf(day, unit))?.values;
    if (values && key in values) {
      values[key as K] += count;
    }
  }
  return { unit, buckets: [...buckets.values()] };
};
