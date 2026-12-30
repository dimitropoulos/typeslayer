import type { FailureKind } from "./api";

/** The errors about compiler options that people run into the most */
const KNOWN_CODES: Record<string, string> = {
  5023: "Unknown compiler option",
  5042: "--project was mixed with source files",
  5069: "tsBuildInfoFile without incremental",
  6053: "File not found",
  6231: "A flag was read as a path",
  6379: "Composite project can't turn incremental off",
};

/** Unlike the others with 5xxx and 6xxx, these are about the code: unused things */
const UNUSED_CODES = ["6133", "6192", "6196", "6198", "6199", "6205"];

/** And 18xxx has both: up to about 18010 it's the config file */
const isTypeError = (code: string) =>
  UNUSED_CODES.includes(code) ||
  !(/^[56]\d{3}$/.test(code) || /^1800\d$/.test(code));

const ESCAPE = String.fromCharCode(27);
const COLORS = new RegExp(`${ESCAPE}\\[[0-9;]*m`, "g");

/** Why generating a trace failed, going by what the compiler printed */
export const classifyTraceFailure = (stdout: string, stderr: string) => {
  const output = `${stderr}\n${stdout}`.replaceAll(COLORS, "");

  if (/heap out of memory/i.test(output)) {
    return "Out of memory";
  }
  if (/Maximum call stack size exceeded/i.test(output)) {
    return "Stack overflow";
  }
  if (/command not found|not recognized as|: not found|ENOENT/i.test(output)) {
    return "Package manager not found";
  }

  const codes = [...output.matchAll(/error TS(\d+)/g)].map(match => match[1]);
  const known = codes.find(code => code in KNOWN_CODES);
  if (known) {
    return `${KNOWN_CODES[known]} (TS${known})`;
  }
  if (codes.length > 0) {
    return codes.some(isTypeError)
      ? "The project has type errors"
      : "Something else is wrong with the config";
  }

  if (/Debug Failure/.test(output)) {
    // Before version 7 it couldn't finish a trace without any types in it. With errors that's because of those.
    return output.includes("stopTracing")
      ? "The tsconfig only refers to other projects"
      : "TypeScript crashed (Debug Failure)";
  }
  if (output.includes("ERR_PACKAGE_PATH_NOT_EXPORTED")) {
    return "This TypeScript version doesn't let us start it";
  }
  if (/Cannot find (module|package)|MODULE_NOT_FOUND/.test(output)) {
    return "TypeScript isn't installed";
  }
  if (/^Version \d/m.test(output) && output.includes("COMMON COMMANDS")) {
    return "No tsconfig found, tsc printed its help";
  }
  if (/packageManager|Usage Error/.test(output)) {
    return "The package manager refused to run";
  }
  if (output.trim() === "") {
    return "No output at all";
  }
  return "Something else";
};

/** For the other kinds of events: the reason, without what's different every time */
export const simplifyReason = (reason: string) =>
  reason
    .replace(/ at line \d+ column \d+/, "")
    .replace(/must exist in .*?\. first/, "must exist. first");

/** `rows` have the newest first */
export const countFailures = (
  rows: { id: number; label: string }[],
): FailureKind[] => {
  const kinds = new Map<string, FailureKind>();
  for (const { id, label } of rows) {
    const kind = kinds.get(label);
    if (kind) {
      kind.count += 1;
    } else {
      kinds.set(label, { label, count: 1, latestId: id });
    }
  }
  return [...kinds.values()].sort((a, b) => b.count - a.count);
};
