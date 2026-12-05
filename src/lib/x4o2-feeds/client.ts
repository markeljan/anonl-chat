import "server-only";

import { type DataSourceHealth, DataSourceHealthSchema } from "@/contracts/board";
import { type UnifiedAlphaFeedItem, UnifiedAlphaFeedItemSchema } from "@/contracts/coingecko";
import { WRAPPED_SOL_MINT } from "@/contracts/solana";
import { SAMPLE_CRCLX_SOLANA_MINT } from "@/lib/coingecko/sample-fallback";
import { getX4o2Cache } from "@/lib/coingecko/cache";
import type { DataFreshness, FetchLike } from "@/lib/coingecko/client";

export const FOMO_BASE_URL = "https://fomo.x4o2.com";
export const PUMP_BASE_URL = "https://pump.x4o2.com";
export const STONKFUN_BASE_URL = "https://stonkfun.x4o2.com";

export interface StonkFunLaunchItem {
  pool: string;
  curvePool: string;
  mint: string;
  quoteMint: string;
  kind: string;
  lifecycle: "bonding" | "migrating" | "graduated" | string;
  creator: string;
  name: string;
  symbol: string;
  priceQuote: number | null;
  priceUsd: number | null;
  marketCapUsd: number | null;
  realQuote: number | null;
  createdAt: string | null;
  firstSeenAt: string | null;
  observedAt: string | null;
  dataFreshness: "live" | "saved_sample";
}

export interface X4o2FeedsBundle {
  items: UnifiedAlphaFeedItem[];
  stonkfunLaunches: StonkFunLaunchItem[];
  health: DataSourceHealth[];
  dataFreshness: DataFreshness;
  paymentChallengeDetected: boolean;
  computedDisclaimer: string;
}

export interface X4o2ClientOptions {
  apiKey?: string | null;
  fetchImpl?: FetchLike;
  bypassCache?: boolean;
}

interface RawFomoFeedResponse {
  data?: {
    feed?: Array<{
      id?: string;
      userId?: string | null;
      tokenAddress?: string | null;
      networkId?: number | null;
      createdAt?: string;
      type?: string;
      likes?: number;
      verified?: boolean;
      body?: {
        title?: string | null;
        description?: string | null;
        displayName?: string | null;
        ticker?: string | null;
        userHandle?: string | null;
        price?: number | null;
        marketCap?: string | number | null;
        fdv?: number | null;
        percentPnl?: number | null;
        inHumanAmount?: number | null;
      };
    }>;
  };
}

interface RawFomoTrendingResponse {
  data?: Array<{
    change24?: string | number | null;
    createdAt?: number;
    holders?: number;
    liquidity?: string | number | null;
    marketCap?: string | number | null;
    priceUSD?: string | number | null;
    volume24?: string | number | null;
    token?: {
      address?: string;
      networkId?: number;
      name?: string;
      symbol?: string;
      launchpad?: {
        launchpadName?: string;
        graduationPercent?: number;
      } | null;
    };
  }>;
}

interface RawPumpTrendingResponse {
  data?: {
    serverTs?: number;
    entries?: Array<{
      m?: string;
      c?: string;
      n?: string;
      t?: string;
      mc?: number;
      vUsd24h?: number;
      vUsd1h?: number;
      p?: number;
      kol?: number;
      nh?: number;
      pl?: string | null;
      lp?: string | null;
      tx5?: number;
    }>;
  };
}

interface RawPumpFeedResponse {
  data?: {
    coins?: Array<{
      coinMint?: string;
      coinName?: string;
      symbol?: string;
      marketCap?: number;
      protocol?: string;
      chain?: string;
      narrative?: string | null;
      position?: {
        userName?: string;
        xUsername?: string | null;
        pnlPercentage?: number;
        realizedPnlUsd?: number;
        tokenPriceUsd?: number;
        callout?: { calloutId?: string } | null;
      } | null;
    }>;
  };
}

interface RawStonkFunLaunchesResponse {
  data?: {
    items?: Array<{
      pool?: string;
      curvePool?: string;
      mint?: string;
      quoteMint?: string;
      kind?: string;
      lifecycle?: string;
      creator?: string;
      name?: string;
      symbol?: string;
      createdAt?: string | null;
      firstSeenAt?: string | null;
      observedAt?: string | null;
      priceQuote?: number | null;
      realQuote?: number | null;
      priceUsd?: number | null;
      marketCapUsd?: number | null;
    }>;
  };
}

const SAMPLE_FOMO_FEED: RawFomoFeedResponse = {
  data: {
    feed: [
      {
        id: "fomo-sample-1",
        tokenAddress: "nxPqZ4F7ux8Vph5NFu25rEP6Kx9Gr1U6Fmj36Rjpump",
        networkId: 1399811149,
        createdAt: "2026-12-04T19:54:00.000Z",
        type: "swap",
        likes: 42,
        verified: true,
        body: {
          title: "Multi-trader accumulation on Solana RWA beta",
          ticker: "DACITY",
          userHandle: "ohherro",
          displayName: "ohherro",
          price: 0.01017,
          marketCap: "9804490",
          percentPnl: 28.4,
          inHumanAmount: 155633.99,
        },
      },
      {
        id: "fomo-sample-2",
        tokenAddress: SAMPLE_CRCLX_SOLANA_MINT,
        networkId: 1399811149,
        createdAt: "2026-12-04T19:38:00.000Z",
        type: "thesis",
        likes: 64,
        verified: true,
        body: {
          title: "CRCLx off-hours spread vs Nasdaq close thesis",
          description: "Solana tokenized Circle liquidity absorbing post-close demand ahead of Friday open.",
          ticker: "CRCLX",
          userHandle: "alpha_desk",
          displayName: "alpha_desk",
          price: 142.85,
          marketCap: "42855000",
          percentPnl: 14.2,
        },
      },
    ],
  },
};

const SAMPLE_FOMO_TRENDING: RawFomoTrendingResponse = {
  data: [
    {
      change24: "155.37",
      holders: 4491,
      liquidity: "69096.38",
      marketCap: "688582.58",
      priceUSD: "0.0007045",
      volume24: "3641131.56",
      token: {
        address: "51SfaAyrYaR8FpibXT4TXtxEpnZSNoDwYVRojtKupump",
        networkId: 1399811149,
        name: "Backed By Belief",
        symbol: "NOTHING",
        launchpad: { launchpadName: "Pump.fun", graduationPercent: 100 },
      },
    },
  ],
};

const SAMPLE_PUMP_TRENDING: RawPumpTrendingResponse = {
  data: {
    serverTs: Date.parse("2026-12-04T19:55:00.000Z"),
    entries: [
      {
        m: "6aPXErchjfESVWejxNu4JWM4xdzCMSwooXtgZDrR4rtR",
        c: "solana:mainnet",
        n: "TERMINUSCOIN",
        t: "TERMINUS",
        mc: 604769,
        vUsd24h: 1512179,
        vUsd1h: 272872,
        p: 100,
        kol: 11,
        nh: 2889,
        pl: "pump",
        lp: "pump",
        tx5: 978,
      },
      {
        // Fictional saved-sample token. Never $ANONL, which has no pool or price.
        m: "SampLeLaunchToken1111111111111111111111111",
        c: "solana:mainnet",
        n: "Sample Launch Token",
        t: "SAMPLE",
        mc: 4280000,
        vUsd24h: 1840200,
        vUsd1h: 485200,
        p: 88,
        kol: 9,
        nh: 1640,
        pl: "pump",
        lp: "token2022",
        tx5: 412,
      },
    ],
  },
};

const SAMPLE_PUMP_FEED: RawPumpFeedResponse = {
  data: {
    coins: [
      {
        coinMint: "HmRmpiHSfYs6igJyX3VQgZuhSkVPVAiV58e3vUTipump",
        coinName: "buffett skills",
        symbol: "BUFFETT",
        marketCap: 173152,
        protocol: "pump",
        chain: "solana",
        narrative: "Value-investing memetic rotation tracked by top KOL wallets",
        position: {
          userName: "cented69420",
          xUsername: "Cented7",
          pnlPercentage: 42.9,
          realizedPnlUsd: 4210,
          tokenPriceUsd: 0.000173,
        },
      },
    ],
  },
};

const SAMPLE_STONKFUN_LAUNCHES: RawStonkFunLaunchesResponse = {
  data: {
    items: [
      {
        pool: "BBzMt9cR4GgjLEzY3PW35PYdnbZLXfGPNsK5MfJy2pHJ",
        curvePool: "BBzMt9cR4GgjLEzY3PW35PYdnbZLXfGPNsK5MfJy2pHJ",
        mint: "HpTqFB77DA8wneveRsSc9gnhjpUnjacLXcvwwsfcna49",
        quoteMint: WRAPPED_SOL_MINT,
        kind: "launchlab",
        lifecycle: "bonding",
        creator: "9jfUjyeZDWBJnkmBUjr3AbJ5uFQWHYwt74d1fz6tsitq",
        name: "JELNO",
        symbol: "JELNO",
        createdAt: "2026-12-04T18:45:00.000Z",
        firstSeenAt: "2026-12-04T18:46:12.000Z",
        observedAt: "2026-12-04T19:50:00.000Z",
        priceQuote: 0.0000028,
        realQuote: 14.2,
        priceUsd: 0.00061,
        marketCapUsd: 610000,
      },
      {
        pool: "StonkPoolCrcl2222222222222222222222222222222",
        curvePool: "StonkPoolCrcl2222222222222222222222222222222",
        mint: "TapeMint333333333333333333333333333333333",
        quoteMint: SAMPLE_CRCLX_SOLANA_MINT,
        kind: "launchlab",
        lifecycle: "graduated",
        creator: "AnOnLCreator444444444444444444444444444444",
        name: "CRCL Tape Alpha",
        symbol: "TAPE",
        createdAt: "2026-12-04T17:10:00.000Z",
        firstSeenAt: "2026-12-04T17:11:05.000Z",
        observedAt: "2026-12-04T19:52:00.000Z",
        priceQuote: 0.0000798,
        realQuote: 82.5,
        priceUsd: 0.0114,
        marketCapUsd: 1140000,
      },
    ],
  },
};

function toNum(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : null;
}

function clampScore(score: number): number {
  return Math.max(0, Math.min(100, Math.round(score)));
}

export function resolveX4o2ApiKey(overrideKey?: string | null): string | null {
  const candidate = overrideKey !== undefined ? overrideKey : process.env.X402_API_KEY;
  const trimmed = candidate?.trim();
  return trimmed && trimmed.length > 0 ? trimmed : null;
}

async function fetchX4o2Endpoint<T>(
  url: string,
  cacheKey: string,
  ttlMs: number,
  fallback: () => T,
  options?: X4o2ClientOptions,
): Promise<{
  data: T;
  status: "live" | "cached" | "degraded";
  paymentChallengeDetected: boolean;
  httpStatus: number;
}> {
  const apiKey = resolveX4o2ApiKey(options?.apiKey);
  const fetchFn = options?.fetchImpl ?? fetch;
  const cache = getX4o2Cache();

  if (!options?.bypassCache) {
    const cached = cache.get<{ data: T; status: "live" | "cached" | "degraded" }>(cacheKey);
    if (cached) {
      return {
        data: cached.data,
        status: cached.status,
        paymentChallengeDetected: false,
        httpStatus: 200,
      };
    }
  }

  try {
    const headers: Record<string, string> = {
      Accept: "application/json",
    };
    if (apiKey) {
      headers.Authorization = `Bearer ${apiKey}`;
    }

    const res = await fetchFn(url, {
      method: "GET",
      headers,
      signal: AbortSignal.timeout(8_000),
    });

    if (res.status === 402 || res.status === 401 || res.status === 429) {
      return {
        data: fallback(),
        status: "cached",
        paymentChallengeDetected: res.status === 402,
        httpStatus: res.status,
      };
    }

    if (!res.ok) {
      return {
        data: fallback(),
        status: "degraded",
        paymentChallengeDetected: false,
        httpStatus: res.status,
      };
    }

    const json = (await res.json()) as T;
    cache.set(cacheKey, { data: json, status: "live" }, ttlMs);
    return {
      data: json,
      status: "live",
      paymentChallengeDetected: false,
      httpStatus: 200,
    };
  } catch {
    return {
      data: fallback(),
      status: "degraded",
      paymentChallengeDetected: false,
      httpStatus: 503,
    };
  }
}

export function normalizeFomoFeed(
  feedRes: RawFomoFeedResponse,
  trendingRes: RawFomoTrendingResponse,
): UnifiedAlphaFeedItem[] {
  const items: UnifiedAlphaFeedItem[] = [];

  for (const entry of feedRes.data?.feed ?? []) {
    const body = entry.body ?? {};
    const ticker = body.ticker?.toUpperCase();
    const title =
      body.title ||
      (ticker
        ? `${body.userHandle ? `@${body.userHandle}` : "FOMO Trader"} ${entry.type ?? "signal"} on $${ticker}`
        : `FOMO ${entry.type ?? "activity"}`);
    const pnl = toNum(body.percentPnl);
    const mcap = toNum(body.marketCap ?? body.fdv);
    const summaryParts = [
      body.description,
      ticker ? `$${ticker}` : null,
      mcap ? `MCap $${Math.round(mcap).toLocaleString("en-US")}` : null,
      pnl !== null ? `Trader PnL ${pnl >= 0 ? "+" : ""}${pnl.toFixed(1)}%` : null,
    ].filter(Boolean);

    const score = clampScore(55 + (entry.verified ? 15 : 0) + Math.min(25, (entry.likes ?? 0) * 0.4));

    items.push(
      UnifiedAlphaFeedItemSchema.parse({
        id: `fomo-feed-${entry.id ?? items.length}`,
        source: "fomo",
        title,
        summary: summaryParts.join(" • ") || "Live FOMO social trading event",
        handle: body.userHandle ? `@${body.userHandle}` : body.displayName ?? "fomo",
        relatedCoinIds: [],
        solanaMint: entry.tokenAddress ?? undefined,
        symbol: ticker,
        priceDeltaSincePostPct: pnl !== null ? Number(pnl.toFixed(2)) : null,
        convictionScore: score,
        url: entry.tokenAddress ? `https://fomo.family/token/solana/${entry.tokenAddress}` : FOMO_BASE_URL,
        publishedAt: entry.createdAt ?? new Date().toISOString(),
        attributionLabel: "FOMO via x4o2.com",
      }),
    );
  }

  for (const row of trendingRes.data ?? []) {
    const token = row.token;
    if (!token?.address) continue;
    const symbol = token.symbol?.toUpperCase();
    const change = toNum(row.change24);
    const vol = toNum(row.volume24);
    const score = clampScore(60 + Math.min(30, (row.holders ?? 0) / 300) + (change && change > 20 ? 8 : 0));

    items.push(
      UnifiedAlphaFeedItemSchema.parse({
        id: `fomo-trend-${token.address}`,
        source: "fomo",
        title: `FOMO Trending: ${token.name ?? symbol ?? "Token"} (${symbol ?? ""})`,
        summary: `Holders: ${(row.holders ?? 0).toLocaleString("en-US")} • 24h Vol $${vol ? Math.round(vol).toLocaleString("en-US") : "N/A"}`,
        handle: "fomo_trending",
        relatedCoinIds: [],
        solanaMint: token.address,
        symbol,
        priceDeltaSincePostPct: change !== null ? Number(change.toFixed(2)) : null,
        convictionScore: score,
        url: `https://fomo.family/token/solana/${token.address}`,
        publishedAt: row.createdAt ? new Date(row.createdAt * 1000).toISOString() : new Date().toISOString(),
        attributionLabel: "FOMO via x4o2.com",
      }),
    );
  }

  return items;
}

export function normalizePumpFeeds(
  trendingRes: RawPumpTrendingResponse,
  feedRes: RawPumpFeedResponse,
): UnifiedAlphaFeedItem[] {
  const items: UnifiedAlphaFeedItem[] = [];
  const serverIso = trendingRes.data?.serverTs
    ? new Date(trendingRes.data.serverTs).toISOString()
    : new Date().toISOString();

  for (const entry of trendingRes.data?.entries ?? []) {
    if (!entry.m) continue;
    const symbol = entry.t?.toUpperCase();
    const kolCount = entry.kol ?? 0;
    const holders = entry.nh ?? 0;
    const score = clampScore(50 + Math.min(25, kolCount * 2) + Math.min(20, holders / 200));

    items.push(
      UnifiedAlphaFeedItemSchema.parse({
        id: `pump-trend-${entry.m}`,
        source: "pump",
        title: `Pump Trending: ${entry.n ?? symbol ?? entry.m.slice(0, 6)} ($${symbol ?? "PUMP"})`,
        summary: `MCap $${Math.round(entry.mc ?? 0).toLocaleString("en-US")} • 1h Vol $${Math.round(entry.vUsd1h ?? 0).toLocaleString("en-US")} • ${kolCount} KOLs • Bonding ${entry.p ?? 0}%`,
        handle: entry.lp ?? entry.pl ?? "pump.fun",
        relatedCoinIds: [],
        solanaMint: entry.m,
        symbol,
        priceDeltaSincePostPct: null,
        convictionScore: score,
        url: `https://pump.fun/coin/${entry.m}`,
        publishedAt: serverIso,
        attributionLabel: "pump.fun via x4o2.com",
      }),
    );
  }

  for (const coin of feedRes.data?.coins ?? []) {
    if (!coin.coinMint) continue;
    const symbol = coin.symbol?.toUpperCase();
    const pos = coin.position;
    const pnlPct = toNum(pos?.pnlPercentage);
    const score = clampScore(52 + (pos?.xUsername ? 12 : 0) + (pnlPct && pnlPct > 15 ? 14 : 5));

    items.push(
      UnifiedAlphaFeedItemSchema.parse({
        id: `pump-feed-${coin.coinMint}`,
        source: "pump",
        title: `${coin.coinName ?? symbol ?? "Coin"} ($${symbol ?? "PUMP"})`,
        summary:
          coin.narrative ||
          `${pos?.userName ? `Trader ${pos.userName}` : "Pump Feed"} • MCap $${Math.round(coin.marketCap ?? 0).toLocaleString("en-US")}`,
        handle: pos?.xUsername ? `@${pos.xUsername}` : pos?.userName ?? "pump_feed",
        relatedCoinIds: [],
        solanaMint: coin.coinMint,
        symbol,
        priceDeltaSincePostPct: pnlPct !== null ? Number(pnlPct.toFixed(2)) : null,
        convictionScore: score,
        url: `https://pump.fun/coin/${coin.coinMint}`,
        publishedAt: new Date().toISOString(),
        attributionLabel: "pump.fun via x4o2.com",
      }),
    );
  }

  return items;
}

export function normalizeStonkFunLaunches(
  launchesRes: RawStonkFunLaunchesResponse,
  freshness: "live" | "saved_sample",
): { items: UnifiedAlphaFeedItem[]; launches: StonkFunLaunchItem[] } {
  const launches: StonkFunLaunchItem[] = [];
  const items: UnifiedAlphaFeedItem[] = [];

  for (const raw of launchesRes.data?.items ?? []) {
    if (!raw.mint || !raw.pool) continue;
    const symbol = (raw.symbol || "STONK").toUpperCase();
    const launch: StonkFunLaunchItem = {
      pool: raw.pool,
      curvePool: raw.curvePool || raw.pool,
      mint: raw.mint,
      quoteMint: raw.quoteMint || WRAPPED_SOL_MINT,
      kind: raw.kind || "launchlab",
      lifecycle: raw.lifecycle || "bonding",
      creator: raw.creator || "",
      name: raw.name || symbol,
      symbol,
      priceQuote: toNum(raw.priceQuote),
      priceUsd: toNum(raw.priceUsd),
      marketCapUsd: toNum(raw.marketCapUsd),
      realQuote: toNum(raw.realQuote),
      createdAt: raw.createdAt ?? null,
      firstSeenAt: raw.firstSeenAt ?? null,
      observedAt: raw.observedAt ?? null,
      dataFreshness: freshness,
    };
    launches.push(launch);

    const score = clampScore(
      launch.lifecycle === "graduated" ? 82 : launch.lifecycle === "migrating" ? 74 : 62,
    );

    items.push(
      UnifiedAlphaFeedItemSchema.parse({
        id: `stonkfun-launch-${launch.mint}`,
        source: "stonkfun",
        title: `StonkFun ${launch.lifecycle.toUpperCase()}: ${launch.name} ($${symbol})`,
        summary: `LaunchLab ${launch.kind} • Quote ${launch.quoteMint === WRAPPED_SOL_MINT ? "SOL" : launch.quoteMint.slice(0, 6)} • ${launch.marketCapUsd ? `MCap $${Math.round(launch.marketCapUsd).toLocaleString("en-US")}` : "Quote-priced curve"}`,
        handle: launch.creator ? `${launch.creator.slice(0, 4)}...${launch.creator.slice(-4)}` : "stonkfun",
        relatedCoinIds: [],
        solanaMint: launch.mint,
        symbol,
        priceDeltaSincePostPct: null,
        convictionScore: score,
        url: STONKFUN_BASE_URL,
        publishedAt: launch.observedAt || launch.createdAt || new Date().toISOString(),
        attributionLabel: "StonkFun via x4o2.com",
      }),
    );
  }

  return { items, launches };
}

export async function fetchX4o2Feeds(options?: X4o2ClientOptions): Promise<X4o2FeedsBundle> {
  const [fomoFeedRes, fomoTrendRes, pumpTrendRes, pumpFeedRes, stonkLaunchesRes] =
    await Promise.all([
      fetchX4o2Endpoint<RawFomoFeedResponse>(
        `${FOMO_BASE_URL}/v1/feed?limit=10`,
        "x4o2:fomo:feed",
        20_000,
        () => SAMPLE_FOMO_FEED,
        options,
      ),
      fetchX4o2Endpoint<RawFomoTrendingResponse>(
        `${FOMO_BASE_URL}/v1/tokens/trending?limit=8`,
        "x4o2:fomo:trending",
        30_000,
        () => SAMPLE_FOMO_TRENDING,
        options,
      ),
      fetchX4o2Endpoint<RawPumpTrendingResponse>(
        `${PUMP_BASE_URL}/v1/coins/trending?limit=10`,
        "x4o2:pump:trending",
        20_000,
        () => SAMPLE_PUMP_TRENDING,
        options,
      ),
      fetchX4o2Endpoint<RawPumpFeedResponse>(
        `${PUMP_BASE_URL}/v1/coins/feed?limit=8`,
        "x4o2:pump:feed",
        20_000,
        () => SAMPLE_PUMP_FEED,
        options,
      ),
      fetchX4o2Endpoint<RawStonkFunLaunchesResponse>(
        `${STONKFUN_BASE_URL}/v1/launches?limit=12`,
        "x4o2:stonkfun:launches",
        20_000,
        () => SAMPLE_STONKFUN_LAUNCHES,
        options,
      ),
    ]);

  const fomoItems = normalizeFomoFeed(fomoFeedRes.data, fomoTrendRes.data);
  const pumpItems = normalizePumpFeeds(pumpTrendRes.data, pumpFeedRes.data);
  const stonkNormalized = normalizeStonkFunLaunches(
    stonkLaunchesRes.data,
    stonkLaunchesRes.status === "live" ? "live" : "saved_sample",
  );

  const items = [...fomoItems, ...pumpItems, ...stonkNormalized.items].sort((a, b) =>
    b.publishedAt.localeCompare(a.publishedAt),
  );

  const fomoStatus =
    fomoFeedRes.status === "live" || fomoTrendRes.status === "live"
      ? "live"
      : fomoFeedRes.status === "cached" || fomoTrendRes.status === "cached"
        ? "cached"
        : "degraded";
  const pumpStatus =
    pumpTrendRes.status === "live" || pumpFeedRes.status === "live"
      ? "live"
      : pumpTrendRes.status === "cached" || pumpFeedRes.status === "cached"
        ? "cached"
        : "degraded";
  const stonkStatus = stonkLaunchesRes.status;

  const nowIso = new Date().toISOString();
  const health: DataSourceHealth[] = [
    DataSourceHealthSchema.parse({
      id: "x4o2_fomo",
      label: "FOMO (x4o2.com)",
      status: fomoStatus,
      ticksPerMin: fomoStatus === "live" ? 18 : 4,
      lastEventAt: fomoItems[0]?.publishedAt ?? nowIso,
      endpoint: FOMO_BASE_URL,
    }),
    DataSourceHealthSchema.parse({
      id: "x4o2_pump",
      label: "pump.fun (x4o2.com)",
      status: pumpStatus,
      ticksPerMin: pumpStatus === "live" ? 26 : 5,
      lastEventAt: pumpItems[0]?.publishedAt ?? nowIso,
      endpoint: PUMP_BASE_URL,
    }),
    DataSourceHealthSchema.parse({
      id: "x4o2_stonkfun",
      label: "StonkFun (x4o2.com)",
      status: stonkStatus,
      ticksPerMin: stonkStatus === "live" ? 14 : 3,
      lastEventAt: stonkNormalized.items[0]?.publishedAt ?? nowIso,
      endpoint: STONKFUN_BASE_URL,
    }),
  ];

  const allLive = [fomoStatus, pumpStatus, stonkStatus].every((s) => s === "live");
  const noneLive = [fomoStatus, pumpStatus, stonkStatus].every((s) => s !== "live");
  const dataFreshness: DataFreshness = allLive ? "live" : noneLive ? "saved_sample" : "partly_saved";

  const paymentChallengeDetected =
    fomoFeedRes.paymentChallengeDetected ||
    fomoTrendRes.paymentChallengeDetected ||
    pumpTrendRes.paymentChallengeDetected ||
    pumpFeedRes.paymentChallengeDetected ||
    stonkLaunchesRes.paymentChallengeDetected;

  return {
    items,
    stonkfunLaunches: stonkNormalized.launches,
    health,
    dataFreshness,
    paymentChallengeDetected,
    computedDisclaimer: "App-computed — not a CoinGecko field.",
  };
}
