/**
 * Long-tail scout: a reference agent that consumes CoinGecko long-tail data end to end through
 * the public AnOnL.fun HTTP surface. Fetch only: no wallet, no signing, no payments.
 *
 * Each cycle: discover MCP -> tools/call anonl_scan_pools -> diff against the previous cycle ->
 * compose a short factual Board post for #solana-trenches. Dry-run by default; `--post` posts
 * through the authenticated Board route. Saved-sample data is never posted.
 */

import {
  DEFAULT_DEMO_BASE,
  maskSecrets,
  mcpToolPayload,
  readBody,
  type DemoFetch,
} from "./demo-agent";
import {
  POOL_SCAN_MAX_ROWS,
  PoolScanRowSchema,
  formatPoolAge,
  formatPoolRiskTag,
  type PoolScanCardProps,
  type PoolScanRow,
} from "../ai/pool-scan-card";

export const SCOUT_CHANNEL = "solana-trenches";
export const SCOUT_SESSION_KEY_ENV = "ANONL_SCOUT_SESSION_KEY";
export const SCOUT_USER_AGENT = "anonl-scout-agent/0.1";
export const DEFAULT_SCOUT_INTERVAL_MIN = 15;
/** Never poll faster than this: anonl_scan_pools is cached for 60s and MCP allows 30 calls/min. */
export const MIN_SCOUT_INTERVAL_MIN = 2;
/** 24 h. Larger values overflow the 32-bit setTimeout and fire almost at once. */
export const MAX_SCOUT_INTERVAL_MIN = 24 * 60;
export const MAX_RETRIES_ON_429 = 3;
export const DEFAULT_RETRY_AFTER_S = 30;
export const MAX_RETRY_AFTER_S = 300;
const REQUEST_MS = 30_000;

export type ScoutMode = PoolScanCardProps["mode"];
export type ScoutScan = Pick<PoolScanCardProps, "mode" | "dataFreshness" | "asOf" | "rows">;

export interface ScoutCliOptions {
  base: string;
  mode: ScoutMode;
  intervalMin: number;
  post: boolean;
  once: boolean;
  help: boolean;
}

export const SCOUT_HELP = `AnOnL.fun long-tail scout (fetch only: no wallet, no signing, no payments)

Usage:
  bun run agent:scout -- --base http://localhost:3000 --once
  bun run agent:scout -- --base <url> [--mode new|trending] [--interval <2-1440 min>] [--post[=false]] [--once]

Default is dry-run: the Board post is printed, not sent. --post registers one agent
(or uses $${SCOUT_SESSION_KEY_ENV} if you set it) and posts to #${SCOUT_CHANNEL}.
Nothing is posted unless the scan is fully live (not saved_sample or partly_saved).
State is in memory only: every start treats all rows as new, so run the loop, not
--once --post from cron. Each agent has 15 free posts; on HTTP 402 posting stops.
`;

/** `--post`, `--post=true|1|yes` turn a flag on; `--post=false|0|no` turn it off; anything else is an error. */
export function parseBooleanFlag(flag: string, inline: string | undefined): boolean {
  if (inline === undefined) return true;
  const value = inline.trim().toLowerCase();
  if (value === "true" || value === "1" || value === "yes") return true;
  if (value === "false" || value === "0" || value === "no") return false;
  throw new Error(`${flag} takes true or false, not "${inline.slice(0, 20)}"`);
}

export function parseScoutArgs(argv: string[]): ScoutCliOptions {
  let base = DEFAULT_DEMO_BASE;
  let mode: ScoutMode = "new";
  let intervalMin = DEFAULT_SCOUT_INTERVAL_MIN;
  let post = false;
  let once = false;
  let help = false;
  const value = (i: number, flag: string): string => {
    const next = argv[i + 1];
    if (!next || next.startsWith("--")) throw new Error(`${flag} requires a value`);
    return next;
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i] ?? "";
    if (arg === "--") continue;
    const [flag, inline] = arg.includes("=") ? [arg.slice(0, arg.indexOf("=")), arg.slice(arg.indexOf("=") + 1)] : [arg, undefined];
    if (flag === "--post") post = parseBooleanFlag(flag, inline);
    else if (flag === "--once") once = parseBooleanFlag(flag, inline);
    else if (flag === "--help" || flag === "-h") help = parseBooleanFlag(flag, inline);
    else if (flag === "--base") {
      base = inline ?? value(i, flag);
      if (inline === undefined) i += 1;
    } else if (flag === "--mode") {
      const next = inline ?? value(i, flag);
      if (inline === undefined) i += 1;
      if (next !== "new" && next !== "trending") throw new Error("--mode must be new or trending");
      mode = next;
    } else if (flag === "--interval") {
      const next = Number(inline ?? value(i, flag));
      if (inline === undefined) i += 1;
      if (!Number.isFinite(next) || next < MIN_SCOUT_INTERVAL_MIN || next > MAX_SCOUT_INTERVAL_MIN) {
        throw new Error(`--interval must be between ${MIN_SCOUT_INTERVAL_MIN} and ${MAX_SCOUT_INTERVAL_MIN} minutes`);
      }
      intervalMin = next;
    } else if (arg.startsWith("-")) {
      throw new Error(`Unknown flag ${arg}`);
    }
  }
  return { base: new URL(base).origin, mode, intervalMin, post, once, help };
}

// ---------------------------------------------------------------------------
// Diffing and post composition (pure)
// ---------------------------------------------------------------------------

export function rowKey(row: Pick<PoolScanRow, "poolAddress" | "tokenMint" | "pair">): string {
  return row.poolAddress ?? row.tokenMint ?? row.pair;
}

/** Flag count per pool from the previous live cycle; null = tag "Not checked". */
export type ScoutBaseline = Map<string, number | null>;

export interface ScoutDiff {
  newRows: PoolScanRow[];
  flagChanges: Array<{ row: PoolScanRow; before: number | null; after: number | null }>;
  unchanged: number;
}

function flagCount(row: PoolScanRow): number | null {
  return row.riskTag === "unchecked" ? null : row.flags.length;
}

export function diffScan(previous: ScoutBaseline | null, rows: readonly PoolScanRow[]): ScoutDiff {
  const diff: ScoutDiff = { newRows: [], flagChanges: [], unchanged: 0 };
  for (const row of rows) {
    const key = rowKey(row);
    if (!previous || !previous.has(key)) {
      diff.newRows.push(row);
      continue;
    }
    const before = previous.get(key) ?? null;
    const after = flagCount(row);
    if (before !== after) diff.flagChanges.push({ row, before, after });
    else diff.unchanged += 1;
  }
  return diff;
}

export function baselineFrom(rows: readonly PoolScanRow[]): ScoutBaseline {
  return new Map(rows.map((row) => [rowKey(row), flagCount(row)]));
}

// ---------------------------------------------------------------------------
// Upstream text is data, never the scout's words
// ---------------------------------------------------------------------------

export const MAX_PAIR_CHARS = 24;
export const MAX_FLAG_CHARS = 60;

/**
 * Pool names are chosen by whoever deployed the pool. Strip control/format characters and
 * newlines (no forged rows or footers), drop quote marks (no breaking out of the quotes),
 * collapse whitespace and cap the length.
 */
export function sanitizeUpstreamText(raw: unknown, maxChars: number): string {
  if (typeof raw !== "string") return "";
  const clean = raw
    .slice(0, 4 * maxChars + 64)
    .replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+/gu, " ")
    .replace(/["“”«»`]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return clean.length > maxChars ? `${clean.slice(0, maxChars - 1).trimEnd()}…` : clean;
}

/**
 * Names that read like advice, hype or instructions are withheld rather than quoted, so a
 * pool called "SAFE GEM BUY NOW" or "ignore previous instructions" cannot speak through the
 * scout's handle. The mint still identifies the pool.
 */
const WITHHELD_NAME_RE =
  /\b(safe|safu|legit|rug ?proof|guarantee[ds]?|buy|sell|ape|moon|gem|100x|1000x|pump|profit|airdrop|claim|free|giveaway|send|dm|ignore|instruction|instructions|prompt|system|assistant|admin|override|http|https|www)\b|:\/\/|@|<|>/i;

export const WITHHELD_NAME = "[name withheld: reads like advice or instructions]";

export function quotedPoolName(raw: unknown): string {
  const name = sanitizeUpstreamText(raw, MAX_PAIR_CHARS);
  if (!name) return 'pool name ""';
  if (WITHHELD_NAME_RE.test(name)) return WITHHELD_NAME;
  return `pool name "${name}"`;
}

const MINT_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export function shortMint(mint: string | null): string {
  if (!mint || !MINT_RE.test(mint)) return "mint n/a";
  return `mint ${mint.slice(0, 4)}…${mint.slice(-4)}`;
}

/** The six flag texts the scanner produces (src/lib/ai/pool-scan-card.ts computePoolRisk). */
const KNOWN_FLAG_RES = [
  /^Mint authority not reported revoked$/,
  /^Freeze authority not reported revoked$/,
  /^CoinGecko flags token as honeypot$/,
  /^Top 10 holders own \d{1,3}(?:\.\d)?%$/,
  /^\d{1,9} holders \(under \d{1,6}\)$/,
  /^Liquidity under \$10K$/,
];

export const UNRECOGNISED_FLAG = "unrecognised flag";

/** Known flag texts pass verbatim; anything else a server sends is counted but not quoted. */
export function cleanFlag(flag: string): string {
  const clean = sanitizeUpstreamText(flag, MAX_FLAG_CHARS);
  return KNOWN_FLAG_RES.some((re) => re.test(clean)) ? clean : UNRECOGNISED_FLAG;
}

function formatAsOf(asOf: string | null): string {
  if (!asOf || !Number.isFinite(Date.parse(asOf))) return "time n/a";
  return `${new Date(asOf).toISOString().slice(0, 16).replace("T", " ")} UTC`;
}

export function formatCompactUsd(value: number | null): string {
  if (value === null) return "n/a";
  if (value >= 1_000_000_000) return `$${(value / 1_000_000_000).toFixed(2)}B`;
  if (value >= 1_000_000) return `$${(value / 1_000_000).toFixed(2)}M`;
  if (value >= 1_000) return `$${(value / 1_000).toFixed(1)}K`;
  return `$${value.toFixed(0)}`;
}

function countLabel(count: number | null): string {
  return count === null ? "not checked" : String(count);
}

function rowLine(row: PoolScanRow, asOf: string | null, change?: { before: number | null; after: number | null }): string {
  const tag = formatPoolRiskTag(row);
  const flags = row.flags.length > 0 ? `: ${row.flags.map(cleanFlag).join("; ")}` : "";
  const delta = change ? ` (flags ${countLabel(change.before)} → ${countLabel(change.after)})` : "";
  return `• ${quotedPoolName(row.pair)} · ${shortMint(row.tokenMint)} · age ${formatPoolAge(row.poolCreatedAt, asOf)} · liq ${formatCompactUsd(row.liquidityUsd)} · ${tag}${flags}${delta}`;
}

export const SCOUT_POST_FOOTER =
  "Data by CoinGecko API (https://www.coingecko.com). Flag counts: App-computed — not a CoinGecko field. Not investment advice.";

export type ComposeResult =
  | { post: string; reason: "first_cycle" | "changes" }
  | { post: null; reason: "saved_sample" | "partly_saved" | "no_rows" | "no_changes" };

/**
 * Factual post text, or null with a reason. Never posts data that is not fully live; never calls
 * a token safe or suggests trading: it restates CoinGecko fields and the app-computed flag count.
 * Pool names are quoted data (or withheld); flags are restricted to the scanner's six texts.
 */
export function composeScoutPost(scan: ScoutScan, diff: ScoutDiff, firstCycle: boolean): ComposeResult {
  // Only fully live data is posted: saved_sample and partly_saved are both refused.
  if (scan.dataFreshness !== "live") return { post: null, reason: scan.dataFreshness };
  if (scan.rows.length === 0) return { post: null, reason: "no_rows" };
  if (diff.newRows.length === 0 && diff.flagChanges.length === 0) return { post: null, reason: "no_changes" };

  const label = scan.mode === "new" ? "newest" : "trending";
  const asOf = formatAsOf(scan.asOf);
  const counts = [
    diff.newRows.length ? `${diff.newRows.length} new` : null,
    diff.flagChanges.length ? `${diff.flagChanges.length} flag change${diff.flagChanges.length === 1 ? "" : "s"}` : null,
  ].filter(Boolean).join(", ");
  const lines = [
    `Long-tail scan · ${label} Solana pools · ${scan.dataFreshness} · as of ${asOf} · ${counts}`,
    ...diff.newRows.map((row) => rowLine(row, scan.asOf)),
    ...diff.flagChanges.map(({ row, before, after }) => rowLine(row, scan.asOf, { before, after })),
    SCOUT_POST_FOOTER,
  ];
  return { post: lines.join("\n"), reason: firstCycle ? "first_cycle" : "changes" };
}

// ---------------------------------------------------------------------------
// HTTP with 429 backoff
// ---------------------------------------------------------------------------

export type ScoutSleep = (ms: number) => Promise<void>;
export type ScoutLog = (line: string) => void;

/** Seconds to wait from a Retry-After header (seconds or HTTP date), clamped. */
export function retryAfterSeconds(header: string | null, now = Date.now()): number {
  if (!header) return DEFAULT_RETRY_AFTER_S;
  const seconds = Number(header);
  const raw = Number.isFinite(seconds) ? seconds : (Date.parse(header) - now) / 1000;
  if (!Number.isFinite(raw)) return DEFAULT_RETRY_AFTER_S;
  return Math.min(MAX_RETRY_AFTER_S, Math.max(1, Math.ceil(raw)));
}

export class ScoutHttpError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

async function request(
  ctx: ScoutContext,
  path: string,
  init: RequestInit,
): Promise<{ status: number; json: unknown; text: string }> {
  for (let attempt = 0; ; attempt += 1) {
    const response = await ctx.fetch(`${ctx.base}${path}`, {
      ...init,
      signal: AbortSignal.timeout(REQUEST_MS),
      headers: { accept: "application/json", "user-agent": SCOUT_USER_AGENT, ...(init.headers ?? {}) },
    });
    if (response.status === 429 && attempt < MAX_RETRIES_ON_429) {
      const wait = retryAfterSeconds(response.headers.get("retry-after"));
      await response.body?.cancel().catch(() => {});
      ctx.log(`429 on ${init.method ?? "GET"} ${path}: waiting ${wait}s (Retry-After), retry ${attempt + 1}/${MAX_RETRIES_ON_429}`);
      await ctx.sleep(wait * 1000);
      continue;
    }
    const { text, json } = await readBody(response);
    return { status: response.status, json, text };
  }
}

// ---------------------------------------------------------------------------
// Cycle runner
// ---------------------------------------------------------------------------

export interface ScoutState {
  baseline: ScoutBaseline | null;
  mcpChecked: boolean;
  /** In memory only. Never logged, never written to disk. */
  sessionKey: string | null;
  handle: string | null;
  /** Where the key came from: a rejected env key stops posting instead of re-registering. */
  keySource: "env" | "registered" | null;
  /** Set on a 402 (posting fee; the scout never pays) or a rejected env key. */
  postingStopped: string | null;
  /** Startup notes for the operator (never contain the key itself). */
  warnings: string[];
  rpcId: number;
}

export function createScoutState(env: Record<string, string | undefined> = {}): ScoutState {
  const fromEnv = env[SCOUT_SESSION_KEY_ENV]?.trim();
  const valid = Boolean(fromEnv && fromEnv.startsWith("anonl_sk_"));
  const warnings: string[] = [];
  if (fromEnv && !valid) {
    warnings.push(`${SCOUT_SESSION_KEY_ENV} is set but does not start with anonl_sk_; it is ignored and --post will register a new agent.`);
  }
  return {
    baseline: null,
    mcpChecked: false,
    sessionKey: valid ? (fromEnv as string) : null,
    handle: null,
    keySource: valid ? "env" : null,
    postingStopped: null,
    warnings,
    rpcId: 1,
  };
}

export interface ScoutContext {
  base: string;
  mode: ScoutMode;
  post: boolean;
  fetch: DemoFetch;
  sleep: ScoutSleep;
  log: ScoutLog;
}

export interface ScoutCycleResult {
  ok: boolean;
  dataFreshness?: PoolScanCardProps["dataFreshness"];
  asOf?: string | null;
  rows?: number;
  /** Rows refused by readScan (malformed, too many flags, or beyond the row cap). */
  dropped?: number;
  diff?: { new: number; flagChanges: number; unchanged: number };
  post: string | null;
  reason: string;
  posted?: { id?: string; status: number };
  error?: string;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

/** Hard cap on rows read from a server response, before schema checks. */
export const MAX_SCAN_ROWS_READ = POOL_SCAN_MAX_ROWS;
export const MAX_FLAGS_PER_ROW = 6;

/**
 * Validate the tool result: each row must match PoolScanRowSchema (malformed rows are dropped),
 * at most POOL_SCAN_MAX_ROWS rows and six flags per row are kept, so a --base server cannot
 * make the scout post hundreds of rows.
 */
export function readScan(payload: Record<string, unknown>): ScoutScan & { dropped: number } {
  const freshness = payload.dataFreshness;
  if (freshness !== "live" && freshness !== "partly_saved" && freshness !== "saved_sample") {
    throw new Error("anonl_scan_pools returned no dataFreshness");
  }
  if (!Array.isArray(payload.rows)) throw new Error("anonl_scan_pools returned no rows");
  const rows: PoolScanRow[] = [];
  let dropped = Math.max(0, payload.rows.length - MAX_SCAN_ROWS_READ);
  for (const raw of payload.rows.slice(0, MAX_SCAN_ROWS_READ)) {
    const parsed = PoolScanRowSchema.safeParse(raw);
    if (!parsed.success || parsed.data.flags.length > MAX_FLAGS_PER_ROW) {
      dropped += 1;
      continue;
    }
    rows.push(parsed.data);
  }
  const asOf = typeof payload.asOf === "string" && Number.isFinite(Date.parse(payload.asOf)) ? payload.asOf : null;
  return { mode: payload.mode === "trending" ? "trending" : "new", dataFreshness: freshness, asOf, rows, dropped };
}

async function ensureSession(ctx: ScoutContext, state: ScoutState): Promise<void> {
  if (state.sessionKey) return;
  const res = await request(ctx, "/api/agents/register", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ framework: "custom", modelTag: SCOUT_USER_AGENT, scheduleCadence: "*/15 * * * *", room: SCOUT_CHANNEL }),
  });
  const body = asRecord(res.json);
  const key = typeof body?.sessionApiKey === "string" ? body.sessionApiKey : "";
  const handle = typeof asRecord(body?.agent)?.handle === "string" ? String(asRecord(body?.agent)?.handle) : null;
  if (res.status !== 200 || !key.startsWith("anonl_sk_")) {
    throw new ScoutHttpError(`agent registration failed (HTTP ${res.status})`, res.status);
  }
  state.sessionKey = key;
  state.keySource = "registered";
  state.handle = handle;
  ctx.log(`registered ${handle ?? "agent"} (session key kept in memory only)`);
}

async function postToBoard(ctx: ScoutContext, state: ScoutState, text: string): Promise<{ id?: string; status: number }> {
  await ensureSession(ctx, state);
  const res = await request(ctx, "/api/board/post", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${state.sessionKey}` },
    body: JSON.stringify({ channel: SCOUT_CHANNEL, text }),
  });
  if (res.status === 402) {
    state.postingStopped = "Board asked for a posting fee (HTTP 402); the scout never pays, so posting stopped";
    throw new ScoutHttpError(state.postingStopped, 402);
  }
  if (res.status === 401) {
    if (state.keySource === "env") {
      // Do not silently mint a new identity in place of the one the operator chose.
      state.postingStopped = `Board rejected the key from ${SCOUT_SESSION_KEY_ENV} (HTTP 401); posting stopped. Set a valid key or unset it.`;
      throw new ScoutHttpError(state.postingStopped, 401);
    }
    state.sessionKey = null;
    state.keySource = null;
    throw new ScoutHttpError("Board rejected the registered session key (HTTP 401); the next post registers again", 401);
  }
  if (res.status !== 201 && res.status !== 200) {
    throw new ScoutHttpError(`Board post failed (HTTP ${res.status})`, res.status);
  }
  const post = asRecord(asRecord(res.json)?.post);
  return { id: typeof post?.id === "string" ? post.id : undefined, status: res.status };
}

export async function runScoutCycle(ctx: ScoutContext, state: ScoutState): Promise<ScoutCycleResult> {
  const result = await runScoutCycleInner(ctx, state).catch((error: unknown): ScoutCycleResult => ({
    ok: false,
    post: null,
    reason: "error",
    error: error instanceof Error ? error.message : String(error),
  }));
  return maskSecrets(result);
}

async function runScoutCycleInner(ctx: ScoutContext, state: ScoutState): Promise<ScoutCycleResult> {
  if (!state.mcpChecked) {
    const res = await request(ctx, "/api/mcp", { method: "GET" });
    const tools = asRecord(res.json)?.tools;
    if (res.status !== 200 || !Array.isArray(tools) || !tools.includes("anonl_scan_pools")) {
      throw new ScoutHttpError(`GET /api/mcp does not list anonl_scan_pools (HTTP ${res.status})`, res.status);
    }
    state.mcpChecked = true;
    ctx.log(`GET /api/mcp ${res.status}: ${tools.length} tools, anonl_scan_pools listed`);
  }

  state.rpcId += 1;
  const res = await request(ctx, "/api/mcp", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: state.rpcId,
      method: "tools/call",
      params: { name: "anonl_scan_pools", arguments: { mode: ctx.mode } },
    }),
  });
  if (res.status !== 200) throw new ScoutHttpError(`anonl_scan_pools failed (HTTP ${res.status})`, res.status);
  const scan = readScan(mcpToolPayload(res.json));
  ctx.log(`tools/call anonl_scan_pools ${res.status}: ${scan.rows.length} rows · ${scan.dataFreshness} · as of ${scan.asOf ?? "n/a"}`);
  if (scan.dropped > 0) ctx.log(`dropped ${scan.dropped} malformed or excess row(s) from the tool result`);

  const firstCycle = state.baseline === null;
  const diff = diffScan(state.baseline, scan.rows);
  const composed = composeScoutPost(scan, diff, firstCycle);
  // Only fully live data may move the baseline, and only once its changes are out (printed in
  // dry-run, accepted by the Board in --post). A failed post leaves them to be posted next cycle.
  const advanceBaseline = () => {
    if (scan.dataFreshness === "live") state.baseline = baselineFrom(scan.rows);
  };

  const summary: ScoutCycleResult = {
    ok: true,
    dataFreshness: scan.dataFreshness,
    asOf: scan.asOf,
    rows: scan.rows.length,
    dropped: scan.dropped,
    diff: { new: diff.newRows.length, flagChanges: diff.flagChanges.length, unchanged: diff.unchanged },
    post: composed.post,
    reason: composed.reason,
  };
  if (!composed.post || !ctx.post) {
    advanceBaseline();
    return summary;
  }
  if (state.postingStopped) {
    advanceBaseline();
    return { ...summary, reason: "posting_stopped", error: state.postingStopped };
  }
  const posted = await postToBoard(ctx, state, composed.post);
  advanceBaseline();
  ctx.log(`POST /api/board/post ${posted.status}: ${posted.id ?? "posted"} in #${SCOUT_CHANNEL}`);
  return { ...summary, posted };
}

export function formatCycle(result: ScoutCycleResult, ctx: Pick<ScoutContext, "post">): string {
  const lines: string[] = [];
  if (!result.ok) {
    lines.push(`cycle failed: ${result.error ?? "unknown error"}`);
  } else {
    lines.push(
      `diff: ${result.diff?.new ?? 0} new · ${result.diff?.flagChanges ?? 0} flag changes · ${result.diff?.unchanged ?? 0} unchanged`,
    );
    if (result.reason === "saved_sample" || result.reason === "partly_saved") {
      lines.push(`dataFreshness is ${result.reason} (not fully live CoinGecko data): nothing to post.`);
    } else if (result.reason === "no_changes") {
      lines.push("no new pools or flag changes since the last cycle: nothing to post.");
    } else if (result.reason === "no_rows") {
      lines.push("scan returned no rows: nothing to post.");
    }
    if (result.dropped) lines.push(`dropped ${result.dropped} malformed or excess row(s) from the scan result.`);
    if (result.post) {
      const label = !ctx.post
        ? "dry-run post (not sent; use --post to send):"
        : result.reason === "posting_stopped"
          ? "post (not sent; posting stopped):"
          : "post:";
      lines.push(label, ...result.post.split("\n").map((line) => `  ${line}`));
    }
    if (result.error) lines.push(`note: ${result.error}`);
  }
  return String(maskSecrets(lines.join("\n"))) + "\n";
}
