/**
 * A minimal local stand-in for Neon's HTTP SQL endpoint, in front of a throwaway Postgres, so the
 * app's real Neon serverless driver (`neon()`) can run against it. The app reaches it only when
 * NEON_LOCAL_FETCH_ENDPOINT is a loopback URL (see src/lib/db/neon.ts).
 *
 * Implements what `neon()` sends for single queries: POST JSON { query, params } with the
 * Neon-Connection-String header; answers { fields: [{ name, dataTypeID }], rows (arrays of raw
 * text), command, rowCount }, or HTTP 400 { message, code } on a Postgres error. Batched
 * transactions are not implemented. Connection strings must be loopback.
 */
import { createServer, type Server } from "node:http";
import pg from "pg";
import { assertLoopbackPostgresUrl } from "./loopback";

const RAW_TEXT = { getTypeParser: () => (value: string) => value };

export async function startNeonHttpBridge(port: number): Promise<{ url: string; stop: () => Promise<void>; queries: () => number }> {
  const pools = new Map<string, pg.Pool>();
  let count = 0;
  const poolFor = (connectionString: string) => {
    const safe = assertLoopbackPostgresUrl(connectionString.split("?")[0]);
    let pool = pools.get(safe);
    if (!pool) {
      pool = new pg.Pool({ connectionString: safe, max: 8 });
      pools.set(safe, pool);
    }
    return pool;
  };
  const server: Server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", async () => {
      const send = (status: number, body: unknown) => {
        res.writeHead(status, { "content-type": "application/json" });
        res.end(JSON.stringify(body));
      };
      try {
        if (req.method !== "POST" || !req.url?.startsWith("/sql")) return send(404, { message: "not found" });
        const body = JSON.parse(Buffer.concat(chunks).toString("utf8")) as { query?: string; params?: unknown[]; queries?: unknown };
        if (typeof body.query !== "string") return send(400, { message: "batched queries are not supported by this bridge" });
        const connection = String(req.headers["neon-connection-string"] ?? "");
        count += 1;
        const result = await poolFor(connection).query({ text: body.query, values: body.params ?? [], rowMode: "array", types: RAW_TEXT });
        send(200, {
          fields: result.fields.map((f) => ({ name: f.name, dataTypeID: f.dataTypeID })),
          rows: result.rows,
          command: result.command,
          rowCount: result.rowCount,
          rowAsArray: true,
        });
      } catch (err) {
        const e = err as { message?: string; code?: string; severity?: string; detail?: string };
        send(400, { message: e.message ?? "query failed", code: e.code, severity: e.severity, detail: e.detail });
      }
    });
  });
  await new Promise<void>((resolve) => server.listen(port, "127.0.0.1", resolve));
  return {
    url: `http://127.0.0.1:${port}/sql`,
    queries: () => count,
    stop: async () => {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await Promise.all([...pools.values()].map((p) => p.end()));
    },
  };
}
