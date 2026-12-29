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
  EventAppStartedSuccess,
  EventGenerateTraceFail,
  EventGenerateTraceSuccess,
  EventMcpToolCallFail,
  EventMcpToolCallSuccess,
  EventTypeGraphSuccess,
} from "@typeslayer/rust-types";
import type { ReactNode } from "react";
import { type EventDetail, isEventName, isMcpTool } from "../../shared/api";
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
        <Alert severity="info">An agent opened the app.</Alert>
      )}
      {data.sourceHistory?.fromFile?.length === 0 && (
        <Alert severity="info">
          There was no settings file yet, so this was probably the first time.
        </Alert>
      )}
      <Panel title="Project">
        <Facts facts={[["Folder", data.projectRoot]]} />
      </Panel>
      <Panel title="Settings" note="And where each of them came from.">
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
            label="Package manager"
            value={packageManager}
            icon={<PackageManagerIcon packageManager={packageManager} />}
          />
        )}
        <NumberChip label="Duration" value={duration} format={formatDuration} />
        {"typeCount" in data && (
          <>
            <NumberChip label="Types" value={data.typeCount} />
            <NumberChip label="Trace events" value={data.traceCount} />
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
      <Panel title="How it ran">
        <Facts
          facts={[
            ["Folder", projectRoot],
            ["Extra flags for tsc", tscExtraFlags],
            ["With the --project flag", applyTscProjectFlag],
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
          label="Duration"
          value={data.duration}
          format={formatDuration}
        />
        <NumberChip label="Hotspots" value={data.totalHotspots} />
        <NumberChip
          label="Duplicate packages"
          value={data.totalDuplicatePackages}
        />
        <NumberChip
          label="Most copies of one"
          value={data.mostDuplicatedPackageInstances}
        />
        <NumberChip label="Files" value={files?.totalFiles} />
      </Chips>
      <Panel
        title="TypeScript's limits"
        note="How often the project ran into each."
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
      <NumberChip label="Types" value={data.nodeCount} />
      <NumberChip label="Links" value={data.linkCount} />
      <NumberChip
        label="Duration"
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
        <StatChip label="Tool" value={data.tool ?? "–"} />
        <NumberChip
          label="Duration"
          value={data.duration}
          format={formatDuration}
        />
        {data.client && (
          <StatChip
            label="Client"
            value={`${data.client.name} ${data.client.version}`}
          />
        )}
        {data.client?.protocolVersion && (
          <StatChip label="MCP version" value={data.client.protocolVersion} />
        )}
      </Chips>
      {benchmark && (
        <Panel title={`Benchmark ${benchmark.number} of this session`}>
          <Facts
            facts={[
              ["Check time", formatDuration(benchmark.checkTime)],
              [
                "Check time of the baseline",
                benchmark.baselineCheckTime === null
                  ? "This is the baseline"
                  : formatDuration(benchmark.baselineCheckTime),
              ],
              ["Types", formatNumber(benchmark.typeCount)],
              ["Type errors", formatNumber(benchmark.typeErrors)],
            ]}
          />
        </Panel>
      )}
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
    default:
      return (
        <Alert severity="error" sx={{ overflowWrap: "anywhere" }}>
          {"reason" in data ? String(data.reason) : "No reason given"}
        </Alert>
      );
  }
};

const Session = ({ event: { session } }: { event: EventDetail }) => (
  <Panel title="The same session" note="Everything that happened, in order.">
    <List sx={{ mx: -1 }}>
      {session.map(({ id, name, timestamp, tool }) => (
        <ListItemLink
          key={id}
          to="/events/$name/$id"
          params={{ name, id: String(id) }}
          search={isMcpTool(tool) ? { tool } : {}}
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
              label="Platform"
              value={event.platform ?? "–"}
              icon={<PlatformIcon platform={event.platform} />}
            />
            <StatChip label="Version" value={event.version ?? "–"} />
            <StatChip label="Mode" value={event.mode ?? "–"} />
            <StatChip label="Session" value={event.sessionId} />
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
