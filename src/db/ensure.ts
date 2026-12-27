import { assertDatabaseConfigured, client } from "./index";

/** Idempotent SQLite DDL; schema changes are kept in sync with schema.ts. */
const DDL = `
CREATE TABLE IF NOT EXISTS sources (
  name TEXT PRIMARY KEY,
  family TEXT NOT NULL DEFAULT '',
  kind TEXT NOT NULL DEFAULT 'other',
  is_fork INTEGER NOT NULL DEFAULT 0,
  description TEXT NOT NULL DEFAULT '',
  language TEXT,
  stack TEXT NOT NULL DEFAULT '[]',
  capabilities TEXT NOT NULL DEFAULT '[]',
  contract TEXT,
  contract_status TEXT NOT NULL DEFAULT 'none',
  content_hash TEXT,
  last_diff TEXT,
  homepage TEXT,
  html_url TEXT NOT NULL DEFAULT '',
  default_branch TEXT NOT NULL DEFAULT 'main',
  stars INTEGER NOT NULL DEFAULT 0,
  size INTEGER NOT NULL DEFAULT 0,
  pushed_at INTEGER,
  fingerprint TEXT NOT NULL DEFAULT '',
  score INTEGER NOT NULL DEFAULT 0,
  score_parts TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'watch',
  readme TEXT NOT NULL DEFAULT '',
  deep_scanned INTEGER NOT NULL DEFAULT 0,
  first_seen_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  checked_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
);
CREATE TABLE IF NOT EXISTS source_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  source TEXT NOT NULL,
  type TEXT NOT NULL,
  summary TEXT NOT NULL,
  at INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
);
CREATE TABLE IF NOT EXISTS sync_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  trigger TEXT NOT NULL DEFAULT 'manual',
  started_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  finished_at INTEGER,
  status TEXT NOT NULL DEFAULT 'running',
  total INTEGER NOT NULL DEFAULT 0,
  changed INTEGER NOT NULL DEFAULT 0,
  scanned INTEGER NOT NULL DEFAULT 0,
  error TEXT,
  rate_remaining INTEGER,
  rate_reset_at INTEGER
);
CREATE TABLE IF NOT EXISTS capability_pins (
  capability TEXT PRIMARY KEY,
  source TEXT NOT NULL,
  pinned_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
);
CREATE TABLE IF NOT EXISTS webhook_deliveries (
  delivery_id TEXT PRIMARY KEY,
  received_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
);
CREATE TABLE IF NOT EXISTS saved_docs (
  kind TEXT NOT NULL,
  id TEXT NOT NULL,
  name TEXT NOT NULL,
  data TEXT NOT NULL,
  updated_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  PRIMARY KEY (kind, id)
);
`;

const g = globalThis as typeof globalThis & { __labsHubSqliteEnsured?: Promise<void> };

export function ensureSchema(): Promise<void> {
  assertDatabaseConfigured();
  if (!client) throw new Error("SQLite client is unavailable");
  if (!g.__labsHubSqliteEnsured) {
    g.__labsHubSqliteEnsured = client.executeMultiple(DDL).then(() => undefined);
    g.__labsHubSqliteEnsured.catch(() => {
      g.__labsHubSqliteEnsured = undefined;
    });
  }
  return g.__labsHubSqliteEnsured;
}
