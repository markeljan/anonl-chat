/**
 * Grounding audit: a loopback pass-through proxy that records every upstream response body.
 *
 * The app honours `COINGECKO_PRO_BASE_URL`, `JUPITER_V1_URL` (+ `JUPITER_V1_ONLY=1`) and
 * `JUPITER_V2_URL` only for loopback URLs, so pointing them here sends the app's own upstream calls
 * through this proxy unchanged. Request headers (which carry the API key) are forwarded and never
 * stored or printed; only the path, query, status and response body are kept.
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";

export interface RecordedResponse {
  at: number;
  upstream: "coingecko" | "jupiter";
  /** Path and query as sent upstream (the CoinGecko key travels in a header, never in the query). */
  path: string;
  status: number;
  body: unknown;
}

const ROUTES: Array<{ prefix: string; upstream: RecordedResponse["upstream"]; target: string }> = [
  { prefix: "/api/v3/", upstream: "coingecko", target: "https://pro-api.coingecko.com/api/v3/" },
  { prefix: "/swap/v1/", upstream: "jupiter", target: "https://lite-api.jup.ag/swap/v1/" },
  { prefix: "/swap/v2/", upstream: "jupiter", target: "https://api.jup.ag/swap/v2/" },
];

const FORWARD_HEADERS = ["accept", "content-type", "x-cg-pro-api-key", "x-api-key"];

/** Query parameters that could carry a key are dropped from the recorded path. */
function safePath(path: string): string {
  const [pathname, query = ""] = path.split("?");
  const params = new URLSearchParams(query);
  for (const key of [...params.keys()]) if (/key|token|secret/i.test(key)) params.delete(key);
  const qs = params.toString();
  return qs ? `${pathname}?${qs}` : pathname;
}

async function readBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString("utf8");
}

export interface Recorder {
  port: number;
  origin: string;
  records: RecordedResponse[];
  /** Env for the app server so its upstream calls go through this proxy. */
  appEnv: Record<string, string>;
  close: () => Promise<void>;
}

/**
 * Jupiter fault drill: "refused" points the app's Jupiter URLs at a closed loopback port (the app
 * sees a refused connection); "502" and "429" make this proxy answer every Jupiter call with that
 * status instead of forwarding it.
 */
export type JupiterFault = "refused" | "502" | "429";

export async function startRecorder(port = 0, opts: { jupiterFault?: JupiterFault } = {}): Promise<Recorder> {
  const records: RecordedResponse[] = [];
  const server: Server = createServer(async (req: IncomingMessage, res: ServerResponse) => {
    const url = req.url ?? "/";
    const route = ROUTES.find((r) => url.startsWith(r.prefix));
    if (!route) {
      res.writeHead(404).end();
      return;
    }
    if (route.upstream === "jupiter" && (opts.jupiterFault === "502" || opts.jupiterFault === "429")) {
      const status = Number(opts.jupiterFault);
      records.push({ at: Date.now(), upstream: route.upstream, path: safePath(url.slice(route.prefix.length - 1)), status, body: null });
      res.writeHead(status, { "content-type": "application/json", ...(status === 429 ? { "retry-after": "60" } : {}) });
      res.end(status === 429 ? '{"error":"Too Many Requests"}' : '{"error":"Bad Gateway"}');
      return;
    }
    const target = route.target + url.slice(route.prefix.length);
    const headers: Record<string, string> = {};
    for (const name of FORWARD_HEADERS) {
      const value = req.headers[name];
      if (typeof value === "string") headers[name] = value;
    }
    try {
      const body = req.method === "GET" || req.method === "HEAD" ? undefined : await readBody(req);
      const upstream = await fetch(target, { method: req.method, headers, body, signal: AbortSignal.timeout(15_000) });
      const text = await upstream.text();
      let parsed: unknown = null;
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = null;
      }
      records.push({ at: Date.now(), upstream: route.upstream, path: safePath(url.slice(route.prefix.length - 1)), status: upstream.status, body: parsed });
      res.writeHead(upstream.status, { "content-type": upstream.headers.get("content-type") ?? "application/json" });
      res.end(text);
    } catch {
      records.push({ at: Date.now(), upstream: route.upstream, path: safePath(url.slice(route.prefix.length - 1)), status: 599, body: null });
      res.writeHead(502, { "content-type": "application/json" }).end('{"error":"recorder upstream failed"}');
    }
  });
  await new Promise<void>((resolve) => server.listen(port, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("recorder did not bind");
  const origin = `http://127.0.0.1:${address.port}`;
  const jupiterOrigin = opts.jupiterFault === "refused" ? `http://127.0.0.1:${await closedLoopbackPort()}` : origin;
  return {
    port: address.port,
    origin,
    records,
    appEnv: {
      COINGECKO_PRO_BASE_URL: `${origin}/api/v3`,
      JUPITER_V1_URL: `${jupiterOrigin}/swap/v1`,
      JUPITER_V1_ONLY: "1",
      JUPITER_V2_URL: `${jupiterOrigin}/swap/v2`,
    },
    close: () => new Promise((resolve) => server.close(() => resolve())),
  };
}

/** A loopback port nothing listens on: bind one, then close it. */
async function closedLoopbackPort(): Promise<number> {
  const probe = createServer();
  await new Promise<void>((resolve) => probe.listen(0, "127.0.0.1", resolve));
  const address = probe.address();
  await new Promise<void>((resolve) => probe.close(() => resolve()));
  if (!address || typeof address === "string") throw new Error("could not find a closed port");
  return address.port;
}
