import type { StoredFeedback } from "@typeslayer/feedback";
import type {
  FeedbackCounts,
  FeedbackFilter,
  FeedbackResponse,
  Me,
} from "../shared/api";
import type { Env } from "./env";
import { HttpError } from "./http";

const PAGE_SIZE = 50;

const CONDITIONS: Record<FeedbackFilter, string> = {
  open: "done_at IS NULL",
  done: "done_at IS NOT NULL",
};

/** `before` is what the previous page had as its `next` */
export const listFeedback = async (
  env: Env,
  filter: FeedbackFilter,
  before: string | null,
): Promise<FeedbackResponse> => {
  const position = before?.match(/^(\d+) (\S+)$/);
  if (before && !position) {
    throw new HttpError(400, "That's not a position in the list.");
  }
  // the first page starts after everything that can exist
  const [time, id] = position
    ? [Number(position[1]), position[2]]
    : [Number.MAX_SAFE_INTEGER, ""];
  const { results } = await env.FEEDBACK.prepare(
    `SELECT id, received_at AS receivedAt, outcome, goal, worked, did_not_work AS didNotWork,
       missing, suggestion, contact, benchmark, version, platform, client,
       CASE WHEN report_expires_at > ? THEN report_size END AS reportSize,
       report_expires_at AS reportExpiresAt, done_at AS doneAt, done_by AS doneBy
     FROM feedback
     WHERE ${CONDITIONS[filter]} AND (received_at, id) < (?, ?)
     ORDER BY received_at DESC, id DESC
     LIMIT ?`,
  )
    .bind(Date.now(), time, id, PAGE_SIZE + 1)
    .all<StoredFeedback>();
  const items = results.slice(0, PAGE_SIZE);
  const last = items.at(-1);
  const hasMore = results.length > PAGE_SIZE;
  return {
    items,
    next: hasMore && last ? `${last.receivedAt} ${last.id}` : null,
  };
};

export const countFeedback = async (env: Env): Promise<FeedbackCounts> => {
  const counts = await env.FEEDBACK.prepare(
    `SELECT COUNT(*) - COUNT(done_at) AS open, COUNT(done_at) AS done FROM feedback`,
  ).first<FeedbackCounts>();
  return counts ?? { open: 0, done: 0 };
};

const GONE = "That feedback doesn't exist anymore.";

export const changeFeedback = async (
  env: Env,
  me: Me,
  id: string,
  body: unknown,
) => {
  const { isDone } = (body ?? {}) as { isDone?: unknown };
  if (typeof isDone !== "boolean") {
    throw new HttpError(400, "It's either done or it isn't.");
  }
  const { meta } = await env.FEEDBACK.prepare(
    "UPDATE feedback SET done_at = ?, done_by = ? WHERE id = ?",
  )
    .bind(isDone ? Date.now() : null, isDone ? me.email : null, id)
    .run();
  if (meta.changes === 0) {
    throw new HttpError(404, GONE);
  }
};

export const deleteFeedback = async (env: Env, id: string) => {
  // First the file: if that fails, it can still be found to try it again
  await env.BUG_REPORTS.delete(id);
  const { meta } = await env.FEEDBACK.prepare(
    "DELETE FROM feedback WHERE id = ?",
  )
    .bind(id)
    .run();
  if (meta.changes === 0) {
    throw new HttpError(404, GONE);
  }
};

export const getReport = async (env: Env, id: string) => {
  // also makes sure that nothing strange ends up in the name of the file
  const row = await env.FEEDBACK.prepare(
    "SELECT id FROM feedback WHERE id = ? AND report_size IS NOT NULL",
  )
    .bind(id)
    .first<{ id: string }>();
  const file = row && (await env.BUG_REPORTS.get(row.id, "stream"));
  if (!file) {
    throw new HttpError(404, "There's no bug report with that feedback.");
  }
  // It's from a stranger, so the browser may only save it
  return new Response(file, {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="typeslayer_feedback_${row.id}.zip"`,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "no-store",
    },
  });
};
