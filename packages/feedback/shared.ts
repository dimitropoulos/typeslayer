/** What's the same for this Worker and the admin site. The app has the limits too, in `mcp/feedback.rs`. */

export const OUTCOMES = ["solved", "partly", "not_solved"] as const;
export type Outcome = (typeof OUTCOMES)[number];

/** What somebody wrote. All of these can be empty, except for the first one. */
export const TEXTS = [
  "goal",
  "worked",
  "didNotWork",
  "missing",
  "suggestion",
  "contact",
] as const;

/** What TypeSlayer added to that */
export const FACTS = ["benchmark", "version", "platform", "client"] as const;

type Key = (typeof TEXTS)[number] | (typeof FACTS)[number];

export interface Feedback extends Record<Key, string> {
  outcome: Outcome;
}

export interface StoredFeedback extends Feedback {
  id: string;
  receivedAt: number;
  /** in bytes, or null if there's no bug report (anymore) */
  reportSize: number | null;
  reportExpiresAt: number | null;
  doneAt: number | null;
  doneBy: string | null;
}

export interface FeedbackReceipt {
  id: string;
  /** false if there was none, or if there's no space for it */
  hasReport: boolean;
}

/** Letters, for each of the texts */
export const MAX_TEXT_LENGTH = 4_000;
export const MAX_FACT_LENGTH = 300;
/** KV can't have anything larger than 25 MiB */
export const MAX_REPORT_BYTES = 24 * 1024 * 1024;
export const REPORT_DAYS = 180;
