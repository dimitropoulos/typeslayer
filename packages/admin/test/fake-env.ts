import { join } from "node:path";
import type { EventName, Source } from "../shared/api";
import {
  createKv,
  openDatabase,
  openFeedbackDatabase,
  toD1,
} from "../../feedback/test/fake";
import type { Env } from "../worker/env";

const open = (path: string) => openDatabase(join(import.meta.dirname, path));

export interface FakeEvent {
  name: EventName;
  data: unknown;
  timestamp?: number;
  sessionId?: string;
  platform?: string;
  version?: string;
  mode?: Source;
}

export const createEnv = (events: FakeEvent[] = []): Env => {
  const db = open("../../analytics/migrations/0001_init.sql");
  const insert = db.prepare(
    `INSERT INTO events (name, session_id, timestamp, version, platform, mode, data)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  );
  for (const event of events) {
    insert.run(
      event.name,
      event.sessionId ?? "session",
      event.timestamp ?? Date.now(),
      event.version ?? "0.1.32",
      event.platform ?? "Ubuntu 24.4.0 x86_64",
      event.mode ?? "GUI",
      JSON.stringify(event.data),
    );
  }
  return {
    DB: toD1(db),
    PEOPLE: toD1(open("../migrations/0001_people.sql")),
    FEEDBACK: toD1(openFeedbackDatabase()),
    VISITS: toD1(open("../../website/migrations/0001_views.sql")),
    BUG_REPORTS: createKv().kv,
    ACCESS_AUDIENCE: "our-application",
  };
};
