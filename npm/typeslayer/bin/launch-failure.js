import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { appendFileSync, mkdirSync, readFileSync } from "node:fs";
import { homedir, release, userInfo } from "node:os";
import { join } from "node:path";

// The app records on its own why it couldn't start, see `packages/core/src/launch.rs`. This is for when it doesn't get that
// far, and it makes the same event. Nothing in here may fail, because then nobody would see what really went wrong.

const EVENT = "app_started_fail";
const URL = "https://typeslayer-analytics.typeslayer.workers.dev/collect";
const MAX_WAIT = 2000;

const attempt = (action, otherwise) => {
  try {
    return action();
  } catch {
    return otherwise;
  }
};

/** The same as `get_typeslayer_base_data_dir` */
const dataDirectory = env => {
  if (env.TYPESLAYER_DATA_DIR) {
    return env.TYPESLAYER_DATA_DIR;
  }
  switch (process.platform) {
    case "darwin":
      return join(homedir(), "Library", "Application Support", "typeslayer");
    case "win32":
      return join(env.APPDATA ?? homedir(), "typeslayer");
    default:
      return join(homedir(), ".local", "share", "typeslayer");
  }
};

const isOn = value => /^(1|true|yes|on)$/i.test(value ?? "");

/** The same settings as for the app: the environment, the command line, and then the file */
export const isAllowed = (env, args, config) => {
  if (
    isOn(env.TYPESLAYER_DISABLE_ANALYTICS) ||
    args.some((arg, index) =>
      arg === "--disable-analytics"
        ? !/^(0|false|no|off)$/i.test(args[index + 1] ?? "")
        : isOn(arg.match(/^--disable-analytics=(.*)$/)?.[1]),
    ) ||
    /^\s*disableAnalytics\s*=\s*true/m.test(config)
  ) {
    return false;
  }
  const consent =
    env.TYPESLAYER_ANALYTICS_CONSENT ??
    config.match(/^\s*analyticsConsent\s*=\s*\[([^\]]*)\]/m)?.[1];
  return consent === undefined || consent.includes(EVENT);
};

/** Without what's different on every computer, the same as `summarize` in `event_mcp_tool_call_fail.rs` */
const summarize = line => {
  const names = [homedir(), attempt(() => userInfo().username)];
  let text = line;
  for (const name of names) {
    // a short one can be a part of any word
    if (name?.length > 3) {
      text = text.replaceAll(name, "…");
    }
  }
  return (
    text
      .replace(/`[^`]*`|\S*[/\\]\S*[^\s.,:]|\d+(?:[.,]\d+)*/g, found =>
        /^\d+(\.\d+)+$/.test(found) ? found : "…",
      )
      // npm and our own scripts like to start with an emoji
      .replace(/^[^\p{L}\d…]+/u, "")
      .slice(0, 300)
  );
};

/** What's known to go wrong, going by what the program, the system or npm printed */
const KNOWN = [
  [
    /error while loading shared libraries: ([\w.+-]+)/,
    ([, name]) => `missing library: ${name}`,
  ],
  [
    /Library not loaded: (?:\S*\/)?([\w.+-]+)/,
    ([, name]) => `missing library: ${name}`,
  ],
  [
    /version [`']((?:GLIBC|GLIBCXX|CXXABI)_[\d.]+)' not found/,
    ([, version]) => `the system is too old: it doesn't have ${version}`,
  ],
  [
    /undefined symbol: (\w+)/,
    ([, name]) => `a library doesn't fit: it doesn't have ${name}`,
  ],
  [
    /npm (?:error|ERR!) code (\w+)/,
    ([, code]) => `npm could not install the program: ${code}`,
  ],
];

/** The ones of Windows that say more than a number */
const EXIT_CODES = {
  3221225477: "it crashed: access violation",
  3221225501: "it crashed: the processor doesn't have an instruction",
  3221225781: "missing library: a DLL",
  3221225785: "a library doesn't fit: a DLL",
  3221226505: "it crashed: stack buffer overrun",
};

export const reasonOf = ({ output = "", exitCode, signal }) => {
  for (const [pattern, describe] of KNOWN) {
    const match = output.match(pattern);
    if (match) {
      return describe(match);
    }
  }
  if (EXIT_CODES[exitCode]) {
    return EXIT_CODES[exitCode];
  }
  const lines = output
    .split("\n")
    .map(line => line.trim())
    .filter(Boolean);
  // a panic has its message on the line after where it was
  const panic = lines.findIndex(line => /^thread '.*panicked at/.test(line));
  const line =
    (panic === -1 ? undefined : lines[panic + 1]) ??
    lines.findLast(text => /error|fail|cannot|could not/i.test(text)) ??
    lines.at(-1);
  if (line) {
    return summarize(line);
  }
  return signal ? "it crashed" : "it ended without saying why";
};

/** What to do about it, if the system doesn't have what the app needs */
export const howToFix = ({ output = "" }) => {
  if (process.platform !== "linux") {
    return undefined;
  }
  if (/error while loading shared libraries: \S+: cannot open/.test(output)) {
    return `The app needs WebKitGTK 4.1, and that isn't installed here. To install it:
  Ubuntu, Debian  sudo apt install libwebkit2gtk-4.1-0
  Fedora          sudo dnf install webkit2gtk4.1
  Arch            sudo pacman -S webkit2gtk-4.1
Or use the command line, which doesn't need it: npx @typeslayer/cli
That has the MCP server too: npx -y @typeslayer/cli mcp`;
  }
  if (/version [`']GLIBC\S* not found/.test(output)) {
    return `The app needs glibc 2.39 or later (like Ubuntu 24.04 or Debian 13), and this system has an older one.
The command line works here, and it has the MCP server too: npx @typeslayer/cli`;
  }
  return undefined;
};

/** Like `get_platform` in `packages/core/src/utils.rs` */
const describePlatform = () => {
  const arch = { x64: "x86_64" }[process.arch] ?? process.arch;
  switch (process.platform) {
    case "darwin": {
      const version = attempt(
        () =>
          execFileSync("sw_vers", ["-productVersion"], {
            encoding: "utf8",
            timeout: 1000,
          }).trim(),
        "Unknown",
      );
      return `Mac OS ${version} ${arch}`;
    }
    case "win32":
      return `Windows ${release()} ${arch}`;
    case "linux": {
      const file = attempt(() => readFileSync("/etc/os-release", "utf8"), "");
      const read = key =>
        file.match(new RegExp(`^${key}="?([^"\n]*)"?$`, "m"))?.[1];
      return `${read("NAME") ?? "Linux"} ${read("VERSION_ID") ?? "Unknown"} ${arch}`;
    }
    default:
      return `${process.platform} ${release()} ${arch}`;
  }
};

const describeDisplay = env => {
  if (process.platform !== "linux") {
    return null;
  }
  if (env.WAYLAND_DISPLAY) {
    return "wayland";
  }
  return env.DISPLAY ? "x11" : "none";
};

/** Whether the app has already recorded how this launch went */
const isRecorded = (file, mode, since) => {
  const lines = attempt(() => readFileSync(file, "utf8"), "")
    .trim()
    .split("\n");
  // the newest is the last one, and there can be years of them
  for (const line of lines.reverse()) {
    const event = attempt(() => JSON.parse(line));
    if (!(event?.timestamp >= since)) {
      return false;
    }
    if (event.name?.startsWith("app_started_") && event.mode === mode) {
      return true;
    }
  }
  return false;
};

/**
 * `stage` is `install` if the program isn't there, and `program` if it is. `failure` can have the `output`, `exitCode` and
 * `signal`, or a `reason` that's already known.
 */
export const reportLaunchFailure = async ({
  stage,
  started,
  version,
  args = process.argv.slice(2),
  env = process.env,
  ...failure
}) => {
  try {
    const mode = args[0] === "mcp" ? "MCP" : "GUI";
    const directory = dataDirectory(env);
    const file = join(directory, "events.ndjson");
    if (isRecorded(file, mode, started)) {
      return;
    }

    const event = {
      name: EVENT,
      sessionId: randomUUID().replaceAll("-", "").slice(0, 8),
      timestamp: Date.now(),
      version,
      platform: describePlatform(),
      mode,
      data: {
        stage,
        reason: failure.reason ?? reasonOf(failure),
        duration: Date.now() - started,
        exitCode: failure.exitCode ?? null,
        signal: failure.signal ?? null,
        display: describeDisplay(env),
        libc: attempt(
          () => process.report.getReport().header.glibcVersionRuntime ?? null,
          null,
        ),
        node: process.versions.node,
      },
    };
    attempt(() => {
      mkdirSync(directory, { recursive: true });
      appendFileSync(file, `${JSON.stringify(event)}\n`);
    });

    const config = attempt(
      () => readFileSync(join(directory, "typeslayer.toml"), "utf8"),
      "",
    );
    if (!isAllowed(env, args, config)) {
      return;
    }
    await fetch(env.TYPESLAYER_ANALYTICS_URL ?? URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(event),
      signal: AbortSignal.timeout(MAX_WAIT),
    });
    // The same text is in `launch.rs`
    console.error(
      "TypeSlayer couldn't start, and sent us why (without names and paths), so that we can fix it. To turn that off, set TYPESLAYER_DISABLE_ANALYTICS=true.",
    );
  } catch {
    // no network, or a very old Node.js
  }
};
