import { screen, waitFor } from "@testing-library/react";
import { expect, test } from "vitest";
import { openApp } from "../test/app";

test("changes what somebody clicks on", async () => {
  const { backend, user } = await openApp("/settings");
  await user.click(
    await screen.findByRole("switch", { name: "relative paths" }),
  );
  await user.click(
    await screen.findByRole("switch", { name: "generating a trace, fail" }),
  );
  await waitFor(() => {
    expect(backend.callsOf("set_relative_paths")).toEqual([{ value: false }]);
    expect(backend.callsOf("set_analytics_consent")).toEqual([
      { event: "generate_trace_fail", consent: false },
    ]);
  });
  expect(backend.mistakes).toEqual([]);
});
