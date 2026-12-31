import ExpandMore from "@mui/icons-material/ExpandMore";
import {
  Accordion,
  AccordionDetails,
  AccordionSummary,
  Alert,
  Box,
  List,
  ListItemIcon,
  ListItemText,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableRow,
  Typography,
} from "@mui/material";
import { useParams } from "@tanstack/react-router";
import { Code, LinkKindTable } from "@typeslayer/common";
import type {
  EventAnalyzeTraceSuccess,
  EventAppStartedFail,
  EventAppStartedSuccess,
  EventCliCommandFail,
  EventCliCommandSuccess,
  EventGenerateTraceFail,
  EventGenerateTraceSuccess,
  EventMcpToolCallFail,
  EventMcpToolCallSuccess,
  EventTypeGraphSuccess,
  McpBenchmark,
} from "@typeslayer/rust-types";
import type { ReactNode } from "react";
import {
  describeStage,
  type EventDetail,
  isEventName,
  isTool,
} from "../../shared/api";
import { classifyTraceFailure } from "../../shared/failure-kinds";
import { ListItemLink } from "../components/links";
import { PackageManagerIcon } from "../components/package-manager-icon";
import { Panel, QueryView } from "../components/page";
import { PlatformIcon } from "../components/platform-detection";
import { StatChip } from "../components/stat-chip";
import { EVENT_KINDS, EventIcon } from "../event-kinds";
import { useEvent } from "../hooks";
import {
  formatBytes,
  formatDuration,
  formatNumber,
  formatTime,
} from "../utils";
import { NotFoundPage } from "./not-found";

/** Older versions of TypeSlayer didn't send all of it */
type Data<E extends { data: unknown }> = Partial<E["data"]>;

const Chips = ({ children }: { children: ReactNode }) => (
  <Stack direction="row" sx={{ gap: 1, flexWrap: "wrap" }}>
    {children}
  </Stack>
);

const NumberChip = ({
  label,
  value,
  format = formatNumber,
}: {
  label: string;
  value: number | null | undefined;
  format?: (value: number) => string;
}) =>
  typeof value === "number" ? (
    <StatChip label={label} value={format(value)} />
  ) : null;

const formatValue = (value: unknown) => {
  if (value === null || value === undefined || value === "") {
    return "–";
  }
  if (Array.isArray(value)) {
    return value.join(", ") || "–";
  }
  if (typeof value === "boolean") {
    return value ? "yes" : "no";
  }
  return typeof value === "object" ? JSON.stringify(value) : String(value);
};

const Facts = ({ facts }: { facts: [label: string, value: unknown][] }) => (
  <Table>
    <TableBody>
      {facts.map(([label, value]) => (
        <TableRow key={label}>
          <TableCell
            component="th"
            sx={{ color: "text.secondary", pl: 0, verticalAlign: "top" }}
          >
            {label}
          </TableCell>
          <TableCell sx={{ overflowWrap: "anywhere", pr: 0 }}>
            {formatValue(value)}
          </TableCell>
        </TableRow>
      ))}
    </TableBody>
  </Table>
);

const COLOR_CODES = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, "g");

const Output = ({
  title,
  value,
}: {
  title: string;
  value: string | null | undefined;
}) =>
  value?.trim() ? (
    <Code
      title={title}
      lang="bash"
      value={value.replaceAll(COLOR_CODES, "")}
      maxHeight={480}
      // the output can have hundreds of kilobytes
      disableSyntaxHighlighting
      sx={{ minWidth: 0, fontSize: "0.85rem" }}
    />
  ) : null;

const AppStarted = ({ data }: { data: Data<EventAppStartedSuccess> }) => {
  const sources = Object.entries(data.sourceHistory ?? {});
  /** `extraTscFlags` is `EXTRA_TSC_FLAGS` in there */
  const sourceOf = (setting: string) => {
    const name = setting.replaceAll(/[A-Z]/g, letter => `_${letter}`);
    const source = sources.find(([, names]) =>
      (names as string[]).includes(name.toUpperCase()),
    );
    return source?.[0].replace("from", "").toLowerCase();
  };
  return (
    <>
      {data.openedByMcp && (
        <Alert severity="info">an agent opened the app.</Alert>
      )}
      {data.sourceHistory?.fromFile?.length === 0 && (
        <Alert severity="info">
          there was no settings file yet, so this was probably the first time.
        </Alert>
      )}
      <Panel title="project">
        <Facts facts={[["folder", data.projectRoot]]} />
      </Panel>
      <Panel title="settings" note="and where each of them came from.">
        <Facts
          facts={Object.entries(data.settings ?? {}).map(([name, value]) => {
            const source = sourceOf(name);
            return [source ? `${name} (${source})` : name, value];
          })}
        />
      </Panel>
    </>
  );
};

const FailedLaunch = ({ data }: { data: Data<EventAppStartedFail> }) => (
  <>
    <Alert severity="error" sx={{ overflowWrap: "anywhere" }}>
      {data.reason ?? "no reason given"}
    </Alert>
    <Panel title="the launch">
      <Facts
        facts={(
          [
            ["how far it got", describeStage(data.stage)],
            [
              "failed after",
              data.duration === undefined
                ? null
                : formatDuration(data.duration),
            ],
            ["exit code", data.exitCode],
            ["ended by", data.signal],
            ["display", data.display],
            ["glibc", data.libc],
            ["Node.js", data.node],
          ] as const
        ).flatMap(([label, value]): [string, unknown][] =>
          value == null ? [] : [[label, value]],
        )}
      />
    </Panel>
  </>
);

const GeneratedTrace = ({
  data,
  failed,
}: {
  data: Data<EventGenerateTraceSuccess> | Data<EventGenerateTraceFail>;
  failed: boolean;
}) => {
  const {
    packageManager = null,
    stdout,
    stderr,
    duration,
    tscExtraFlags,
    applyTscProjectFlag,
    projectRoot,
  } = data;
  return (
    <>
      {failed && (
        <Alert severity="error">
          {classifyTraceFailure(stdout ?? "", stderr ?? "")}
        </Alert>
      )}
      <Chips>
        {packageManager && (
          <StatChip
            label="package manager"
            value={packageManager}
            icon={<PackageManagerIcon packageManager={packageManager} />}
          />
        )}
        <NumberChip label="duration" value={duration} format={formatDuration} />
        {"typeCount" in data && (
          <>
            <NumberChip label="types" value={data.typeCount} />
            <NumberChip label="trace events" value={data.traceCount} />
            <NumberChip
              label="trace.json"
              value={data.traceJsonFileSize}
              format={formatBytes}
            />
            <NumberChip
              label="types.json"
              value={data.typesJsonFileSize}
              format={formatBytes}
            />
          </>
        )}
      </Chips>
      <Panel title="how it ran">
        <Facts
          facts={[
            ["folder", projectRoot],
            ["extra flags for tsc", tscExtraFlags],
            ["with the --project flag", applyTscProjectFlag],
          ]}
        />
      </Panel>
      <Output title="stderr" value={stderr} />
      <Output title="stdout" value={stdout} />
    </>
  );
};

const AnalyzedTrace = ({ data }: { data: Data<EventAnalyzeTraceSuccess> }) => {
  const { fileStatistics: files, depthLimitCounts = {} } = data;
  return (
    <>
      <Chips>
        <NumberChip
          label="duration"
          value={data.duration}
          format={formatDuration}
        />
        <NumberChip label="hotspots" value={data.totalHotspots} />
        <NumberChip
          label="duplicate packages"
          value={data.totalDuplicatePackages}
        />
        <NumberChip
          label="most copies of one"
          value={data.mostDuplicatedPackageInstances}
        />
        <NumberChip label="files" value={files?.totalFiles} />
      </Chips>
      <Panel
        title="TypeScript's limits"
        note="how often the project ran into each."
      >
        <Facts
          facts={Object.entries(depthLimitCounts).map(([limit, count]) => [
            limit.replace("_DepthLimit", ""),
            count,
          ])}
        />
      </Panel>
    </>
  );
};

const BuiltTypeGraph = ({ data }: { data: Data<EventTypeGraphSuccess> }) => (
  <>
    <Chips>
      <NumberChip label="types" value={data.nodeCount} />
      <NumberChip label="links" value={data.linkCount} />
      <NumberChip
        label="duration"
        value={data.duration}
        format={formatDuration}
      />
    </Chips>
    {/* the table has a fixed width */}
    <Box sx={{ overflowX: "auto" }}>
      <LinkKindTable linkKindDataByKind={data.linkKindDataByKind} />
    </Box>
  </>
);

const BenchmarkPanel = ({ benchmark }: { benchmark: McpBenchmark }) => (
  <Panel title={`benchmark ${benchmark.number} of this session`}>
    <Facts
      facts={[
        ["check time", formatDuration(benchmark.checkTime)],
        [
          "check time of the baseline",
          benchmark.baselineCheckTime === null
            ? "this is the baseline"
            : formatDuration(benchmark.baselineCheckTime),
        ],
        ["types", formatNumber(benchmark.typeCount)],
        ["type errors", formatNumber(benchmark.typeErrors)],
      ]}
    />
  </Panel>
);

const CommandRun = ({
  data,
}: {
  data: Data<EventCliCommandSuccess> | Data<EventCliCommandFail>;
}) => {
  const benchmark = "benchmark" in data ? data.benchmark : null;
  const check = "check" in data ? data.check : null;
  const limits = Object.entries(check?.limits ?? {});
  return (
    <>
      {"reason" in data && <Alert severity="error">{data.reason}</Alert>}
      {check && (
        <Alert severity={check.passed ? "success" : "warning"}>
          {check.passed ? "nothing was wrong." : "it found something."}
        </Alert>
      )}
      <Chips>
        <StatChip label="command" value={data.command ?? "–"} />
        <NumberChip
          label="duration"
          value={data.duration}
          format={formatDuration}
        />
        {data.ci && <StatChip label="CI" value={data.ci} />}
      </Chips>
      {benchmark && <BenchmarkPanel benchmark={benchmark} />}
      {check && (
        <Panel title="what it checked">
          <Facts
            facts={[
              ["projects", formatNumber(check.projects)],
              ["compared with a baseline", check.hasBaseline ? "yes" : "no"],
              ...limits.map(([limit, times]): [string, string] => [
                `${limit} hit`,
                formatNumber(times),
              ]),
              ...check.tooMuch.map((metric): [string, string] => [
                metric,
                "too much",
              ]),
              ["check time", formatDuration(check.checkTime)],
              ["types", formatNumber(check.typeCount)],
              ["instantiations", formatNumber(check.instantiations)],
              ["type errors", formatNumber(check.typeErrors)],
            ]}
          />
        </Panel>
      )}
    </>
  );
};

const McpToolCall = ({
  data,
}: {
  data: Data<EventMcpToolCallSuccess> | Data<EventMcpToolCallFail>;
}) => {
  const benchmark = "benchmark" in data ? data.benchmark : null;
  return (
    <>
      {"reason" in data && <Alert severity="error">{data.reason}</Alert>}
      <Chips>
        <StatChip label="tool" value={data.tool ?? "–"} />
        <NumberChip
          label="duration"
          value={data.duration}
          format={formatDuration}
        />
        {data.client && (
          <StatChip
            label="client"
            value={`${data.client.name} ${data.client.version}`}
          />
        )}
        {data.client?.protocolVersion && (
          <StatChip label="MCP version" value={data.client.protocolVersion} />
        )}
      </Chips>
      {benchmark && <BenchmarkPanel benchmark={benchmark} />}
    </>
  );
};

const Content = ({ event: { name, data } }: { event: EventDetail }) => {
  if (typeof data !== "object" || data === null) {
    return null;
  }
  switch (name) {
    case "app_started_success":
      return <AppStarted data={data} />;
    case "app_started_fail":
      return <FailedLaunch data={data} />;
    case "generate_trace_success":
    case "generate_trace_fail":
      return (
        <GeneratedTrace data={data} failed={name === "generate_trace_fail"} />
      );
    case "analyze_trace_success":
      return <AnalyzedTrace data={data} />;
    case "type_graph_success":
      return <BuiltTypeGraph data={data} />;
    case "mcp_tool_call_success":
    case "mcp_tool_call_fail":
      return <McpToolCall data={data} />;
    case "cli_command_success":
    case "cli_command_fail":
      return <CommandRun data={data} />;
    default:
      return (
        <Alert severity="error" sx={{ overflowWrap: "anywhere" }}>
          {"reason" in data ? String(data.reason) : "no reason given"}
        </Alert>
      );
  }
};

const Session = ({ event: { session } }: { event: EventDetail }) => (
  <Panel title="the same session" note="everything that happened, in order.">
    <List sx={{ mx: -1 }}>
      {session.map(({ id, name, timestamp, tool }) => (
        <ListItemLink
          key={id}
          to="/events/$name/$id"
          params={{ name, id: String(id) }}
          search={isTool(tool) ? { tool } : {}}
          activeOptions={{ includeSearch: false }}
          activeProps={{ selected: true }}
          sx={{ px: 1, py: 0.25, mx: 0 }}
        >
          <ListItemIcon>
            <EventIcon name={name} />
          </ListItemIcon>
          <ListItemText
            primary={
              tool
                ? `${EVENT_KINDS[name].title}: ${tool}`
                : EVENT_KINDS[name].title
            }
          />
          <Typography variant="body2" color="textSecondary">
            {timestamp === session[0].timestamp
              ? formatTime(timestamp)
              : `+${formatDuration(timestamp - session[0].timestamp)}`}
          </Typography>
        </ListItemLink>
      ))}
    </List>
  </Panel>
);

export const EventDetailPage = () => {
  const { name = "", id = "" } = useParams({ strict: false });
  if (!isEventName(name) || !/^\d+$/.test(id)) {
    return <NotFoundPage />;
  }
  return <Detail key={id} name={name} id={Number(id)} />;
};

const Detail = ({ name, id }: Pick<EventDetail, "name" | "id">) => (
  <Stack sx={{ p: { xs: 2, md: 3 }, gap: 2, maxWidth: 1000 }}>
    <QueryView query={useEvent(name, id)}>
      {event => (
        <>
          <Box>
            <Typography variant="h4" component="h2">
              {formatTime(event.timestamp)}
            </Typography>
            <Typography color="textSecondary">
              {EVENT_KINDS[name].title}, event {id}
            </Typography>
          </Box>
          <Chips>
            <StatChip
              label="platform"
              value={event.platform ?? "–"}
              icon={<PlatformIcon platform={event.platform} />}
            />
            <StatChip label="version" value={event.version ?? "–"} />
            <StatChip label="mode" value={event.mode ?? "–"} />
            <StatChip label="session" value={event.sessionId} />
          </Chips>
          <Content event={event} />
          {event.session.length > 1 && <Session event={event} />}
          <Accordion slotProps={{ transition: { unmountOnExit: true } }}>
            <AccordionSummary expandIcon={<ExpandMore />}>
              Raw JSON
            </AccordionSummary>
            <AccordionDetails>
              <Code
                lang="json"
                value={JSON.stringify(
                  { ...event, session: undefined },
                  null,
                  2,
                )}
                maxHeight={600}
                disableSyntaxHighlighting={
                  JSON.stringify(event.data).length > 50_000
                }
              />
            </AccordionDetails>
          </Accordion>
        </>
      )}
    </QueryView>
  </Stack>
);
