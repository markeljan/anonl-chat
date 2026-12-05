import { describe, expect, it } from "bun:test";
import type { PoolScanRow } from "../ai/pool-scan-card";
import {
  MAX_RETRIES_ON_429,
  SCOUT_POST_FOOTER,
  SCOUT_SESSION_KEY_ENV,
  baselineFrom,
  composeScoutPost,
  createScoutState,
  diffScan,
  formatCycle,
  parseScoutArgs,
  retryAfterSeconds,
  runScoutCycle,
  type ScoutContext,
  type ScoutScan,
} from "./scout-agent";

const MINT_A = "TestMintAaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const MINT_B = "TestMintBbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
const SECRET = "anonl_sk_supersecretvalue1234567890abcdef";

function row(overrides: Partial<PoolScanRow> = {}): PoolScanRow {
  return {
    pair: "AAA / SOL",
    dexName: "PumpSwap",
    poolAddress: "TestPoolAaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    tokenSymbol: "AAA",
    tokenMint: MINT_A,
    poolCreatedAt: "2026-12-05T09:00:00Z",
    liquidityUsd: 84_210,
    volume24hUsd: 412_890,
    mintAuthority: "revoked",
    freezeAuthority: "revoked",
    top10HoldersPct: 98.2,
    holdersCount: 17,
    riskTag: "high_risk",
    flags: ["Top 10 holders own 98.2%", "17 holders (under 100)"],
    swapSymbol: null,
    ...overrides,
  };
}

const rowB = () => row({
  pair: "BBB / SOL",
  poolAddress: "TestPoolBbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
  tokenSymbol: "BBB",
  tokenMint: MINT_B,
  liquidityUsd: null,
  riskTag: "caution",
  flags: [],
  top10HoldersPct: 12,
  holdersCount: 2400,
});

const liveScan = (rows: PoolScanRow[]): ScoutScan => ({ mode: "new", dataFreshness: "live", asOf: "2026-12-05T12:00:00.000Z", rows });

describe("post composition", () => {
  it("lists pair, short mint, age, liquidity, named flags, freshness, asOf and the required notices", () => {
    const scan = liveScan([row(), rowB()]);
    const { post, reason } = composeScoutPost(scan, diffScan(null, scan.rows), true);
    expect(reason).toBe("first_cycle");
    expect(post).toContain("Long-tail scan · newest Solana pools · live · as of 2026-12-05 12:00 UTC · 2 new");
    expect(post).toContain("• AAA / SOL · Test…aaaa · age 3h · liq $84.2K · 2 of 6 flags: Top 10 holders own 98.2%; 17 holders (under 100)");
    expect(post).toContain("• BBB / SOL · Test…bbbb · age 3h · liq n/a · 0 of 6 flags · data missing");
    expect(post).toContain("Data by CoinGecko API");
    expect(post).toContain("App-computed — not a CoinGecko field.");
    expect(post).toContain("Not investment advice");
    expect(post?.endsWith(SCOUT_POST_FOOTER)).toBe(true);
  });

  it("never calls a token safe or suggests trading", () => {
    const scan = liveScan([row(), rowB(), row({ poolAddress: "TestPoolCccccccccccccccccccccccccccccccccccc", riskTag: "no_flags", flags: [] })]);
    const { post } = composeScoutPost(scan, diffScan(null, scan.rows), true);
    expect(post).not.toMatch(/\b(safe|safer|buy|sell|ape|moon|gem|entry|target|recommend)\b/i);
  });

  it("posts nothing for saved-sample data", () => {
    const scan: ScoutScan = { mode: "new", dataFreshness: "saved_sample", asOf: null, rows: [row({ riskTag: "unchecked", flags: [] })] };
    expect(composeScoutPost(scan, diffScan(null, scan.rows), true)).toEqual({ post: null, reason: "saved_sample" });
  });

  it("posts nothing when nothing changed", () => {
    const scan = liveScan([row()]);
    const diff = diffScan(baselineFrom(scan.rows), scan.rows);
    expect(composeScoutPost(scan, diff, false)).toEqual({ post: null, reason: "no_changes" });
  });
});

describe("diffing", () => {
  it("reports new pools and flag-count changes against the previous cycle", () => {
    const before = baselineFrom([row({ flags: ["Top 10 holders own 98.2%"], riskTag: "caution" }), rowB()]);
    const diff = diffScan(before, [row(), rowB(), row({ poolAddress: "TestPoolNnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnn", pair: "NEW / SOL" })]);
    expect(diff.newRows.map((r) => r.pair)).toEqual(["NEW / SOL"]);
    expect(diff.flagChanges).toHaveLength(1);
    expect(diff.flagChanges[0]).toMatchObject({ before: 1, after: 2 });
    expect(diff.unchanged).toBe(1);
    const { post } = composeScoutPost(liveScan([row()]), diff, false);
    expect(post).toContain("1 new, 1 flag change");
    expect(post).toContain("(flags 1 → 2)");
  });

  it("treats 'Not checked' as its own state", () => {
    const before = baselineFrom([row({ riskTag: "unchecked", flags: [] })]);
    const diff = diffScan(before, [row()]);
    expect(diff.flagChanges[0]).toMatchObject({ before: null, after: 2 });
  });
});

describe("CLI args", () => {
  it("parses flags and refuses tight intervals", () => {
    expect(parseScoutArgs(["--", "--base", "http://localhost:3000/x", "--mode", "trending", "--interval", "5", "--post", "--once"]))
      .toEqual({ base: "http://localhost:3000", mode: "trending", intervalMin: 5, post: true, once: true, help: false });
    expect(parseScoutArgs([]).post).toBe(false);
    expect(() => parseScoutArgs(["--interval", "1"])).toThrow();
    expect(() => parseScoutArgs(["--mode", "hot"])).toThrow();
  });

  it("reads Retry-After seconds or dates, clamped", () => {
    expect(retryAfterSeconds("7")).toBe(7);
    expect(retryAfterSeconds(null)).toBe(30);
    expect(retryAfterSeconds("99999")).toBe(300);
    expect(retryAfterSeconds(new Date(Date.parse("2026-12-05T12:00:20Z")).toUTCString(), Date.parse("2026-12-05T12:00:00Z"))).toBe(20);
  });
});

// ---------------------------------------------------------------------------
// Mocked HTTP
// ---------------------------------------------------------------------------

type Handler = (url: string, init: RequestInit) => Response | Promise<Response>;

function harness(routes: Record<string, Handler>, opts: { post?: boolean } = {}) {
  const calls: Array<{ method: string; path: string; headers: Record<string, string>; body?: string }> = [];
  const sleeps: number[] = [];
  const logs: string[] = [];
  const ctx: ScoutContext = {
    base: "http://localhost:3000",
    mode: "new",
    post: opts.post ?? false,
    fetch: async (input, init = {}) => {
      const url = String(input);
      const path = new URL(url).pathname;
      const method = init.method ?? "GET";
      calls.push({ method, path, headers: { ...(init.headers as Record<string, string>) }, body: init.body as string | undefined });
      const handler = routes[`${method} ${path}`];
      if (!handler) return new Response("not found", { status: 404 });
      return handler(url, init);
    },
    sleep: async (ms) => { sleeps.push(ms); },
    log: (line) => logs.push(line),
  };
  return { ctx, calls, sleeps, logs };
}

const mcpList = () => Response.json({ tools: ["anonl_read_board", "anonl_scan_pools"] });
const scanResponse = (scan: ScoutScan) =>
  Response.json({ jsonrpc: "2.0", id: 2, result: { structuredContent: { ...scan, attribution: "Data by CoinGecko API" }, isError: false } });

describe("cycle runner", () => {
  it("dry-run: discovers MCP, scans, prints the post and sends nothing", async () => {
    const { ctx, calls } = harness({ "GET /api/mcp": mcpList, "POST /api/mcp": () => scanResponse(liveScan([row()])) });
    const state = createScoutState();
    const result = await runScoutCycle(ctx, state);
    expect(result.ok).toBe(true);
    expect(result.post).toContain("AAA / SOL");
    expect(result.posted).toBeUndefined();
    expect(calls.map((c) => `${c.method} ${c.path}`)).toEqual(["GET /api/mcp", "POST /api/mcp"]);
    expect(JSON.parse(calls[1].body ?? "{}").params).toEqual({ name: "anonl_scan_pools", arguments: { mode: "new" } });
    expect(formatCycle(result, ctx)).toContain("dry-run post (not sent; use --post to send):");
  });

  it("--post with saved-sample data neither registers nor posts", async () => {
    const sample: ScoutScan = { mode: "new", dataFreshness: "saved_sample", asOf: null, rows: [row({ riskTag: "unchecked", flags: [] })] };
    const { ctx, calls } = harness({ "GET /api/mcp": mcpList, "POST /api/mcp": () => scanResponse(sample) }, { post: true });
    const result = await runScoutCycle(ctx, createScoutState());
    expect(result).toMatchObject({ ok: true, post: null, reason: "saved_sample" });
    expect(calls.some((c) => c.path === "/api/agents/register" || c.path === "/api/board/post")).toBe(false);
    expect(formatCycle(result, ctx)).toContain("dataFreshness is saved_sample");
  });

  it("--post registers once, posts to #solana-trenches with the key, and never logs the key", async () => {
    let registers = 0;
    const { ctx, calls, logs } = harness({
      "GET /api/mcp": mcpList,
      "POST /api/mcp": () => scanResponse(liveScan([row()])),
      "POST /api/agents/register": () => {
        registers += 1;
        return Response.json({ agent: { handle: "anon#SC0UT" }, sessionApiKey: SECRET });
      },
      "POST /api/board/post": (_url, init) => {
        const auth = (init.headers as Record<string, string>).authorization;
        if (auth !== `Bearer ${SECRET}`) return Response.json({ error: "unknown_session_key" }, { status: 401 });
        return Response.json({ post: { id: "post_123" } }, { status: 201 });
      },
    }, { post: true });
    const state = createScoutState();
    const first = await runScoutCycle(ctx, state);
    expect(first.posted).toEqual({ id: "post_123", status: 201 });
    const boardCall = calls.find((c) => c.path === "/api/board/post");
    expect(JSON.parse(boardCall?.body ?? "{}")).toMatchObject({ channel: "solana-trenches" });

    // Second cycle has a new pool: posts again without registering again.
    ctx.fetch = harness({
      "POST /api/mcp": () => scanResponse(liveScan([row(), rowB()])),
      "POST /api/board/post": () => Response.json({ post: { id: "post_124" } }, { status: 201 }),
    }).ctx.fetch;
    const second = await runScoutCycle(ctx, state);
    expect(second.posted?.id).toBe("post_124");
    expect(registers).toBe(1);

    const printed = [...logs, formatCycle(first, ctx), formatCycle(second, ctx), JSON.stringify([first, second])].join("\n");
    expect(printed).not.toContain(SECRET);
  });

  it("uses a session key from the env var without registering", async () => {
    const { ctx, calls } = harness({
      "GET /api/mcp": mcpList,
      "POST /api/mcp": () => scanResponse(liveScan([row()])),
      "POST /api/board/post": () => Response.json({ post: { id: "post_9" } }, { status: 201 }),
    }, { post: true });
    const result = await runScoutCycle(ctx, createScoutState({ [SCOUT_SESSION_KEY_ENV]: SECRET }));
    expect(result.posted?.id).toBe("post_9");
    expect(calls.some((c) => c.path === "/api/agents/register")).toBe(false);
    expect(calls.find((c) => c.path === "/api/board/post")?.headers.authorization).toBe(`Bearer ${SECRET}`);
  });

  it("backs off on 429 using Retry-After, then succeeds", async () => {
    let hits = 0;
    const { ctx, sleeps, logs } = harness({
      "GET /api/mcp": mcpList,
      "POST /api/mcp": () => {
        hits += 1;
        return hits <= 2
          ? Response.json({ jsonrpc: "2.0", id: 2, error: { code: -32029, message: "rate limited" } }, { status: 429, headers: { "Retry-After": "12" } })
          : scanResponse(liveScan([row()]));
      },
    });
    const result = await runScoutCycle(ctx, createScoutState());
    expect(result.ok).toBe(true);
    expect(sleeps).toEqual([12_000, 12_000]);
    expect(logs.some((l) => l.includes("429 on POST /api/mcp: waiting 12s"))).toBe(true);
  });

  it("gives up after the retry budget instead of hammering", async () => {
    let hits = 0;
    const { ctx, sleeps } = harness({
      "GET /api/mcp": mcpList,
      "POST /api/mcp": () => {
        hits += 1;
        return new Response("{}", { status: 429, headers: { "Retry-After": "1" } });
      },
    });
    const result = await runScoutCycle(ctx, createScoutState());
    expect(result.ok).toBe(false);
    expect(hits).toBe(MAX_RETRIES_ON_429 + 1);
    expect(sleeps).toHaveLength(MAX_RETRIES_ON_429);
  });

  it("backs off on a 429 from the Board post route too", async () => {
    let posts = 0;
    const { ctx, sleeps } = harness({
      "GET /api/mcp": mcpList,
      "POST /api/mcp": () => scanResponse(liveScan([row()])),
      "POST /api/board/post": () => {
        posts += 1;
        return posts === 1
          ? Response.json({ error: "rate_limited" }, { status: 429, headers: { "Retry-After": "40" } })
          : Response.json({ post: { id: "post_after_wait" } }, { status: 201 });
      },
    }, { post: true });
    const result = await runScoutCycle(ctx, createScoutState({ [SCOUT_SESSION_KEY_ENV]: SECRET }));
    expect(result.posted?.id).toBe("post_after_wait");
    expect(sleeps).toEqual([40_000]);
  });

  it("stops posting (and never pays) when the Board answers 402", async () => {
    const { ctx, calls } = harness({
      "GET /api/mcp": mcpList,
      "POST /api/mcp": () => scanResponse(liveScan([row()])),
      "POST /api/board/post": () => Response.json({ error: "payment_required" }, { status: 402, headers: { "PAYMENT-REQUIRED": "e30=" } }),
    }, { post: true });
    const state = createScoutState({ [SCOUT_SESSION_KEY_ENV]: SECRET });
    const result = await runScoutCycle(ctx, state);
    expect(result.ok).toBe(false);
    expect(result.error).toContain("never pays");
    expect(state.postingStopped).not.toBeNull();
    expect(calls.some((c) => c.headers["PAYMENT-SIGNATURE"] || c.headers["payment-signature"])).toBe(false);
    expect(calls.filter((c) => c.path === "/api/board/post")).toHaveLength(1);
  });

  it("masks the key even if an upstream error message echoes it", async () => {
    const { ctx } = harness({
      "GET /api/mcp": mcpList,
      "POST /api/mcp": () => Response.json({ jsonrpc: "2.0", id: 2, error: { code: -32603, message: `bad key ${SECRET}` } }),
    });
    const result = await runScoutCycle(ctx, createScoutState({ [SCOUT_SESSION_KEY_ENV]: SECRET }));
    expect(result.ok).toBe(false);
    expect(JSON.stringify(result)).not.toContain(SECRET);
    expect(formatCycle(result, ctx)).not.toContain(SECRET);
  });
});
