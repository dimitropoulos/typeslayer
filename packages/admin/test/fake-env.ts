import { readFileSync } from "node:fs";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import type { EventName } from "../shared/api";
import type { Env } from "../worker/env";

/** As much of D1 as the Worker uses, on top of the SQLite that Node.js has */
const toD1 = (db: DatabaseSync) => {
  const prepare = (sql: string, params: SQLInputValue[] = []) => ({
    bind: (...values: SQLInputValue[]) => prepare(sql, values),
    first: async () => db.prepare(sql).get(...params) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...params) }),
    run: async () => {
      const { changes } = db.prepare(sql).run(...params);
      return { meta: { changes: Number(changes) } };
    },
  });
  return { prepare } as unknown as D1Database;
};

const open = (...migrations: string[]) => {
  const db = new DatabaseSync(":memory:");
  for (const path of migrations) {
    db.exec(readFileSync(new URL(path, import.meta.url), "utf8"));
  }
  return db;
};

export interface FakeEvent {
  name: EventName;
  data: unknown;
  timestamp?: number;
  sessionId?: string;
  platform?: string;
  mode?: "GUI" | "MCP";
}

export const createEnv = (events: FakeEvent[] = []): Env => {
  const db = open("../../analytics/migrations/0001_init.sql");
  const insert = db.prepare(
    `INSERT INTO events (name, session_id, timestamp, version, platform, mode, data)
     VALUES (?, ?, ?, '0.1.32', ?, ?, ?)`,
  );
  for (const event of events) {
    insert.run(
      event.name,
      event.sessionId ?? "session",
      event.timestamp ?? Date.now(),
      event.platform ?? "Ubuntu 24.4.0 x86_64",
      event.mode ?? "GUI",
      JSON.stringify(event.data),
    );
  }
  return {
    DB: toD1(db),
    PEOPLE: toD1(open("../migrations/0001_people.sql")),
    ACCESS_AUDIENCE: "our-application",
  };
};
