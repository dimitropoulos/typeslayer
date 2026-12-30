import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";

/** As much of D1 as the Workers use, on top of the SQLite that Node.js has */
export const toD1 = (db: DatabaseSync) => {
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

/** An empty database, after these */
export const openDatabase = (...migrations: string[]) => {
  const db = new DatabaseSync(":memory:");
  for (const migration of migrations) {
    db.exec(readFileSync(migration, "utf8"));
  }
  return db;
};

export const openFeedbackDatabase = () =>
  openDatabase(join(import.meta.dirname, "../migrations/0001_feedback.sql"));

/** As much of KV as the Workers use */
export const createKv = () => {
  const values = new Map<string, ArrayBuffer>();
  const kv = {
    put: async (key: string, value: ArrayBuffer) => void values.set(key, value),
    get: async (key: string) => {
      const value = values.get(key);
      return value ? new Blob([value]).stream() : null;
    },
    delete: async (key: string) => void values.delete(key),
  } as unknown as KVNamespace;
  return { kv, values };
};
