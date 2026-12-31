import { screen, waitFor, within } from "@testing-library/react";
import { expect, vi } from "vitest";
import { integrations, views } from "../components/navigation";
import { categories } from "../pages/findings/categories";
import { openApp } from "./app";
import type { Answers } from "./backend";

/** Every page there is */
export const paths = [
  ...new Set([
    ...[...views, ...integrations].map(({ to }) => to),
    "/start/select-code",
    "/findings",
    ...Object.values(categories).map(({ route }) => `/findings/${route}`),
    "/search/1",
    "/search/999",
    "/search?name=demon",
    "/type-graph/1",
    ...[
      "trace-json",
      "types-json",
      "tsc-cpuprofile",
      "type-graph",
      "package-json",
      "tsconfig-json",
      "typeslayer-toml",
      "events-ndjson",
      "typeslayer-log",
    ].map(id => `/raw-data/${id}`),
    "/mcp/tools",
    "/about",
  ]),
];

/** Opens it, and nothing may be wrong with that. The router says "Something went wrong!" if a page throws. */
export const checkPage = async (path: string, answers?: Answers) => {
  const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
  try {
    const { backend } = await openApp(path, answers);
    const main = await screen.findByRole("main");
    await waitFor(() =>
      expect(main.textContent || main.querySelector("iframe")).toBeTruthy(),
    );
    // whatever comes after the answers
    await new Promise(resolve => setTimeout(resolve, 20));

    expect(within(main).queryByText("Something went wrong!")).toBeNull();
    expect(backend.mistakes).toEqual([]);
    expect(
      errors.mock.calls
        .map(call => call.map(String).join(" ").slice(0, 400))
        .filter(text => !text.includes("no network here")),
    ).toEqual([]);
  } finally {
    errors.mockRestore();
  }
};
