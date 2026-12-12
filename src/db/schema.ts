import { boolean, integer, jsonb, pgTable, primaryKey, serial, text, timestamp } from "drizzle-orm/pg-core";

/** Every repository of the organisation we watch. */
export const sources = pgTable("sources", {
  name: text("name").primaryKey(),
  family: text("family").notNull().default(""),
  kind: text("kind").notNull().default("other"),
  isFork: boolean("is_fork").notNull().default(false),
  description: text("description").notNull().default(""),
  language: text("language"),
  stack: jsonb("stack").$type<string[]>().notNull().default([]),
  capabilities: jsonb("capabilities").$type<string[]>().notNull().default([]),
  contract: jsonb("contract").$type<Record<string, unknown> | null>(),
  contractStatus: text("contract_status").notNull().default("none"),
  contentHash: text("content_hash"),
  lastDiff: jsonb("last_diff").$type<{ added: number; removed: number; changed: number; total: number } | null>(),
  homepage: text("homepage"),
  htmlUrl: text("html_url").notNull().default(""),
  defaultBranch: text("default_branch").notNull().default("main"),
  stars: integer("stars").notNull().default(0),
  size: integer("size").notNull().default(0),
  pushedAt: timestamp("pushed_at", { withTimezone: true }),
  fingerprint: text("fingerprint").notNull().default(""),
  score: integer("score").notNull().default(0),
  scoreParts: jsonb("score_parts").$type<Record<string, number>>().notNull().default({}),
  status: text("status").notNull().default("watch"),
  readme: text("readme").notNull().default(""),
  deepScanned: boolean("deep_scanned").notNull().default(false),
  firstSeenAt: timestamp("first_seen_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  checkedAt: timestamp("checked_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Change feed: what is new / updated since the last time we looked. */
export const sourceEvents = pgTable("source_events", {
  id: serial("id").primaryKey(),
  source: text("source").notNull(),
  type: text("type").notNull(),
  summary: text("summary").notNull(),
  at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
});

export const syncRuns = pgTable("sync_runs", {
  id: serial("id").primaryKey(),
  trigger: text("trigger").notNull().default("manual"),
  startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
  finishedAt: timestamp("finished_at", { withTimezone: true }),
  status: text("status").notNull().default("running"),
  total: integer("total").notNull().default(0),
  changed: integer("changed").notNull().default(0),
  scanned: integer("scanned").notNull().default(0),
  error: text("error"),
  rateRemaining: integer("rate_remaining"),
  rateResetAt: timestamp("rate_reset_at", { withTimezone: true }),
});

/** Manual choice of the "champion" implementation for a capability slot. */
export const capabilityPins = pgTable("capability_pins", {
  capability: text("capability").primaryKey(),
  source: text("source").notNull(),
  pinnedAt: timestamp("pinned_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Workspaces (layouts) and projects (node graphs) share one table. */
export const webhookDeliveries = pgTable("webhook_deliveries", {
  deliveryId: text("delivery_id").primaryKey(),
  receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
});

export const savedDocs = pgTable(
  "saved_docs",
  {
    kind: text("kind").notNull(),
    id: text("id").notNull(),
    name: text("name").notNull(),
    data: jsonb("data").$type<unknown>().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.kind, t.id] })],
);
