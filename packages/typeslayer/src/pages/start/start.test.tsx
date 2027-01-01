import { act, screen, waitFor } from "@testing-library/react";
import { expect, test } from "vitest";
import { withoutOutputs } from "../../test/backend";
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
