import { Stack } from "@mui/material";
import { Code } from "@typeslayer/common";
import type { EventGenerateTraceFail } from "@typeslayer/rust-types";
import { ChipsList } from "../../components/chips-list";
import { PackageManagerIcon } from "../../components/package-manager-icon";
import { StatTable } from "../../components/stat-table";
import type { D1Event } from "../../hooks";
import { EventPage } from "./event-base";

export const GenerateTraceFail = () => (
  <EventPage eventName="generate_trace_fail">
    {event => <Page event={event} />}
  </EventPage>
);

const Page = ({ event }: { event: D1Event<EventGenerateTraceFail> }) => {
  const {
    duration,
    applyTscProjectFlag,
    packageManager,
    stderr,
    stdout,
    tscExtraFlags,
  } = event.data;

  return (
    <Stack sx={{ gap: 2, mb: 2 }}>
      <ChipsList
        chips={[
          {
            label: "package manager",
            value: packageManager,
            icon: <PackageManagerIcon packageManager={packageManager} />,
          },
          {
            label: "project flag",
            value: `${applyTscProjectFlag}`,
          },
          {
            label: "duration",
            value: `${duration.toLocaleString()} ms`,
          },
        ]}
      />

      <StatTable
        items={[
          {
            label: "tscExtraFlags",
            data: tscExtraFlags,
          },
        ]}
      />

      <Code lang="bash" value={stdout || "\n"} title="stdout" />
      <Code lang="bash" value={stderr || "\n"} title="stderr" />
    </Stack>
  );
};
