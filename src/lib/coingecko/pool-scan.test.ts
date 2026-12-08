import { beforeEach, describe, expect, it, mock } from "bun:test";
import type { Coingecko } from "@coingecko/coingecko-typescript";

import { USDC_SOLANA_MINT, WRAPPED_SOL_MINT } from "@/contracts/solana";

mock.module("server-only", () => ({}));

const { getCoinGeckoCache } = await import("./cache");
const {
  SAMPLE_POOL_SCAN_ROWS,
  POOL_SCAN_SAMPLE_CAPTURED_AT,
  extractSafetyFacts,
  parseAuthorityStatus,
  parseHoneypot,
  parseUsdOrNull,
  pickScannedToken,
  UPSTREAM_FAILURE_TTL_MS,
  scanSolanaLongTailPools,
} = await import("./pool-scan");
const { buildPoolScanCardProps, fetchPoolScanProps, verifiedSwapSymbol } = await import("@/lib/ai/pool-scan-props");
const { POOL_SCAN_COMPUTED_DISCLAIMER, PoolScanCardPropsSchema, computePoolRisk, detectPoolScanMode, formatPoolRiskTag } = await import(
  "@/lib/ai/pool-scan-card"
);
const { SWAP_ASSETS } = await import("@/lib/ai/swap-assets");
const { detectChatIntent } = await import("@/lib/ai/intent");
const { specFromCard, validateAnonlSpec } = await import("@/lib/ai/catalog");
const { generateDeterministicFallback } = await import("@/lib/ai/agent");
const { handleMcpRequest, listMcpToolNames } = await import("@/lib/agents/mcp");
const { groundPoolScanSpec } = await import("@/lib/ai/ground-pool-scan-spec");
const { getSolanaTokenInfo } = await import("./solana");

// Test-only token/pool ids (44 chars). They never ship in product fallbacks.
const TOKEN_A = "TestMintAaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const TOKEN_B = "TestMintBbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
const POOL_A = "TestPoolAaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const POOL_B = "TestPoolBbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";

function pool(id: string, address: string, name: string, base: string, quote: string, reserve: string, vol: string, created: string) {
  return {
    id: `solana_${address}`,
    type: "pool",
    attributes: {
      address,
      name,
      pool_created_at: created,
      reserve_in_usd: reserve,
      volume_usd: { h24: vol, h1: "0" },
      price_change_percentage: {},
      transactions: { h24: { buys: 10, sells: 5 } },
    },
    relationships: {
      base_token: { data: { id: `solana_${base}`, type: "token" } },
      quote_token: { data: { id: `solana_${quote}`, type: "token" } },
      dex: { data: { id: "raydium", type: "dex" } },
    },
  };
}

const MEGAFILTER_FIXTURE = {
  data: [
    pool("a", POOL_A, "AAA / SOL", TOKEN_A, WRAPPED_SOL_MINT, "84210.5", "412890.8", "2026-12-05T10:00:00Z"),
    // Quote-first pool: the scanned token must be TOKEN_B, not USDC.
    pool("b", POOL_B, "USDC / BBB", USDC_SOLANA_MINT, TOKEN_B, "4200", "1500", "2026-12-05T11:30:00Z"),
    ...Array.from({ length: 8 }, (_, i) =>
      pool(`x${i}`, `TestPoolX${i}`.padEnd(44, "x"), `X${i} / SOL`, `TestMintX${i}`.padEnd(44, "x"), WRAPPED_SOL_MINT, "20000", "9000", "2026-12-05T09:00:00Z"),
    ),
  ],
  included: [
    { id: `solana_${TOKEN_A}`, type: "token", attributes: { address: TOKEN_A, symbol: "AAA" } },
    { id: `solana_${TOKEN_B}`, type: "token", attributes: { address: TOKEN_B, symbol: "BBB" } },
    { id: `solana_${WRAPPED_SOL_MINT}`, type: "token", attributes: { address: WRAPPED_SOL_MINT, symbol: "SOL" } },
    { id: `solana_${USDC_SOLANA_MINT}`, type: "token", attributes: { address: USDC_SOLANA_MINT, symbol: "USDC" } },
    { id: "raydium", type: "dex", attributes: { name: "Raydium" } },
  ],
};

function tokenInfo(mint: string, mintAuthority: string | null, freezeAuthority: string | null, top10: string | undefined) {
  return {
    data: {
      id: `solana_${mint}`,
      type: "token",
      attributes: {
        address: mint,
        mint_authority: mintAuthority,
        freeze_authority: freezeAuthority,
        holders: { count: 1234, distribution_percentage: top10 === undefined ? {} : { top_10: top10, "11_20": "5", "21_40": "5", rest: "60" } },
      },
    },
  };
}

function mockClient(opts: { megafilterError?: Error & { status?: number }; failInfoFor?: string[] } = {}) {
  const megafilterCalls: Array<Record<string, unknown>> = [];
  const infoCalls: string[] = [];
  const client = {
    onchain: {
      pools: {
        megafilter: {
          get: async (params: Record<string, unknown>) => {
            megafilterCalls.push(params);
            if (opts.megafilterError) throw opts.megafilterError;
            return MEGAFILTER_FIXTURE;
          },
        },
      },
      networks: {
        tokens: {
          info: {
            get: async (mint: string, params: { network: string }) => {
              infoCalls.push(`${params.network}:${mint}`);
              if (opts.failInfoFor?.includes(mint)) throw new Error("HTTP 500");
              if (mint === TOKEN_A) return tokenInfo(mint, "no", "no", "18.2");
              if (mint === TOKEN_B) return tokenInfo(mint, "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU", "no", "72.5");
              return tokenInfo(mint, null, null, undefined);
            },
          },
        },
      },
    },
  } as unknown as Coingecko;
  return { client, megafilterCalls, infoCalls };
}

beforeEach(() => {
  getCoinGeckoCache().invalidate();
});

describe("safety facts", () => {
  it("treats only CoinGecko's documented \"no\" as revoked; null and other strings are unknown", () => {
    expect(parseAuthorityStatus("no")).toBe("revoked");
    expect(parseAuthorityStatus(" No ")).toBe("revoked");
    expect(parseAuthorityStatus(null)).toBe("unknown");
    expect(parseAuthorityStatus(undefined)).toBe("unknown");
    expect(parseAuthorityStatus("7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU")).toBe("unknown");
    expect(parseAuthorityStatus("yes")).toBe("unknown");
    expect(parseAuthorityStatus("revoked")).toBe("unknown");
    expect(parseAuthorityStatus("")).toBe("unknown");
  });

  it("extracts top-10 share and holder count, rejecting out-of-range percentages", () => {
    const facts = extractSafetyFacts(tokenInfo(TOKEN_A, "no", null, "31.4") as never);
    expect(facts).toEqual({ safetyChecked: true, isHoneypot: false, mintAuthority: "revoked", freezeAuthority: "unknown", top10HoldersPct: 31.4, holdersCount: 1234, gtScore: null });
    expect(extractSafetyFacts(tokenInfo(TOKEN_A, "no", "no", "140") as never).top10HoldersPct).toBeNull();
    expect(extractSafetyFacts(tokenInfo(TOKEN_A, "no", "no", undefined) as never).top10HoldersPct).toBeNull();
  });

  const clean = {
    safetyChecked: true,
    mintAuthority: "revoked" as const,
    freezeAuthority: "revoked" as const,
    top10HoldersPct: 20,
    holdersCount: 5_000,
    liquidityUsd: 50_000,
    volume24hUsd: 20_000,
  };

  it("gives a zero-flag tag only when every fact is present and no check fires", () => {
    expect(computePoolRisk(clean)).toEqual({ riskTag: "no_flags", flags: [] });
  });

  it("labels tags as factual counts, never as an endorsement", () => {
    expect(formatPoolRiskTag({ riskTag: "no_flags", flags: [] })).toBe("0 of 6 flags");
    expect(formatPoolRiskTag({ riskTag: "caution", flags: [] })).toBe("0 of 6 flags · data missing");
    expect(formatPoolRiskTag({ riskTag: "high_risk", flags: ["a", "b"] })).toBe("2 of 6 flags");
    expect(formatPoolRiskTag({ riskTag: "unchecked", flags: [] })).toBe("Not checked");
  });

  it("reads CoinGecko is_honeypot: only true (or a true/yes string) is a flag", () => {
    expect(parseHoneypot(true)).toBe(true);
    expect(parseHoneypot("yes")).toBe(true);
    expect(parseHoneypot("true")).toBe(true);
    expect(parseHoneypot(false)).toBe(false);
    expect(parseHoneypot("unknown")).toBe(false);
    expect(parseHoneypot(undefined)).toBe(false);
    const info = tokenInfo(TOKEN_A, "no", "no", "10");
    (info.data.attributes as Record<string, unknown>).is_honeypot = true;
    expect(extractSafetyFacts(info as never).isHoneypot).toBe(true);
    expect(computePoolRisk({ ...clean, isHoneypot: true }))
      .toEqual({ riskTag: "caution", flags: ["CoinGecko flags token as honeypot"] });
  });

  it("missing liquidity, volume, holder count or top-10 share blocks the zero-flag tag", () => {
    for (const missing of [{ liquidityUsd: null }, { volume24hUsd: null }, { holdersCount: null }, { top10HoldersPct: null }]) {
      expect(computePoolRisk({ ...clean, ...missing })).toEqual({ riskTag: "caution", flags: [] });
    }
  });

  it("flags a low holder count: the live FSD case (17 holders, 0.7% top-10) is not low-flag", () => {
    const fsd = computePoolRisk({ ...clean, holdersCount: 17, top10HoldersPct: 0.7 });
    expect(fsd.riskTag).toBe("caution");
    expect(fsd.flags).toEqual(["17 holders (under 100)"]);
    expect(computePoolRisk({ ...clean, holdersCount: 100 }).riskTag).toBe("no_flags");
  });

  it("an authority not reported revoked is a flag, worded as a CoinGecko fact", () => {
    expect(computePoolRisk({ ...clean, mintAuthority: "unknown" }))
      .toEqual({ riskTag: "caution", flags: ["Mint authority not reported revoked"] });
    const high = computePoolRisk({ ...clean, mintAuthority: "unknown", freezeAuthority: "unknown", top10HoldersPct: 98.2, liquidityUsd: 4_000 });
    expect(high.riskTag).toBe("high_risk");
    expect(high.flags).toEqual([
      "Mint authority not reported revoked",
      "Freeze authority not reported revoked",
      "Top 10 holders own 98.2%",
      "Liquidity under $10K",
    ]);
    expect(high.flags.join(" ")).not.toMatch(/insider|team|dev|whale/i);
  });

  it("no token info at all is \"Not checked\"", () => {
    expect(computePoolRisk({ ...clean, safetyChecked: false, mintAuthority: "unknown", freezeAuthority: "unknown", top10HoldersPct: null, holdersCount: null }).riskTag)
      .toBe("unchecked");
  });
});

describe("live scan shaping", () => {
  it("calls megafilter for solana with good_gt_score only and caps token info calls at 6", async () => {
    const { client, megafilterCalls, infoCalls } = mockClient();
    const result = await scanSolanaLongTailPools({ client, mode: "new", limit: 50, now: () => Date.parse("2026-12-05T12:00:00Z") });

    expect(megafilterCalls).toHaveLength(1);
    expect(megafilterCalls[0]).toMatchObject({ networks: "solana", checks: "good_gt_score", sort: "pool_created_at_desc" });
    expect(String(megafilterCalls[0].checks)).not.toContain("no_honeypot");
    expect(infoCalls).toHaveLength(6);
    expect(infoCalls.every((call) => call.startsWith("solana:"))).toBe(true);
    expect(result.rows).toHaveLength(6);
    expect(result.dataFreshness).toBe("live");
    expect(result.asOf).toBe("2026-12-05T12:00:00.000Z");
  });

  it("uses h24_trending for trending mode and serves repeat scans from the cache", async () => {
    const { client, megafilterCalls, infoCalls } = mockClient();
    await scanSolanaLongTailPools({ client, mode: "trending", limit: 2 });
    await scanSolanaLongTailPools({ client, mode: "trending", limit: 2 });
    expect(megafilterCalls).toHaveLength(1);
    expect(megafilterCalls[0].sort).toBe("h24_trending");
    expect(infoCalls).toHaveLength(2);
  });

  it("shapes pair, age inputs, liquidity, volume and the long-tail side of quote-first pools", async () => {
    const { client } = mockClient();
    const { rows } = await scanSolanaLongTailPools({ client, limit: 2 });
    expect(rows[0]).toMatchObject({
      pair: "AAA / SOL",
      dexName: "Raydium",
      poolAddress: POOL_A,
      tokenSymbol: "AAA",
      tokenMint: TOKEN_A,
      poolCreatedAt: "2026-12-05T10:00:00Z",
      liquidityUsd: 84210.5,
      volume24hUsd: 412890.8,
      mintAuthority: "revoked",
      freezeAuthority: "revoked",
      top10HoldersPct: 18.2,
      riskTag: "no_flags",
    });
    expect(rows[1]).toMatchObject({
      tokenSymbol: "BBB",
      tokenMint: TOKEN_B,
      mintAuthority: "unknown",
      top10HoldersPct: 72.5,
      riskTag: "high_risk",
    });
    expect(pickScannedToken({ baseTokenAddress: WRAPPED_SOL_MINT, baseSymbol: "SOL", quoteTokenAddress: TOKEN_A, quoteSymbol: "AAA" } as never))
      .toEqual({ mint: TOKEN_A, symbol: "AAA" });
  });

  it("shows unknown safety facts (never sample facts) when a token info call fails", async () => {
    const { client } = mockClient({ failInfoFor: [TOKEN_A] });
    const result = await scanSolanaLongTailPools({ client, limit: 2 });
    expect(result.dataFreshness).toBe("live");
    expect(result.missingSafetyFacts).toBe(1);
    expect(result.rows[0]).toMatchObject({ mintAuthority: "unknown", freezeAuthority: "unknown", top10HoldersPct: null, riskTag: "unchecked" });
    expect(buildPoolScanCardProps(result).note).toContain("Safety facts unavailable for 1 row(s)");
  });
});

describe("scanner follow-ups", () => {
  it("skips pools where both sides are SOL/USDC/USDT instead of scanning wSOL as the token", async () => {
    const solUsdc = pool("q", "TestPoolQuoteqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq", "SOL / USDC", WRAPPED_SOL_MINT, USDC_SOLANA_MINT, "9000000", "50000000", "2023-03-01T00:00:00Z");
    const withQuotePool = { ...MEGAFILTER_FIXTURE, data: [solUsdc, ...MEGAFILTER_FIXTURE.data] };
    const infoCalls: string[] = [];
    const client = {
      onchain: {
        pools: { megafilter: { get: async () => withQuotePool } },
        networks: { tokens: { info: { get: async (mint: string) => { infoCalls.push(mint); return tokenInfo(mint, "no", "no", "10"); } } } },
      },
    } as unknown as Coingecko;
    const { rows } = await scanSolanaLongTailPools({ client, mode: "trending", limit: 2 });
    expect(rows.map((r) => r.pair)).toEqual(["AAA / SOL", "USDC / BBB"]);
    expect(infoCalls).not.toContain(WRAPPED_SOL_MINT);
    expect(infoCalls).not.toContain(USDC_SOLANA_MINT);
  });

  it("caches an upstream megafilter failure for ~15s so a 429 is not re-fired", async () => {
    const err = Object.assign(new Error("429 Too Many Requests"), { status: 429 });
    const { client, megafilterCalls } = mockClient({ megafilterError: err });
    const first = await scanSolanaLongTailPools({ client });
    const second = await scanSolanaLongTailPools({ client });
    expect(first.dataFreshness).toBe("saved_sample");
    expect(second.dataFreshness).toBe("saved_sample");
    expect(second.error).toContain("429");
    expect(megafilterCalls).toHaveLength(1);
  });

  it("retries after the failure marker expires, then serves the recovered data", async () => {
    const realNow = Date.now;
    let now = realNow();
    Date.now = () => now;
    try {
      let fail = true;
      let calls = 0;
      const client = {
        onchain: {
          pools: {
            megafilter: {
              get: async () => {
                calls += 1;
                if (fail) throw Object.assign(new Error("429 Too Many Requests"), { status: 429 });
                return MEGAFILTER_FIXTURE;
              },
            },
          },
          networks: { tokens: { info: { get: async (mint: string) => tokenInfo(mint, "no", "no", "18.2") } } },
        },
      } as unknown as Coingecko;

      expect((await scanSolanaLongTailPools({ client, limit: 1 })).dataFreshness).toBe("saved_sample");
      fail = false;
      now += UPSTREAM_FAILURE_TTL_MS - 1;
      expect((await scanSolanaLongTailPools({ client, limit: 1 })).dataFreshness).toBe("saved_sample");
      expect(calls).toBe(1); // still inside the failure window: not re-fired

      now += 2;
      const recovered = await scanSolanaLongTailPools({ client, limit: 1 });
      expect(recovered.dataFreshness).toBe("live");
      expect(calls).toBe(2);

      // The success cleared the marker; a cached success also wins over any marker set later.
      expect(getCoinGeckoCache().stats().keys.filter((k) => k.endsWith(":failed"))).toEqual([]);
      getCoinGeckoCache().set("cg:sol:scan:pool_created_at_desc:good_gt_score:5000:failed", "stale", UPSTREAM_FAILURE_TTL_MS);
      const again = await scanSolanaLongTailPools({ client, limit: 1 });
      expect(again.dataFreshness).toBe("live");
      expect(calls).toBe(2);
    } finally {
      Date.now = realNow;
    }
  });

  it("caches token info failures too, so a repeat scan makes only the megafilter call (cached)", async () => {
    const { client, megafilterCalls, infoCalls } = mockClient({ failInfoFor: [TOKEN_A, TOKEN_B] });
    await scanSolanaLongTailPools({ client, limit: 2 });
    const again = await scanSolanaLongTailPools({ client, limit: 2 });
    expect(megafilterCalls).toHaveLength(1);
    expect(infoCalls).toHaveLength(2);
    expect(again.missingSafetyFacts).toBe(2);
  });
});

describe("missing amounts", () => {
  it("keeps missing liquidity/volume as null (n/a), not $0, and blocks the clean tag", async () => {
    expect(parseUsdOrNull(undefined)).toBeNull();
    expect(parseUsdOrNull("")).toBeNull();
    expect(parseUsdOrNull("abc")).toBeNull();
    expect(parseUsdOrNull("0")).toBe(0);
    const noAmounts = {
      ...MEGAFILTER_FIXTURE,
      data: [{ ...MEGAFILTER_FIXTURE.data[0], attributes: { ...MEGAFILTER_FIXTURE.data[0].attributes, reserve_in_usd: undefined, volume_usd: {} } }],
    };
    const client = {
      onchain: {
        pools: { megafilter: { get: async () => noAmounts } },
        networks: { tokens: { info: { get: async (mint: string) => tokenInfo(mint, "no", "no", "18.2") } } },
      },
    } as unknown as Coingecko;
    const { rows } = await scanSolanaLongTailPools({ client, limit: 1 });
    expect(rows[0].liquidityUsd).toBeNull();
    expect(rows[0].volume24hUsd).toBeNull();
    expect(rows[0].riskTag).toBe("caution");
    expect(rows[0].flags).toEqual([]);
  });
});

describe("getSolanaTokenInfo authority fix", () => {
  it("reports revoked only for \"no\"; null and other strings are not revoked", async () => {
    const make = (mintAuthority: string | null, freezeAuthority: string | null) => ({
      onchain: { networks: { tokens: { info: { get: async (mint: string) => tokenInfo(mint, mintAuthority, freezeAuthority, "10") } } } },
    }) as unknown as Coingecko;
    const revoked = await getSolanaTokenInfo(TOKEN_A, { client: make("no", "no"), bypassCache: true });
    expect(revoked.mintRevoked).toBe(true);
    expect(revoked.freezeRevoked).toBe(true);
    const nulls = await getSolanaTokenInfo(TOKEN_B, { client: make(null, null), bypassCache: true });
    expect(nulls.mintRevoked).toBe(false);
    expect(nulls.freezeRevoked).toBe(false);
    const address = await getSolanaTokenInfo(POOL_A, { client: make("7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU", "yes"), bypassCache: true });
    expect(address.mintRevoked).toBe(false);
    expect(address.freezeRevoked).toBe(false);
  });
});

describe("gateway grounding", () => {
  const forged = (overrides: Record<string, unknown> = {}) => ({
    root: "card-poolscancard",
    elements: {
      "card-poolscancard": {
        type: "PoolScanCard",
        props: {
          title: "Newest Solana pools", mode: "new", network: "solana", checksUsed: "good_gt_score",
          dataFreshness: "live", asOf: "2026-12-05T12:00:00.000Z",
          rows: [{ ...SAMPLE_POOL_SCAN_ROWS[0], liquidityUsd: 9e9, riskTag: "no_flags", swapSymbol: "WIF" }],
          attribution: "Data by CoinGecko API", computedDisclaimer: "App-computed — not a CoinGecko field.",
          ...overrides,
        },
        children: [],
      },
    },
  });

  it("replaces a model-written PoolScanCard with the scan tool's output from this turn", async () => {
    const { client } = mockClient();
    const toolProps = await fetchPoolScanProps({ client, limit: 2 });
    const parts = [{
      type: "tool-scanSolanaPools", toolCallId: "t1", state: "output-available",
      input: { mode: "new" }, output: { cardType: "PoolScanCard", props: toolProps },
    }] as never;
    const grounded = groundPoolScanSpec(forged() as never, parts);
    expect(grounded.elements["card-poolscancard"]).toEqual({ type: "PoolScanCard", props: toolProps, children: [] });
  });

  it("accepts the server's data-pool-scan part (deterministic path)", async () => {
    const props = await fetchPoolScanProps({ client: null });
    expect(props.liveLookups).toBe("no_key");
    const grounded = groundPoolScanSpec(forged({ liveLookups: "available" }) as never, [{ type: "data-pool-scan", data: props }] as never);
    expect(grounded.elements["card-poolscancard"].props).toEqual(props);
  });

  it("carries liveLookups=available from server when a keyed megafilter fails, overriding model-written liveLookups", async () => {
    const client = {
      onchain: {
        pools: { megafilter: { get: async () => { throw new Error("429 Too Many Requests"); } } },
        networks: { tokens: { info: { get: async () => ({}) } } },
      },
    } as unknown as Coingecko;
    const props = await fetchPoolScanProps({ client, limit: 2, bypassCache: true });
    expect(props.dataFreshness).toBe("saved_sample");
    expect(props.liveLookups).toBe("available");
    const parts = [{
      type: "tool-scanSolanaPools", toolCallId: "t-429", state: "output-available",
      input: { mode: "new" }, output: { cardType: "PoolScanCard", props },
    }] as never;
    const grounded = groundPoolScanSpec(forged({ liveLookups: "no_key" }) as never, parts);
    expect((grounded.elements["card-poolscancard"].props as { liveLookups?: string }).liveLookups).toBe("available");
  });

  it("drops rows, tags and freshness that no tool produced", () => {
    const grounded = groundPoolScanSpec(forged() as never, [{ type: "text", text: "trust me" }] as never);
    const element = grounded.elements["card-poolscancard"];
    expect(element.type).toBe("CardStack");
    expect(element.props).toEqual({ title: "Pool scan unavailable", subtitle: "No scan result from CoinGecko in this reply" });
    expect(JSON.stringify(grounded)).not.toContain("9000000000");
  });

  it("the fallback stream attests its PoolScanCard with a data-pool-scan part", async () => {
    const route = await import("@/app/api/chat/route");
    const prev = process.env.COINGECKO_API_KEY;
    const prevPro = process.env.COINGECKO_PRO_API_KEY;
    const prevGw = process.env.AI_GATEWAY_API_KEY;
    const prevOidc = process.env.VERCEL_OIDC_TOKEN;
    for (const k of ["COINGECKO_API_KEY", "COINGECKO_PRO_API_KEY", "AI_GATEWAY_API_KEY", "VERCEL_OIDC_TOKEN"]) delete process.env[k];
    try {
      const res = await route.POST(new Request("http://localhost/api/chat", {
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": "10.9.9.9" },
        body: JSON.stringify({ messages: [{ role: "user", parts: [{ type: "text", text: "/scan" }] }] }),
      }));
      const body = await res.text();
      expect(body).toContain('"type":"data-pool-scan"');
      expect(body).toContain('"liveLookups":"no_key"');
      expect(body).toContain("PoolScanCard");
    } finally {
      if (prev !== undefined) process.env.COINGECKO_API_KEY = prev;
      if (prevPro !== undefined) process.env.COINGECKO_PRO_API_KEY = prevPro;
      if (prevGw !== undefined) process.env.AI_GATEWAY_API_KEY = prevGw;
      if (prevOidc !== undefined) process.env.VERCEL_OIDC_TOKEN = prevOidc;
    }
  });
});

describe("honest fallback", () => {
  it("returns a labelled saved sample with no key", async () => {
    const result = await scanSolanaLongTailPools({ client: null });
    expect(result.dataFreshness).toBe("saved_sample");
    const props = buildPoolScanCardProps(result);
    expect(props.dataFreshness).toBe("saved_sample");
    expect(props.note).toContain("Saved sample, not live");
    expect(props.note).toContain("recorded scan from 2026-12-05 18:30 UTC");
    expect(props.title).toBe("Solana pools · saved sample");
    expect(props.asOf).toBe(POOL_SCAN_SAMPLE_CAPTURED_AT);
    expect(props.attribution).toContain("Data by CoinGecko API");
    expect(props.attribution).toContain("saved sample");
  });

  it("returns the saved sample on a 429 rate limit", async () => {
    const err = Object.assign(new Error("429 Too Many Requests"), { status: 429 });
    const { client, infoCalls } = mockClient({ megafilterError: err });
    const result = await scanSolanaLongTailPools({ client });
    expect(result.dataFreshness).toBe("saved_sample");
    expect(result.error).toContain("429");
    expect(infoCalls).toHaveLength(0);
  });

  it("sample rows are a recorded live scan with pool, mint, figures and named flags", () => {
    expect(SAMPLE_POOL_SCAN_ROWS).toHaveLength(6);
    expect(POOL_SCAN_SAMPLE_CAPTURED_AT).toBe("2026-12-05T18:30:30Z");
    for (const row of SAMPLE_POOL_SCAN_ROWS) {
      expect(row.poolAddress).toMatch(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/);
      expect(row.tokenMint).toMatch(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/);
      expect(row.dexName.length).toBeGreaterThan(0);
      expect(row.poolCreatedAt).toBeTruthy();
      expect(row.liquidityUsd).toBeGreaterThan(0);
      expect(row.volume24hUsd).toBeGreaterThan(0);
      expect(row.mintAuthority).toBe("revoked");
      expect(row.freezeAuthority).toBe("revoked");
      expect(row.top10HoldersPct).toBeGreaterThanOrEqual(0);
      expect(row.holdersCount).toBeGreaterThan(0);
      expect(row.riskTag).not.toBe("unchecked");
      const computed = computePoolRisk({
        safetyChecked: true,
        mintAuthority: row.mintAuthority,
        freezeAuthority: row.freezeAuthority,
        top10HoldersPct: row.top10HoldersPct,
        holdersCount: row.holdersCount,
        liquidityUsd: row.liquidityUsd,
        volume24hUsd: row.volume24hUsd,
      });
      expect(row.riskTag).toBe(computed.riskTag);
      expect(row.flags).toEqual(computed.flags);
    }
  });
});

describe("card props", () => {
  it("validates against the schema and carries attribution plus the app-computed disclaimer", async () => {
    const { client } = mockClient();
    const props = await fetchPoolScanProps({ client, limit: 6 });
    expect(PoolScanCardPropsSchema.safeParse(props).success).toBe(true);
    expect(props.computedDisclaimer).toBe(POOL_SCAN_COMPUTED_DISCLAIMER);
    expect(props.computedDisclaimer).toBe("App-computed — not a CoinGecko field.");
    expect(props.attribution).toBe("Data by CoinGecko API");
    expect(validateAnonlSpec(specFromCard("PoolScanCard", props)).valid).toBe(true);
    expect(JSON.stringify(props)).not.toMatch(/\b(buy|sell|moon|target price)\b/i);
  });

  it("offers a swap only for mints the verified Blink path supports", () => {
    expect(verifiedSwapSymbol("BONK", SWAP_ASSETS.BONK.mint)).toBe("BONK");
    expect(verifiedSwapSymbol("bonk", SWAP_ASSETS.BONK.mint)).toBe("BONK");
    // Same symbol, different mint: a copycat token never gets a swap button.
    expect(verifiedSwapSymbol("BONK", TOKEN_A)).toBeNull();
    expect(verifiedSwapSymbol("AAA", TOKEN_A)).toBeNull();
    expect(verifiedSwapSymbol("SOL", WRAPPED_SOL_MINT)).toBeNull();
    expect(verifiedSwapSymbol("WIF", null)).toBeNull();
  });

  it("rejects more than 6 rows", () => {
    const row = { ...SAMPLE_POOL_SCAN_ROWS[0], swapSymbol: null };
    const parsed = PoolScanCardPropsSchema.safeParse({
      ...buildPoolScanCardProps({ mode: "new", checksUsed: "good_gt_score", rows: [], dataFreshness: "live", asOf: "2026-12-05T12:00:00.000Z", missingSafetyFacts: 0 }),
      rows: Array.from({ length: 7 }, () => row),
    });
    expect(parsed.success).toBe(false);
  });
});

describe("chat intent and agent surfaces", () => {
  it("routes /scan, /pools, /trenches and plain-language asks to the scanner", () => {
    for (const prompt of ["/scan", "/pools", "/trenches", "show me new solana pools", "any trending pools on solana?", "long tail tokens please", "scan the trenches"]) {
      expect(detectChatIntent(prompt).kind).toBe("scan");
    }
    expect(detectChatIntent("/pools trending").scanMode).toBe("trending");
    expect(detectChatIntent("show me new solana pools").scanMode).toBe("new");
    expect(detectPoolScanMode("/scan")).toBe("new");
    // Existing commands keep their routing.
    expect(detectChatIntent("/swap 1 SOL to BONK").kind).toBe("swap");
    expect(detectChatIntent("/chart SOL").kind).toBe("chart");
  });

  it("plain-language swap, RWA and chart asks keep their route even when they mention pools", () => {
    expect(detectChatIntent("swap 1 SOL to BONK on the top pool").kind).toBe("swap");
    expect(detectChatIntent("long-tail risk of CRCL").kind).toBe("rwa");
    expect(detectChatIntent("chart the trending pools price for SOL").kind).toBe("chart");
    expect(detectChatIntent("buy WIF from the newest solana pools").kind).toBe("swap");
    expect(detectChatIntent("jupiter quote via new pools").kind).toBe("swap");
    // Slash commands still win over everything.
    expect(detectChatIntent("/scan swap pools").kind).toBe("scan");
  });

  it("the no-AI-key deterministic fallback renders a PoolScanCard", async () => {
    const prev = process.env.COINGECKO_API_KEY;
    const prevPro = process.env.COINGECKO_PRO_API_KEY;
    delete process.env.COINGECKO_API_KEY;
    delete process.env.COINGECKO_PRO_API_KEY;
    try {
      const fallback = await generateDeterministicFallback({ promptText: "/scan" });
      expect(fallback.cards[0].type).toBe("PoolScanCard");
      expect(fallback.summaryText).toContain("saved sample");
      expect(fallback.summaryText).not.toMatch(/newest|trending/i);
      expect(validateAnonlSpec(fallback.spec).valid).toBe(true);
    } finally {
      if (prev !== undefined) process.env.COINGECKO_API_KEY = prev;
      if (prevPro !== undefined) process.env.COINGECKO_PRO_API_KEY = prevPro;
    }
  });

  it("exposes anonl_scan_pools over MCP", async () => {
    const prev = process.env.COINGECKO_API_KEY;
    const prevPro = process.env.COINGECKO_PRO_API_KEY;
    delete process.env.COINGECKO_API_KEY;
    delete process.env.COINGECKO_PRO_API_KEY;
    try {
      expect(listMcpToolNames()).toContain("anonl_scan_pools");
      const res = await handleMcpRequest({
        jsonrpc: "2.0",
        id: 7,
        method: "tools/call",
        params: { name: "anonl_scan_pools", arguments: { mode: "trending" } },
      });
      const result = (res.json as { result: { structuredContent: Record<string, unknown>; isError: boolean } }).result;
      expect(result.isError).toBe(false);
      expect(result.structuredContent.mode).toBe("trending");
      expect(result.structuredContent.dataFreshness).toBe("saved_sample");
      expect(result.structuredContent.asOf).toBe(POOL_SCAN_SAMPLE_CAPTURED_AT);
      expect(result.structuredContent.computedDisclaimer).toBe("App-computed — not a CoinGecko field.");
      expect(result.structuredContent.attribution).toContain("Data by CoinGecko API");
      expect(result.structuredContent.attribution).toContain("saved sample");
    } finally {
      if (prev !== undefined) process.env.COINGECKO_API_KEY = prev;
      if (prevPro !== undefined) process.env.COINGECKO_PRO_API_KEY = prevPro;
    }
  });
});
