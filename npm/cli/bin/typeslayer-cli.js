#!/usr/bin/env node

import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { constants } from "node:os";
import { dirname } from "node:path";

const require = createRequire(import.meta.url);

// npm only installs the one of these that's for this computer, see `optionalDependencies` in package.json.
const binaries = {
  "linux-x64": "typeslayer-cli",
  "darwin-arm64": "typeslayer-cli",
  "win32-x64": "typeslayer-cli.exe",
};

const platform = `${process.platform}-${process.arch}`;

// 1 means that `check` found something, so this has to be something else.
const fail = message => {
  console.error(message);
  process.exit(2);
};

const findBinary = () => {
  const name = binaries[platform];
  if (!name) {
    fail(
      `TypeSlayer isn't available for ${platform} yet, only for ${Object.keys(binaries).join(", ")}.`,
    );
  }
  try {
    return require.resolve(`@typeslayer/cli-${platform}/${name}`);
  } catch {
    fail(
      `The package @typeslayer/cli-${platform} is missing. It's an optional dependency of @typeslayer/cli, so install again without leaving those out (like with \`--omit=optional\`), and on this kind of computer.`,
    );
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

const child = spawn(findBinary(), process.argv.slice(2), {
  stdio: "inherit",
  env: {
    ...process.env,
    TYPESLAYER_TYPESCRIPT: process.env.TYPESLAYER_TYPESCRIPT ?? ownTypeScript(),
  },
});

// whoever started this only knows about this process, so it has to pass on that it's time to stop
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) {
  process.on(signal, () => child.kill(signal));
}
child.on("error", error => fail(error.message));
child.on("exit", (code, signal) => {
  process.exit(signal ? 128 + constants.signals[signal] : (code ?? 2));
});
