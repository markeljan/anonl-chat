import "server-only";
import { neon, neonConfig } from "@neondatabase/serverless";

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

/**
 * Postgres codes raised when two sessions run the same `CREATE TABLE IF NOT EXISTS` at once: the
 * loser can hit the catalog's unique index (23505) or see the table appear mid-statement (42P07,
 * 42710). The table exists afterwards, so the bootstrap is simply run again.
 */
const CONCURRENT_CREATE_CODES = new Set(["23505", "42P07", "42710"]);

export function isConcurrentCreateError(err: unknown): boolean {
  const code = typeof err === "object" && err !== null ? (err as { code?: unknown }).code : undefined;
  return typeof code === "string" && CONCURRENT_CREATE_CODES.has(code);
}

/**
 * Local testing only: NEON_LOCAL_FETCH_ENDPOINT points the Neon HTTP driver at a loopback
 * endpoint (scripts/pg/neon-http-bridge.ts in front of a throwaway Postgres). Anything that is not
 * an http(s) URL on localhost / 127.0.0.1 / [::1] is ignored, so it cannot redirect production.
 */
export function localNeonFetchEndpoint(value = process.env.NEON_LOCAL_FETCH_ENDPOINT): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    const loopback = url.hostname === "localhost" || url.hostname === "127.0.0.1" || url.hostname === "[::1]";
    return loopback && (url.protocol === "http:" || url.protocol === "https:") ? url.toString() : null;
  } catch {
    return null;
  }
}

/**
 * Local testing only: NEON_LOCAL_WS_PROXY ("localhost:PORT" or "127.0.0.1:PORT") points the Neon
 * WebSocket `Pool` (used by the rewards store) at a loopback WebSocket-to-TCP proxy
 * (scripts/pg/neon-ws-proxy.ts) in front of a throwaway Postgres. Anything else is ignored.
 */
export function localNeonWsProxy(value = process.env.NEON_LOCAL_WS_PROXY): string | null {
  if (!value || !/^(localhost|127\.0\.0\.1|\[::1\]):\d{1,5}$/.test(value)) return null;
  return value;
}

/** Applies NEON_LOCAL_WS_PROXY to the shared `neonConfig` before a `Pool` is created. No-op otherwise. */
export function applyLocalNeonPoolConfig(value = process.env.NEON_LOCAL_WS_PROXY): boolean {
  const proxy = localNeonWsProxy(value);
  if (!proxy) return false;
  neonConfig.wsProxy = (host, port) => `${proxy}/v1?address=${host}:${port}`;
  neonConfig.useSecureWebSocket = false;
  neonConfig.pipelineConnect = false;
  return true;
}

/** A `neon()` HTTP client that honours the test factory and NEON_LOCAL_FETCH_ENDPOINT. */
export function createSqlClient(databaseUrl: string): SqlClient {
  if (clientFactoryOverride) return clientFactoryOverride(databaseUrl);
  const local = localNeonFetchEndpoint();
  if (local) neonConfig.fetchEndpoint = local;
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
    const client = createSqlClient(databaseUrl);
    const ready = bootstrap(client);
    const created = { client, ready };
    entry = created;
    tables.set(table, created);
    ready.catch((err: unknown) => {
      // A lost CREATE race is retried by the awaiting caller below; anything else is forgotten.
      if (!isConcurrentCreateError(err) && tables.get(table) === created) tables.delete(table);
    });
  }
  try {
    await entry.ready;
  } catch (err) {
    if (!isConcurrentCreateError(err)) throw err;
    // Another instance created the table at the same moment: run the bootstrap once more.
    const failed = entry;
    let retry = tables.get(table);
    if (!retry || retry === failed) {
      const ready = bootstrap(failed.client);
      const created = { client: failed.client, ready };
      retry = created;
      tables.set(table, created);
      ready.catch(() => {
        if (tables.get(table) === created) tables.delete(table);
      });
    }
    await retry.ready;
    return retry.client;
  }
  return entry.client;
}

/** Test seam: inject a mock SQL client factory (null restores `neon()`). Clears bootstrap state. */
export function setSqlClientFactoryForTests(factory: ((databaseUrl: string) => SqlClient) | null): void {
  clientFactoryOverride = factory;
  tables.clear();
}
