import type { FeedbackEnv } from "@typeslayer/feedback/env";

export interface Env extends FeedbackEnv {
  /** the website itself */
  ASSETS: Fetcher;
  /** who looked at what. The admin site shows it. */
  VISITS: D1Database;
  /** how many views of one address get counted, so that nobody can fill up the database */
  VISIT_LIMIT: RateLimit;
}
