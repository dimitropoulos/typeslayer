import {
  type EventCounts,
  type EventDetail,
  type EventName,
  type EventSummary,
  type EventsResponse,
  isMcpTool,
  MCP_TOOLS,
  type McpTool,
  type Outcomes,
} from "../shared/api";
import type { Env } from "./env";
import { HttpError } from "./http";

const PAGE_SIZE = 50;

/** `findings` was called `awards` until version 0.3.0 */
export const TOOL =
  "iif(data ->> '$.tool' = 'awards', 'findings', data ->> '$.tool')";

export const getCounts = async (env: Env): Promise<EventCounts> => {
  const [events, calls] = await Promise.all([
    env.DB.prepare(
      "SELECT name, COUNT(*) AS count FROM events GROUP BY name",
    ).all<{ name: string; count: number }>(),
    env.DB.prepare(
      `SELECT ${TOOL} AS tool,
         sum(name = 'mcp_tool_call_success') AS success,
         sum(name = 'mcp_tool_call_fail') AS fail
       FROM events WHERE name IN ('mcp_tool_call_success', 'mcp_tool_call_fail')
       GROUP BY tool`,
    ).all<{ tool: string | null } & Outcomes>(),
  ]);

  const tools = Object.fromEntries(
    MCP_TOOLS.map(tool => [tool, { success: 0, fail: 0 }]),
  ) as Record<McpTool, Outcomes>;
  for (const { tool, success, fail } of calls.results) {
    // anybody can send events, so there can be others
    if (isMcpTool(tool)) {
      tools[tool] = { success, fail };
    }
  }
  return {
    events: Object.fromEntries(
      events.results.map(({ name, count }) => [name, count]),
    ),
    tools,
  };
};

/** Without the data of the events, because some have hundreds of kilobytes */
export const listEvents = async (
  env: Env,
  name: EventName,
  search: string,
  before: string | null,
  tool: McpTool | null = null,
): Promise<EventsResponse> => {
  const where = ["name = ?"];
  const params: (string | number)[] = [name];

  if (tool !== null) {
    where.push(`${TOOL} = ?`);
    params.push(tool);
  }
  if (before !== null) {
    const match = before.match(/^(\d+)-(\d+)$/);
    if (!match) {
      throw new HttpError(400, "That's not a page.");
    }
    where.push("(timestamp, id) < (?, ?)");
    params.push(Number(match[1]), Number(match[2]));
  }
  const text = search.trim().toLowerCase();
  if (text) {
    where.push(`instr(lower(
      id || ' ' || session_id || ' ' || coalesce(platform, '') || ' v' || coalesce(version, '') || ' ' ||
      coalesce(mode, '') || ' ' || coalesce(data ->> '$.projectRoot', '') || ' ' ||
      coalesce(data ->> '$.packageManager', '') || ' ' || coalesce(${TOOL}, '') || ' ' ||
      coalesce(data ->> '$.client.name', '')
    ), ?) > 0`);
    params.push(text);
  }

  const { results } = await env.DB.prepare(
    `SELECT id, name, session_id AS sessionId, timestamp, version, platform, mode,
       data ->> '$.packageManager' AS packageManager,
       ${TOOL} AS tool,
       -- not every kind has it, but another one from the same session does
       coalesce(data ->> '$.projectRoot', (
         SELECT others.data ->> '$.projectRoot' FROM events AS others
         WHERE others.session_id = events.session_id AND others.data ->> '$.projectRoot' <> ''
         LIMIT 1
       )) AS projectRoot,
       coalesce(json_array_length(data, '$.sourceHistory.fromFile') = 0, 0) AS firstOpen
     FROM events
     WHERE ${where.join(" AND ")}
     ORDER BY timestamp DESC, id DESC
     LIMIT ?`,
  )
    .bind(...params, PAGE_SIZE + 1)
    .all<Omit<EventSummary, "firstOpen"> & { firstOpen: number }>();

  const events = results
    .slice(0, PAGE_SIZE)
    .map(event => ({ ...event, firstOpen: event.firstOpen === 1 }));
  const last = events.at(-1);
  return {
    events,
    next:
      last && results.length > PAGE_SIZE
        ? `${last.timestamp}-${last.id}`
        : null,
  };
};

const parse = (data: string): unknown => {
  try {
    return JSON.parse(data);
  } catch {
    return data;
  }
};

export const getEvent = async (
  env: Env,
  name: EventName,
  id: number,
): Promise<EventDetail> => {
  const event = await env.DB.prepare(
    `SELECT id, name, session_id AS sessionId, timestamp, version, platform, mode, data
     FROM events WHERE id = ? AND name = ?`,
  )
    .bind(id, name)
    .first<Omit<EventDetail, "data" | "session"> & { data: string }>();
  if (!event) {
    throw new HttpError(404, "There's no such event.");
  }

  const { results: session } = await env.DB.prepare(
    `SELECT id, name, timestamp, ${TOOL} AS tool FROM events WHERE session_id = ? ORDER BY timestamp, id LIMIT 100`,
  )
    .bind(event.sessionId)
    .all<EventDetail["session"][number]>();
  return { ...event, data: parse(event.data), session };
};
