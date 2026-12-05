import "server-only";
import { neon } from "@neondatabase/serverless";

/**
 * Shared Neon access for stores that persist to Postgres with an in-memory fallback
 * (agent registry, Raw Bin). Same pattern as src/lib/launchpad/store.ts: a `neon()` HTTP client
 * built from DATABASE_URL and an idempotent CREATE TABLE IF NOT EXISTS bootstrap.
 *
 * Callers wrap every use in try/catch and fall back to memory. Nothing here logs: neither the
 * connection string nor any query parameter may reach logs.
 */

export type StorageBackend = "neon_postgres" | "memory";

/** Minimal tagged-template surface of `neon()`; lets tests inject a mock client. */
export type SqlClient = (
  strings: TemplateStringsArray,
  ...values: unknown[]
) => Promise<Record<string, unknown>[]>;

let clientFactoryOverride: ((databaseUrl: string) => SqlClient) | null = null;
const tables = new Map<string, { client: SqlClient; ready: Promise<void> }>();

/**
 * True under `bun test` (NODE_ENV=test) when no mock factory is injected. bun test auto-loads
 * .env.local, which may hold a real (even production) DATABASE_URL: tests must never reach it.
 */
export function isRealDatabaseBlockedForTests(): boolean {
  return process.env.NODE_ENV === "test" && clientFactoryOverride === null;
}

export function getValidDatabaseUrl(): string | null {
  const url = process.env.DATABASE_URL?.trim();
  if (!url) return null;
  if (!url.startsWith("postgres://") && !url.startsWith("postgresql://")) {
    return null;
  }
  return url;
}

function createClient(databaseUrl: string): SqlClient {
  if (clientFactoryOverride) return clientFactoryOverride(databaseUrl);
  return neon(databaseUrl) as unknown as SqlClient;
}

/**
 * Returns a client whose table bootstrap for `table` has completed, or null when no database is
 * configured. Bootstrap runs once per isolate per table; a failed bootstrap rejects (callers
 * fall back) and is retried on the next call instead of being cached.
 */
export async function getReadySqlClient(
  table: string,
  bootstrap: (sql: SqlClient) => Promise<void>,
): Promise<SqlClient | null> {
  // Under test, only an injected mock client is ever used; otherwise behave as if unset.
  if (isRealDatabaseBlockedForTests()) return null;
  const databaseUrl = getValidDatabaseUrl();
  if (!databaseUrl) return null;
  let entry = tables.get(table);
  if (!entry) {
    const client = createClient(databaseUrl);
    const ready = bootstrap(client);
    const created = { client, ready };
    entry = created;
    tables.set(table, created);
    ready.catch(() => {
      if (tables.get(table) === created) tables.delete(table);
    });
  }
  await entry.ready;
  return entry.client;
}

/** Test seam: inject a mock SQL client factory (null restores `neon()`). Clears bootstrap state. */
export function setSqlClientFactoryForTests(factory: ((databaseUrl: string) => SqlClient) | null): void {
  clientFactoryOverride = factory;
  tables.clear();
}
