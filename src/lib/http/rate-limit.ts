import "server-only";
import { isIP } from "node:net";

/**
 * Fixed-window, per-client request limiter for unauthenticated write endpoints.
 *
 * Same client identification as the public market routes (src/lib/coingecko/public-route.ts):
 * on Vercel the ingress-set `x-vercel-forwarded-for` names the caller; anywhere else every caller
 * shares one "direct" bucket so a forged forwarding header cannot mint fresh buckets.
 *
 * State is per isolate. It bounds bursts against one instance; it is not a global quota.
 */

type Window = { until: number; counts: Map<string, number> };

const MAX_TRACKED_CLIENTS = 4_096;
const shared = globalThis as typeof globalThis & { anonlRateWindows?: Map<string, Window> };

function windows(): Map<string, Window> {
  shared.anonlRateWindows ??= new Map();
  return shared.anonlRateWindows;
}

export function clientAddress(request: Request): string {
  const forwarded = process.env.VERCEL === "1" ? request.headers.get("x-vercel-forwarded-for") : null;
  const address = forwarded?.split(",")[0]?.trim();
  return address && isIP(address) ? address : "direct";
}

export interface RateLimitRule {
  /** Bucket name, e.g. "agent-register". Separate rules never share counts. */
  name: string;
  limit: number;
  windowMs: number;
  /** Set false for routes that need the same hard ceiling in a shared direct bucket. */
  scaleDirectBucket?: boolean;
}

/**
 * Off Vercel every caller shares the "direct" bucket, so it gets DIRECT_BUCKET_FACTOR times the
 * per-client limit: still a hard ceiling for a self-hosted instance, without one local browser
 * QA run or demo exhausting it for everyone on the machine.
 */
export const DIRECT_BUCKET_FACTOR = 10;

export function effectiveLimit(rule: RateLimitRule, key: string): number {
  return key === "direct" && rule.scaleDirectBucket !== false ? rule.limit * DIRECT_BUCKET_FACTOR : rule.limit;
}

/** Count one hit for `key` under `rule`. Returns seconds until retry when over the limit. */
export function hitRateLimit(rule: RateLimitRule, key: string, now = Date.now()): number | undefined {
  const all = windows();
  let window = all.get(rule.name);
  if (!window || now >= window.until) {
    window = { until: now + rule.windowMs, counts: new Map() };
    all.set(rule.name, window);
  }
  const count = window.counts.get(key) ?? 0;
  if (count >= effectiveLimit(rule, key) || (count === 0 && window.counts.size >= MAX_TRACKED_CLIENTS)) {
    return Math.max(1, Math.ceil((window.until - now) / 1_000));
  }
  window.counts.set(key, count + 1);
  return undefined;
}

/** A 429 JSON response when the caller is over `rule`, otherwise undefined. */
export function rateLimited(
  request: Request,
  rule: RateLimitRule,
  key = clientAddress(request),
  headers: Record<string, string> = {},
): Response | undefined {
  const retryAfter = hitRateLimit(rule, key);
  if (retryAfter === undefined) return undefined;
  return Response.json(
    { error: "rate_limited", retryAfterSeconds: retryAfter },
    { status: 429, headers: { ...headers, "Retry-After": String(retryAfter), "Cache-Control": "private, no-store" } },
  );
}

export function resetRateLimitsForTests(): void {
  windows().clear();
}

/** Limits for the unauthenticated or cheaply-authenticated write paths. */
export const RATE_LIMITS = {
  agentRegister: { name: "agent-register", limit: 10, windowMs: 10 * 60_000 },
  boardPost: { name: "board-post", limit: 30, windowMs: 60_000 },
  boardFlag: { name: "board-flag", limit: 10, windowMs: 10 * 60_000 },
  binSubmit: { name: "bin-submit", limit: 20, windowMs: 10 * 60_000 },
  binVerify: { name: "bin-verify", limit: 30, windowMs: 10 * 60_000 },
  launchpadCreate: { name: "launchpad-create", limit: 10, windowMs: 10 * 60_000 },
  referrals: { name: "referrals", limit: 20, windowMs: 10 * 60_000 },
  chat: { name: "chat", limit: 20, windowMs: 60_000 },
  /**
   * Chat turns that reach the AI Gateway model. Over it the turn is not refused: the route answers
   * on the deterministic path, so the visitor still gets a reply and the model budget is not spent.
   */
  chatGateway: { name: "chat-gateway", limit: 6, windowMs: 60_000 },
  freshMarketData: { name: "fresh-market-data", limit: 6, windowMs: 60_000 },
  /** MCP `tools/call`: each call can hit CoinGecko, x4o2 or Postgres. */
  mcpToolCall: { name: "mcp-tool-call", limit: 30, windowMs: 60_000 },
  /** MCP `initialize`, `ping`, `tools/list` and notifications: static and cheap. */
  mcpRequest: { name: "mcp-request", limit: 300, windowMs: 60_000 },
} satisfies Record<string, RateLimitRule>;

/** Whether this client may bypass the market-data cache now (`?fresh=1`); otherwise serve cached. */
export function allowFreshFetch(request: Request): boolean {
  return hitRateLimit(RATE_LIMITS.freshMarketData, clientAddress(request)) === undefined;
}
