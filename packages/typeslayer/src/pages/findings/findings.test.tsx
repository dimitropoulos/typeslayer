import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test } from "vitest";
import type { Checkers } from "../../hooks/tauri-hooks";
import { openApp } from "../../test/app";

test("says why a package and a file are there", async () => {
  const user = userEvent.setup();
  const { backend } = await openApp("/findings/trivia-source-files");

  await user.click(await screen.findByRole("button", { name: /^zod: / }));
  await screen.findByRole("heading", {
    name: "imported once",
  });
  await user.click(screen.getAllByRole("button", { name: /import "zod"/ })[0]);
  expect(backend.callsOf("open_file")).toEqual([
    { path: expect.stringMatching(/demons\.ts:6:1$/) },
  ]);

  // the files on the way are links to what's known about them
  await user.click(screen.getAllByRole("button", { name: /^demons\.ts/ })[0]);
  await screen.findByRole("heading", { name: "it brings along 2 files" });
});

test("says so if it isn't known why a file is there", async () => {
  const user = userEvent.setup();
  await openApp("/findings/trivia-source-files", { get_why_files: () => null });
  await user.click(await screen.findByRole("button", { name: /^zod: / }));
  await screen.findByText(/not known for this trace/);
});

test("shows what hangs on a type as a tree", async () => {
  const user = userEvent.setup();
  await openApp("/findings/load-bearing-types");
  const tree = await screen.findByRole("tree", { name: "what hangs on it" });
  expect(within(tree).getAllByRole("treeitem")).toHaveLength(1);
  within(tree).getByText("and 1 more type");
  await user.click(within(tree).getByRole("button", { name: "open" }));
  expect(within(tree).getAllByRole("treeitem")).toHaveLength(2);
});

test("says which line asks for the type that everything is compared with", async () => {
  const user = userEvent.setup();
  const { backend } = await openApp("/findings/type-origins");
  await screen.findByRole("heading", {
    name: "131 different types are compared with ZodType",
  });
  screen.getByText("type Schema = string | ZodType;");
  await user.click(screen.getByText(/demons\.ts:12/));
  expect(backend.callsOf("open_file")).toEqual([
    { path: expect.stringMatching(/demons\.ts:12:1$/) },
  ]);
});

test("says what's spread when unions are made again and again", async () => {
  const user = userEvent.setup();
  const { backend } = await openApp("/findings/type-origins");
  await screen.findByRole("heading", {
    name: "20% of all types are unions that existed already",
  });
  screen.getByText("muted: Css");
  screen.getByText("49 times");
  await user.click(await screen.findByText(/demons\.ts:20/));
  expect(backend.callsOf("open_file")).toEqual([
    { path: expect.stringMatching(/demons\.ts:20:1$/) },
  ]);
});

test("adds up what isn't a hot spot by itself", async () => {
  await openApp("/findings/hot-spots");
  await screen.findByRole("heading", { name: "calls that are slow together" });
  screen.getByText("48");
  screen.getByText(/it uses/);
  await screen.findByRole("heading", { name: "data that's checked like code" });
  screen.getByText(/1,300 lines/);
});

test("shows what imports the source code of a package that's there twice", async () => {
  await openApp("/findings/duplicate-packages");
  await screen.findByRole("heading", {
    name: "one package is there as source code and as declarations",
  });
  screen.getByText("589");
  screen.getByText("41,000");
});

const metrics = {
  files: 3,
  types: 1_000,
  instantiations: 2_000,
  memoryKb: 102_400,
  parse: 0.1,
  bind: 0.1,
  check: 3,
  total: 4,
};
const measured: Checkers = {
  checkers: [
    {
      id: 0,
      end: 1_000,
      types: 600,
      files: [
        { path: "/doom/imp.ts", start: 0, duration: 1 },
        { path: "/doom/baron.ts", start: 1, duration: 1 },
        { path: "/doom/weapons.ts", start: 2, duration: 998 },
      ],
    },
    {
      id: 1,
      end: 3_000,
      types: 900,
      files: [{ path: "/doom/cyberdemon.ts", start: 0, duration: 3_000 }],
    },
  ],
  repeated: [{ package: "zod", types: 500, again: 200 }],
  single: metrics,
  parallel: { ...metrics, check: 1.5, types: 1_500 },
};

test("measures the checkers, and shows which one the others wait for", async () => {
  const user = userEvent.setup();
  let isMeasured = false;
  const { backend } = await openApp("/findings/checkers", {
    get_checkers: () => (isMeasured ? measured : null),
    measure_checkers: () => {
      isMeasured = true;
      return null;
    },
  });
  await user.click(await screen.findByRole("button", { name: "measure it" }));
  await screen.findByRole("heading", {
    name: "2 checkers are 2.0 times as fast as one",
  });
  expect(backend.callsOf("measure_checkers")).toHaveLength(1);
  screen.getByText(/nothing to do for 33% of the time/);
  screen.getByText(/had to wait for checker 1/);
  const lanes = within(
    screen.getByRole("list", { name: "what each checker did" }),
  );
  lanes.getByText("waits 2.00 s");
  // too small to see on their own
  lanes.getByTitle(/2 small files/);
  lanes.getByTitle(/cyberdemon/);
});

test("says why the checkers couldn't be measured", async () => {
  const user = userEvent.setup();
  await openApp("/findings/checkers", {
    measure_checkers: () => {
      throw "There's no compiler here";
    },
  });
  await user.click(await screen.findByRole("button", { name: "measure it" }));
  await screen.findByText("There's no compiler here");
});

test("shows a mapped type that's made again for every type", async () => {
  await openApp("/findings/type-origins");
  await screen.findByText(
    "Possessed is made 2,414 times, each time with all of its properties",
  );
  screen.getByText("224,502 properties");
});
