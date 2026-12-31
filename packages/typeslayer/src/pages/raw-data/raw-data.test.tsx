import { screen, waitFor, within } from "@testing-library/react";
import { expect, test } from "vitest";
import { openApp } from "../../test/app";

const editor = () =>
  screen.findByRole<HTMLTextAreaElement>("textbox", {
    name: "typeslayer.toml",
  });

test("has all of the files, by who makes them", async () => {
  await openApp("/raw-data/analyze-trace");
  const nav = await screen.findByRole("navigation", { name: "Raw Data" });
  // the tsconfig has its real name
  await within(nav).findByText("tsconfig.build.json");
  expect(
    within(nav)
      .getAllByRole("heading")
      .map(({ textContent }) => textContent),
  ).toEqual(["compiler output", "analysis", "project", "TypeSlayer"]);
  expect(
    within(nav)
      .getAllByRole("link")
      .map(link => link.getAttribute("href")),
  ).toEqual([
    "/raw-data/trace-json",
    "/raw-data/types-json",
    "/raw-data/tsc-cpuprofile",
    "/raw-data/analyze-trace",
    "/raw-data/type-graph",
    "/raw-data/package-json",
    "/raw-data/tsconfig-json",
    "/raw-data/typeslayer-toml",
    "/raw-data/events-ndjson",
    "/raw-data/typeslayer-log",
  ]);
});

test("says that a file isn't there yet", async () => {
  await openApp("/raw-data/typeslayer-log");
  expect((await screen.findByRole("alert")).textContent).toBe(
    "there's no typeslayer.log yet.",
  );
  expect(screen.queryByRole("button", { name: "open file" })).toBeNull();
});

test("saves the config, and shows what became of it", async () => {
  let saved = "maxNodes = 1\n";
  const { backend, user } = await openApp("/raw-data/typeslayer-toml", {
    read_text_file: () => ({ text: saved, part: "all" }),
    save_config: ({ text }: { text: string }) => {
      // comments don't stay
      saved = text.replace(/ #.*/, "");
      return null;
    },
  });
  const field = await editor();
  const save = screen.getByRole<HTMLButtonElement>("button", { name: "save" });
  expect(save.disabled).toBe(true);

  await user.clear(field);
  await user.type(field, "maxNodes = 66 # few");
  expect(save.disabled).toBe(false);
  screen.getByText("not saved yet");

  await user.keyboard("{Control>}s{/Control}");
  await waitFor(() => expect(field.value).toBe("maxNodes = 66"));
  expect(backend.callsOf("save_config")).toEqual([
    { text: "maxNodes = 66 # few" },
  ]);
  expect(screen.queryByText("not saved yet")).toBeNull();
  expect(backend.mistakes).toEqual([]);
});

test("keeps what somebody wrote if it can't be saved", async () => {
  const { user } = await openApp("/raw-data/typeslayer-toml", {
    read_text_file: () => ({ text: "maxNodes = 1", part: "all" }),
    save_config: () => {
      throw "TOML parse error at line 1, column 13";
    },
  });
  const field = await editor();
  await user.type(field, "x");
  await user.click(screen.getByRole("button", { name: "save" }));

  const alert = await screen.findByText(/nothing was changed/);
  expect(alert.textContent).toContain("line 1, column 13");
  expect(field.value).toBe("maxNodes = 1x");

  await user.click(screen.getByRole("button", { name: "undo changes" }));
  expect(field.value).toBe("maxNodes = 1");
  expect(screen.queryByText(/nothing was changed/)).toBeNull();
});
