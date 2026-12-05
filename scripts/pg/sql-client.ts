/**
 * The app's `SqlClient` (tagged template returning rows) over the real `pg` driver, for tests and
 * local runs against a throwaway cluster. Production uses the Neon serverless driver instead.
 */
import pg from "pg";
import type { SqlClient } from "../../src/lib/db/neon";
import { assertLoopbackPostgresUrl } from "./loopback";

export function toParameterizedQuery(strings: TemplateStringsArray, count: number): string {
  let text = strings[0] ?? "";
  for (let i = 0; i < count; i++) text += `$${i + 1}${strings[i + 1] ?? ""}`;
  return text;
}

export function createPgSqlClient(url: string): { sql: SqlClient; end: () => Promise<void> } {
  const pool = new pg.Pool({ connectionString: assertLoopbackPostgresUrl(url), max: 4 });
  const sql: SqlClient = async (strings, ...values) => {
    const result = await pool.query(toParameterizedQuery(strings, values.length), values);
    return result.rows as Record<string, unknown>[];
  };
  return { sql, end: () => pool.end() };
}
