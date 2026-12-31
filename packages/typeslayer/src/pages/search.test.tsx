import { screen, waitFor } from "@testing-library/react";
import { expect, test } from "vitest";
import { openApp } from "../test/app";

const fields = () =>
  screen
    .getAllByRole<HTMLInputElement>("textbox")
    .filter(({ placeholder }) => /search.*by.*(name|id)/.test(placeholder));

test("finds types while somebody is typing, in both fields", async () => {
  const { backend, router, user } = await openApp("/start");
  await user.type(
    await screen.findByPlaceholderText(/search types by name or id/),
    "Baro",
  );
  await user.click(await screen.findByRole("link", { name: "Baron" }));

  expect(backend.callsOf("find_types").at(-1)).toEqual({ name: "Baro" });
  await screen.findByText("recursively expanded");
  expect(router.state.location.pathname).toBe("/search/3");
  await waitFor(() =>
    expect(fields().map(({ value }) => value)).toEqual(["3", "3"]),
  );

  // to the next one, and not further than the last
  await user.click(fields()[1]);
  await user.keyboard("{ArrowUp}{ArrowUp}");
  await waitFor(() => expect(router.state.location.pathname).toBe("/search/4"));
  expect(backend.mistakes).toEqual([]);
});
