#!/usr/bin/env node
// Compares `typeslayer-cli analyze-trace` with Microsoft's @typescript/analyze-trace, on the same files.
//
// node compare.ts <trace directory> <typeslayer-cli> <analyze-trace> [options for both]
//
// The directory is what was given to `tsc --generateTrace`, and `analyze-trace` is the path of its `bin/analyze-trace`. To
// see what happens with larger traces, the events are also repeated, 20 and 200 times. It needs GNU time, so this is for Linux.

import { execFileSync, spawnSync } from "node:child_process";
import {
  closeSync,
  copyFileSync,
  mkdtempSync,
  openSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const [directory, cli, original, ...options] = process.argv.slice(2);
if (!directory || !cli || !original) {
  console.error(
    "Usage: compare.ts <trace directory> <typeslayer-cli> <analyze-trace> [options for both]",
  );
  process.exit(1);
}

interface Event {
  ph: string;
  ts: number;
  dur?: number;
}

interface HotSpot {
  children?: HotSpot[];
}

/** The same events again and again, each time after the last ones */
function repeat(times: number): string {
  const target = mkdtempSync(join(tmpdir(), "compare-"));
  for (const name of readdirSync(directory)) {
    if (name !== "trace.json") {
      copyFileSync(join(directory, name), join(target, name));
    }
  }
  const events: Event[] = JSON.parse(
    readFileSync(join(directory, "trace.json"), "utf-8"),
  );
  const metadata = events.filter(event => event.ph === "M");
  const others = events.filter(event => event.ph !== "M");
  const length =
    1000 + others.reduce((max, e) => Math.max(max, e.ts + (e.dur ?? 0)), 0);
  const file = openSync(join(target, "trace.json"), "w");
  writeSync(
    file,
    `[\n${metadata.map(event => JSON.stringify(event)).join(",\n")}`,
  );
  for (let time = 0; time < times; time++) {
    const lines = others.map(event =>
      JSON.stringify({ ...event, ts: event.ts + time * length }),
    );
    writeSync(file, `,\n${lines.join(",\n")}`);
  }
  writeSync(file, "\n]\n");
  closeSync(file);
  return target;
}

function measure(command: string[]) {
  const { stdout, stderr } = spawnSync(
    "/usr/bin/time",
    ["-f", "%e %M", ...command],
    { encoding: "utf-8", maxBuffer: 2 ** 30 },
  );
  const [seconds, kilobytes] = (stderr.trim().split("\n").at(-1) ?? "")
    .split(" ")
    .map(Number);
  if (!stdout.trimEnd().endsWith("}")) {
    throw new Error(`${command.join(" ")} failed: ${stdout}${stderr}`);
  }
  return { seconds, megabytes: kilobytes / 1024, stdout };
}

const median = (values: number[]) =>
  values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)];

const countAll = (hotSpots: HotSpot[]): number =>
  hotSpots.reduce((sum, { children = [] }) => sum + 1 + countAll(children), 0);

const hotSpotsIn = (json: string) => {
  const result = JSON.parse(json);
  // the original has a list of projects, and one without hot spots isn't in it
  const { hotSpots } = result.results
    ? (result.results[0]?.highlights ?? {})
    : result;
  return countAll(hotSpots ?? []);
};

const tools: [name: string, command: (traces: string) => string[]][] = [
  [
    "@typescript/analyze-trace",
    traces => [
      process.execPath,
      resolve(original),
      traces,
      "--json",
      ...options,
    ],
  ],
  [
    "typeslayer-cli",
    traces => [resolve(cli), "analyze-trace", traces, ...options],
  ],
];

console.log(execFileSync("uname", ["-sm"], { encoding: "utf-8" }).trim());
console.log(
  `Node.js ${process.version}, ${["options:", ...options].join(" ")}\n`,
);
console.log("| trace | tool | time | memory | hot spots |");
console.log("|---|---|---|---|---|");
for (const times of [1, 20, 200]) {
  const traces = repeat(times);
  try {
    const megabytes = statSync(join(traces, "trace.json")).size / 1e6;
    // one after the other, so that whatever else the computer does is the same for both
    const results = tools.map(() => [] as ReturnType<typeof measure>[]);
    // the larger ones take long enough to not vary much
    for (let run = 0; run < (times === 1 ? 5 : 1); run++) {
      for (const [index, [, command]] of tools.entries()) {
        results[index].push(measure(command(traces)));
      }
    }
    for (const [index, [name]] of tools.entries()) {
      const seconds = median(results[index].map(result => result.seconds));
      const memory = median(results[index].map(result => result.megabytes));
      console.log(
        `| ${megabytes.toFixed(0)} MB | ${name} | ${seconds.toFixed(2)} s | ${memory.toFixed(0)} MB | ${hotSpotsIn(results[index][0].stdout)} |`,
      );
    }
  } finally {
    rmSync(traces, { recursive: true, force: true });
  }
}
