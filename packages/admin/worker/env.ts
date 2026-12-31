export interface Env {
  /** which Cloudflare Access application is in front of this site */
  ACCESS_AUDIENCE: string;
  /** the analytics events. This site only reads them. */
  DB: D1Database;
  /** who may use this site */
  PEOPLE: D1Database;
  /** what agents sent with the `feedback` tool */
  FEEDBACK: D1Database;
  /** the zip files that came with it, by the id of the feedback */
  BUG_REPORTS: KVNamespace;
  /** who looked at the website. This site only reads it. `packages/website` has its tables. */
  VISITS: D1Database;
  /**
   * Optional: a Cloudflare API token that may edit Access policies. With it, the People page also
   * changes who Access lets through.
   */
  ACCESS_API_TOKEN?: string;
}
