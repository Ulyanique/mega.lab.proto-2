import { assertDatabaseConfigured, pool } from "./index";

/**
 * Idempotent DDL so that the app also boots on a completely fresh database
 * (mirrors src/db/schema.ts, `drizzle-kit push` stays the source of truth).
 */
const DDL = `
CREATE TABLE IF NOT EXISTS sources (
  name text PRIMARY KEY,
  family text NOT NULL DEFAULT '',
  kind text NOT NULL DEFAULT 'other',
  is_fork boolean NOT NULL DEFAULT false,
  description text NOT NULL DEFAULT '',
  language text,
  stack jsonb NOT NULL DEFAULT '[]'::jsonb,
  capabilities jsonb NOT NULL DEFAULT '[]'::jsonb,
  contract jsonb,
  contract_status text NOT NULL DEFAULT 'none',
  content_hash text,
  last_diff jsonb,
  homepage text,
  html_url text NOT NULL DEFAULT '',
  default_branch text NOT NULL DEFAULT 'main',
  stars integer NOT NULL DEFAULT 0,
  size integer NOT NULL DEFAULT 0,
  pushed_at timestamptz,
  fingerprint text NOT NULL DEFAULT '',
  score integer NOT NULL DEFAULT 0,
  score_parts jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'watch',
  readme text NOT NULL DEFAULT '',
  deep_scanned boolean NOT NULL DEFAULT false,
  first_seen_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  checked_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE sources ADD COLUMN IF NOT EXISTS content_hash text;
ALTER TABLE sources ADD COLUMN IF NOT EXISTS last_diff jsonb;
CREATE TABLE IF NOT EXISTS source_events (
  id serial PRIMARY KEY,
  source text NOT NULL,
  type text NOT NULL,
  summary text NOT NULL,
  at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS sync_runs (
  id serial PRIMARY KEY,
  trigger text NOT NULL DEFAULT 'manual',
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  status text NOT NULL DEFAULT 'running',
  total integer NOT NULL DEFAULT 0,
  changed integer NOT NULL DEFAULT 0,
  scanned integer NOT NULL DEFAULT 0,
  error text,
  rate_remaining integer,
  rate_reset_at timestamptz
);
ALTER TABLE sync_runs ADD COLUMN IF NOT EXISTS rate_remaining integer;
ALTER TABLE sync_runs ADD COLUMN IF NOT EXISTS rate_reset_at timestamptz;
CREATE TABLE IF NOT EXISTS capability_pins (
  capability text PRIMARY KEY,
  source text NOT NULL,
  pinned_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS webhook_deliveries (
  delivery_id text PRIMARY KEY,
  received_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS saved_docs (
  kind text NOT NULL,
  id text NOT NULL,
  name text NOT NULL,
  data jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (kind, id)
);
`;

const g = globalThis as typeof globalThis & { __labEnsured?: Promise<void> };

export function ensureSchema(): Promise<void> {
  assertDatabaseConfigured();
  if (!g.__labEnsured) {
    g.__labEnsured = pool.query(DDL).then(() => undefined);
    g.__labEnsured.catch(() => {
      g.__labEnsured = undefined;
    });
  }
  return g.__labEnsured;
}
