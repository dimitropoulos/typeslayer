import { expect, test } from "vitest";
import { classifyTraceFailure, simplifyReason } from "../shared/failure-kinds";
import { detectPlatform } from "../src/components/platform-detection";
import { getTicks } from "../src/components/time-chart";
import {
  baseName,
  formatAgo,
  formatBytes,
  formatDuration,
  formatShare,
} from "../src/utils";

test.each([
  ["Windows 10.0.26200 x86_64", "Windows 11"],
  ["Windows 10.0.19045 x86_64", "Windows 10"],
  ["Mac OS 26.5.1 arm64", "macOS Tahoe"],
  ["Mac OS 27.0.0 arm64", "macOS 27"],
  ["Ubuntu 24.4.0 x86_64", "Ubuntu 24.04"],
  ["Ubuntu 25.10.0 x86_64", "Ubuntu 25.10"],
  ["Arch Linux Unknown x86_64", "Arch Linux"],
  ["CachyOS Linux Rolling Release x86_64", "Cachy OS"],
  ["Linux Unknown x86_64", "Unknown"],
  [null, "Unknown"],
])("%s is %s", (platform, name) => {
  expect(detectPlatform(platform).name).toBe(name);
});

test.each([
  ["src/a.ts(1,2): error TS2322: Type", "The project has type errors"],
  ["a.ts(1,2): error TS6133: 'x' is declared", "The project has type errors"],
  ["a.ts(1,2): error TS18046: 'x' is of type", "The project has type errors"],
  [
    "\u001b[91merror\u001b[0m\u001b[90m TS6379: \u001b[0mComposite projects",
    "Composite project can't turn incremental off (TS6379)",
  ],
  ["error TS5101: Option", "Something else is wrong with the config"],
  ["FATAL ERROR: JavaScript heap out of memory", "Out of memory"],
  ["Error: Debug Failure. False", "TypeScript crashed (Debug Failure)"],
  [
    "Error: Debug Failure. False expression.\n    at Object.stopTracing",
    "The tsconfig only refers to other projects",
  ],
  ["sh: yarn: command not found", "Package manager not found"],
  ["Error: Cannot find module 'typescript'", "TypeScript isn't installed"],
  ["", "No output at all"],
])("explains %j", (output, reason) => {
  expect(classifyTraceFailure(output, "")).toBe(reason);
  expect(classifyTraceFailure("", output)).toBe(reason);
});

test("reasons don't have what's different every time", () => {
  expect(simplifyReason("missing field `a` at line 1257 column 1")).toBe(
    "missing field `a`",
  );
  expect(
    simplifyReason("trace.json must exist in /home/a/outputs. first run"),
  ).toBe("trace.json must exist. first run");
});

test("the axis has a few round numbers that go high enough", () => {
  for (const max of [0, 1, 3, 7, 13, 99, 100, 2133, 9131, 1_234_567]) {
    const ticks = getTicks(max);
    expect(ticks[0]).toBe(0);
    expect(ticks[ticks.length - 1]).toBeGreaterThanOrEqual(max);
    expect(ticks.length).toBeLessThanOrEqual(6);
    expect(ticks.every(Number.isInteger)).toBe(true);
  }
});

test("numbers read well", () => {
  expect(formatDuration(65)).toBe("65 ms");
  expect(formatDuration(23_319)).toBe("23.3 s");
  expect(formatDuration(119_900)).toBe("2 min 0 s");
  expect(formatBytes(4_100_000)).toBe("4.1 MB");
  expect(formatShare(1, 1000)).toBe("<1%");
  expect(formatShare(0, 0)).toBe("–");
  expect(formatAgo(0, 3 * DAY)).toBe("3 days ago");
  expect(formatAgo(0, 1000)).toBe("just now");
  expect(baseName("C:\\code\\app\\")).toBe("app");
  expect(baseName("/")).toBe("/");
});

const DAY = 24 * 60 * 60 * 1000;
