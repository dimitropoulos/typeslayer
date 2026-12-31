import { act, render } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { AppRoot, createQueryClient } from "../app-root";
import { router } from "../routes";
import { type Answers, startBackend } from "./backend";

/** The whole app at one of its pages */
export const openApp = async (path: string, overrides?: Answers) => {
  const backend = startBackend(overrides);
  const user = userEvent.setup();
  window.history.pushState(null, "", path);
  render(<AppRoot queryClient={createQueryClient()} />);
  await act(() => router.load());
  return { backend, user, router };
};
