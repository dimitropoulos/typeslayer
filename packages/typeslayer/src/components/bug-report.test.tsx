import { screen, waitFor, within } from "@testing-library/react";
import { expect, test } from "vitest";
import { openApp } from "../test/app";

const description = () =>
  screen.findByRole<HTMLTextAreaElement>("textbox", {
    name: /describe the bug/,
  });

test("every file in it can be read in the app", async () => {
  const { backend, router, user } = await openApp("/start");
  await user.click(await screen.findByRole("button", { name: "report a bug" }));
  await user.type(await description(), "it hurts");

  const dialog = screen.getByRole("dialog");
  const files = await within(dialog).findAllByRole("listitem");
  const links = files.map(file => within(file).getByRole("link"));
  expect(links.length).toBe(9);
  const known = Object.values(router.routesByPath).map(
    ({ fullPath }) => fullPath,
  );
  expect(known).toContain("/raw-data/$fileId");

  await user.click(
    within(dialog).getByRole("link", { name: "tsconfig.build.json" }),
  );
  await screen.findByRole("heading", { name: "tsconfig.build.json" });
  expect(router.state.location.pathname).toBe("/raw-data/tsconfig-json");
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

  // it's still there after that, but not after "cancel"
  await user.click(screen.getByRole("button", { name: "report a bug" }));
  expect((await description()).value).toBe("it hurts");
  await user.click(screen.getByRole("button", { name: "cancel" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  await user.click(screen.getByRole("button", { name: "report a bug" }));
  expect((await description()).value).toBe("");
  expect(backend.mistakes).toEqual([]);
});

test("makes a zip with the description", async () => {
  const { backend, user } = await openApp("/start", {
    create_bug_report: () => "/downloads/report.zip",
  });
  await user.click(await screen.findByRole("button", { name: "report a bug" }));
  const submit = await screen.findByRole<HTMLButtonElement>("button", {
    name: "zip and download locally",
  });
  expect(submit.disabled).toBe(true);
  await user.type(await description(), "it hurts");
  await user.click(submit);

  await screen.findByText("bug report downloaded to: report.zip");
  expect(backend.callsOf("create_bug_report")).toEqual([
    { description: "it hurts", stdout: undefined, stderr: undefined },
  ]);
  expect(backend.mistakes).toEqual([]);
});
