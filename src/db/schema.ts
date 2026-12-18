import { integer, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { sql } from "drizzle-orm";

const timestamp = (name: string) => integer(name, { mode: "timestamp_ms" });

/** Every repository of the organisation we watch. */
export const sources = sqliteTable("sources", {
  name: text("name").primaryKey(),
  family: text("family").notNull().default(""),
  kind: text("kind").notNull().default("other"),
  isFork: integer("is_fork", { mode: "boolean" }).notNull().default(false),
  description: text("description").notNull().default(""),
  language: text("language"),
  stack: text("stack", { mode: "json" }).$type<string[]>().notNull().default([]),
  capabilities: text("capabilities", { mode: "json" }).$type<string[]>().notNull().default([]),
  contract: text("contract", { mode: "json" }).$type<Record<string, unknown> | null>(),
  contractStatus: text("contract_status").notNull().default("none"),
  contentHash: text("content_hash"),
  lastDiff: text("last_diff", { mode: "json" }).$type<{ added: number; removed: number; changed: number; total: number } | null>(),
  homepage: text("homepage"),
  htmlUrl: text("html_url").notNull().default(""),
  defaultBranch: text("default_branch").notNull().default("main"),
  stars: integer("stars").notNull().default(0),
  size: integer("size").notNull().default(0),
  pushedAt: timestamp("pushed_at"),
  fingerprint: text("fingerprint").notNull().default(""),
  score: integer("score").notNull().default(0),
  scoreParts: text("score_parts", { mode: "json" }).$type<Record<string, number>>().notNull().default({}),
  status: text("status").notNull().default("watch"),
  readme: text("readme").notNull().default(""),
  deepScanned: integer("deep_scanned", { mode: "boolean" }).notNull().default(false),
  firstSeenAt: timestamp("first_seen_at").notNull().default(sql`(unixepoch() * 1000)`),
  updatedAt: timestamp("updated_at").notNull().default(sql`(unixepoch() * 1000)`),
  checkedAt: timestamp("checked_at").notNull().default(sql`(unixepoch() * 1000)`),
});

/** Change feed: what is new / updated since the last time we looked. */
export const sourceEvents = sqliteTable("source_events", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  source: text("source").notNull(),
  type: text("type").notNull(),
  summary: text("summary").notNull(),
  at: timestamp("at").notNull().default(sql`(unixepoch() * 1000)`),
});

export const syncRuns = sqliteTable("sync_runs", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  trigger: text("trigger").notNull().default("manual"),
  startedAt: timestamp("started_at").notNull().default(sql`(unixepoch() * 1000)`),
  finishedAt: timestamp("finished_at"),
  status: text("status").notNull().default("running"),
  total: integer("total").notNull().default(0),
  changed: integer("changed").notNull().default(0),
  scanned: integer("scanned").notNull().default(0),
  error: text("error"),
  rateRemaining: integer("rate_remaining"),
  rateResetAt: timestamp("rate_reset_at"),
});

/** Manual choice of the "champion" implementation for a capability slot. */
export const capabilityPins = sqliteTable("capability_pins", {
  capability: text("capability").primaryKey(),
  source: text("source").notNull(),
  pinnedAt: timestamp("pinned_at").notNull().default(sql`(unixepoch() * 1000)`),
});

/** Workspaces (layouts) and projects (node graphs) share one table. */
export const webhookDeliveries = sqliteTable("webhook_deliveries", {
  deliveryId: text("delivery_id").primaryKey(),
  receivedAt: timestamp("received_at").notNull().default(sql`(unixepoch() * 1000)`),
});

export const savedDocs = sqliteTable(
  "saved_docs",
  {
    kind: text("kind").notNull(),
    id: text("id").notNull(),
    name: text("name").notNull(),
    data: text("data", { mode: "json" }).$type<unknown>().notNull(),
    updatedAt: timestamp("updated_at").notNull().default(sql`(unixepoch() * 1000)`),
  },
  (table) => [primaryKey({ columns: [table.kind, table.id] })],
);
