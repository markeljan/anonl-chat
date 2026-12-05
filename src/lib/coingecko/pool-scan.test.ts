import { beforeEach, describe, expect, it, mock } from "bun:test";
import type { Coingecko } from "@coingecko/coingecko-typescript";

import { USDC_SOLANA_MINT, WRAPPED_SOL_MINT } from "@/contracts/solana";

mock.module("server-only", () => ({}));

const { getCoinGeckoCache } = await import("./cache");
const {
  SAMPLE_POOL_SCAN_ROWS,
  extractSafetyFacts,
  parseAuthorityStatus,
  pickScannedToken,
  scanSolanaLongTailPools,
} = await import("./pool-scan");
const { buildPoolScanCardProps, fetchPoolScanProps, verifiedSwapSymbol } = await import("@/lib/ai/pool-scan-props");
const { POOL_SCAN_COMPUTED_DISCLAIMER, PoolScanCardPropsSchema, computePoolRisk, detectPoolScanMode } = await import(
  "@/lib/ai/pool-scan-card"
);
const { SWAP_ASSETS } = await import("@/lib/ai/swap-assets");
const { detectChatIntent } = await import("@/lib/ai/intent");
const { specFromCard, validateAnonlSpec } = await import("@/lib/ai/catalog");
const { generateDeterministicFallback } = await import("@/lib/ai/agent");
const { handleMcpRequest, listMcpToolNames } = await import("@/lib/agents/mcp");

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
  it("reads CoinGecko's \"no\" as revoked, an address as not revoked, and null as unknown", () => {
    expect(parseAuthorityStatus("no")).toBe("revoked");
    expect(parseAuthorityStatus("No")).toBe("revoked");
    expect(parseAuthorityStatus("7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU")).toBe("active");
    expect(parseAuthorityStatus("yes")).toBe("active");
    expect(parseAuthorityStatus(null)).toBe("unknown");
    expect(parseAuthorityStatus(undefined)).toBe("unknown");
    expect(parseAuthorityStatus("  ")).toBe("unknown");
  });

  it("extracts top-10 share and holder count, rejecting out-of-range percentages", () => {
    const facts = extractSafetyFacts(tokenInfo(TOKEN_A, "no", "abc", "31.4") as never);
    expect(facts).toEqual({ mintAuthority: "revoked", freezeAuthority: "active", top10HoldersPct: 31.4, holdersCount: 1234 });
    expect(extractSafetyFacts(tokenInfo(TOKEN_A, "no", "no", "140") as never).top10HoldersPct).toBeNull();
    expect(extractSafetyFacts(tokenInfo(TOKEN_A, "no", "no", undefined) as never).top10HoldersPct).toBeNull();
  });

  it("counts red flags; a clean tag needs every fact known", () => {
    expect(computePoolRisk({ mintAuthority: "revoked", freezeAuthority: "revoked", top10HoldersPct: 20, liquidityUsd: 50_000 }))
      .toEqual({ riskTag: "fewer_flags", flags: [] });
    expect(computePoolRisk({ mintAuthority: "revoked", freezeAuthority: "unknown", top10HoldersPct: 20, liquidityUsd: 50_000 }).riskTag)
      .toBe("caution");
    expect(computePoolRisk({ mintAuthority: "active", freezeAuthority: "revoked", top10HoldersPct: 20, liquidityUsd: 50_000 }))
      .toEqual({ riskTag: "caution", flags: ["Mint authority not revoked"] });
    const high = computePoolRisk({ mintAuthority: "active", freezeAuthority: "active", top10HoldersPct: 72.5, liquidityUsd: 4_000 });
    expect(high.riskTag).toBe("high_risk");
    expect(high.flags).toEqual([
      "Mint authority not revoked",
      "Freeze authority not revoked",
      "Top 10 holders own 72.5%",
      "Liquidity under $10K",
    ]);
    expect(computePoolRisk({ mintAuthority: "unknown", freezeAuthority: "unknown", top10HoldersPct: null, liquidityUsd: 50_000 }).riskTag)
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
      riskTag: "fewer_flags",
    });
    expect(rows[1]).toMatchObject({
      tokenSymbol: "BBB",
      tokenMint: TOKEN_B,
      mintAuthority: "active",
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

describe("honest fallback", () => {
  it("returns a labelled saved sample with no key", async () => {
    const result = await scanSolanaLongTailPools({ client: null });
    expect(result.dataFreshness).toBe("saved_sample");
    const props = buildPoolScanCardProps(result);
    expect(props.dataFreshness).toBe("saved_sample");
    expect(props.note).toContain("Saved sample, not live");
    expect(props.title).toBe("Solana pools · saved sample");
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

  it("sample rows use only real mints already listed by the app, no pool addresses, and no claimed safety facts", () => {
    const knownMints = new Set(Object.values(SWAP_ASSETS).map((asset) => asset.mint));
    expect(SAMPLE_POOL_SCAN_ROWS.length).toBeGreaterThan(0);
    for (const row of SAMPLE_POOL_SCAN_ROWS) {
      expect(row.tokenMint === null || knownMints.has(row.tokenMint)).toBe(true);
      expect(row.poolAddress).toBeNull();
      expect(row.mintAuthority).toBe("unknown");
      expect(row.freezeAuthority).toBe("unknown");
      expect(row.top10HoldersPct).toBeNull();
      expect(row.riskTag).toBe("unchecked");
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
      ...buildPoolScanCardProps({ mode: "new", checksUsed: "good_gt_score", rows: [], dataFreshness: "live", asOf: "x", missingSafetyFacts: 0 }),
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

  it("the no-AI-key deterministic fallback renders a PoolScanCard", async () => {
    const prev = process.env.COINGECKO_API_KEY;
    const prevPro = process.env.COINGECKO_PRO_API_KEY;
    delete process.env.COINGECKO_API_KEY;
    delete process.env.COINGECKO_PRO_API_KEY;
    try {
      const fallback = await generateDeterministicFallback({ promptText: "/scan" });
      expect(fallback.cards[0].type).toBe("PoolScanCard");
      expect(fallback.summaryText).toContain("saved sample");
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
      expect(result.structuredContent.computedDisclaimer).toBe("App-computed — not a CoinGecko field.");
    } finally {
      if (prev !== undefined) process.env.COINGECKO_API_KEY = prev;
      if (prevPro !== undefined) process.env.COINGECKO_PRO_API_KEY = prevPro;
    }
  });
});
