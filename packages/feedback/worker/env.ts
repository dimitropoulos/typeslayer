export interface FeedbackEnv {
  FEEDBACK: D1Database;
  /** the zip files, with the id of the feedback as their key */
  BUG_REPORTS: KVNamespace;
  LIMIT: RateLimit;
}
