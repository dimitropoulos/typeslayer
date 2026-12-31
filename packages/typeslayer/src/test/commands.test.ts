import { expect, test } from "vitest";
import { readCommands, readInvoked } from "./commands";

const { commands, registered } = readCommands();
const invoked = readInvoked();

test("reads the commands from the code", () => {
  expect(commands.size).toBeGreaterThan(50);
  expect(commands.get("read_text_file")).toEqual({
    required: ["id"],
    optional: [],
  });
  expect(commands.get("create_bug_report")).toEqual({
    required: ["description"],
    optional: ["stdout", "stderr"],
  });
});

test("everything that the interface runs is there", () => {
  expect([...invoked].filter(name => !registered.includes(name))).toEqual([]);
});

test("every command is registered, and used by something", () => {
  expect(
    [...commands.keys()].filter(name => !registered.includes(name)),
  ).toEqual([]);
  // it's in index.html, for when the interface can't start
  invoked.add("interface_failed");
  expect(registered.filter(name => !invoked.has(name))).toEqual([]);
});
