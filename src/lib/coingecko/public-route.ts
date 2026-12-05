import "server-only";
import { isIP } from "node:net";
import { NextResponse } from "next/server";

const WINDOW_MS = 60_000;
const REQUESTS_PER_WINDOW = 60;
const MAX_CLIENTS = 4_096;
const MAX_QUERY_BYTES = 1_024;

type Window = { until: number; clients: Map<string, number> };
const shared = globalThis as typeof globalThis & { anonlPublicMarketWindow?: Window };

function jsonError(error: string, status: number, headers?: Record<string, string>) {
  return NextResponse.json({ ok: false, error }, {
    status, headers: { "Cache-Control": "private, no-store", ...headers },
  });
}

export function marketMethodNotAllowed() {
  return jsonError("Use GET for market data", 405, { Allow: "GET" });
}

export function unknownMarketRoute() {
  return jsonError("Unknown market data route", 404);
}

export function invalidMarketQuery() {
  return jsonError("Invalid market data query", 400);
}

export function checkMarketRequest(request: Request, search: string): NextResponse | undefined {
  if (request.method !== "GET") return marketMethodNotAllowed();
  if (Buffer.byteLength(search) > MAX_QUERY_BYTES) return jsonError("Query string too long", 414);

  const now = Date.now();
  if (!shared.anonlPublicMarketWindow || now >= shared.anonlPublicMarketWindow.until) {
    shared.anonlPublicMarketWindow = { until: now + WINDOW_MS, clients: new Map() };
  }
  const { until, clients } = shared.anonlPublicMarketWindow;
  // Vercel sets this header at ingress. In local/direct mode a single bucket
  // avoids trusting a caller-supplied forwarding header.
  const forwarded = process.env.VERCEL === "1" ? request.headers.get("x-vercel-forwarded-for") : null;
  const address = forwarded?.split(",")[0]?.trim();
  const client = address && isIP(address) ? address : "direct";
  const count = clients.get(client) ?? 0;
  if (count >= REQUESTS_PER_WINDOW || (count === 0 && clients.size >= MAX_CLIENTS)) {
    return jsonError("Market data request limit reached", 429, { "Retry-After": String(Math.ceil((until - now) / 1_000)) });
  }
  clients.set(client, count + 1);
}

export function onlyQueryKeys(query: URLSearchParams, keys: string[]) {
  return [...query.keys()].every(key => keys.includes(key) && query.getAll(key).length === 1);
}
