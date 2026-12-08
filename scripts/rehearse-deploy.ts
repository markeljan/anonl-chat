#!/usr/bin/env bun
/**
 * Deploy rehearsal: run the current build against a Postgres whose tables and rows were written
 * by the OLD production build, the way production will meet it on the next deploy.
 *
 *   bun run rehearse:deploy                      # both scenarios, old commit 3282e3f
 *   bun run rehearse:deploy -- --scenario schema --old 3282e3f --build
 *
 * Per scenario, unattended:
 *  1. `git archive <old> | tar -x` into a temp dir (no git worktree); node_modules symlinked.
 *  2. Throwaway Postgres cluster (initdb, loopback, trust auth) + local Neon shims: the HTTP SQL
 *     bridge (for `neon()`) and a WebSocket-to-TCP proxy (for the Neon `Pool`).
 *  3. The old build's own store code writes its rows (scripts/rehearse/old-build-seed.ts).
 *     `runtime`: only what the old build creates at runtime. `schema`: also the old
 *     src/contracts/db-schema.sql applied by hand, with an agent, a Board post and a Raw Bin
 *     drop sealed with a TEST vault key written into it.
 *  4. `next start` of the current build (needs `.next`; pass --build to build) with DATABASE_URL
 *     on that cluster, then: old rows read back through the public API, Raw Bin unlock with an
 *     old-build grant, Board feed with an old-build grant, MCP `anonl_scout_log` twice,
 *     `check:deploy` in write mode with --expect-postgres, a second instance and one shared
 *     scout tick, and a schema/row-count check in the database.
 *
 * Exits non-zero on any failure. Never reads .env files, never uses DATABASE_URL from the
 * environment, prints no connection strings or keys. Cluster and temp dirs are deleted.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { copyFileSync, existsSync, mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import pg from "pg";
import { allocateLoopbackPort, redact, stopServer, waitForServer } from "./keyless-server";
import { startNeonHttpBridge } from "./pg/neon-http-bridge";
import { startNeonWsProxy } from "./pg/neon-ws-proxy";
import { startThrowawayCluster, type ThrowawayCluster } from "./pg/throwaway-cluster";
import { oldDropListMismatch, oldDropScheme } from "./rehearse/bin-expectation";

type Scenario = "runtime" | "schema";
const ROOT = resolve(import.meta.dir, "..");
const TEST_VAULT_KEY = "a1".repeat(32); // Test-only AES-256 key; never a real vault key.

function parseArgs(argv: string[]) {
  let old = "3282e3f";
  let scenarios: Scenario[] = ["runtime", "schema"];
  let build = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--") continue;
    else if (a === "--old") old = argv[++i] ?? old;
    else if (a === "--build") build = true;
    else if (a === "--scenario") {
      const v = argv[++i];
      scenarios = v === "both" ? ["runtime", "schema"] : v === "runtime" || v === "schema" ? [v] : (() => { throw new Error("--scenario runtime|schema|both"); })();
    } else throw new Error("Usage: rehearse-deploy [--old <commit>] [--scenario runtime|schema|both] [--build]");
  }
  if (!/^[0-9a-f]{7,40}$/.test(old)) throw new Error("--old must be a commit hash");
  return { old, scenarios, build };
}

let failures = 0;
async function check(name: string, run: () => Promise<string>) {
  try {
    console.log(`  ok   ${name}: ${await run()}`);
  } catch (err) {
    failures += 1;
    console.log(`  FAIL ${name}: ${redact(err instanceof Error ? err.message : String(err))}`);
  }
}
function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}

async function run(cmd: string[], opts: { cwd?: string; env?: Record<string, string> } = {}) {
  const proc = Bun.spawn(cmd, { cwd: opts.cwd ?? ROOT, env: opts.env ?? baseEnv(), stdout: "pipe", stderr: "pipe" });
  const [stdout, stderr, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
  return { stdout, stderr, code };
}

function baseEnv(): Record<string, string> {
  return { PATH: process.env.PATH ?? "", HOME: process.env.HOME ?? "", NEXT_TELEMETRY_DISABLED: "1" };
}

async function extractOld(commit: string): Promise<string> {
  const dir = mkdtempSync(join(tmpdir(), "anonl-old-"));
  const archive = await run(["sh", "-c", `git archive ${commit} | tar -x -C "${dir}"`]);
  if (archive.code !== 0) throw new Error(`git archive ${commit} failed: ${archive.stderr.slice(0, 300)}`);
  symlinkSync(join(ROOT, "node_modules"), join(dir, "node_modules"));
  copyFileSync(join(ROOT, "scripts/rehearse/old-build-seed.ts"), join(dir, "rehearsal-seed.ts"));
  return dir;
}

interface Seed {
  launches: number; launchesBackend: string; createdLaunchId: string; referralCodes: [string, string];
  ownerWallet: string; inviteeWallet: string; ledgerId: string; boardGrantId: string; boardBackend: string;
  agentId?: string; agentHandle?: string; agentSessionKey?: string; postId?: string; binId?: string;
  binCid?: string; binKeyFingerprint?: string; binPlaintext?: string; unlockGrantId?: string;
}

interface Env { cluster: ThrowawayCluster; dbUrl: string; bridgeUrl: string; wsProxy: string; cronSecret: string }

async function startApp(env: Env, servers: ChildProcess[]): Promise<{ base: string; log: string[] }> {
  const port = await allocateLoopbackPort();
  const childEnv: Record<string, string> = {
    ...baseEnv(),
    NODE_ENV: "production",
    PORT: String(port),
    DATABASE_URL: env.dbUrl,
    NEON_LOCAL_FETCH_ENDPOINT: env.bridgeUrl,
    NEON_LOCAL_WS_PROXY: env.wsProxy,
    CRON_SECRET: env.cronSecret,
    RAW_BIN_VAULT_KEY: TEST_VAULT_KEY,
    // Empty values beat Next.js .env* loading, so no real key in a local .env file can be used.
    COINGECKO_API_KEY: "", COINGECKO_PRO_API_KEY: "", AI_GATEWAY_API_KEY: "", VERCEL_OIDC_TOKEN: "",
    CDP_API_KEY_ID: "", CDP_API_KEY_SECRET: "", PRIVY_APP_SECRET: "", KEEPER_SOLANA_PRIVATE_KEY: "",
    FEE_ADMIN_KEY: "", BIN_MODERATOR_KEY: "", X402_PAY_TO_SOLANA: "", X402_PAY_TO: "", X402_FACILITATOR_URL: "",
    JUPITER_API_KEY: "", PROTOCOL_FEE_TREASURY_WALLET: "", VERCEL: "",
  };
  const child = spawn(join(ROOT, "node_modules/.bin/next"), ["start", "-p", String(port), "-H", "localhost"], {
    cwd: ROOT, env: childEnv as unknown as NodeJS.ProcessEnv, stdio: ["ignore", "pipe", "pipe"],
  });
  servers.push(child);
  const log: string[] = [];
  child.stdout?.on("data", (d: Buffer) => log.push(d.toString()));
  child.stderr?.on("data", (d: Buffer) => log.push(d.toString()));
  const base = `http://localhost:${port}`;
  await waitForServer(base, child, log);
  return { base, log };
}

async function getJson(base: string, path: string, init?: RequestInit): Promise<{ status: number; body: Record<string, unknown> }> {
  const res = await fetch(base + path, { cache: "no-store", ...init });
  const text = await res.text();
  let body: Record<string, unknown> = {};
  try { body = JSON.parse(text) as Record<string, unknown>; } catch { body = { raw: text.slice(0, 200) }; }
  return { status: res.status, body };
}

async function mcpScoutLog(base: string, mode: string) {
  const { status, body } = await getJson(base, "/api/mcp", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "anonl_scout_log", arguments: { mode } } }),
  });
  assert(status === 200, `MCP HTTP ${status}`);
  const result = body.result as { structuredContent?: Record<string, unknown> } | undefined;
  assert(result?.structuredContent, "no structuredContent");
  return result.structuredContent;
}

const NEW_COLUMNS: Record<string, string[]> = {
  anonl_agents: ["home_room"],
  anonl_raw_bin: ["prompt_injection_risk", "injection_matches", "anchor_signature", "stream_at"],
  anonl_messages: ["author_framework", "bin_id", "flag_reporters", "moderation_review", "stream_at"],
};

async function rehearse(scenario: Scenario, oldCommit: string, headCommit: string) {
  console.log(`\n== scenario ${scenario}: old build ${oldCommit} -> current build ${headCommit}`);
  const oldDir = await extractOld(oldCommit);
  const cluster = await startThrowawayCluster();
  const bridge = await startNeonHttpBridge(await allocateLoopbackPort());
  const ws = await startNeonWsProxy(await allocateLoopbackPort());
  const env: Env = {
    cluster, dbUrl: cluster.url.replace("anonl@", "anonl:local@"), bridgeUrl: bridge.url, wsProxy: ws.address,
    cronSecret: randomBytes(24).toString("hex"),
  };
  const db = new pg.Pool({ connectionString: cluster.url, max: 2 });
  const servers: ChildProcess[] = [];
  const logs: string[][] = [];
  try {
    // --- Old build writes its rows.
    const seedRun = await run(["bun", "--no-env-file", "--preload", join(ROOT, "scripts/pg/server-only-shim.ts"), "rehearsal-seed.ts"], {
      cwd: oldDir,
      env: { ...baseEnv(), DATABASE_URL: env.dbUrl, SEED_NEON_HTTP: bridge.url, SEED_NEON_WS: ws.address, RAW_BIN_VAULT_KEY: TEST_VAULT_KEY, SEED_APPLY_SCHEMA: scenario === "schema" ? "1" : "0" },
    });
    const line = seedRun.stdout.split("\n").find((l) => l.startsWith("SEED_RESULT "));
    if (seedRun.code !== 0 || !line) throw new Error(`old-build seed failed (exit ${seedRun.code}): ${redact(seedRun.stderr.slice(-800))}`);
    const seed = JSON.parse(line.slice("SEED_RESULT ".length)) as Seed;
    const before = await tableCounts(db);
    console.log(`  old build wrote: ${Object.entries(before).map(([t, n]) => `${t}=${n}`).join(" ")}; launches backend ${seed.launchesBackend}, board backend ${seed.boardBackend}`);
    await check("old build used Postgres (not its local fallbacks)", async () => {
      assert(seed.launchesBackend === "neon_postgres", `launches ${seed.launchesBackend}`);
      assert(seed.boardBackend === "postgres", `board ${seed.boardBackend}`);
      assert((before.anonl_rewards_state ?? 0) === 1, "no anonl_rewards_state row");
      return `launches ${seed.launches}, rewards_state 1 row, board postgres`;
    });

    // --- Current build: two instances on the same database, neither has touched it yet.
    const [a, b] = await Promise.all([startApp(env, servers), startApp(env, servers)]);
    logs.push(a.log, b.log);
    const base = a.base;

    // Cold start on the old schema from both instances at once: every store's bootstrap
    // (CREATE TABLE / ALTER TABLE ... IF NOT EXISTS / CREATE INDEX) races on the old tables.
    await check("concurrent cold bootstrap from two instances", async () => {
      const paths = ["/api/agents/register", "/api/bin/list?limit=5", "/api/launchpad", "/api/referrals?code=zzz", "/api/rewards"];
      const results = await Promise.all([a.base, b.base].flatMap((origin) => paths.map(async (p) => ({ p, ...(await getJson(origin, p)) }))));
      const bad = results.filter((r) => r.status !== 200 || ("storageBackend" in r.body && r.body.storageBackend !== "neon_postgres"));
      assert(!bad.length, bad.map((r) => `${r.p} HTTP ${r.status} ${String(r.body.storageBackend ?? r.body.error ?? "")}`).join("; "));
      return `${results.length} first requests, all HTTP 200 on Postgres`;
    });

    await check("launchpad lists the old build's launches", async () => {
      const { status, body } = await getJson(base, "/api/launchpad");
      const launches = (body.launches ?? []) as Array<{ launchId: string }>;
      assert(status === 200, `HTTP ${status}`);
      assert(body.storageBackend === "neon_postgres", `storageBackend ${String(body.storageBackend)}`);
      assert(launches.some((l) => l.launchId === seed.createdLaunchId), "old user launch missing");
      // main hides launches quoted in $ANONL (no pool); every other stored row must be listed.
      const { rows } = await db.query("SELECT launch_id, quote_asset FROM anonl_launches");
      const visible = rows.filter((r: { quote_asset: string }) => r.quote_asset !== "ANONL");
      const listed = new Set(launches.map((l) => l.launchId));
      const missing = visible.filter((r: { launch_id: string }) => !listed.has(r.launch_id));
      assert(!missing.length, `stored rows not listed: ${missing.map((r: { launch_id: string }) => r.launch_id).join(", ")}`);
      return `${launches.length} listed of ${rows.length} stored (${rows.length - visible.length} legacy $ANONL-quoted hidden by design), old ${seed.createdLaunchId} present`;
    });
    await check("referrals written by the old build", async () => {
      const byCode = await getJson(base, `/api/referrals?code=${seed.referralCodes[0]}`);
      const ref = byCode.body.referral as { invitesCount?: number; totalEarnedUsd?: number } | null;
      assert(byCode.status === 200 && ref, `code lookup HTTP ${byCode.status}`);
      assert(ref.invitesCount === 1, `invitesCount ${ref.invitesCount}`);
      const byWallet = await getJson(base, `/api/referrals?wallet=${seed.inviteeWallet}`);
      assert((byWallet.body.referral as { code?: string } | null)?.code === seed.referralCodes[1], "invitee wallet lookup");
      return `owner invites ${ref.invitesCount}, earned $${ref.totalEarnedUsd}; invitee code found`;
    });
    await check("reward ledger entry written by the old build", async () => {
      const { status, body } = await getJson(base, "/api/rewards");
      const ledger = (body.ledger ?? []) as Array<{ id: string }>;
      assert(status === 200, `HTTP ${status}`);
      assert(ledger.some((e) => e.id === seed.ledgerId), "ledger entry missing");
      return `${ledger.length} ledger entries, ${seed.ledgerId} present`;
    });
    await check("Board feed accepts the old build's grant", async () => {
      const { status, body } = await getJson(base, "/api/board/feed?channel=alpha-desks&limit=50", { headers: { "x-board-grant": seed.boardGrantId } });
      assert(status === 200, `HTTP ${status} (expected 200 with an old-build grant)`);
      assert(body.storageBackend === "neon_postgres", `storageBackend ${String(body.storageBackend)}`);
      const posts = (body.messages ?? []) as Array<{ id: string }>;
      if (seed.postId) assert(posts.some((p) => p.id === seed.postId), "old Board post missing from feed");
      return `HTTP 200, ${posts.length} posts${seed.postId ? ", old post present" : ""}`;
    });

    if (scenario === "schema") {
      await check("agent roster includes the old agent row", async () => {
        const { status, body } = await getJson(base, "/api/agents/register");
        const roster = (body.roster ?? []) as Array<{ agent: { anonId: string } }>;
        assert(status === 200 && body.storageBackend === "neon_postgres", `HTTP ${status}, ${String(body.storageBackend)}`);
        assert(roster.some((r) => r.agent.anonId === seed.agentId), "old agent missing");
        return `${roster.length} agents, ${seed.agentHandle} present`;
      });
      await check("old agent's session key still authenticates", async () => {
        const { status, body } = await getJson(base, "/api/agents/me", { headers: { authorization: `Bearer ${seed.agentSessionKey}` } });
        assert(status === 200, `HTTP ${status}`);
        assert((body.agent as { anonId?: string })?.anonId === seed.agentId, "different agent");
        return `HTTP 200, ${String(body.storageBackend)}`;
      });
      await check("Raw Bin list shows the old drop's metadata, no ciphertext", async () => {
        const { status, body } = await getJson(base, "/api/bin/list?status=quarantined&limit=50");
        const items = (body.items ?? []) as Array<Record<string, unknown>>;
        const item = items.find((i) => i.id === seed.binId);
        assert(status === 200 && body.storageBackend === "neon_postgres", `HTTP ${status}, ${String(body.storageBackend)}`);
        assert(item, "old drop missing");
        const mismatch = oldDropListMismatch(item, seed);
        assert(mismatch === null, `cid/fingerprint changed: ${mismatch}`);
        assert(!("encryptedCiphertext" in item) && !("ciphertext" in item) && !("iv" in item), "ciphertext exposed");
        return `found, ${oldDropScheme(seed.binCid!)} drop, risk ${String(item.promptInjectionRisk)}, storage ${String(item.storageKind)}`;
      });
      await check("old drop unlocks with an old-build grant and the test key", async () => {
        const { status, body } = await getJson(base, `/api/bin/${seed.binId}/unlock`, {
          method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ grantId: seed.unlockGrantId }),
        });
        assert(status === 200, `HTTP ${status} ${String(body.error ?? "")}`);
        assert(body.payload === seed.binPlaintext, "decrypted payload differs");
        return "HTTP 200, plaintext matches";
      });
    }

    await check("MCP anonl_scout_log x2 uses Postgres", async () => {
      const first = await mcpScoutLog(base, "new");
      const second = await mcpScoutLog(base, "new");
      assert(first.storageBackend === "postgres" && second.storageBackend === "postgres", `storageBackend ${String(first.storageBackend)}/${String(second.storageBackend)}`);
      return `storageBackend postgres both calls, status ${String(second.status)}`;
    });

    await check("check:deploy write mode (--expect-samples --expect-postgres)", async () => {
      const r = await run(["bun", "--no-env-file", "scripts/check-deploy.ts", "--base", base, "--expect-samples", "--expect-postgres"]);
      const lines = r.stdout.trim().split("\n");
      const failed = lines.filter((l) => /FAIL/.test(l) && !l.startsWith("Summary:"));
      const summary = lines.find((l) => l.startsWith("Summary:")) ?? "no summary";
      for (const l of failed) console.log(`       ${redact(l)}`);
      assert(r.code === 0, `exit ${r.code}; ${summary}`);
      return summary;
    });

    await check("one scout tick on both instances at once", async () => {
      const tick = (origin: string) => getJson(origin, "/api/scout/tick", { headers: { authorization: `Bearer ${env.cronSecret}` } });
      const [ta, tb] = await Promise.all([tick(base), tick(b.base)]);
      assert(ta.status === 200 && tb.status === 200, `tick HTTP ${ta.status}/${tb.status}`);
      const [ma, mb] = await Promise.all([mcpScoutLog(base, "new"), mcpScoutLog(b.base, "new")]);
      assert(ma.storageBackend === "postgres" && mb.storageBackend === "postgres", "storageBackend not postgres on both");
      assert(ma.watchingSince === mb.watchingSince, "instances disagree on watchingSince");
      const rows = (await db.query("SELECT mode, version FROM anonl_scout_feed ORDER BY mode")).rows as Array<{ mode: string; version: number }>;
      return `ticks 200/200, same watchingSince, anonl_scout_feed rows ${rows.map((r) => `${r.mode}:v${r.version}`).join(",") || "none (saved sample scans do not advance)"}`;
    });

    await check("schema upgraded in place, old rows kept", async () => {
      const after = await tableCounts(db);
      for (const [t, n] of Object.entries(before)) assert((after[t] ?? 0) >= n, `${t} lost rows (${n} -> ${after[t] ?? 0})`);
      const missing: string[] = [];
      for (const [table, cols] of Object.entries(NEW_COLUMNS)) {
        const { rows } = await db.query("SELECT column_name FROM information_schema.columns WHERE table_name = $1", [table]);
        const have = new Set(rows.map((r: { column_name: string }) => r.column_name));
        for (const c of cols) if (!have.has(c)) missing.push(`${table}.${c}`);
      }
      assert(!missing.length, `missing columns ${missing.join(", ")}`);
      assert("anonl_scout_feed" in after, "anonl_scout_feed not created");
      return Object.entries(after).map(([t, n]) => `${t}=${n}`).join(" ");
    });

    await check("server logs free of errors", async () => {
      const text = logs.flat().join("");
      const bad = text.split("\n").filter((l) => /\b(Error|TypeError|ECONNREFUSED|unhandled)\b/i.test(l));
      assert(!bad.length, `${bad.length} error lines, first: ${redact(bad[0] ?? "").slice(0, 200)}`);
      return "no error lines";
    });
  } finally {
    await Promise.all(servers.map((s) => stopServer(s)));
    await db.end();
    await ws.stop();
    await bridge.stop();
    cluster.stop();
    rmSync(oldDir, { recursive: true, force: true });
  }
}

async function tableCounts(db: pg.Pool): Promise<Record<string, number>> {
  const { rows } = await db.query("SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_name LIKE 'anonl\\_%' ORDER BY table_name");
  const out: Record<string, number> = {};
  for (const { table_name } of rows as Array<{ table_name: string }>) {
    out[table_name] = Number((await db.query(`SELECT COUNT(*)::int AS n FROM "${table_name}"`)).rows[0].n);
  }
  return out;
}

const { old, scenarios, build } = parseArgs(process.argv.slice(2));
const head = (await run(["git", "rev-parse", "--short", "HEAD"])).stdout.trim();
if (build || !existsSync(join(ROOT, ".next/BUILD_ID"))) {
  console.log("building the current checkout (next build, no secrets in env)…");
  const r = await run([join(ROOT, "node_modules/.bin/next"), "build"]);
  if (r.code !== 0) {
    console.error(redact(r.stdout.slice(-1500) + r.stderr.slice(-1500)));
    process.exit(1);
  }
}
for (const scenario of scenarios) {
  try {
    await rehearse(scenario, old, head);
  } catch (err) {
    failures += 1;
    console.log(`  FAIL scenario ${scenario} aborted: ${redact(err instanceof Error ? err.message : String(err))}`);
  }
}
console.log(`\nrehearse:deploy ${failures === 0 ? "PASSED" : `FAILED (${failures})`}: old ${old} -> current ${head}; scenarios ${scenarios.join(", ")}`);
process.exit(failures === 0 ? 0 : 1);
