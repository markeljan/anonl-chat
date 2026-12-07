import { afterEach, beforeEach, describe, expect, it, mock } from "bun:test";
import type { Coingecko } from "@coingecko/coingecko-typescript";
import type { RwaGetIDResponse } from "@coingecko/coingecko-typescript/resources/rwas/rwas";
import type { TickerGetResponse } from "@coingecko/coingecko-typescript/resources/rwas/tickers";
import { NextRequest } from "next/server";

import { DataSourceHealthSchema } from "@/contracts/board";
import { RwaAnalyticsSnapshotSchema, UnifiedAlphaFeedItemSchema } from "@/contracts/coingecko";
import { NATIVE_SOL_WALLET_ADDRESS, USDC_SOLANA_MINT } from "@/contracts/solana";

// Allow importing server-only modules cleanly inside Bun unit tests
mock.module("server-only", () => ({}));

const { ShortTtlCache, getCoinGeckoCache, getX4o2Cache } = await import("./cache");
const {
  cgFetchJson,
  CG_FETCH_FAILURE_TTL_MS,
  COINGECKO_PRO_BASE_URL,
  COINGECKO_UPSTREAM_FAILURE_TTL_MS,
  fetchCoinGeckoAlphaFeeds,
  getCoinGeckoClient,
  resolveCoinGeckoProBaseUrl,
  runWithFallback,
  sanitizeCoinGeckoQuery,
  sanitizeMegafilterChecksForNetworks,
} = await import("./client");
const {
  buildRwaTokensWithDeduplication,
  extractCappedQuoteCoinIds,
  getRwaAnalyticsDetail,
  getRwaTrackedAssetsOverview,
} = await import("./rwa");
const {
  getSolanaMegafilterPools,
  getSolanaNewPools,
  getSolanaTokenInfo,
  getSolanaTrendingPools,
  getSolanaWalletBalances,
  getSolanaWalletPnl,
  getSolanaWalletTrades,
} = await import("./solana");
const coingeckoProxyRoute = await import("@/app/api/coingecko/[...path]/route");
const cgLiveRoute = await import("@/app/api/cg-live/[...path]/route");
const rwaRoute = await import("@/app/api/rwa/[assetId]/route");
const unifiedFeedsRoute = await import("@/app/api/feeds/unified/route");

describe("coingecko client, solana, and rwa", () => {
  beforeEach(() => {
    getCoinGeckoCache().invalidate();
  });

  it("never passes no_honeypot on Solana megafilter queries", async () => {
    expect(sanitizeMegafilterChecksForNetworks("solana", "no_honeypot")).toBe("good_gt_score");
    expect(sanitizeMegafilterChecksForNetworks("solana", "no_honeypot,has_social,good_gt_score")).toBe(
      "has_social,good_gt_score",
    );

    const sanitized = sanitizeCoinGeckoQuery("onchain/pools/megafilter", {
      networks: "solana",
      checks: "no_honeypot,good_gt_score",
      include_unknown_honeypot_tokens: true,
    });
    expect(sanitized.checks).toBe("good_gt_score");
    expect(sanitized.include_unknown_honeypot_tokens).toBeUndefined();

    let capturedParams: Record<string, unknown> | undefined;
    const mockClient = {
      onchain: {
        pools: {
          megafilter: {
            get: async (params: Record<string, unknown>) => {
              capturedParams = params;
              return { data: [], included: [] };
            },
          },
        },
      },
    } as unknown as Coingecko;

    const res = await getSolanaMegafilterPools({
      checks: "no_honeypot,good_gt_score",
      client: mockClient,
      bypassCache: true,
    });

    expect(res.checksUsed).toBe("good_gt_score");
    expect(capturedParams?.networks).toBe("solana");
    expect(capturedParams?.checks).toBe("good_gt_score");
    expect(String(capturedParams?.checks)).not.toContain("no_honeypot");
    expect(res.attribution.provider).toBe("CoinGecko");
    expect(res.attribution.url).toBe("https://www.coingecko.com");
  });

  it("sorts RWA tokens descending by market cap and marks duplicate uppercase symbols", () => {
    const rawTokens: RwaGetIDResponse.Token[] = [
      {
        id: "small-crcl",
        symbol: "crclx",
        name: "Small Issuer CRCLX",
        issuer_details: { id: "dinari", name: "Dinari" },
        platforms: { arbitrum: "0x111" },
      },
      {
        id: "top-crcl",
        symbol: "CRCLX",
        name: "Backed CRCLX",
        issuer_details: { id: "backed", name: "Backed Finance" },
        platforms: { solana: "SolMintCRCLX1111111111111111111111111111111" },
      },
      {
        id: "ondo-crcl",
        symbol: "CRCLon",
        name: "Ondo CRCL",
        issuer_details: { id: "ondo", name: "Ondo Finance" },
        platforms: { ethereum: "0x222" },
      },
      {
        id: "mid-crcl",
        symbol: "CrClX",
        name: "Mid Issuer CRCLX",
        issuer_details: { id: "swarm", name: "Swarm" },
        platforms: { polygon: "0x333" },
      },
    ];

    const markets = [
      { id: "small-crcl", symbol: "crclx", market_cap: 1_500_000, current_price: 142.1 },
      { id: "top-crcl", symbol: "crclx", market_cap: 45_000_000, current_price: 142.85 },
      { id: "ondo-crcl", symbol: "crclon", market_cap: 22_000_000, current_price: 142.7 },
      { id: "mid-crcl", symbol: "crclx", market_cap: 8_000_000, current_price: 142.4 },
    ] as never;

    const { tokens, solTokens } = buildRwaTokensWithDeduplication(rawTokens, markets);

    expect(tokens.map((t) => t.id)).toEqual(["top-crcl", "ondo-crcl", "mid-crcl", "small-crcl"]);
    expect(tokens[0].dupSymbol).toBe(false);
    expect(tokens[1].dupSymbol).toBe(false);
    expect(tokens[2].dupSymbol).toBe(true);
    expect(tokens[3].dupSymbol).toBe(true);
    expect(solTokens).toHaveLength(1);
    expect(solTokens[0].id).toBe("top-crcl");
  });

  it("skips Solana pool/trade calls gracefully when RWA solTokens is empty and caps quote logos at 40", async () => {
    let solanaPoolsCalled = 0;
    let solanaTradesCalled = 0;
    let quoteMarketsIdsRequested = "";

    const manyTickers: TickerGetResponse["tickers"] = Array.from({ length: 55 }, (_, i) => ({
      base: "XAU",
      target: `Q${i}`,
      coin_id: "tether-gold",
      target_coin_id: `quote-coin-${i}`,
      coin_mcap_usd: 1_000_000,
      last: 2648,
      volume: 100,
      bid_ask_spread_percentage: 0.1,
      is_anomaly: false,
      is_stale: false,
      converted_last: { usd: 2648 },
      converted_volume: { usd: 264800 },
      last_fetch_at: "2026-12-04T20:00:00Z",
      last_traded_at: "2026-12-04T20:00:00Z",
      timestamp: "2026-12-04T20:00:00Z",
      token_info_url: null,
      trade_url: null,
      market: { identifier: "uniswap", name: "Uniswap" },
    }));

    expect(extractCappedQuoteCoinIds(manyTickers)).toHaveLength(40);

    const mockClient = {
      rwas: {
        getID: async () => ({
          id: "gold",
          name: "Gold",
          symbol: "xau",
          asset_type: "commodity",
          web_slug: "gold",
          last_updated: "2026-12-04T20:00:00Z",
          image: { small: "https://example.com/xau.png" },
          tokenized_market_data: {
            current_price: 2648.5,
            price_change_percentage_24h: 0.5,
            market_cap: 1_400_000_000,
          },
          tokens: [
            {
              id: "tether-gold",
              symbol: "XAUT",
              name: "Tether Gold",
              issuer_details: { id: "tether", name: "Tether" },
              platforms: { ethereum: "0x68749665ff8d2d112fa859aa293f07a622782f38" },
            },
          ],
        }),
        marketChart: {
          get: async (_id: string, q: { interval?: string }) => ({
            tokenized_prices:
              q.interval === "hourly"
                ? [
                    [Date.parse("2026-12-03T15:00:00Z"), 2640],
                    [Date.parse("2026-12-03T19:00:00Z"), 2645],
                    [Date.parse("2026-12-04T02:00:00Z"), 2648.5],
                  ]
                : [
                    [Date.parse("2026-12-03T00:00:00Z"), 2635],
                    [Date.parse("2026-12-04T00:00:00Z"), 2648.5],
                  ],
            tokenized_market_caps: [],
            tokenized_total_volumes: [],
          }),
        },
        tickers: {
          get: async () => ({ name: "Gold", tickers: manyTickers }),
        },
        issuers: {
          getList: async () => [{ id: "tether", name: "Tether" }],
        },
      },
      coins: {
        markets: {
          get: async (q: { ids?: string }) => {
            const ids = (q.ids ?? "").split(",").filter(Boolean);
            if (ids.length > 5) {
              quoteMarketsIdsRequested = q.ids ?? "";
            }
            return ids.map((id) => ({
              id,
              symbol: id,
              name: id,
              image: `https://example.com/${id}.png`,
              current_price: 1,
              market_cap: id === "tether-gold" ? 785_000_000 : null,
            }));
          },
        },
      },
      onchain: {
        networks: {
          tokens: {
            pools: {
              get: async () => {
                solanaPoolsCalled += 1;
                return { data: [] };
              },
            },
            trades: {
              get: async () => {
                solanaTradesCalled += 1;
                return { data: [] };
              },
            },
          },
        },
      },
    } as unknown as Coingecko;

    const detail = await getRwaAnalyticsDetail("gold", {
      client: mockClient,
      bypassCache: true,
    });

    const parsed = RwaAnalyticsSnapshotSchema.parse(detail);
    expect(parsed.solTokens).toHaveLength(0);
    expect(parsed.solPools).toHaveLength(0);
    expect(parsed.recentTrades).toHaveLength(0);
    expect(solanaPoolsCalled).toBe(0);
    expect(solanaTradesCalled).toBe(0);
    expect(quoteMarketsIdsRequested.split(",").filter(Boolean)).toHaveLength(40);
    expect(Object.keys(detail.quoteCoinLogos)).toHaveLength(40);
    expect(parsed.dataFreshness).toBe("live");
    expect(parsed.attribution.provider).toBe("CoinGecko");
    expect(parsed.attribution.url).toBe("https://www.coingecko.com");
    expect(parsed.attribution.computedDisclaimer).toBe("App-computed — not a CoinGecko field.");
  });

  it("handles native SOL 111...111 and nullable value_usd in wallet balances", async () => {
    const wallet = "AnonWallet111111111111111111111111111111111";
    const mockClient = {
      onchain: {
        wallets: {
          balances: {
            get: async () => ({
              data: {
                id: wallet,
                type: "wallet_balance",
                attributes: {
                  wallet_address: wallet,
                  total_holdings: 3,
                  total_value_usd: "1000.00",
                  networks: [],
                  balances: [
                    {
                      address: NATIVE_SOL_WALLET_ADDRESS,
                      name: "Solana",
                      symbol: "SOL",
                      network: "solana",
                      token_type: "native",
                      decimals: 9,
                      balance: "4.0",
                      balance_raw: "4000000000",
                      price_usd: "200.00",
                      value_usd: "800.00",
                      h24_price_change_percentage: "3.2",
                      coingecko_coin_id: "solana",
                      total_reserve_in_usd: "1000000",
                    },
                    {
                      address: USDC_SOLANA_MINT,
                      name: "USD Coin",
                      symbol: "USDC",
                      network: "solana",
                      token_type: "spl",
                      decimals: 6,
                      balance: "200",
                      balance_raw: "200000000",
                      price_usd: "1.0",
                      value_usd: "200.00",
                      h24_price_change_percentage: "0",
                      coingecko_coin_id: "usd-coin",
                      total_reserve_in_usd: "5000000",
                    },
                    {
                      address: "NullPriceMint22222222222222222222222222222",
                      name: "Unpriced Token",
                      symbol: "NULL",
                      network: "solana",
                      token_type: "spl",
                      decimals: 6,
                      balance: "500",
                      balance_raw: "500000000",
                      price_usd: null,
                      value_usd: null,
                      h24_price_change_percentage: null,
                      coingecko_coin_id: null,
                      total_reserve_in_usd: null,
                    },
                  ],
                },
              },
            }),
          },
        },
      },
    } as unknown as Coingecko;

    const balances = await getSolanaWalletBalances(wallet, {
      client: mockClient,
      bypassCache: true,
    });

    expect(balances.dataFreshness).toBe("live");
    expect(balances.unpricedHoldingsCount).toBe(1);
    expect(balances.totalValueUsd).toBe(1000);
    expect(balances.balances[0].isNativeSol).toBe(true);
    expect(balances.balances[0].address).toBe(NATIVE_SOL_WALLET_ADDRESS);
    expect(balances.balances[2].valueUsd).toBeNull();
    expect(balances.balances[2].priceUsd).toBeNull();
  });

  it("falls back to saved_sample with CoinGecko attribution when API key is missing and caches TTL", async () => {
    const res = await cgFetchJson("onchain/networks/solana/trending_pools", undefined, {
      apiKey: null,
    });
    expect(res.dataFreshness).toBe("saved_sample");
    expect(res.data).not.toBeNull();

    const cache = new ShortTtlCache(10);
    let loads = 0;
    const first = await cache.getOrLoad("k1", 5_000, async () => {
      loads += 1;
      return { ok: true };
    });
    const second = await cache.getOrLoad("k1", 5_000, async () => {
      loads += 1;
      return { ok: true };
    });
    expect(first.cacheHit).toBe(false);
    expect(second.cacheHit).toBe(true);
    expect(loads).toBe(1);
  });

  it("normalizes Solana trending/new pools, token security info, wallet PnL, and CoinGecko alpha feeds", async () => {
    const trending = await getSolanaTrendingPools({ client: null });
    expect(trending.dataFreshness).toBe("saved_sample");
    expect(trending.pools.length).toBeGreaterThan(0);
    expect(trending.pools[0].dexName.length).toBeGreaterThan(0);

    const newPools = await getSolanaNewPools({ client: null });
    expect(newPools.dataFreshness).toBe("saved_sample");
    expect(newPools.pools.length).toBeGreaterThan(0);

    const tokenInfo = await getSolanaTokenInfo(USDC_SOLANA_MINT, { client: null });
    expect(tokenInfo.address).toBe(USDC_SOLANA_MINT);
    expect(tokenInfo.gtScore).toBeGreaterThan(0);
    expect("mintAuthority" in tokenInfo).toBe(true);
    expect("freezeAuthority" in tokenInfo).toBe(true);
    expect(tokenInfo.attribution.provider).toBe("CoinGecko");

    const wallet = "AnonWallet111111111111111111111111111111111";
    const pnl = await getSolanaWalletPnl(wallet, { client: null });
    expect(pnl.tokenStats.length).toBeGreaterThan(0);
    const trades = await getSolanaWalletTrades(wallet, { client: null });
    expect(trades.trades.length).toBeGreaterThan(0);

    const alpha = await fetchCoinGeckoAlphaFeeds({ client: null });
    expect(alpha.items.length).toBeGreaterThan(0);
    for (const item of alpha.items) {
      expect(() => UnifiedAlphaFeedItemSchema.parse(item)).not.toThrow();
    }
    expect(() => DataSourceHealthSchema.parse(alpha.health)).not.toThrow();
  });

  it("live CoinGecko news/trending payloads that are not lists do not throw", async () => {
    const client = {
      news: { get: async () => ({ data: [] }) },
      search: { trending: { get: async () => ({ data: [] }) } },
    } as unknown as Coingecko;
    const alpha = await fetchCoinGeckoAlphaFeeds({ client });
    expect(alpha.dataFreshness).toBe("live");
    expect(alpha.items).toEqual([]);
    expect(() => DataSourceHealthSchema.parse(alpha.health)).not.toThrow();
  });

  it("an empty live RWA markets list falls back to the labelled sample instead of live zeros", async () => {
    const client = {
      rwas: {
        getMarkets: async () => [],
        issuers: { getList: async () => [] },
      },
    } as unknown as Coingecko;
    const overview = await getRwaTrackedAssetsOverview({ client });
    expect(overview.dataFreshness).toBe("saved_sample");
    expect(overview.assets.length).toBeGreaterThan(0);
    expect(overview.assets.some((asset) => asset.marketCapUsd > 0)).toBe(true);
  });

  it("an empty live RWA getID payload falls back to the labelled sample instead of 500", async () => {
    let markets = 0;
    let pools = 0;
    let trades = 0;
    const client = {
      rwas: {
        getID: async () => ({ data: [] }),
        marketChart: { get: async () => ({ data: [] }) },
        tickers: { get: async () => ({ data: [] }) },
        issuers: { getList: async () => [] },
      },
      coins: {
        markets: {
          get: async () => {
            markets += 1;
            throw new Error("token-markets must not run after an empty getID");
          },
        },
      },
      onchain: {
        networks: {
          tokens: {
            pools: {
              get: async () => {
                pools += 1;
                return { data: [] };
              },
            },
            trades: {
              get: async () => {
                trades += 1;
                return { data: [] };
              },
            },
          },
        },
      },
    } as unknown as Coingecko;
    const detail = await getRwaAnalyticsDetail("circle-internet-group", { client, bypassCache: true });
    expect(() => RwaAnalyticsSnapshotSchema.parse(detail)).not.toThrow();
    expect(detail.name.length).toBeGreaterThan(0);
    expect(["saved_sample", "partly_saved"]).toContain(detail.dataFreshness);
    expect(detail.tokenListFreshness).toBe("saved_sample");
    expect(detail.attribution.provider).toBe("CoinGecko");
    expect(markets).toBe(0);
    expect(pools).toBe(0);
    expect(trades).toBe(0);
  });

  it("skips live token-markets, quote logos, and the Solana tape when the RWA primary is a saved sample", async () => {
    let markets = 0;
    let pools = 0;
    let trades = 0;
    const client = {
      rwas: {
        getID: async () => {
          throw new Error("429");
        },
        marketChart: {
          get: async () => {
            throw new Error("429");
          },
        },
        tickers: {
          get: async () => {
            throw new Error("429");
          },
        },
        issuers: {
          getList: async () => {
            throw new Error("429");
          },
        },
      },
      coins: {
        markets: {
          get: async () => {
            markets += 1;
            throw new Error("markets must not run after a sample primary");
          },
        },
      },
      onchain: {
        networks: {
          tokens: {
            pools: {
              get: async () => {
                pools += 1;
                return { data: [] };
              },
            },
            trades: {
              get: async () => {
                trades += 1;
                return { data: [] };
              },
            },
          },
        },
      },
    } as unknown as Coingecko;
    const started = Date.now();
    const detail = await getRwaAnalyticsDetail("circle-internet-group", { client, bypassCache: true });
    expect(Date.now() - started).toBeLessThan(1_000);
    expect(detail.dataFreshness).toBe("saved_sample");
    expect(detail.tokenListFreshness).toBe("saved_sample");
    expect(detail.tokens.length).toBeGreaterThan(0);
    expect(detail.attribution.provider).toBe("CoinGecko");
    expect(markets).toBe(0);
    expect(pools).toBe(0);
    expect(trades).toBe(0);
  });

  it("serves CoinGecko proxy, cg-live, RWA, and unified feeds API route handlers cleanly", async () => {
    const prevKey = process.env.COINGECKO_API_KEY;
    const prevProKey = process.env.COINGECKO_PRO_API_KEY;
    const prevX4o2Key = process.env.X402_API_KEY;
    const prevFetch = globalThis.fetch;

    delete process.env.COINGECKO_API_KEY;
    delete process.env.COINGECKO_PRO_API_KEY;
    delete process.env.X402_API_KEY;
    getCoinGeckoCache().invalidate();
    getX4o2Cache().invalidate();

    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ error: "payment_required" }), { status: 402 })) as unknown as typeof fetch;

    try {
      // 1. /api/coingecko/[...path]
      const cgReq = new NextRequest(
        "http://localhost:3000/api/coingecko/simple/price?ids=solana&vs_currencies=usd",
      );
      const cgRes = await coingeckoProxyRoute.GET(cgReq, {
        params: Promise.resolve({ path: ["simple", "price"] }),
      });
      expect(cgRes.status).toBe(200);
      const cgBody = (await cgRes.json()) as {
        ok: boolean;
        dataFreshness: string;
        attribution: { provider: string };
      };
      expect(cgBody.ok).toBe(true);
      expect(cgBody.dataFreshness).toBe("saved_sample");
      expect(cgBody.attribution.provider).toBe("CoinGecko");

      const mintPrice = await coingeckoProxyRoute.GET(new NextRequest(
        `http://localhost:3000/api/coingecko/simple/token_price/solana?contract_addresses=${USDC_SOLANA_MINT}&vs_currencies=usd`,
      ), { params: Promise.resolve({ path: ["simple", "token_price", "solana"] }) });
      expect(mintPrice.status).toBe(200);
      expect(await mintPrice.json()).toMatchObject({ data: { [USDC_SOLANA_MINT]: { usd: 1 } }, dataFreshness: "saved_sample" });

      // 2. /api/cg-live/[...path]
      const liveReq = new NextRequest(
        `http://localhost:3000/api/cg-live/onchain/networks/solana/tokens/${USDC_SOLANA_MINT}/trades`,
      );
      const liveRes = await cgLiveRoute.GET(liveReq, {
        params: Promise.resolve({
          path: ["onchain", "networks", "solana", "tokens", USDC_SOLANA_MINT, "trades"],
        }),
      });
      expect(liveRes.status).toBe(200);
      expect(liveRes.headers.get("Cache-Control")).toContain("no-store");

      // 3. /api/rwa/[assetId]
      const rwaReq = new NextRequest("http://localhost:3000/api/rwa/circle-internet-group");
      const rwaRes = await rwaRoute.GET(rwaReq, {
        params: Promise.resolve({ assetId: "circle-internet-group" }),
      });
      expect(rwaRes.status).toBe(200);
      const rwaJson = await rwaRes.json();
      const parsedRwa = RwaAnalyticsSnapshotSchema.parse(rwaJson);
      expect(parsedRwa.assetId).toBe("circle-internet-group");
      expect(parsedRwa.tokens.some((t) => t.dupSymbol)).toBe(true);
      expect(parsedRwa.solTokens.length).toBeGreaterThan(0);
      expect(parsedRwa.issuerCount).toBe(11);
      expect(parsedRwa.solTokens.length).toBe(4);

      // 4. /api/feeds/unified
      const feedsReq = new NextRequest("http://localhost:3000/api/feeds/unified?limit=10");
      const feedsRes = await unifiedFeedsRoute.GET(feedsReq);
      expect(feedsRes.status).toBe(200);
      const feedsJson = (await feedsRes.json()) as {
        ok: boolean;
        items: unknown[];
        stonkfunLaunches: unknown[];
        health: unknown[];
        computedDisclaimer: string;
      };
      expect(feedsJson.ok).toBe(true);
      expect(feedsJson.items.length).toBeLessThanOrEqual(10);
      expect(feedsJson.stonkfunLaunches.length).toBeGreaterThan(0);
      expect(feedsJson.health.length).toBe(5);
      expect(feedsJson.computedDisclaimer).toBe("App-computed — not a CoinGecko field.");
    } finally {
      globalThis.fetch = prevFetch;
      if (prevKey !== undefined) process.env.COINGECKO_API_KEY = prevKey;
      if (prevProKey !== undefined) process.env.COINGECKO_PRO_API_KEY = prevProKey;
      if (prevX4o2Key !== undefined) process.env.X402_API_KEY = prevX4o2Key;
    }
  });

  it("caches CoinGecko upstream failures briefly without storing sample data as live", async () => {
    let liveCalls = 0;
    const liveLoader = async () => {
      liveCalls += 1;
      const err = new Error("HTTP 429");
      (err as Error & { status?: number }).status = 429;
      throw err;
    };
    const fallback = () => ({ sample: true as const });
    const dummyClient = {} as unknown as Coingecko;

    const first = await runWithFallback("cg:test:fail-cache", 5_000, liveLoader, fallback, {
      client: dummyClient,
    });
    expect(first.dataFreshness).toBe("saved_sample");
    expect(first.data).toEqual({ sample: true });
    expect(first.cacheHit).toBe(false);
    expect(liveCalls).toBe(1);

    const second = await runWithFallback("cg:test:fail-cache", 5_000, liveLoader, fallback, {
      client: dummyClient,
    });
    expect(second.dataFreshness).toBe("saved_sample");
    expect(second.cacheHit).toBe(true);
    expect(liveCalls).toBe(1);

    const cached = getCoinGeckoCache().get<{ sample: boolean }>("cg:test:fail-cache");
    expect(cached).toBeUndefined();

    getCoinGeckoCache().invalidate("fail:cg:test:fail-cache");
    const third = await runWithFallback("cg:test:fail-cache", 5_000, liveLoader, fallback, {
      client: dummyClient,
    });
    expect(third.dataFreshness).toBe("saved_sample");
    expect(liveCalls).toBe(2);
    expect(COINGECKO_UPSTREAM_FAILURE_TTL_MS).toBe(15_000);
  });
});

describe("cgFetchJson negative cache", () => {
  beforeEach(() => {
    getCoinGeckoCache().invalidate();
  });

  function counting(status: number | "network") {
    const calls: string[] = [];
    const fetchImpl = async (input: string | URL | Request) => {
      calls.push(String(input));
      if (status === "network") throw new TypeError("fetch failed");
      return new Response(JSON.stringify({ error: "x" }), { status });
    };
    return { calls, fetchImpl };
  }

  for (const status of [500, 503, 429, 401, 403, "network"] as const) {
    it(`remembers a ${status} failure per URL for CG_FETCH_FAILURE_TTL_MS`, async () => {
      const { calls, fetchImpl } = counting(status);
      const path = "onchain/networks/solana/trending_pools";
      const first = await cgFetchJson(path, undefined, { apiKey: "test-key-not-real", fetchImpl });
      expect(first.dataFreshness).toBe("saved_sample");
      expect(first.cacheHit).toBe(false);
      const second = await cgFetchJson(path, undefined, { apiKey: "test-key-not-real", fetchImpl });
      expect(calls).toHaveLength(1);
      expect(second.dataFreshness).toBe("saved_sample");
      expect(second.cacheHit).toBe(true);
      expect(second.status).toBe(status === "network" ? 502 : status);
      expect(second.rateLimited).toBe(status === 429);
      expect(second.data).toEqual(first.data);
      // The sample fallback is never stored as the live entry.
      expect(getCoinGeckoCache().get(`cg:${path}?`)).toBeUndefined();
      // A different URL is not affected.
      await cgFetchJson(path, { page: 2 }, { apiKey: "test-key-not-real", fetchImpl });
      expect(calls).toHaveLength(2);
      // bypassCache always goes upstream.
      await cgFetchJson(path, undefined, { apiKey: "test-key-not-real", fetchImpl, bypassCache: true });
      expect(calls).toHaveLength(3);
      // After the failure entry expires, the URL is fetched again.
      getCoinGeckoCache().invalidate("cgfail:");
      await cgFetchJson(path, undefined, { apiKey: "test-key-not-real", fetchImpl });
      expect(calls).toHaveLength(4);
    });
  }

  it("never caches a 404 or other 4xx, as a failure or as data", async () => {
    for (const status of [404, 400]) {
      getCoinGeckoCache().invalidate();
      const { calls, fetchImpl } = counting(status);
      const path = "onchain/networks/solana/tokens/NotARealMint111111111111111111111/info";
      const first = await cgFetchJson(path, undefined, { apiKey: "test-key-not-real", fetchImpl });
      const second = await cgFetchJson(path, undefined, { apiKey: "test-key-not-real", fetchImpl });
      expect(calls).toHaveLength(2);
      for (const res of [first, second]) {
        expect(res.dataFreshness).toBe("saved_sample");
        expect(res.cacheHit).toBe(false);
        expect(res.status).toBe(status);
      }
      expect(getCoinGeckoCache().stats().keys.filter((k) => k.includes("NotARealMint"))).toEqual([]);
    }
  });

  it("uses a 5-10s failure window and recovers to live data after it", async () => {
    expect(CG_FETCH_FAILURE_TTL_MS).toBeGreaterThanOrEqual(5_000);
    expect(CG_FETCH_FAILURE_TTL_MS).toBeLessThanOrEqual(10_000);
    let fail = true;
    const fetchImpl = async () =>
      fail ? new Response("{}", { status: 503 }) : Response.json({ data: [{ id: "live" }] });
    const path = "onchain/networks/solana/new_pools";
    expect((await cgFetchJson(path, undefined, { apiKey: "test-key-not-real", fetchImpl })).dataFreshness).toBe("saved_sample");
    fail = false;
    expect((await cgFetchJson(path, undefined, { apiKey: "test-key-not-real", fetchImpl })).dataFreshness).toBe("saved_sample");
    getCoinGeckoCache().invalidate("cgfail:");
    const recovered = await cgFetchJson(path, undefined, { apiKey: "test-key-not-real", fetchImpl });
    expect(recovered.dataFreshness).toBe("live");
    expect(recovered.data).toEqual({ data: [{ id: "live" }] });
  });
});

describe("CoinGecko Pro base URL override", () => {
  const saved = process.env.COINGECKO_PRO_BASE_URL;
  afterEach(() => {
    if (saved === undefined) delete process.env.COINGECKO_PRO_BASE_URL;
    else process.env.COINGECKO_PRO_BASE_URL = saved;
  });

  it("uses the public Pro host unless COINGECKO_PRO_BASE_URL is set", () => {
    delete process.env.COINGECKO_PRO_BASE_URL;
    expect(resolveCoinGeckoProBaseUrl()).toBe(COINGECKO_PRO_BASE_URL);
    process.env.COINGECKO_PRO_BASE_URL = "http://127.0.0.1:9/api/v3/";
    expect(resolveCoinGeckoProBaseUrl()).toBe("http://127.0.0.1:9/api/v3");
  });

  it("honors loopback COINGECKO_PRO_BASE_URL and ignores any other host", () => {
    process.env.COINGECKO_PRO_BASE_URL = "http://localhost:9/api/v3/";
    expect(resolveCoinGeckoProBaseUrl()).toBe("http://localhost:9/api/v3");
    process.env.COINGECKO_PRO_BASE_URL = "http://[::1]:9/api/v3";
    expect(resolveCoinGeckoProBaseUrl()).toBe("http://[::1]:9/api/v3");
    process.env.COINGECKO_PRO_BASE_URL = "https://evil.example/api/v3";
    expect(resolveCoinGeckoProBaseUrl()).toBe(COINGECKO_PRO_BASE_URL);
    process.env.COINGECKO_PRO_BASE_URL = "http://127.0.0.1.evil.com/api/v3";
    expect(resolveCoinGeckoProBaseUrl()).toBe(COINGECKO_PRO_BASE_URL);
    process.env.COINGECKO_PRO_BASE_URL = "http://localhost@evil.com/api/v3";
    expect(resolveCoinGeckoProBaseUrl()).toBe(COINGECKO_PRO_BASE_URL);
    const client = getCoinGeckoClient({ apiKey: "test-key-not-real" });
    expect(client?.baseURL).toBe(COINGECKO_PRO_BASE_URL);
  });

  it("points cgFetchJson and the SDK client at the override host", async () => {
    process.env.COINGECKO_PRO_BASE_URL = "http://127.0.0.1:9/api/v3";
    const urls: string[] = [];
    const fetchImpl = async (input: string | URL | Request) => {
      urls.push(String(input));
      return Response.json({ data: [] });
    };
    await cgFetchJson("ping", undefined, { apiKey: "test-key-not-real", fetchImpl });
    expect(urls[0]).toBe("http://127.0.0.1:9/api/v3/ping");
    const client = getCoinGeckoClient({ apiKey: "test-key-not-real" });
    expect(client?.baseURL).toBe("http://127.0.0.1:9/api/v3");
  });

  it("does not retry a CoinGecko 429 Retry-After (maxRetries 0)", async () => {
    let calls = 0;
    const fetchImpl = async () => {
      calls += 1;
      return new Response("rate limited", { status: 429, headers: { "Retry-After": "12" } });
    };
    const client = getCoinGeckoClient({ apiKey: "test-key-not-real", fetchImpl });
    expect(client).not.toBeNull();
    const started = Date.now();
    let threw = false;
    try {
      const value = await client!.news.get({ language: "en", per_page: 1 });
      console.log("429 test resolved", value, "calls", calls);
    } catch (error) {
      threw = true;
      expect(String(error)).toContain("429");
    }
    expect(threw).toBe(true);
    expect(Date.now() - started).toBeLessThan(2_000);
    expect(calls).toBe(1);
  });

  it("retries a fast 503 once and recovers", async () => {
    let calls = 0;
    const fetchImpl = async () => {
      calls += 1;
      if (calls === 1) return new Response("unavailable", { status: 503 });
      return Response.json({ gecko_says: "ok" });
    };
    const client = getCoinGeckoClient({ apiKey: "test-key-not-real", fetchImpl });
    const started = Date.now();
    const value = await client!.ping.get();
    expect(value).toMatchObject({ gecko_says: "ok" });
    expect(calls).toBe(2);
    expect(Date.now() - started).toBeLessThan(2_000);
  });

  it("retries a thrown network error once and recovers", async () => {
    let calls = 0;
    const fetchImpl = async () => {
      calls += 1;
      if (calls === 1) throw new TypeError("fetch failed");
      return Response.json({ gecko_says: "ok" });
    };
    const client = getCoinGeckoClient({ apiKey: "test-key-not-real", fetchImpl });
    const started = Date.now();
    const value = await client!.ping.get();
    expect(value).toMatchObject({ gecko_says: "ok" });
    expect(calls).toBe(2);
    expect(Date.now() - started).toBeLessThan(2_000);
  });
});
