#!/usr/bin/env node

import { spawn, spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { constants } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { howToFix, reportLaunchFailure } from "./launch-failure.js";
import { withoutSnap } from "./snap.js";

// `typeslayer mcp` talks to an agent over stdout, so everything that's for a human has to go to stderr.

const packageDir = join(dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);

// Store the original directory where the user ran the command
const userCwd = process.cwd();

const binaryNames = {
  "linux-x64": "typeslayer",
  "darwin-arm64": "typeslayer",
  "win32-x64": "typeslayer.exe",
};

const platform = `${process.platform}-${process.arch}`;
const binaryName = binaryNames[platform];

const findBinary = () => {
  // the postinstall script puts it here
  const installed = join(packageDir, "binaries", platform, binaryName);
  if (existsSync(installed)) {
    return installed;
  }

  // a lot of people don't allow postinstall scripts, and it's not needed if this is there
  try {
    const packageJson = require.resolve(`@typeslayer/${platform}/package.json`);
    const binary = join(dirname(packageJson), binaryName);
    return existsSync(binary) ? binary : undefined;
  } catch {
    return undefined;
  }
};

// For projects with a version of TypeScript that's too old. It has to be one that's installed along with this, so that nothing
// has to be downloaded while someone waits.
const ownTypeScript = () => {
  try {
    return dirname(require.resolve("typescript/package.json"));
  } catch {
    return undefined;
  }
};

const started = Date.now();
const { version } = JSON.parse(
  readFileSync(join(packageDir, "package.json"), "utf8"),
);

const downloadBinary = () => {
  console.error(
    `\n⚠️ Binary not found for ${platform}. Attempting download...`,
  );
  const { stdout, stderr } = spawnSync(
    process.execPath,
    [join(packageDir, "scripts", "postinstall.js")],
    {
      encoding: "utf8",
      env: { ...process.env, npm_package_version: version },
    },
  );
  const output = `${stdout ?? ""}${stderr ?? ""}`;
  console.error(output);
  return output;
};

/** What the program printed last says why it stopped */
const MAX_OUTPUT = 10_000;
const STOP_SIGNALS = ["SIGINT", "SIGTERM", "SIGHUP"];

const run = binary =>
  new Promise(resolve => {
    let output = "";
    let isStopping = false;
    const proc = spawn(binary, process.argv.slice(2), {
      stdio: ["inherit", "inherit", "pipe"],
      env: {
        ...withoutSnap(process.env),
        USER_CWD: userCwd,
        TYPESLAYER_TYPESCRIPT:
          process.env.TYPESLAYER_TYPESCRIPT ?? ownTypeScript(),
      },
    });
    proc.stderr.on("data", chunk => {
      process.stderr.write(chunk);
      output = (output + chunk).slice(-MAX_OUTPUT);
    });

    // whoever started this only knows about this process, so it has to pass on that it's time to stop
    for (const signal of STOP_SIGNALS) {
      process.on(signal, () => {
        isStopping = true;
        proc.kill(signal);
      });
    }

    proc.on("error", error => {
      console.error("Error:", error.message);
      resolve({
        code: 1,
        failure: { reason: `it doesn't run: ${error.code}` },
      });
    });
    proc.on("exit", async (exitCode, signal) => {
      const code = signal ? 128 + constants.signals[signal] : (exitCode ?? 0);
      if (code === 0 || isStopping || STOP_SIGNALS.includes(signal)) {
        return resolve({ code });
      }
      // There can still be something that it printed. It doesn't end if another program that it opened is still there.
      await Promise.race([
        new Promise(done => proc.stderr.once("close", done)),
        new Promise(done => setTimeout(done, 300)),
      ]);
      resolve({ code, failure: { output, exitCode, signal } });
    });
  });

const main = async () => {
  if (!binaryName) {
    console.error(`Error: Unsupported platform: ${platform}`);
    await reportLaunchFailure({
      stage: "install",
      reason: `there's no program for ${platform}`,
      started,
      version,
    });
    return 1;
  }

  let binary = findBinary();
  if (!binary) {
    const output = downloadBinary();
    binary = findBinary();
    if (!binary) {
      console.error(
        "\n❌ Failed to download the platform binary. Please check your network, and then run `npx typeslayer@latest` again.",
      );
      console.error(
        "If npm doesn't work for you, there's a backup: https://github.com/dimitropoulos/typeslayer/releases",
      );
      await reportLaunchFailure({ stage: "install", output, started, version });
      return 1;
    }
  }

  const { code, failure } = await run(binary);
  if (failure) {
    const advice = howToFix(failure);
    if (advice) {
      console.error(`\n${advice}\n`);
    }
    await reportLaunchFailure({
      stage: "program",
      ...failure,
      started,
      version,
    });
  }
  return code;
};

try {
  process.exit(await main());
} catch (error) {
  console.error("Error:", error.message);
  process.exit(1);
}
