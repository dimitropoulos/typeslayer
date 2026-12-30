#!/usr/bin/env node

import { spawn, spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { constants } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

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

const downloadBinary = () => {
  console.error(
    `\n⚠️ Binary not found for ${platform}. Attempting download...`,
  );
  const { version } = JSON.parse(
    readFileSync(join(packageDir, "package.json"), "utf8"),
  );
  spawnSync(process.execPath, [join(packageDir, "scripts", "postinstall.js")], {
    stdio: ["ignore", process.stderr, process.stderr],
    env: { ...process.env, npm_package_version: version },
  });
  return findBinary();
};

try {
  if (!binaryName) {
    throw new Error(`Unsupported platform: ${platform}`);
  }

  const binary = findBinary() ?? downloadBinary();
  if (!binary) {
    console.error(
      "\n❌ Failed to download the platform binary. Please check the release assets or your network.",
    );
    console.error(
      "You can manually download from: https://github.com/dimitropoulos/typeslayer/releases",
    );
    process.exit(1);
  }

  const proc = spawn(binary, process.argv.slice(2), {
    stdio: "inherit",
    env: {
      ...process.env,
      USER_CWD: userCwd,
    },
  });

  // whoever started this only knows about this process, so it has to pass on that it's time to stop
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) {
    process.on(signal, () => proc.kill(signal));
  }

  proc.on("error", error => {
    console.error("Error:", error.message);
    process.exit(1);
  });
  proc.on("exit", (code, signal) => {
    process.exit(signal ? 128 + constants.signals[signal] : (code ?? 0));
  });
} catch (error) {
  console.error("Error:", error.message);
  process.exit(1);
}
