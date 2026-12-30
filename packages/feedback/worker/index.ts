import {
  FACTS,
  type Feedback,
  type FeedbackReceipt,
  MAX_FACT_LENGTH,
  MAX_REPORT_BYTES,
  MAX_TEXT_LENGTH,
  OUTCOMES,
  REPORT_DAYS,
  TEXTS,
} from "../shared.ts";
import type { Env } from "./env.ts";

const DAY = 24 * 60 * 60 * 1000;
/** Anybody can send something here, so these keep them from filling everything up. */
const MAX_PER_DAY = 300;
const MAX_STORED_BYTES = 900 * 1024 * 1024;
/** More than all of the texts can be */
const MAX_FORM_BYTES = 256 * 1024;

class Refusal extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const parseFeedback = (json: unknown): Feedback => {
  let input: Record<string, unknown> | null = null;
  try {
    input = typeof json === "string" ? JSON.parse(json) : null;
  } catch {}
  if (typeof input !== "object" || input === null) {
    throw new Refusal(400, "The feedback isn't JSON.");
  }

  const outcome = OUTCOMES.find(outcome => outcome === input.outcome);
  if (!outcome) {
    throw new Refusal(400, `The outcome has to be ${OUTCOMES.join(", ")}.`);
  }
  const read = (key: string, max: number) => {
    const text = input[key] ?? "";
    if (typeof text !== "string" || text.length > max) {
      throw new Refusal(
        400,
        `\`${key}\` has to be a text of at most ${max} letters.`,
      );
    }
    return text.trim();
  };
  const feedback = {
    outcome,
    ...Object.fromEntries(TEXTS.map(key => [key, read(key, MAX_TEXT_LENGTH)])),
    ...Object.fromEntries(FACTS.map(key => [key, read(key, MAX_FACT_LENGTH)])),
  } as Feedback;

  const { goal, worked, didNotWork, missing, suggestion } = feedback;
  if (!goal || !(worked || didNotWork || missing || suggestion)) {
    throw new Refusal(400, "There's no feedback in it.");
  }
  return feedback;
};

/** Undefined if there's none */
const readReport = async (form: FormData) => {
  const file: unknown = form.get("report");
  if (file === null) {
    return undefined;
  }
  if (!(file instanceof Blob) || file.size > MAX_REPORT_BYTES) {
    throw new Refusal(413, "The bug report is too large.");
  }
  const bytes = await file.arrayBuffer();
  const start = [...new Uint8Array(bytes.slice(0, 4))];
  if (String.fromCharCode(...start) !== "PK\u0003\u0004") {
    throw new Refusal(400, "The bug report isn't a zip file.");
  }
  return bytes;
};

const receive = async (
  request: Request,
  env: Env,
): Promise<FeedbackReceipt> => {
  // Browsers send this along, and no website has anything to do here
  if (request.headers.has("origin")) {
    throw new Refusal(403, "This is only for TypeSlayer itself.");
  }
  // The address isn't stored anywhere
  const key = request.headers.get("cf-connecting-ip") ?? "unknown";
  if (!(await env.LIMIT.limit({ key })).success) {
    throw new Refusal(429, "That's a lot of feedback. Try again in a minute.");
  }
  const size = Number(request.headers.get("content-length") ?? Number.NaN);
  if (!(size <= MAX_REPORT_BYTES + MAX_FORM_BYTES)) {
    throw new Refusal(413, "That's too large.");
  }

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    throw new Refusal(400, "That's not a form.");
  }
  const feedback = parseFeedback(form.get("feedback"));
  const report = await readReport(form);

  const now = Date.now();
  const usage = await env.FEEDBACK.prepare(
    `SELECT
       (SELECT COUNT(*) FROM feedback WHERE received_at > ?1 - ${DAY}) AS today,
       (SELECT COALESCE(SUM(report_size), 0) FROM feedback WHERE report_expires_at > ?1) AS stored`,
  )
    .bind(now)
    .first<{ today: number; stored: number }>();
  if (!usage || usage.today >= MAX_PER_DAY) {
    throw new Refusal(429, "There's too much feedback today. Try it tomorrow.");
  }

  const id = crypto.randomUUID();
  const hasReport =
    report !== undefined && usage.stored + report.byteLength < MAX_STORED_BYTES;
  if (hasReport) {
    await env.BUG_REPORTS.put(id, report, {
      expirationTtl: (REPORT_DAYS * DAY) / 1000,
    });
  }
  try {
    await env.FEEDBACK.prepare(
      `INSERT INTO feedback
         (id, received_at, outcome, goal, worked, did_not_work, missing, suggestion, contact,
          benchmark, version, platform, client, report_size, report_expires_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
      .bind(
        id,
        now,
        feedback.outcome,
        ...TEXTS.map(key => feedback[key]),
        ...FACTS.map(key => feedback[key]),
        hasReport ? report.byteLength : null,
        hasReport ? now + REPORT_DAYS * DAY : null,
      )
      .run();
  } catch (error) {
    // nobody would ever find it
    if (hasReport) {
      await env.BUG_REPORTS.delete(id);
    }
    throw error;
  }
  return { id, hasReport };
};

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    try {
      if (pathname !== "/") {
        throw new Refusal(404, "Not found");
      }
      if (request.method !== "POST") {
        throw new Refusal(405, "This is where TypeSlayer sends feedback to.");
      }
      return Response.json(await receive(request, env), { status: 201 });
    } catch (error) {
      if (error instanceof Refusal) {
        return Response.json(
          { error: error.message },
          { status: error.status },
        );
      }
      console.error(error);
      return Response.json(
        { error: "Something went wrong on the server." },
        { status: 500 },
      );
    }
  },
} satisfies ExportedHandler<Env>;
