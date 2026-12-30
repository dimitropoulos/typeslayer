import { useLocation } from "@tanstack/react-router";
import { useRun } from "../../contexts/run-context";
import { DonePage } from "./done";
import { FailedPage } from "./failed";
import { useHasOutputs } from "../findings/use-findings";
import { RunningPage } from "./running";
import { SetupPage } from "./setup";

/** Whatever there is to do now. `/start/select-code` is always for choosing what to run. */
export const Start = () => {
  const { pathname } = useLocation();
  const { startedAt, failure } = useRun();
  const { hasOutputs, isLoading } = useHasOutputs();

  if (startedAt !== null) {
    return <RunningPage startedAt={startedAt} />;
  }
  if (pathname === "/start/select-code") {
    return <SetupPage />;
  }
  if (failure) {
    return <FailedPage failure={failure} />;
  }
  if (isLoading) {
    return null;
  }
  return hasOutputs ? <DonePage /> : <SetupPage />;
};
