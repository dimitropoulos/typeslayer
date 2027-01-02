import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { isAllowed, reasonOf } from "../bin/launch-failure.js";
import { withoutSnap } from "../bin/snap.js";

test("knows what's missing", () => {
  const reasons = {
    "/x/typeslayer: error while loading shared libraries: libwebkit2gtk-4.1.so.0: cannot open shared object file: No such file or directory":
      "missing library: libwebkit2gtk-4.1.so.0",
    "/x/typeslayer: /lib/x86_64-linux-gnu/libc.so.6: version `GLIBC_2.39' not found (required by /x/typeslayer)":
      "the system is too old: it doesn't have GLIBC_2.39",
    "npm error code ENOTFOUND\nnpm error network":
      "npm could not install the program: ENOTFOUND",
    "\nthread 'main' (12) panicked at /home/ada/tao/src/event_loop.rs:210:9:\nFailed to initialize gtk backend!: BoolError\nnote: run with `RUST_BACKTRACE=1`":
      "Failed to initialize gtk backend!: BoolError",
    "Gdk-Message: 12:00:00: Error reading events from display: Broken pipe\n":
      "Gdk-Message: …:…:…: Error reading events from display: Broken pipe",
    "could not open /home/ada/secret/package.json": "could not open …",
  };
  for (const [output, reason] of Object.entries(reasons)) {
    assert.equal(reasonOf({ output, exitCode: 1 }), reason);
  }
  assert.equal(reasonOf({ signal: "SIGSEGV" }), "it crashed");
  assert.equal(reasonOf({ exitCode: 3221225781 }), "missing library: a DLL");
  assert.equal(reasonOf({ exitCode: 1 }), "it ended without saying why");
});

test("doesn't use the libraries of a snap", () => {
  const env = {
    PATH: "/snap/bin:/usr/bin",
    XDG_DATA_DIRS: "/snap/code/1/usr/share:/usr/share",
    GTK_PATH: "/snap/code/1/usr/lib/x86_64-linux-gnu/gtk-3.0",
    GTK_PATH_VSCODE_SNAP_ORIG: "",
    LOCPATH: "/snap/code/1/usr/lib/locale",
    LOCPATH_VSCODE_SNAP_ORIG: "/usr/lib/locale",
    GTK_IM_MODULE_FILE: "/home/ada/snap/code/common/.cache/immodules.cache",
    GIO_MODULE_DIR: "/opt/gio",
    LD_LIBRARY_PATH: "/snap/code/1/usr/lib:/opt/cuda/lib",
  };
  const { PATH, XDG_DATA_DIRS, GTK_PATH_VSCODE_SNAP_ORIG } = env;
  assert.deepEqual(withoutSnap(env), {
    PATH,
    XDG_DATA_DIRS,
    GTK_PATH_VSCODE_SNAP_ORIG,
    LOCPATH: "/usr/lib/locale",
    LOCPATH_VSCODE_SNAP_ORIG: "/usr/lib/locale",
    GIO_MODULE_DIR: "/opt/gio",
    LD_LIBRARY_PATH: "/opt/cuda/lib",
  });
});

test("sends nothing if that's turned off", () => {
  const saved = 'analyticsConsent = ["app_started_fail", "type_graph_fail"]';
  assert.ok(isAllowed({}, [], ""));
  assert.ok(isAllowed({}, ["--disable-analytics", "false"], ""));
  assert.ok(isAllowed({}, [], `[settings]\n${saved}`));
  assert.ok(!isAllowed({ TYPESLAYER_DISABLE_ANALYTICS: "true" }, [], ""));
  assert.ok(!isAllowed({ TYPESLAYER_DISABLE_ANALYTICS: "1" }, [], ""));
  assert.ok(!isAllowed({}, ["mcp", "--disable-analytics"], ""));
  assert.ok(!isAllowed({}, ["--disable-analytics=true"], ""));
  assert.ok(!isAllowed({}, [], "[settings]\ndisableAnalytics = true"));
  // the names of all events are in the file too
  const known = 'known_analytics_events = ["app_started_fail"]';
  assert.ok(!isAllowed({}, [], `${known}\n[settings]\nanalyticsConsent = []`));
  assert.ok(
    !isAllowed(
      {},
      [],
      `${known}\nanalyticsConsent = [\n "type_graph_fail",\n]`,
    ),
  );
});

// A program for this system that isn't TypeSlayer is only easy to write where there's a shell
const platform = `${process.platform}-${process.arch}`;
const skip = ["linux-x64", "darwin-arm64"].includes(platform)
  ? false
  : "needs a shell";

const root = mkdtempSync(join(tmpdir(), "typeslayer-launch-"));
const received = [];
const server = createServer((request, response) => {
  let body = "";
  request.on("data", chunk => {
    body += chunk;
  });
  request.on("end", () => {
    received.push(JSON.parse(body));
    response.end("OK");
  });
});
before(() => new Promise(done => server.listen(0, "127.0.0.1", done)));
after(() => {
  server.close();
  rmSync(root, { recursive: true });
});

let count = 0;
/** Starts it like `npx` does, with a script as the program */
const launch = async (script, { args = [], env = {} } = {}) => {
  const directory = join(root, String(count++));
  const packageDirectory = join(directory, "typeslayer");
  cpSync(join(import.meta.dirname, ".."), packageDirectory, {
    recursive: true,
    filter: path => !path.includes("binaries"),
  });
  const binaries = join(packageDirectory, "binaries", platform);
  mkdirSync(binaries, { recursive: true });
  writeFileSync(join(binaries, "typeslayer"), `#!/bin/sh\n${script}\n`, {
    mode: 0o755,
  });
  received.length = 0;
  const data = join(directory, "data");
  const child = spawn(
    process.execPath,
    [join(packageDirectory, "bin", "typeslayer.js"), ...args],
    {
      env: {
        PATH: process.env.PATH,
        HOME: directory,
        TYPESLAYER_DATA_DIR: data,
        TYPESLAYER_ANALYTICS_URL: `http://127.0.0.1:${server.address().port}`,
        ...env,
      },
    },
  );
  let stderr = "";
  child.stderr.on("data", chunk => {
    stderr += chunk;
  });
  const code = await new Promise(done => child.on("close", done));
  const log = join(data, "events.ndjson");
  return {
    code,
    stderr,
    sent: [...received],
    log: existsSync(log)
      ? readFileSync(log, "utf8").trim().split("\n").map(JSON.parse)
      : [],
  };
};

test("reports a program that doesn't run", { skip }, async () => {
  const library = "libwebkit2gtk-4.1.so.0";
  const { code, stderr, sent, log } = await launch(
    `echo "typeslayer: error while loading shared libraries: ${library}: cannot open" >&2; exit 127`,
  );
  assert.equal(code, 127);
  assert.match(stderr, /error while loading shared libraries/);
  assert.match(stderr, /TYPESLAYER_DISABLE_ANALYTICS/);
  if (process.platform === "linux") {
    assert.match(stderr, /apt install libwebkit2gtk-4\.1-0/);
  }
  assert.equal(sent.length, 1);
  assert.deepEqual(log, sent);
  const [{ name, mode, version, platform: system, data }] = sent;
  assert.equal(name, "app_started_fail");
  assert.equal(mode, "GUI");
  assert.match(version, /^\d+\.\d+\.\d+/);
  assert.match(system, /(x86_64|arm64)$/);
  assert.equal(data.stage, "program");
  assert.equal(data.reason, `missing library: ${library}`);
  assert.equal(data.exitCode, 127);
});

test("reports a crash, also of the MCP server", { skip }, async () => {
  const { code, sent } = await launch("kill -SEGV $$", { args: ["mcp"] });
  assert.equal(code, 139);
  assert.equal(sent[0].mode, "MCP");
  assert.equal(sent[0].data.signal, "SIGSEGV");
});

test("leaves it to the app if that has recorded it", { skip }, async () => {
  const record = name =>
    `mkdir -p "$TYPESLAYER_DATA_DIR"; echo '{"name":"${name}","mode":"GUI","timestamp":9999999999999}' > "$TYPESLAYER_DATA_DIR/events.ndjson"; exit 1`;
  for (const name of ["app_started_fail", "app_started_success"]) {
    const { code, sent, log } = await launch(record(name));
    assert.equal(code, 1);
    assert.equal(sent.length, 0);
    assert.equal(log.length, 1);
  }
});

test("isn't about a program that ends like it should", { skip }, async () => {
  for (const script of ["exit 0", "kill -TERM $$"]) {
    const { sent, log } = await launch(script);
    assert.equal(sent.length + log.length, 0);
  }
});

test("only writes it down if sending is turned off", { skip }, async () => {
  const { sent, log, stderr } = await launch("exit 3", {
    env: { TYPESLAYER_DISABLE_ANALYTICS: "true" },
  });
  assert.equal(sent.length, 0);
  assert.equal(log[0].data.exitCode, 3);
  assert.doesNotMatch(stderr, /sent us/);
});

test("doesn't wait for what the program opened", { skip }, async () => {
  const started = Date.now();
  // it still has the output for errors, like an editor that stays open
  const { sent } = await launch("sleep 5 >/dev/null & exit 1");
  assert.equal(sent.length, 1);
  assert.ok(Date.now() - started < 4000);
});
