import { afterAll, afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import { AjvJsonSchemaValidator } from "@modelcontextprotocol/sdk/validation/ajv";

mock.module("server-only", () => ({}));

const {
  QUOTE_PREVIEW_OUTPUT_SCHEMA,
  QUOTE_PREVIEW_RATE_LIMIT,
  QUOTE_PREVIEW_TTL_MS,
  QUOTE_PREVIEW_UPSTREAM_BUDGET,
  amountSteps,
  baseUnitsToUi,
  quotePreview,
  resetQuotePreviewForTests,
} = await import("./quote-preview");
type QuoteRiskContext = import("./quote-preview").QuoteRiskContext;
const { handleMcpRequest } = await import("./mcp");
const { GET } = await import("@/app/api/agents/quote-preview/route");
const { POST: mcpPost } = await import("@/app/api/mcp/route");
const { resetRateLimitsForTests } = await import("@/lib/http/rate-limit");
const { SWAP_ASSETS } = await import("@/lib/ai/swap-assets");
const { ANONL_MAINNET_MINT } = await import("@/lib/solana/anonl-token");

const WSOL = SWAP_ASSETS.SOL.mint;
const WIF = SWAP_ASSETS.WIF.mint;
// A long-tail mint from the production trial (CLAUDIA); not in the catalog.
const LONG_TAIL = "2j5SaS7xy776qCBpyPQbZjyQSAtKiFgrwjfErthnW2ZM";
const OTHER = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";
const COMPUTED = "App-computed — not a CoinGecko field.";

const RISK: QuoteRiskContext = {
  available: true,
  flagCount: 1,
  flagChecks: 6,
  flags: ["top10_concentration"],
  riskTag: "flagged",
  mintAuthority: "revoked",
  freezeAuthority: "active",
  dataFreshness: "live",
  asOf: "2026-12-08T22:07:02.345Z",
  attribution: { label: "Data by CoinGecko API", url: "https://www.coingecko.com" },
  computedDisclaimer: COMPUTED,
  note: "flags are app-computed",
};

type Responder = (url: URL, init?: RequestInit) => Response | Promise<Response>;

function jupiter(respond: Responder) {
  const calls: URL[] = [];
  const fetchMock = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    calls.push(url);
    return respond(url, init);
  }) as typeof fetch;
  return { calls, fetch: fetchMock };
}

function quoteBody(url: URL, over: Record<string, unknown> = {}) {
  return {
    inputMint: url.searchParams.get("inputMint"),
    outputMint: url.searchParams.get("outputMint"),
    inAmount: url.searchParams.get("amount"),
    outAmount: "7104500123",
    otherAmountThreshold: "7033455121",
    swapMode: "ExactIn",
    slippageBps: 100,
    priceImpactPct: "0.0123",
    routePlan: [
      { swapInfo: { label: "Pump.fun Amm", ammKey: "x" }, percent: 100 },
      { swapInfo: { label: "Meteora DLMM‮<script>", ammKey: "y" }, percent: 100 },
    ],
    ...over,
  };
}

const routed: Responder = (url) => Response.json(quoteBody(url));
const deps = (j: { fetch: typeof fetch }, extra: Record<string, unknown> = {}) => ({
  fetch: j.fetch,
  decimals: async () => 6,
  risk: async () => RISK,
  ...extra,
});

/** Every key path and every string value in a payload. */
function walk(value: unknown, path = "$", out: { path: string; key: string; value: unknown }[] = []) {
  if (Array.isArray(value)) value.forEach((item, i) => walk(item, `${path}[${i}]`, out));
  else if (value && typeof value === "object") {
    for (const [key, child] of Object.entries(value)) {
      out.push({ path: `${path}.${key}`, key, value: child });
      walk(child, `${path}.${key}`, out);
    }
  }
  return out;
}

function collectUndeclared(val: unknown, schema: Record<string, unknown>, path = "$", out: string[] = []): string[] {
  if (!schema || val === null || val === undefined || typeof val !== "object" || Array.isArray(val)) return out;
  const props = schema.properties as Record<string, Record<string, unknown>> | undefined;
  if (!props) return out;
  for (const [key, child] of Object.entries(val as Record<string, unknown>)) {
    if (!(key in props)) out.push(`${path}.${key}`);
    else collectUndeclared(child, props[key]!, `${path}.${key}`, out);
  }
  return out;
}

function expectSchemaValid(payload: Record<string, unknown>) {
  const verdict = new AjvJsonSchemaValidator().getValidator(QUOTE_PREVIEW_OUTPUT_SCHEMA as unknown as Record<string, unknown>)(payload);
  expect(verdict.valid, verdict.errorMessage).toBe(true);
  expect(collectUndeclared(payload, QUOTE_PREVIEW_OUTPUT_SCHEMA as unknown as Record<string, unknown>)).toEqual([]);
}

/** Nothing signable: no transaction-like key, no Blink/Action/x402 reference, no URL but CoinGecko's attribution link. */
function expectNothingSignable(payload: Record<string, unknown>) {
  expect(payload.executable).toBe(false);
  for (const { path, key, value } of walk(payload)) {
    expect(key, path).not.toMatch(/transaction|^tx$|blink|actionurl|swapinstruction|signature|wallet|account|payment|fee/i);
    if (typeof value !== "string") continue;
    if (path !== "$.riskContext.attribution.url") expect(value, path).not.toMatch(/https?:\/\/|solana-action:|solana:/i);
    expect(value, path).not.toMatch(/\/api\/(actions|x402)|\/blink\//i);
    // A serialized transaction is hundreds of base64 characters; nothing here comes close.
    expect(value, path).not.toMatch(/[A-Za-z0-9+/=]{120,}/);
  }
  expect((payload.riskContext as { attribution?: { url?: string } } | undefined)?.attribution?.url ?? "https://www.coingecko.com")
    .toBe("https://www.coingecko.com");
}

const saved = { v1: process.env.JUPITER_V1_URL, only: process.env.JUPITER_V1_ONLY, key: process.env.JUPITER_API_KEY, cg: process.env.COINGECKO_API_KEY };
const realFetch = globalThis.fetch;

beforeEach(() => {
  resetQuotePreviewForTests();
  resetRateLimitsForTests();
  delete process.env.JUPITER_V1_URL;
  delete process.env.JUPITER_V1_ONLY;
  delete process.env.JUPITER_API_KEY;
  delete process.env.COINGECKO_API_KEY;
});
afterEach(() => {
  globalThis.fetch = realFetch;
});
afterAll(() => {
  resetQuotePreviewForTests();
  resetRateLimitsForTests();
  for (const [name, value] of [["JUPITER_V1_URL", saved.v1], ["JUPITER_V1_ONLY", saved.only], ["JUPITER_API_KEY", saved.key], ["COINGECKO_API_KEY", saved.cg]] as const) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
});

describe("amount and unit math", () => {
  test("base units become UI units exactly, with decimals applied once", () => {
    expect(baseUnitsToUi(7104500123n, 6)).toBe("7104.500123");
    expect(baseUnitsToUi(7104500123n, 0)).toBe("7104500123");
    expect(baseUnitsToUi(1n, 9)).toBe("0.000000001");
    expect(baseUnitsToUi(1_000_000n, 6)).toBe("1");
    // Beyond 2^53: a float would lose the low digits.
    expect(baseUnitsToUi(18446744073709551615n, 9)).toBe("18446744073.709551615");
  });

  test("amounts are quoted in whole 0.01 SOL steps", () => {
    expect(amountSteps(0.1)).toBe(10n);
    expect(amountSteps(0.29)).toBe(29n);
    expect(amountSteps(0.014)).toBe(1n);
    expect(amountSteps(10)).toBe(1000n);
  });
});

describe("quotePreview with a mocked Jupiter", () => {
  test("routed quote: lamports sent as an integer, output in base and UI units, nothing signable", async () => {
    const j = jupiter(routed);
    const now = Date.parse("2026-12-08T22:40:00.000Z");
    const result = await quotePreview({ mint: LONG_TAIL, amountSol: 0.25 }, deps(j, { now: () => now }));

    expect(j.calls).toHaveLength(1);
    const sent = j.calls[0]!;
    expect(`${sent.origin}${sent.pathname}`).toBe("https://lite-api.jup.ag/swap/v1/quote");
    expect(Object.fromEntries(sent.searchParams)).toEqual({ inputMint: WSOL, outputMint: LONG_TAIL, amount: "250000000", slippageBps: "100" });

    expect(result).toMatchObject({
      routeFound: true,
      executable: false,
      source: "Jupiter",
      inputSymbol: "SOL",
      inputMint: WSOL,
      outputMint: LONG_TAIL,
      amountSol: 0.25,
      amountSolRequested: 0.25,
      inAmountLamports: "250000000",
      slippageBps: 100,
      outAmountBaseUnits: "7104500123",
      minOutAmountBaseUnits: "7033455121",
      outDecimals: 6,
      decimalsSource: "solana_mint_account",
      expectedOut: "7104.500123",
      minOut: "7033.455121",
      priceImpactPct: 1.23,
      priceImpactRaw: "0.0123",
      routeHops: 2,
      quotedAt: "2026-12-08T22:40:00.000Z",
      cached: false,
      catalogSymbol: null,
    });
    expect(String(result.executionNote)).toContain("does not build, sign or submit a swap for unlisted mints");
    // Venue labels are third-party text: non-ASCII is stripped and they are declared untrusted.
    expect(result.routeLabels).toEqual(["Pump.fun Amm", "Meteora DLMM<script>"]);
    expect((result.untrustedText as { fields: string[] }).fields).toEqual(["routeLabels[]"]);
    expect(result.riskContext).toMatchObject({
      available: true,
      flagCount: 1,
      mintAuthority: "revoked",
      freezeAuthority: "active",
      computedDisclaimer: COMPUTED,
      attribution: { label: "Data by CoinGecko API", url: "https://www.coingecko.com" },
    });
    expectSchemaValid(result);
    expectNothingSignable(result);
  });

  test("default amount is 0.1 SOL; a catalog mint uses catalog decimals and names its symbol", async () => {
    const j = jupiter(routed);
    let decimalsCalls = 0;
    const result = await quotePreview({ mint: WIF }, deps(j, { decimals: async () => { decimalsCalls += 1; return 9; } }));
    expect(j.calls[0]!.searchParams.get("amount")).toBe("100000000");
    expect(result).toMatchObject({ amountSol: 0.1, outDecimals: 6, decimalsSource: "verified_catalog", catalogSymbol: "WIF", executable: false });
    expect(decimalsCalls).toBe(0);
    expectSchemaValid(result);
  });

  test("unreadable decimals are never guessed: base units only, UI amounts null", async () => {
    const j = jupiter(routed);
    const result = await quotePreview({ mint: LONG_TAIL }, deps(j, { decimals: async () => null }));
    expect(result).toMatchObject({ routeFound: true, outAmountBaseUnits: "7104500123", outDecimals: null, decimalsSource: "unavailable", expectedOut: null, minOut: null });
    expect(String(result.note)).toContain("rather than guessed");
    expectSchemaValid(result);
    expectNothingSignable(result);
  });

  test("an out-of-range price impact is not shown as a figure", async () => {
    const j = jupiter((url) => Response.json(quoteBody(url, { priceImpactPct: "37.5" })));
    const result = await quotePreview({ mint: LONG_TAIL }, deps(j));
    expect(result).toMatchObject({ routeFound: true, priceImpactPct: null, priceImpactRaw: "37.5" });
    expectSchemaValid(result);
  });

  test("no route is a clean answer and is not retried on the next host", async () => {
    const j = jupiter(() => Response.json({ error: "Could not find any route", errorCode: "COULD_NOT_FIND_ANY_ROUTE" }, { status: 400 }));
    const result = await quotePreview({ mint: LONG_TAIL }, deps(j));
    expect(j.calls).toHaveLength(1);
    expect(result).toMatchObject({ routeFound: false, reason: "no_route", retryable: false, executable: false, cached: false });
    expect(result.outAmountBaseUnits).toBeUndefined();
    expect(result.expectedOut).toBeUndefined();
    expect(result.riskContext).toMatchObject({ available: true, computedDisclaimer: COMPUTED });
    expectSchemaValid(result);
    expectNothingSignable(result);
  });

  test("upstream timeout: clean retryable answer within the budget", async () => {
    const j = jupiter((_url, init) => new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(init.signal!.reason));
    }));
    const started = Date.now();
    const result = await quotePreview({ mint: LONG_TAIL }, deps(j, { timeoutMs: 60 }));
    expect(Date.now() - started).toBeLessThan(1_000);
    expect(result).toMatchObject({ routeFound: false, reason: "upstream_timeout", retryable: true, executable: false });
    expect(String(result.message)).toContain("did not answer");
    expectSchemaValid(result);
    expectNothingSignable(result);
  });

  test("upstream 429 on every host: clean retryable answer, upstream text not echoed", async () => {
    const j = jupiter(() => new Response("rate limited https://secret.example/key=abc", { status: 429 }));
    const result = await quotePreview({ mint: LONG_TAIL }, deps(j));
    expect(j.calls.map((url) => url.origin)).toEqual(["https://lite-api.jup.ag", "https://api.jup.ag"]);
    expect(result).toMatchObject({ routeFound: false, reason: "upstream_rate_limited", retryable: true });
    expect(JSON.stringify(result)).not.toContain("secret.example");
    expectSchemaValid(result);
    expectNothingSignable(result);
  });

  test("a 429 on the first host falls through to the next host's quote", async () => {
    const j = jupiter((url) => (url.origin === "https://lite-api.jup.ag" ? new Response(null, { status: 429 }) : routed(url)));
    const result = await quotePreview({ mint: LONG_TAIL }, deps(j));
    expect(j.calls).toHaveLength(2);
    expect(result.routeFound).toBe(true);
  });

  test("a quote for a different mint or amount, or a malformed body, is never shown", async () => {
    for (const body of [
      (url: URL) => quoteBody(url, { outputMint: OTHER }),
      (url: URL) => quoteBody(url, { inAmount: "1" }),
      (url: URL) => quoteBody(url, { outAmount: "0" }),
      (url: URL) => quoteBody(url, { routePlan: [] }),
      () => "<html>",
    ]) {
      resetQuotePreviewForTests();
      const j = jupiter((url) => Response.json(body(url)));
      const result = await quotePreview({ mint: LONG_TAIL }, deps(j));
      expect(result).toMatchObject({ routeFound: false, reason: "upstream_unavailable", retryable: true });
      expectSchemaValid(result);
    }
  });

  test("JUPITER_API_KEY goes only to api.jup.ag and never into the result", async () => {
    process.env.JUPITER_API_KEY = "jup_test_key_123";
    const seen: Array<[string, string | null]> = [];
    const j = jupiter((url, init) => {
      seen.push([url.origin, new Headers(init?.headers).get("x-api-key")]);
      return url.origin === "https://api.jup.ag" ? routed(url) : new Response(null, { status: 500 });
    });
    const result = await quotePreview({ mint: LONG_TAIL }, deps(j));
    expect(seen).toEqual([["https://lite-api.jup.ag", null], ["https://api.jup.ag", "jup_test_key_123"]]);
    expect(JSON.stringify(result)).not.toContain("jup_test_key_123");
  });

  test("cache hit makes no second upstream call; another amount step or an expired entry does", async () => {
    const j = jupiter(routed);
    let now = 1_000_000;
    const d = deps(j, { now: () => now });
    const first = await quotePreview({ mint: LONG_TAIL, amountSol: 0.1 }, d);
    now += QUOTE_PREVIEW_TTL_MS - 1;
    const second = await quotePreview({ mint: LONG_TAIL, amountSol: 0.1 }, d);
    // 0.104 rounds to the same 0.01 SOL step.
    const sameStep = await quotePreview({ mint: LONG_TAIL, amountSol: 0.104 }, d);
    expect(j.calls).toHaveLength(1);
    expect(first.cached).toBe(false);
    expect(second.cached).toBe(true);
    expect(sameStep).toMatchObject({ cached: true, amountSol: 0.1, amountSolRequested: 0.104 });
    expect(second.quotedAt).toBe(first.quotedAt);
    expect(second.outAmountBaseUnits).toBe(first.outAmountBaseUnits);

    await quotePreview({ mint: LONG_TAIL, amountSol: 0.2 }, d);
    expect(j.calls).toHaveLength(2);
    now += 2;
    const expired = await quotePreview({ mint: LONG_TAIL, amountSol: 0.1 }, d);
    expect(j.calls).toHaveLength(3);
    expect(expired.cached).toBe(false);
  });

  test("no_route is cached for the full window; an upstream failure only briefly", async () => {
    let now = 5_000_000;
    const noRoute = jupiter(() => Response.json({ errorCode: "TOKEN_NOT_TRADABLE" }, { status: 400 }));
    await quotePreview({ mint: LONG_TAIL }, deps(noRoute, { now: () => now }));
    now += 20_000;
    expect(await quotePreview({ mint: LONG_TAIL }, deps(noRoute, { now: () => now }))).toMatchObject({ reason: "no_route", cached: true });
    expect(noRoute.calls).toHaveLength(1);

    const down = jupiter(() => new Response(null, { status: 502 }));
    await quotePreview({ mint: OTHER }, deps(down, { now: () => now }));
    const calls = down.calls.length;
    now += 2_000;
    await quotePreview({ mint: OTHER }, deps(down, { now: () => now }));
    expect(down.calls).toHaveLength(calls);
    now += 4_000;
    await quotePreview({ mint: OTHER }, deps(down, { now: () => now }));
    expect(down.calls.length).toBeGreaterThan(calls);
  });

  test("the instance-wide upstream budget answers busy without calling Jupiter", async () => {
    const j = jupiter(routed);
    const now = 9_000_000;
    for (let step = 1; step <= QUOTE_PREVIEW_UPSTREAM_BUDGET.limit; step += 1) {
      await quotePreview({ mint: LONG_TAIL, amountSol: step / 100 }, deps(j, { now: () => now }));
    }
    expect(j.calls).toHaveLength(QUOTE_PREVIEW_UPSTREAM_BUDGET.limit);
    const busy = await quotePreview({ mint: LONG_TAIL, amountSol: 9.99 }, deps(j, { now: () => now }));
    expect(j.calls).toHaveLength(QUOTE_PREVIEW_UPSTREAM_BUDGET.limit);
    expect(busy).toMatchObject({ routeFound: false, reason: "busy", retryable: true, cached: false });
    expect(busy.retryAfterSeconds).toBeGreaterThan(0);
    expectSchemaValid(busy);
    // An already-cached answer is still served.
    expect((await quotePreview({ mint: LONG_TAIL, amountSol: 0.01 }, deps(j, { now: () => now }))).cached).toBe(true);
  });

  test("$ANONL (no pool) is answered without asking Jupiter", async () => {
    const j = jupiter(routed);
    const result = await quotePreview({ mint: ANONL_MAINNET_MINT }, deps(j));
    expect(j.calls).toHaveLength(0);
    expect(result).toMatchObject({ routeFound: false, reason: "no_route", retryable: false, executable: false });
    expectSchemaValid(result);
    expectNothingSignable(result);
  });

  test("a failing or keyless risk lookup never fails the quote", async () => {
    const j = jupiter(routed);
    const thrown = await quotePreview({ mint: LONG_TAIL, amountSol: 0.3 }, deps(j, { risk: async () => { throw new Error("boom https://secret.example"); } }));
    expect(thrown).toMatchObject({ routeFound: true, riskContext: { available: false, reason: "unavailable", computedDisclaimer: COMPUTED } });
    expect(JSON.stringify(thrown)).not.toContain("secret.example");
    expectSchemaValid(thrown);
    const result = await quotePreview({ mint: LONG_TAIL }, { fetch: j.fetch, decimals: async () => 6 });
    // Keyless test process: the real dossier lookup answers live_unavailable.
    expect(result.routeFound).toBe(true);
    expect(result.riskContext).toMatchObject({ available: false, reason: "live_unavailable", computedDisclaimer: COMPUTED });
    expectSchemaValid(result);
    expectNothingSignable(result);
  });

  test("bad mint and out-of-bounds amount are rejected before any upstream call, with a fix", async () => {
    const j = jupiter(routed);
    for (const [args, path, hint] of [
      [{}, "mint", "32 to 44 base58 characters"],
      [{ mint: 42 }, "mint", "32 to 44 base58 characters"],
      [{ mint: "0OIl_not_a_solana_address_!@#" }, "mint", "32 to 44 base58 characters"],
      [{ mint: "abc" }, "mint", "32 to 44 base58 characters"],
      [{ mint: "1".repeat(45) }, "mint", "32 to 44 base58 characters"],
      // Right alphabet and length, but 33 bytes when decoded.
      [{ mint: "z".repeat(44) }, "mint", "32-byte Solana address"],
      [{ mint: WSOL }, "mint", "input side of this quote"],
      [{ mint: LONG_TAIL, amountSol: 0.009 }, "amountSol", "between 0.01 and 10"],
      [{ mint: LONG_TAIL, amountSol: 10.01 }, "amountSol", "between 0.01 and 10"],
      [{ mint: LONG_TAIL, amountSol: 0 }, "amountSol", "between 0.01 and 10"],
      [{ mint: LONG_TAIL, amountSol: -1 }, "amountSol", "between 0.01 and 10"],
      [{ mint: LONG_TAIL, amountSol: "0.1" }, "amountSol", "JSON number"],
      [{ mint: LONG_TAIL, amountSol: Number.NaN }, "amountSol", "JSON number"],
      [{ mint: LONG_TAIL, amountSol: Number.POSITIVE_INFINITY }, "amountSol", "between 0.01 and 10"],
    ] as const) {
      const res = await handleMcpRequest({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "anonl_quote_preview", arguments: args } });
      const error = (res.json as { error?: { code: number; data?: { issues: { path: string; message: string }[] } } }).error;
      expect(error?.code, JSON.stringify(args)).toBe(-32602);
      expect(error?.data?.issues, JSON.stringify(args)).toHaveLength(1);
      expect(error?.data?.issues[0]?.path, JSON.stringify(args)).toBe(path);
      expect(error?.data?.issues[0]?.message, JSON.stringify(args)).toContain(hint);
      await expect(quotePreview(args, deps(j))).rejects.toThrow();
    }
    expect(j.calls).toHaveLength(0);
  });
});

describe("MCP tool anonl_quote_preview and GET /api/agents/quote-preview", () => {
  async function call(args: Record<string, unknown>) {
    const res = await handleMcpRequest({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "anonl_quote_preview", arguments: args } });
    return res.json as { result?: { isError: boolean; structuredContent?: Record<string, unknown>; content: { text: string }[] }; error?: { code: number } };
  }

  test("the declared outputSchema matches the live tool payload for a quote and for no route", async () => {
    const listed = await handleMcpRequest({ jsonrpc: "2.0", id: 1, method: "tools/list" });
    const tool = (listed.json as { result: { tools: Array<Record<string, unknown>> } }).result.tools.find((t) => t.name === "anonl_quote_preview")!;
    expect(tool.annotations).toMatchObject({ readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true });
    expect(String(tool.description)).toContain("never returns a transaction");
    expect(tool.outputSchema).toEqual(QUOTE_PREVIEW_OUTPUT_SCHEMA as unknown as Record<string, unknown>);
    const validate = new AjvJsonSchemaValidator().getValidator(tool.outputSchema as Record<string, unknown>);

    const j = jupiter((url) =>
      url.searchParams.get("outputMint") === OTHER
        ? Response.json({ errorCode: "COULD_NOT_FIND_ANY_ROUTE" }, { status: 400 })
        : routed(url));
    globalThis.fetch = j.fetch;

    // WIF: decimals come from the catalog, so no RPC is needed.
    const quoted = await call({ mint: WIF, amountSol: 0.5 });
    expect(quoted.result?.isError).toBe(false);
    const payload = quoted.result!.structuredContent!;
    expect(payload).toMatchObject({ routeFound: true, executable: false, inAmountLamports: "500000000", expectedOut: "7104.500123", source: "Jupiter" });
    expect(JSON.parse(quoted.result!.content[0]!.text)).toEqual(payload);
    const verdict = validate(payload);
    expect(verdict.valid, verdict.errorMessage).toBe(true);
    expect(collectUndeclared(payload, tool.outputSchema as Record<string, unknown>)).toEqual([]);
    expectNothingSignable(payload);

    const none = await call({ mint: OTHER });
    expect(none.error).toBeUndefined();
    expect(none.result?.isError).toBe(false);
    expect(none.result!.structuredContent).toMatchObject({ routeFound: false, reason: "no_route", executable: false });
    expect(validate(none.result!.structuredContent!).valid).toBe(true);
    expect(collectUndeclared(none.result!.structuredContent, tool.outputSchema as Record<string, unknown>)).toEqual([]);
    expectNothingSignable(none.result!.structuredContent!);
  });

  test("unknown arguments are a tool error naming the accepted ones", async () => {
    const res = await call({ mint: WIF, account: "someone", slippageBps: 5000 });
    expect(res.result?.isError).toBe(true);
    expect(res.result?.structuredContent).toBeUndefined();
    expect(JSON.parse(res.result!.content[0]!.text)).toMatchObject({ unknownFields: ["account", "slippageBps"], accepted: ["mint", "amountSol"] });
  });

  test("the dead ends name anonl_quote_preview as the read-only next step", async () => {
    const blink = await handleMcpRequest({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "anonl_create_blink", arguments: { inputSymbol: "SOL", outputSymbol: "CLAUDIA", amount: 0.1 } } });
    const blinkResult = (blink.json as { result: { isError: boolean; content: { text: string }[] } }).result;
    expect(blinkResult.isError).toBe(true);
    expect(blinkResult.content[0]!.text).toContain("anonl_quote_preview");
    const mintAsSymbol = await handleMcpRequest({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "anonl_create_blink", arguments: { inputSymbol: LONG_TAIL } } });
    expect((mintAsSymbol.json as { result: { content: { text: string }[] } }).result.content[0]!.text).toContain("anonl_quote_preview");

    for (const [name, args] of [["anonl_scan_pools", {}], ["anonl_token_dossier", { mint: WIF }]] as const) {
      const res = await handleMcpRequest({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } });
      expect(String((res.json as { result: { structuredContent: { swapNote: string } } }).result.structuredContent.swapNote)).toContain("anonl_quote_preview");
    }
  });

  test("HTTP twin: 200 quote, 200 no route, 400 with a fix, 503 when Jupiter cannot be asked, never a 500", async () => {
    const j = jupiter((url) => {
      const mint = url.searchParams.get("outputMint");
      if (mint === OTHER) return Response.json({ errorCode: "COULD_NOT_FIND_ANY_ROUTE" }, { status: 400 });
      if (mint === SWAP_ASSETS.JUP.mint) return new Response(null, { status: 429 });
      return routed(url);
    });
    globalThis.fetch = j.fetch;
    const get = (query: string) => GET(new Request(`http://127.0.0.1:3000/api/agents/quote-preview${query}`));

    const ok = await get(`?mint=${WIF}&amountSol=0.5`);
    expect(ok.status).toBe(200);
    expect(ok.headers.get("cache-control")).toBe("private, no-store");
    expect(ok.headers.get("access-control-allow-origin")).toBe("*");
    const body = (await ok.json()) as Record<string, unknown>;
    expect(body).toMatchObject({ routeFound: true, executable: false, amountSol: 0.5, expectedOut: "7104.500123" });
    expectSchemaValid(body);
    expectNothingSignable(body);

    const none = await get(`?mint=${OTHER}`);
    expect(none.status).toBe(200);
    expect(await none.json()).toMatchObject({ routeFound: false, reason: "no_route", amountSol: 0.1 });

    const limited = await get(`?mint=${SWAP_ASSETS.JUP.mint}`);
    expect(limited.status).toBe(503);
    expect(await limited.json()).toMatchObject({ routeFound: false, reason: "upstream_rate_limited", retryable: true });

    for (const query of ["", "?mint=nope", `?mint=${WIF}&amountSol=abc`, `?mint=${WIF}&amountSol=50`, `?mint=${WIF}&account=x`]) {
      const bad = await get(query);
      expect(bad.status, query).toBe(400);
      const error = (await bad.json()) as { error: string; issues: { message: string }[] };
      expect(error.error).toBe("invalid_request");
      expect(error.issues[0]!.message.length).toBeGreaterThan(20);
    }
  });

  test("the HTTP twin and the MCP tool are rate limited per client", async () => {
    globalThis.fetch = jupiter(routed).fetch;
    process.env.VERCEL = "1";
    try {
      const headers = { "x-vercel-forwarded-for": "203.0.113.9" };
      let last: Response | undefined;
      for (let i = 0; i <= QUOTE_PREVIEW_RATE_LIMIT.limit; i += 1) {
        last = await GET(new Request(`http://127.0.0.1:3000/api/agents/quote-preview?mint=${WIF}`, { headers }));
      }
      expect(last!.status).toBe(429);
      expect(last!.headers.get("retry-after")).toBeTruthy();
      // The MCP tool shares the bucket for the same client; other tools are unaffected.
      const rpc = (name: string, args: Record<string, unknown>) => mcpPost(new Request("http://127.0.0.1:3000/api/mcp", {
        method: "POST",
        headers: { ...headers, "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
      }));
      expect((await rpc("anonl_quote_preview", { mint: WIF })).status).toBe(429);
      expect((await rpc("anonl_check_rewards", {})).status).toBe(200);
    } finally {
      delete process.env.VERCEL;
    }
  });
});
