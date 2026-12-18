import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { createClient } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";

const databaseUrl = process.env.DATABASE_URL;

/** Database-backed APIs stay optional so CI and offline installs can use the bundled snapshot. */
export function assertDatabaseConfigured(): void {
  if (!databaseUrl) throw new Error("DATABASE_URL is not configured; database-backed features are unavailable");
}

function prepareLocalDatabaseDirectory(url: string | undefined): void {
  if (!url?.startsWith("file:")) return;
  const filename = url.slice("file:".length).split("?")[0];
  if (filename && filename !== ":memory:") mkdirSync(dirname(resolve(filename)), { recursive: true });
}

prepareLocalDatabaseDirectory(databaseUrl);

const globalForDb = globalThis as typeof globalThis & {
  __labsHubSqliteClient?: ReturnType<typeof createClient>;
};

export const client = globalForDb.__labsHubSqliteClient ?? (databaseUrl ? createClient({
  url: databaseUrl,
  authToken: process.env.DATABASE_AUTH_TOKEN,
}) : null);

if (client && process.env.NODE_ENV !== "production") globalForDb.__labsHubSqliteClient = client;

export const db = drizzle(client ?? createClient({ url: "file::memory:" }));
