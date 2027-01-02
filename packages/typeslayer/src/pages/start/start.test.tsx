import { act, screen, waitFor, within } from "@testing-library/react";
import { expect, test } from "vitest";
import { analyzeTrace, answers, withoutOutputs } from "../../test/backend";
import { openApp } from "../../test/app";

test("asks for a project at the first start", async () => {
  const { backend, user } = await openApp("/start", {
    ...withoutOutputs,
    get_project_root: () => "",
    get_selected_tsconfig: () => null,
    get_tsconfig_paths: () => [],
  });
  await user.type(
    await screen.findByRole("textbox", { name: /package\.json/ }),
    "/p",
  );
  await waitFor(() =>
    expect(backend.callsOf("set_project_root").at(-1)).toEqual({
      projectRoot: "/p",
    }),
  );
  expect(backend.mistakes).toEqual([]);
});

test("loads the results of the other project after a switch", async () => {
  const { backend, user } = await openApp("/start/select-code");
  const loaded = () => backend.callsOf("get_app_stats").length;
  await waitFor(() => expect(loaded()).toBeGreaterThan(0));
  const before = loaded();
  await user.type(await screen.findByRole("textbox", { name: "package" }), "/");
  await waitFor(() => expect(loaded()).toBeGreaterThan(before));
  expect(backend.mistakes).toEqual([]);
});

test("shows how far a run is, and stops it", async () => {
  let stop: (reason: string) => void = () => undefined;
  const { backend, user } = await openApp("/start", {
    ...withoutOutputs,
    generate_all: () =>
      new Promise((_, reject) => {
        stop = reject;
      }),
    cancel_generation: () => {
      stop("Cancelled");
      return null;
    },
  });
  await user.click(
    await screen.findByRole("button", { name: "run diagnostics" }),
  );
  await screen.findByText(/running,/);
  await waitFor(() => expect(backend.callsOf("generate_all").length).toBe(1));

  act(() =>
    backend.emit("tasks", { taskId: "types", start: Date.now(), done: true }),
  );
  await user.keyboard("{Escape}");
  // that's what somebody wanted, so it isn't an error
  await screen.findByRole("button", { name: "run diagnostics" });
  expect(backend.callsOf("cancel_generation").length).toBe(1);
  expect(backend.mistakes).toEqual([]);
});

test("says what the compiler said", async () => {
  const { backend, user } = await openApp("/start", {
    ...withoutOutputs,
    generate_all: () => {
      throw "tsc failed\nSTDOUT:\nsrc/demons.ts(6,66): error TS2307: Cannot find module 'hell'.\nSTDERR:\n";
    },
    explain_failure: ({ output }: { output: string }) =>
      output.includes("TS2307") ? ["install the packages first"] : [],
  });
  await user.click(
    await screen.findByRole("button", { name: "run diagnostics" }),
  );
  await screen.findByText("TS2307");
  screen.getByText("Cannot find module 'hell'.");
  screen.getByText("src/demons.ts(6,66)");
  await screen.findByText(/install the packages first/);
  expect(backend.mistakes).toEqual([]);
});

test("starts with what costs the most, also if it isn't much", async () => {
  const { backend } = await openApp("/start");
  const list = await screen.findByRole("region", {
    name: "what costs the most",
  });
  const rows = within(list).getAllByRole("listitem");
  expect(rows.length).toBe(2);
  expect(rows[0].textContent).toContain("12%of the time, 1,200ms");
  expect(rows[1].textContent).toContain("calls of api.summon");
  screen.getByRole("heading", { name: /start with the two largest causes/ });
  expect(backend.mistakes).toEqual([]);
});

test("says when the types are fine, and what still costs the most", async () => {
  await openApp("/start", {
    get_treemap_data: () => [],
    get_why: () => ({
      isWorthALook: false,
      isQuick: false,
      largest: [
        {
          kind: "code",
          cost: { of: "time", share: 0.012, ms: 230 },
          what: "one line of code",
          place: { path: "/doom/src/demons.ts", line: 5 },
        },
      ],
      origins: [],
      magnets: [],
      costly: [],
      remade: [],
      slowCalls: [],
      data: [],
      twice: [],
      mapped: [],
    }),
    get_analyze_trace: () => ({
      ...analyzeTrace,
      hotSpots: [],
      depthLimits: Object.fromEntries(
        Object.keys(analyzeTrace.depthLimits).map(name => [name, []]),
      ),
    }),
  });
  await screen.findByRole("heading", {
    name: "done. the types look good",
  });
  screen.getByText(/none of these takes 2% or more/);
  screen.getByText("one line of code");
});

test("says that there isn't much to gain in a quick project", async () => {
  await openApp("/start", {
    get_why: () => ({ ...answers.get_why(), isQuick: true }),
  });
  await screen.findByRole("heading", { name: "done. it's quick already" });
  screen.getByText(/there isn't much to gain/);
  screen.getByText(/calls of/);
});

test("type errors don't stop it, and they're shown", async () => {
  const errors = Array.from(
    { length: 7 },
    (_, i) =>
      `src/demons.ts(${i + 1},6): error TS2307: Cannot find module 'hell-${i}'.`,
  );
  await openApp("/start", { get_type_errors: () => errors });
  await screen.findByRole("heading", { name: "7 type errors" });
  screen.getByText("7 errors");
  screen.getByText("Cannot find module 'hell-0'.");
  screen.getByText(/and 2 more/);
});
