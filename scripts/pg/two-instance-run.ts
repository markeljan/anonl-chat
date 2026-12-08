#!/usr/bin/env bun
/**
 * End-to-end check of the Scout log shared through one database by two app instances.
 *
 * Starts a throwaway Postgres cluster, the local Neon HTTP bridge, and two `next start` servers
 * (from an existing `next build`) that share the database through the app's real Neon driver.
 * Then calls GET /api/scout/tick on both, at once and alternately, for ROUNDS rounds spaced past
 * the 60s cache, and reads MCP `anonl_scout_log` on both after each round. Prints counts only.
 *
 * Usage: COINGECKO_API_KEY=... bun --no-env-file scripts/pg/two-instance-run.ts [rounds]
 * APP_PORTS=3761,3762 pins the two app servers' ports (default: free loopback ports).
 * Without a key the scans are the saved sample and nothing advances (still a valid wiring check).
 * Never reads .env files; never uses DATABASE_URL from the environment; prints no secrets.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import pg from "pg";
import { allocateLoopbackPort, stopServer, waitForServer } from "../keyless-server";
import { startNeonHttpBridge } from "./neon-http-bridge";
import { startThrowawayCluster } from "./throwaway-cluster";

const ROUNDS = Number(process.argv[2] ?? 6);
const GAP_MS = 65_000;
const cronSecret = randomBytes(24).toString("hex");
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

interface TickFollowUp { status: string; coingeckoCalls: number; storeWrites?: number }
interface TickMode { mode: string; status: string; added: number; events: number; scansCompared: number; dataFreshness: string; storageBackend: string }

const cluster = await startThrowawayCluster();
const bridge = await startNeonHttpBridge(await allocateLoopbackPort());
const servers: ChildProcess[] = [];
const db = new pg.Pool({ connectionString: cluster.url, max: 2 });

const fixedPorts = (process.env.APP_PORTS ?? "").split(",").map(Number).filter((p) => Number.isInteger(p) && p > 0);

async function startServer(): Promise<string> {
  const port = fixedPorts.shift() ?? (await allocateLoopbackPort());
  const env: Record<string, string> = {
    PATH: process.env.PATH ?? "",
    HOME: process.env.HOME ?? "",
    NODE_ENV: "production",
    PORT: String(port),
    DATABASE_URL: cluster.url.replace("anonl@", "anonl:local@"),
    NEON_LOCAL_FETCH_ENDPOINT: bridge.url,
    CRON_SECRET: cronSecret,
  };
  if (process.env.COINGECKO_API_KEY) env.COINGECKO_API_KEY = process.env.COINGECKO_API_KEY;
  const child: ChildProcess = spawn("node_modules/.bin/next", ["start", "-p", String(port), "-H", "localhost"], { env: env as unknown as NodeJS.ProcessEnv, stdio: ["ignore", "pipe", "pipe"] });
  servers.push(child);
  const log: string[] = [];
  child.stdout?.on("data", (d: Buffer) => log.push(d.toString()));
  child.stderr?.on("data", (d: Buffer) => log.push(d.toString()));
  const base = `http://localhost:${port}`;
  await waitForServer(base, child, log);
  return base;
}

async function tick(base: string): Promise<{ status: number; modes: TickMode[]; followUp?: TickFollowUp }> {
  const res = await fetch(`${base}/api/scout/tick`, { headers: { authorization: `Bearer ${cronSecret}` } });
  const body = (await res.json()) as { modes?: TickMode[]; followUp?: TickFollowUp };
  return { status: res.status, modes: body.modes ?? [], followUp: body.followUp };
}

async function mcp(base: string, mode: string) {
  const res = await fetch(`${base}/api/mcp`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "anonl_scout_log", arguments: { mode } } }),
  });
  const r = ((await res.json()) as { result: { structuredContent: Record<string, unknown> } }).result.structuredContent;
  return { storageBackend: r.storageBackend, watchingSince: r.watchingSince, scansCompared: r.scansCompared, events: (r.events as unknown[]).length, status: r.status, dataFreshness: r.dataFreshness };
}

async function storedRows() {
  const { rows } = await db.query("SELECT mode, version, (feed->>'scansCompared')::int AS scans, jsonb_array_length(feed->'events') AS events, feed->>'watchingSince' AS since FROM anonl_scout_feed ORDER BY mode");
  return rows as Array<{ mode: string; version: number; scans: number; events: number; since: string }>;
}

const advanced: Record<string, number> = { new: 0, trending: 0 };
// The follow-up (newest-pools row only) also bumps the version: once for its claim and once for
// the stored check. Every write is counted from the tick responses, so version stays exact.
const followUpWrites: Record<string, number> = { new: 0, trending: 0 };
const followUpCalls = { multi: 0, checked: 0 };
let failures = 0;
const check = (ok: boolean, what: string) => {
  if (!ok) {
    failures += 1;
    console.log(`  FAIL ${what}`);
  }
};

try {
  const [a, b] = [await startServer(), await startServer()];
  console.log(`two instances up (A ${new URL(a).port}, B ${new URL(b).port}); throwaway Postgres on localhost:${cluster.port}; key ${process.env.COINGECKO_API_KEY ? "set" : "not set"}`);
  const unauth = await fetch(`${a}/api/scout/tick`);
  check(unauth.status === 401, "tick without secret is 401");

  for (let round = 1; round <= ROUNDS; round++) {
    const together = round % 2 === 1;
    const ticks = together ? await Promise.all([tick(a), tick(b)]) : [await tick(a), await tick(b)];
    for (const t of ticks) {
      check(t.status === 200, "tick 200");
      check(typeof t.followUp?.storeWrites === "number", "tick reports followUp.storeWrites");
      followUpWrites.new = (followUpWrites.new ?? 0) + (t.followUp?.storeWrites ?? 0);
      followUpCalls.multi += t.followUp?.coingeckoCalls ?? 0;
      if (t.followUp?.status === "checked") followUpCalls.checked += 1;
      for (const m of t.modes) if (m.status !== "from_store" && m.status !== "not_live") advanced[m.mode] = (advanced[m.mode] ?? 0) + 1;
    }
    const rows = await storedRows();
    const line = (t: { modes: TickMode[]; followUp?: TickFollowUp }) =>
      `follow:${t.followUp?.status}/w${t.followUp?.storeWrites ?? "?"} ` + t.modes.map((m) => `${m.mode}:${m.status}/+${m.added}/sc${m.scansCompared}/${m.storageBackend}`).join(" ");
    console.log(`round ${round} (${together ? "at once" : "A then B"}): A ${line(ticks[0]!)} | B ${line(ticks[1]!)}`);
    for (const mode of ["new", "trending"]) {
      const [ma, mb] = await Promise.all([mcp(a, mode), mcp(b, mode)]);
      const stored = rows.find((r) => r.mode === mode);
      const rowSummary = stored ? `v${stored.version} sc${stored.scans} events ${stored.events}` : "none";
      console.log(`  ${mode}: MCP A sc${ma.scansCompared} B sc${mb.scansCompared} · backend ${ma.storageBackend}/${mb.storageBackend} · same watchingSince ${ma.watchingSince === mb.watchingSince} · row ${rowSummary} · advances so far ${advanced[mode]} · follow-up writes ${followUpWrites[mode]}`);
      check(ma.storageBackend === "postgres" && mb.storageBackend === "postgres", `${mode} storageBackend postgres on both`);
      if (advanced[mode] === 0) {
        check(stored === undefined, `${mode} no row written without live scans`);
        check(ma.watchingSince === null && mb.watchingSince === null, `${mode} watchingSince null before live scans`);
        check(ma.scansCompared === 0 && mb.scansCompared === 0, `${mode} scansCompared 0 before live scans`);
      } else {
        check(ma.watchingSince === mb.watchingSince && ma.watchingSince === stored?.since, `${mode} same watchingSince`);
        check(stored?.scans === advanced[mode], `${mode} row scansCompared == advances`);
        check(stored?.version === (advanced[mode] ?? 0) + (followUpWrites[mode] ?? 0), `${mode} row version == advances + follow-up writes (claims + stored checks)`);
      }
    }
    if (round < ROUNDS) await sleep(GAP_MS);
  }
  const final = await storedRows();
  const finalSummary = final.length ? final.map((r) => `${r.mode} v${r.version} scansCompared ${r.scans} events ${r.events}`).join("; ") : "none";
  check(followUpCalls.checked <= followUpCalls.multi, "every stored check made its own pools/multi call");
  check(followUpWrites.new === 2 * followUpCalls.checked + (followUpCalls.multi - followUpCalls.checked), "follow-up writes == 2 per stored check + 1 per failed claimed call");
  console.log(`final rows: ${finalSummary}; follow-ups checked ${followUpCalls.checked}, pools/multi calls ${followUpCalls.multi}, follow-up writes ${followUpWrites.new}; bridge queries ${bridge.queries()}; failures ${failures}`);
} finally {
  await Promise.all(servers.map((s) => stopServer(s)));
  await db.end();
  await bridge.stop();
  cluster.stop();
  console.log("servers, bridge and cluster stopped; cluster directory deleted");
}
process.exit(failures === 0 ? 0 : 1);
