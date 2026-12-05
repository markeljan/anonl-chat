import "server-only";

import type {
  BlinkSwapCardProps,
  ChartCardProps,
  ConfidentialVaultCardProps,
  NewsTweetCardProps,
  RawBinDropCardProps,
  RwaBreakdownCardProps,
  TokenLaunchCardProps,
  TradeRecapCardProps,
} from "@/contracts/cards";
import { RWA_TRACKED_ASSETS } from "@/contracts/coingecko";
import { DEFAULT_FEE_CONFIG, type ContextSourceRef } from "@/contracts/rewards";
import { USDC_SOLANA_MINT, WRAPPED_SOL_MINT } from "@/contracts/solana";
import { cgFetchJson } from "@/lib/coingecko/client";
import { blinkStore } from "@/lib/solana/blinks";
import {
  AnonlNoLiquidityError,
  isAnonlSwapWithoutLiquidity,
  resolveAnonlMint,
} from "@/lib/solana/anonl-token";
import type { CitedMessageInput } from "./intent";
import {
  CHART_LIVE_ATTRIBUTION,
  CHART_SAMPLE_ATTRIBUTION,
  ILLUSTRATIVE_TRADE_RECAP_SIGNATURE,
} from "./sample-labels";

const CG_PRO_BASE = "https://pro-api.coingecko.com/api/v3";

const SYMBOL_MINTS: Record<string, { mint: string; decimals: number; fallbackUsd: number }> = {
  SOL: { mint: WRAPPED_SOL_MINT, decimals: 9, fallbackUsd: 194.82 },
  USDC: { mint: USDC_SOLANA_MINT, decimals: 6, fallbackUsd: 1.0 },
  BONK: { mint: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263", decimals: 5, fallbackUsd: 0.000038 },
  JUP: { mint: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN", decimals: 6, fallbackUsd: 1.18 },
  WIF: { mint: "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm", decimals: 6, fallbackUsd: 2.86 },
  CRCL: { mint: "CrCLxRwaSolanaMintDemo1111111111111111111111", decimals: 6, fallbackUsd: 86.4 },
  NVDA: { mint: "NvDAxRwaSolanaMintDemo1111111111111111111111", decimals: 6, fallbackUsd: 138.9 },
};

/** Shown on BlinkSwapCard.estimatedOutUi when a pair has no pool to quote from. */
export const NO_LIQUIDITY_ESTIMATE = "No liquidity pool yet";

const TIMEFRAME_DAYS: Record<ChartCardProps["timeframe"], number> = {
  "24h": 1,
  "7d": 7,
  "30d": 30,
  "90d": 90,
};

const SAMPLE_SPOT_PRICES: Record<string, { name: string; symbol: string; price: number; change24h: number; solanaMint?: string }> = {
  solana: {
    name: "Solana",
    symbol: "SOL",
    price: 194.82,
    change24h: 6.84,
    solanaMint: WRAPPED_SOL_MINT,
  },
  bitcoin: {
    name: "Bitcoin",
    symbol: "BTC",
    price: 98420.5,
    change24h: 2.15,
  },
  ethereum: {
    name: "Ethereum",
    symbol: "ETH",
    price: 3640.12,
    change24h: 1.94,
  },
  bonk: {
    name: "Bonk",
    symbol: "BONK",
    price: 0.0000384,
    change24h: 11.4,
    solanaMint: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263",
  },
  "jupiter-exchange-solana": {
    name: "Jupiter",
    symbol: "JUP",
    price: 1.18,
    change24h: 5.32,
    solanaMint: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN",
  },
  dogwifcoin: {
    name: "dogwifhat",
    symbol: "WIF",
    price: 2.86,
    change24h: -3.12,
    solanaMint: "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm",
  },
  "circle-internet-group": {
    name: "Circle Internet Group",
    symbol: "CRCL",
    price: 86.4,
    change24h: 3.85,
    solanaMint: "CrCLxRwaSolanaMintDemo1111111111111111111111",
  },
  nvidia: {
    name: "NVIDIA",
    symbol: "NVDA",
    price: 138.9,
    change24h: 2.41,
    solanaMint: "NvDAxRwaSolanaMintDemo1111111111111111111111",
  },
  tesla: {
    name: "Tesla",
    symbol: "TSLA",
    price: 356.2,
    change24h: -1.18,
    solanaMint: "TsLAxRwaSolanaMintDemo1111111111111111111111",
  },
  "spdr-s-p-500-etf-trust": {
    name: "SPDR S&P 500 ETF",
    symbol: "SPY",
    price: 604.15,
    change24h: 0.72,
    solanaMint: "SpYxRwaSolanaMintDemo11111111111111111111111",
  },
  "invesco-qqq-etf": {
    name: "Invesco QQQ Trust",
    symbol: "QQQ",
    price: 518.4,
    change24h: 1.15,
    solanaMint: "QqQxRwaSolanaMintDemo11111111111111111111111",
  },
  gold: {
    name: "Gold",
    symbol: "XAU",
    price: 2648.3,
    change24h: 0.44,
    solanaMint: "XaUxRwaSolanaMintDemo11111111111111111111111",
  },
};

const SAMPLE_RWA_DATA: Record<string, RwaBreakdownCardProps> = {
  "circle-internet-group": {
    assetId: "circle-internet-group",
    name: "Circle Internet Group",
    symbol: "CRCL",
    priceUsd: 86.4,
    change24hPct: 3.85,
    totalMarketCapUsd: 184_500_000,
    issuerCount: 4,
    solanaIssuerCount: 2,
    topIssuers: [
      { issuer: "Backed Finance", symbol: "bCRCL", marketCapUsd: 98_200_000, hasSolanaMint: true },
      { issuer: "Dinari", symbol: "CRCL.d", marketCapUsd: 46_800_000, hasSolanaMint: true },
      { issuer: "Ondo Global Markets", symbol: "CRCLon", marketCapUsd: 27_400_000, hasSolanaMint: false },
      { issuer: "Swarm Markets", symbol: "sCRCL", marketCapUsd: 12_100_000, hasSolanaMint: false },
    ],
    nyseRegularPct: 1.42,
    nyseOffHoursPct: 2.43,
    attribution: "RWA & Solana data by CoinGecko API",
  },
  nvidia: {
    assetId: "nvidia",
    name: "NVIDIA",
    symbol: "NVDA",
    priceUsd: 138.9,
    change24hPct: 2.41,
    totalMarketCapUsd: 412_000_000,
    issuerCount: 5,
    solanaIssuerCount: 3,
    topIssuers: [
      { issuer: "Backed Finance", symbol: "bNVDA", marketCapUsd: 188_500_000, hasSolanaMint: true },
      { issuer: "Ondo Global Markets", symbol: "NVDAon", marketCapUsd: 112_000_000, hasSolanaMint: true },
      { issuer: "Dinari", symbol: "NVDA.d", marketCapUsd: 64_500_000, hasSolanaMint: true },
      { issuer: "Synthetix RWA", symbol: "sNVDA", marketCapUsd: 47_000_000, hasSolanaMint: false },
    ],
    nyseRegularPct: 1.15,
    nyseOffHoursPct: 1.26,
    attribution: "RWA & Solana data by CoinGecko API",
  },
  tesla: {
    assetId: "tesla",
    name: "Tesla",
    symbol: "TSLA",
    priceUsd: 356.2,
    change24hPct: -1.18,
    totalMarketCapUsd: 228_400_000,
    issuerCount: 4,
    solanaIssuerCount: 2,
    topIssuers: [
      { issuer: "Backed Finance", symbol: "bTSLA", marketCapUsd: 109_200_000, hasSolanaMint: true },
      { issuer: "Dinari", symbol: "TSLA.d", marketCapUsd: 63_100_000, hasSolanaMint: true },
      { issuer: "Ondo Global Markets", symbol: "TSLAon", marketCapUsd: 39_800_000, hasSolanaMint: false },
      { issuer: "Swarm Markets", symbol: "sTSLA", marketCapUsd: 16_300_000, hasSolanaMint: false },
    ],
    nyseRegularPct: -1.64,
    nyseOffHoursPct: 0.46,
    attribution: "RWA & Solana data by CoinGecko API",
  },
  "spdr-s-p-500-etf-trust": {
    assetId: "spdr-s-p-500-etf-trust",
    name: "SPDR S&P 500 ETF Trust",
    symbol: "SPY",
    priceUsd: 604.15,
    change24hPct: 0.72,
    totalMarketCapUsd: 315_600_000,
    issuerCount: 4,
    solanaIssuerCount: 2,
    topIssuers: [
      { issuer: "Backed Finance", symbol: "bCSPX", marketCapUsd: 162_400_000, hasSolanaMint: true },
      { issuer: "Ondo Global Markets", symbol: "SPYon", marketCapUsd: 84_200_000, hasSolanaMint: true },
      { issuer: "Dinari", symbol: "SPY.d", marketCapUsd: 48_900_000, hasSolanaMint: false },
      { issuer: "Matrixdock", symbol: "mSPY", marketCapUsd: 20_100_000, hasSolanaMint: false },
    ],
    nyseRegularPct: 0.51,
    nyseOffHoursPct: 0.21,
    attribution: "RWA & Solana data by CoinGecko API",
  },
  "invesco-qqq-etf": {
    assetId: "invesco-qqq-etf",
    name: "Invesco QQQ Trust",
    symbol: "QQQ",
    priceUsd: 518.4,
    change24hPct: 1.15,
    totalMarketCapUsd: 149_200_000,
    issuerCount: 3,
    solanaIssuerCount: 2,
    topIssuers: [
      { issuer: "Backed Finance", symbol: "bQQQ", marketCapUsd: 79_600_000, hasSolanaMint: true },
      { issuer: "Dinari", symbol: "QQQ.d", marketCapUsd: 44_100_000, hasSolanaMint: true },
      { issuer: "Ondo Global Markets", symbol: "QQQon", marketCapUsd: 25_500_000, hasSolanaMint: false },
    ],
    nyseRegularPct: 0.68,
    nyseOffHoursPct: 0.47,
    attribution: "RWA & Solana data by CoinGecko API",
  },
  gold: {
    assetId: "gold",
    name: "Gold",
    symbol: "XAU",
    priceUsd: 2648.3,
    change24hPct: 0.44,
    totalMarketCapUsd: 1_420_000_000,
    issuerCount: 5,
    solanaIssuerCount: 3,
    topIssuers: [
      { issuer: "Tether Gold", symbol: "XAUt", marketCapUsd: 710_000_000, hasSolanaMint: true },
      { issuer: "Paxos Gold", symbol: "PAXG", marketCapUsd: 540_000_000, hasSolanaMint: true },
      { issuer: "Backed Gold", symbol: "bGOLD", marketCapUsd: 95_000_000, hasSolanaMint: true },
      { issuer: "ComTech Gold", symbol: "CGO", marketCapUsd: 75_000_000, hasSolanaMint: false },
    ],
    nyseRegularPct: 0.19,
    nyseOffHoursPct: 0.25,
    attribution: "RWA & Solana data by CoinGecko API",
  },
};

function getAppBaseUrl(origin?: string): string {
  return (
    origin ||
    process.env.NEXT_PUBLIC_APP_URL ||
    "http://localhost:3000"
  ).replace(/\/$/, "");
}

async function fetchJsonWithTimeout<T>(
  url: string,
  init?: RequestInit,
  timeoutMs = 4500,
): Promise<T | null> {
  try {
    const res = await fetch(url, {
      ...init,
      signal: AbortSignal.timeout(timeoutMs),
      cache: "no-store",
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

async function fetchCoinGeckoPro<T>(path: string): Promise<T | null> {
  const apiKey = process.env.COINGECKO_API_KEY?.trim();
  if (!apiKey) return null;
  return fetchJsonWithTimeout<T>(`${CG_PRO_BASE}${path}`, {
    headers: {
      accept: "application/json",
      "x-cg-pro-api-key": apiKey,
    },
  });
}

function buildDeterministicSeries(
  basePrice: number,
  changePct: number,
  timeframe: ChartCardProps["timeframe"],
  seedStr: string,
): Array<{ ts: number; price: number }> {
  const now = Date.now();
  const days = TIMEFRAME_DAYS[timeframe];
  const stepMs = (days * 24 * 60 * 60 * 1000) / 24;
  const startPrice = basePrice / (1 + changePct / 100);
  let hash = 0;
  for (let i = 0; i < seedStr.length; i++) {
    hash = (hash * 31 + seedStr.charCodeAt(i)) % 10000;
  }

  const points: Array<{ ts: number; price: number }> = [];
  for (let i = 0; i <= 24; i++) {
    const progress = i / 24;
    const wave =
      Math.sin((i + (hash % 7)) * 0.65) * 0.018 +
      Math.cos((i + (hash % 5)) * 0.35) * 0.011;
    const interpolated =
      startPrice + (basePrice - startPrice) * progress * (1 + wave * (1 - progress * 0.5));
    const price = i === 24 ? basePrice : Math.max(0.0000001, interpolated);
    points.push({
      ts: Math.round(now - (24 - i) * stepMs),
      price: Number(price.toPrecision(6)),
    });
  }
  return points;
}

export async function fetchChartCardProps(params: {
  coinId: string;
  symbol?: string;
  timeframe?: ChartCardProps["timeframe"];
  solanaMint?: string;
  origin?: string;
}): Promise<ChartCardProps> {
  const timeframe = params.timeframe ?? "7d";
  const coinId = params.coinId || "solana";
  const sample = SAMPLE_SPOT_PRICES[coinId] ?? SAMPLE_SPOT_PRICES.solana;
  const symbol = (params.symbol || sample.symbol).toUpperCase();
  const days = TIMEFRAME_DAYS[timeframe];

  if (coinId === "anonl" || symbol === "ANONL") {
    // $ANONL has no pool and no CoinGecko listing: never draw a price chart for it.
    throw new AnonlNoLiquidityError();
  }

  // Server-side CoinGecko Pro call through the shared cached client (no HTTP self-hop).
  const chartResult = await cgFetchJson<{ prices?: Array<[number, number]> }>(
    `coins/${encodeURIComponent(coinId)}/market_chart`,
    { vs_currency: "usd", days },
    { ttlMs: 60_000 },
  );
  const chartData = chartResult.dataFreshness === "live" ? chartResult.data : null;

  if (chartData?.prices && chartData.prices.length >= 2) {
    const sampled = chartData.prices.filter(
      (_, idx, arr) => idx === 0 || idx === arr.length - 1 || idx % Math.max(1, Math.floor(arr.length / 32)) === 0,
    );
    const first = sampled[0][1];
    const last = sampled[sampled.length - 1][1];
    const changePct = first > 0 ? Number((((last - first) / first) * 100).toFixed(2)) : 0;

    return {
      title: `${sample.name} (${symbol})`,
      symbol,
      coinId,
      solanaMint: params.solanaMint ?? sample.solanaMint,
      timeframe,
      currentPriceUsd: Number(last.toPrecision(6)),
      changePct,
      points: sampled.map(([ts, price]) => ({
        ts,
        price: Number(price.toPrecision(6)),
      })),
      attribution: CHART_LIVE_ATTRIBUTION,
    };
  }

  const periodMultiplier =
    timeframe === "24h" ? 1 : timeframe === "7d" ? 1.35 : timeframe === "30d" ? 2.4 : 4.1;
  const changePct = Number((sample.change24h * periodMultiplier).toFixed(2));

  return {
    title: `${sample.name} (${symbol})`,
    symbol,
    coinId,
    solanaMint: params.solanaMint ?? sample.solanaMint,
    timeframe,
    currentPriceUsd: sample.price,
    changePct,
    points: buildDeterministicSeries(sample.price, changePct, timeframe, `${coinId}-${timeframe}`),
    attribution: CHART_SAMPLE_ATTRIBUTION,
  };
}

function computeNyseSplitFromPrices(prices: Array<[number, number]>): {
  regularPct: number;
  offHoursPct: number;
} | null {
  if (prices.length < 4) return null;
  let regFactor = 1;
  let offFactor = 1;
  for (let i = 1; i < prices.length; i++) {
    const prev = prices[i - 1][1];
    const curr = prices[i][1];
    if (prev <= 0) continue;
    const ratio = curr / prev;
    const d = new Date(prices[i][0]);
    const day = d.getUTCDay();
    const utcMinutes = d.getUTCHours() * 60 + d.getUTCMinutes();
    // Approximate NYSE regular hours in UTC (14:30 - 21:00 UTC Mon-Fri)
    const isWeekday = day >= 1 && day <= 5;
    const isRegular = isWeekday && utcMinutes >= 14 * 60 + 30 && utcMinutes <= 21 * 60;
    if (isRegular) {
      regFactor *= ratio;
    } else {
      offFactor *= ratio;
    }
  }
  return {
    regularPct: Number(((regFactor - 1) * 100).toFixed(2)),
    offHoursPct: Number(((offFactor - 1) * 100).toFixed(2)),
  };
}

export async function fetchRwaBreakdownProps(params: {
  assetId?: string;
  origin?: string;
}): Promise<RwaBreakdownCardProps> {
  const matched =
    RWA_TRACKED_ASSETS.find((item) => item.id === params.assetId) ??
    RWA_TRACKED_ASSETS[0];
  const fallback = SAMPLE_RWA_DATA[matched.id] ?? SAMPLE_RWA_DATA["circle-internet-group"];

  // 1. Try internal /api/rwa endpoint if available
  if (params.origin) {
    const internal = await fetchJsonWithTimeout<{
      assetId?: string;
      name?: string;
      symbol?: string;
      priceUsd?: number | null;
      change24hPct?: number | null;
      totalMarketCapUsd?: number;
      issuerCount?: number;
      tokens?: Array<{ issuer: string; symbol: string; marketCapUsd: number; solanaMint?: string | null }>;
      solTokens?: Array<unknown>;
      nyseSplit?: { regularSessionReturnPct?: number; offHoursReturnPct?: number } | null;
    }>(`${params.origin}/api/rwa/${encodeURIComponent(matched.id)}`);

    if (internal && Array.isArray(internal.tokens) && internal.tokens.length > 0) {
      const sorted = [...internal.tokens].sort((a, b) => b.marketCapUsd - a.marketCapUsd);
      return {
        assetId: internal.assetId || matched.id,
        name: internal.name || matched.name,
        symbol: internal.symbol || matched.ticker,
        priceUsd: internal.priceUsd ?? fallback.priceUsd,
        change24hPct: internal.change24hPct ?? fallback.change24hPct,
        totalMarketCapUsd: internal.totalMarketCapUsd ?? fallback.totalMarketCapUsd,
        issuerCount: internal.issuerCount ?? sorted.length,
        solanaIssuerCount:
          internal.solTokens?.length ?? sorted.filter((t) => Boolean(t.solanaMint)).length,
        topIssuers: sorted.slice(0, 5).map((t) => ({
          issuer: t.issuer,
          symbol: t.symbol,
          marketCapUsd: t.marketCapUsd,
          hasSolanaMint: Boolean(t.solanaMint),
        })),
        nyseRegularPct:
          internal.nyseSplit?.regularSessionReturnPct ?? fallback.nyseRegularPct,
        nyseOffHoursPct:
          internal.nyseSplit?.offHoursReturnPct ?? fallback.nyseOffHoursPct,
        attribution: "RWA & Solana data by CoinGecko API",
      };
    }
  }

  // 2. Try CoinGecko Pro live market data for the underlying RWA coin
  const [coinInfo, chart] = await Promise.all([
    fetchCoinGeckoPro<{
      name?: string;
      symbol?: string;
      market_data?: {
        current_price?: { usd?: number };
        price_change_percentage_24h?: number;
      };
    }>(`/coins/${encodeURIComponent(matched.id)}?localization=false&tickers=false&community_data=false&developer_data=false`),
    fetchCoinGeckoPro<{ prices?: Array<[number, number]> }>(
      `/coins/${encodeURIComponent(matched.id)}/market_chart?vs_currency=usd&days=7`,
    ),
  ]);

  const nyse = chart?.prices ? computeNyseSplitFromPrices(chart.prices) : null;

  return {
    ...fallback,
    name: coinInfo?.name || fallback.name,
    symbol: (coinInfo?.symbol || fallback.symbol).toUpperCase(),
    priceUsd: coinInfo?.market_data?.current_price?.usd ?? fallback.priceUsd,
    change24hPct:
      coinInfo?.market_data?.price_change_percentage_24h != null
        ? Number(coinInfo.market_data.price_change_percentage_24h.toFixed(2))
        : fallback.change24hPct,
    nyseRegularPct: nyse?.regularPct ?? fallback.nyseRegularPct,
    nyseOffHoursPct: nyse?.offHoursPct ?? fallback.nyseOffHoursPct,
    attribution: "RWA & Solana data by CoinGecko API",
  };
}

function toContextSources(citedMessages?: CitedMessageInput[]): ContextSourceRef[] {
  if (!citedMessages || citedMessages.length === 0) return [];
  const weight = Number((1 / citedMessages.length).toFixed(4));
  return citedMessages.slice(0, 4).map((msg, idx) => ({
    messageId: msg.messageId || msg.id || `cited-${idx + 1}`,
    authorAnonId: msg.authorAnonId || `anon_src_${idx + 1}`,
    authorHandle: msg.authorHandle || `anon#${(1000 + idx * 137).toString(16).toUpperCase()}`,
    authorWallet: msg.authorWallet,
    sourceType: msg.sourceType || "alpha",
    weight,
    snippet: (msg.snippet || msg.headline || msg.text || "Cited alpha signal").slice(0, 280),
  }));
}

function formatBaseUnitsToUi(baseUnits: bigint, decimals: number): string {
  const divisor = BigInt(10) ** BigInt(decimals);
  const whole = baseUnits / divisor;
  const rem = baseUnits % divisor;
  const frac = rem.toString().padStart(decimals, "0").slice(0, decimals >= 6 ? 4 : 2);
  return `${whole.toString()}.${frac}`;
}

export async function fetchBlinkSwapProps(params: {
  inputSymbol?: string;
  outputSymbol?: string;
  inputMint?: string;
  outputMint?: string;
  suggestedAmount?: number;
  creatorHandle?: string;
  referralCode?: string;
  citedMessages?: CitedMessageInput[];
  origin?: string;
}): Promise<BlinkSwapCardProps> {
  const inputSymbol = (params.inputSymbol || "SOL").toUpperCase();
  const outputSymbol = (params.outputSymbol || (inputSymbol === "USDC" ? "SOL" : "USDC")).toUpperCase();
  if (isAnonlSwapWithoutLiquidity({ ...params, inputSymbol, outputSymbol })) {
    return buildAnonlNoLiquiditySwapProps({ ...params, inputSymbol, outputSymbol });
  }
  const inInfo = SYMBOL_MINTS[inputSymbol] ?? SYMBOL_MINTS.SOL;
  const outInfo = SYMBOL_MINTS[outputSymbol] ?? SYMBOL_MINTS.USDC;
  const inputMint = params.inputMint || inInfo.mint;
  const outputMint = params.outputMint || outInfo.mint;
  const suggestedAmount = Math.max(0.01, params.suggestedAmount ?? 0.5);

  const referralApplied = Boolean(params.referralCode && params.referralCode.trim().length >= 3);
  // Default 200 bps (2.0%): 100 Protocol / 50 Creator / 50 Alpha Context.
  // Referral applies 10% invitee discount -> 180 bps (90 / 45 / 45).
  const baseFeeBps = DEFAULT_FEE_CONFIG.totalFeeBps;
  const feeBps = referralApplied ? Math.round(baseFeeBps * (1 - DEFAULT_FEE_CONFIG.inviteeDiscountPct / 100)) : baseFeeBps;
  const protocolBps = Math.floor((feeBps * DEFAULT_FEE_CONFIG.protocolShareBps) / baseFeeBps);
  const creatorBps = Math.floor((feeBps * DEFAULT_FEE_CONFIG.creatorShareBps) / baseFeeBps);
  const alphaBps = feeBps - protocolBps - creatorBps;

  const scaleIn = BigInt(10) ** BigInt(inInfo.decimals);
  const inBaseUnits = BigInt(Math.round(suggestedAmount * Number(scaleIn)));

  let estimatedOutUi = "";
  let priceImpactPct = 0.08;

  // Attempt live Jupiter Quote v2
  const jupUrl = `https://lite-api.jup.ag/swap/v1/quote?inputMint=${encodeURIComponent(
    inputMint,
  )}&outputMint=${encodeURIComponent(outputMint)}&amount=${inBaseUnits.toString()}&slippageBps=50&platformFeeBps=${feeBps}`;

  const jupQuote = await fetchJsonWithTimeout<{
    outAmount?: string;
    priceImpactPct?: string | number;
  }>(jupUrl, undefined, 3000);

  if (jupQuote?.outAmount && /^\d+$/.test(jupQuote.outAmount)) {
    const outUnits = BigInt(jupQuote.outAmount);
    estimatedOutUi = `${formatBaseUnitsToUi(outUnits, outInfo.decimals)} ${outputSymbol}`;
    priceImpactPct = Number(
      Math.min(5, Math.max(0.01, Number(jupQuote.priceImpactPct ?? 0.08))).toFixed(3),
    );
  } else {
    // Compute deterministic BigInt quote from spot prices minus feeBps
    const ratioScaled = BigInt(Math.max(1, Math.round((inInfo.fallbackUsd / outInfo.fallbackUsd) * 1_000_000)));
    const outScale = BigInt(10) ** BigInt(outInfo.decimals);
    const grossOut = (inBaseUnits * ratioScaled * outScale) / (scaleIn * BigInt(1_000_000));
    const netOut = (grossOut * BigInt(10_000 - feeBps)) / BigInt(10_000);
    estimatedOutUi = `${formatBaseUnitsToUi(netOut, outInfo.decimals)} ${outputSymbol}`;
  }

  const cardId = `blink-${inputSymbol.toLowerCase()}-${outputSymbol.toLowerCase()}-${Date.now().toString(36).slice(-5)}`;
  const appBase = getAppBaseUrl(params.origin);
  const blinkUrl = `${appBase}/blink/${cardId}${
    referralApplied && params.referralCode ? `?ref=${encodeURIComponent(params.referralCode.trim())}` : ""
  }`;

  const contextSources = toContextSources(params.citedMessages);

  const blinkProps: BlinkSwapCardProps = {
    cardId,
    title: `Swap ${inputSymbol} -> ${outputSymbol} via Jupiter Blink`,
    inputMint,
    outputMint,
    inputSymbol,
    outputSymbol,
    suggestedAmount,
    estimatedOutUi,
    priceImpactPct,
    feeBps,
    protocolBps,
    creatorBps,
    alphaBps,
    creatorHandle: params.creatorHandle || "anon#7F2A",
    contextSources,
    blinkUrl,
    referralApplied,
  };

  try {
    await blinkStore.register({
      cardId: blinkProps.cardId,
      room: "solana-trenches",
      inputMint: blinkProps.inputMint,
      outputMint: blinkProps.outputMint,
      inputSymbol: blinkProps.inputSymbol,
      outputSymbol: blinkProps.outputSymbol,
      suggestedAmounts: [0.1, blinkProps.suggestedAmount, 1],
      creatorAnonId: "anon-desk-ai",
      creatorHandle: blinkProps.creatorHandle,
      feeBps: blinkProps.feeBps,
      protocolBps: blinkProps.protocolBps,
      creatorBps: blinkProps.creatorBps,
      alphaBps: blinkProps.alphaBps,
      contextSources: blinkProps.contextSources,
      blinkUrl: blinkProps.blinkUrl,
      actionUrl: `${appBase}/api/actions/blink/${encodeURIComponent(blinkProps.cardId)}`,
      createdAt: new Date().toISOString(),
    });
  } catch {
    // Non-fatal if blink registration fails (e.g., non-base58 symbolic mint in test)
  }

  return blinkProps;
}

/**
 * Honest BlinkSwapCard state for $ANONL: no Jupiter call, no estimate, no registered Blink.
 */
export function buildAnonlNoLiquiditySwapProps(params: {
  inputSymbol?: string;
  outputSymbol?: string;
  inputMint?: string;
  outputMint?: string;
  suggestedAmount?: number;
  creatorHandle?: string;
  origin?: string;
}): BlinkSwapCardProps {
  const anonlMint = resolveAnonlMint();
  const inputSymbol = (params.inputSymbol || "SOL").toUpperCase();
  const outputSymbol = (params.outputSymbol || "ANONL").toUpperCase();
  const mintFor = (symbol: string, given?: string) =>
    symbol === "ANONL" ? anonlMint : given || SYMBOL_MINTS[symbol]?.mint || WRAPPED_SOL_MINT;
  return {
    cardId: `blink-${inputSymbol.toLowerCase()}-${outputSymbol.toLowerCase()}-no-liquidity`,
    title: `${inputSymbol} -> ${outputSymbol}: no liquidity pool yet`,
    inputMint: mintFor(inputSymbol, params.inputMint),
    outputMint: mintFor(outputSymbol, params.outputMint),
    inputSymbol,
    outputSymbol,
    suggestedAmount: Math.max(0.01, params.suggestedAmount ?? 0.5),
    estimatedOutUi: NO_LIQUIDITY_ESTIMATE,
    priceImpactPct: 0,
    feeBps: DEFAULT_FEE_CONFIG.totalFeeBps,
    protocolBps: DEFAULT_FEE_CONFIG.protocolShareBps,
    creatorBps: DEFAULT_FEE_CONFIG.creatorShareBps,
    alphaBps: DEFAULT_FEE_CONFIG.alphaShareBps,
    creatorHandle: params.creatorHandle || "anon#7F2A",
    contextSources: [],
    blinkUrl: `${getAppBaseUrl(params.origin)}/?room=launchpad`,
    referralApplied: false,
  };
}

export async function fetchAlphaNewsProps(params: {
  topic?: string;
  symbol?: string;
  origin?: string;
}): Promise<NewsTweetCardProps> {
  const symbol = (params.symbol || "CRCL").toUpperCase();
  const coinMatch = SAMPLE_SPOT_PRICES[symbol.toLowerCase()]
    ? symbol.toLowerCase()
    : symbol === "CRCL"
      ? "circle-internet-group"
      : symbol === "NVDA"
        ? "nvidia"
        : "solana";

  if (params.origin) {
    const internal = await fetchJsonWithTimeout<{
      items?: Array<{
        id: string;
        title: string;
        summary: string;
        handle?: string;
        relatedCoinIds?: string[];
        solanaMint?: string;
        symbol?: string;
        priceDeltaSincePostPct?: number | null;
        convictionScore?: number;
        publishedAt: string;
      }>;
    }>(`${params.origin}/api/alpha/feed`);
    const top = internal?.items?.[0];
    if (top) {
      return {
        itemId: top.id,
        authorLabel: "AnOnL Alpha Wire",
        handle: top.handle || "@anonl_alpha",
        headline: top.title,
        body: top.summary,
        relatedCoinIds: top.relatedCoinIds ?? [coinMatch],
        solanaMint: top.solanaMint,
        symbol: top.symbol || symbol,
        priceDeltaSincePostPct: top.priceDeltaSincePostPct ?? 4.2,
        convictionScore: top.convictionScore ?? 82,
        publishedAt: top.publishedAt,
        disclaimer: "Sentiment/conviction scores are app-computed, not CoinGecko fields.",
      };
    }
  }

  const trending = await fetchCoinGeckoPro<{
    coins?: Array<{
      item?: {
        id?: string;
        symbol?: string;
        name?: string;
        data?: { price_change_percentage_24h?: { usd?: number } };
      };
    }>;
  }>("/search/trending");

  const topCoin = trending?.coins?.[0]?.item;
  const delta = topCoin?.data?.price_change_percentage_24h?.usd ?? 4.65;
  const activeSymbol = (topCoin?.symbol || symbol).toUpperCase();

  return {
    itemId: `alpha-${activeSymbol.toLowerCase()}-${Date.now().toString(36).slice(-4)}`,
    authorLabel: topCoin ? "CoinGecko Trending Pulse" : "Solana RWA Alpha Desk",
    handle: topCoin ? "@coingecko_pulse" : "@solanarwa_desk",
    headline: topCoin
      ? `${topCoin.name} (${activeSymbol}) leads Solana + cross-chain discovery velocity`
      : `Circle ${symbol} & Solana liquidity rotation accelerating ahead of NY open`,
    body: params.topic
      ? `Signal desk flagged "${params.topic.slice(0, 120)}" with correlated orderflow across Jupiter v2 pools and RWA mints.`
      : "Autonomous desks flagged sustained spot accumulation, rising DEX depth, and low-slippage Jupiter routing across Solana pools.",
    relatedCoinIds: topCoin?.id ? [topCoin.id, "solana"] : ["circle-internet-group", "solana"],
    solanaMint:
      SYMBOL_MINTS[activeSymbol]?.mint ?? "CrCLxRwaSolanaMintDemo1111111111111111111111",
    symbol: activeSymbol,
    priceDeltaSincePostPct: Number(delta.toFixed(2)),
    convictionScore: 84,
    publishedAt: new Date().toISOString(),
    disclaimer: "Sentiment/conviction scores are app-computed, not CoinGecko fields.",
  };
}

export async function fetchConfidentialVaultProps(params: {
  walletAddress?: string;
  mint?: string;
  origin?: string;
}): Promise<ConfidentialVaultCardProps> {
  const mint = params.mint || resolveAnonlMint();
  if (params.origin) {
    const query = params.walletAddress
      ? `?wallet=${encodeURIComponent(params.walletAddress)}`
      : "";
    const internal = await fetchJsonWithTimeout<Partial<ConfidentialVaultCardProps> & {
      pendingEncryptedCiphertext?: string;
      availableEncryptedCiphertext?: string;
      decryptedRewardClaimableUi?: number;
    }>(`${params.origin}/api/confidential${query}`);
    if (internal && typeof internal.publicBalanceUi === "number") {
      return {
        mint: internal.mint || mint,
        symbol: internal.symbol || "ANONL",
        publicBalanceUi: internal.publicBalanceUi,
        pendingCiphertextPreview:
          internal.pendingCiphertextPreview ||
          internal.pendingEncryptedCiphertext ||
          "0x8f3a91c4...e012b7",
        availableCiphertextPreview:
          internal.availableCiphertextPreview ||
          internal.availableEncryptedCiphertext ||
          "0x4c19d802...9a77fe",
        claimableRewardUi:
          internal.claimableRewardUi ?? internal.decryptedRewardClaimableUi ?? 420.5,
        note: internal.note || "Token-2022 Confidential Transfer module",
      };
    }
  }

  return {
    mint,
    symbol: "ANONL",
    publicBalanceUi: 12_500,
    pendingCiphertextPreview: "0x8f3a91c47d22a1b0...e012b7",
    availableCiphertextPreview: "0x4c19d802bb54e901...9a77fe",
    claimableRewardUi: 420.5,
    note: "Token-2022 Confidential Transfer module (shielded reward claims & anon tips)",
  };
}

export async function fetchRawBinDropProps(params: {
  submissionId?: string;
  query?: string;
  origin?: string;
}): Promise<RawBinDropCardProps> {
  if (params.origin) {
    const internal = await fetchJsonWithTimeout<{
      items?: Array<RawBinDropCardProps & { id?: string }>;
      submissions?: Array<RawBinDropCardProps & { id?: string }>;
    }>(`${params.origin}/api/bin/list`);
    const item = internal?.items?.[0] ?? internal?.submissions?.[0];
    if (item) {
      return {
        submissionId: item.submissionId || item.id || "bin-drop-001",
        title: item.title,
        authorHandle: item.authorHandle,
        contentType: item.contentType,
        cid: item.cid,
        previewSummary: item.previewSummary,
        unlockPriceUsd: item.unlockPriceUsd,
        status: item.status,
        averageRating: item.averageRating,
      };
    }
  }

  return {
    submissionId: params.submissionId || "bin-drop-001",
    title: "Solana MEV & Circle CRCL Orderflow Cluster Snapshot",
    authorHandle: "anon#9A4E",
    contentType: "json",
    cid: "ar://rAwB1nC1d9a4eSolanaMevClusterV2",
    previewSummary:
      "AES-256-GCM encrypted alpha packet indexing 14 high-conviction Solana wallets rotating into CRCL & JUP.",
    unlockPriceUsd: 0.01,
    status: "quarantined",
    averageRating: 4.6,
  };
}

export async function fetchTokenLaunchProps(params: {
  symbol?: string;
  quoteAsset?: string;
  launchId?: string;
  origin?: string;
}): Promise<TokenLaunchCardProps> {
  const appBase = getAppBaseUrl(params.origin);
  if (params.origin) {
    const internal = await fetchJsonWithTimeout<{
      launches?: Array<TokenLaunchCardProps>;
    }>(`${params.origin}/api/launchpad`);
    const found = internal?.launches?.[0];
    if (found) {
      return found;
    }
  }

  const cleanSym = (params.symbol || "CRCLAI").replace(/[^A-Za-z0-9]/g, "").toUpperCase().slice(0, 10) || "CRCLAI";
  const quoteAsset = (params.quoteAsset || "CRCL").toUpperCase();
  const launchId = params.launchId || `launch-${cleanSym.toLowerCase()}-01`;

  return {
    launchId,
    name: cleanSym === "CRCLAI" ? "Circle Alpha Agent Index" : `${cleanSym} Alpha Token`,
    symbol: cleanSym,
    quoteAsset: ["SOL", "USDC", "CRCL", "NVDA", "SPY", "ANONL"].includes(quoteAsset)
      ? quoteAsset
      : "SOL",
    mintAddress: "LaUnChToken2022CrclAi11111111111111111111111",
    bondingCurveProgressPct: 68.4,
    virtualMarketCapUsd: 47_250,
    creatorHandle: "anon#3E8B",
    blinkUrl: `${appBase}/blink/${launchId}`,
  };
}

export async function fetchTradeRecapProps(params: {
  pair?: string;
  inAmountUi?: string;
  traderHandle?: string;
  referralCode?: string;
}): Promise<TradeRecapCardProps> {
  const pair = params.pair || "SOL/USDC";
  const inAmountUi = params.inAmountUi || "2.50 SOL";
  const feePaidUsd = 9.55;
  const hasRef = Boolean(params.referralCode && params.referralCode.trim().length >= 3);
  const referrerEarnedUsd = hasRef ? Number((feePaidUsd * 0.25).toFixed(2)) : 0;
  const remaining = feePaidUsd - referrerEarnedUsd;
  const protocolEarnedUsd = Number((remaining * 0.5).toFixed(2));
  const creatorEarnedUsd = Number((remaining * 0.25).toFixed(2));
  const alphaContributorsEarnedUsd = Number(
    (feePaidUsd - referrerEarnedUsd - protocolEarnedUsd - creatorEarnedUsd).toFixed(2),
  );
  // Fixed illustrative example, not an executed trade. The sentinel signature makes
  // TradeRecapCard show an "Illustrative sample" badge and drop the explorer link.
  return {
    txSignature: ILLUSTRATIVE_TRADE_RECAP_SIGNATURE,
    traderHandle: params.traderHandle || "anon#4C19",
    pair,
    inAmountUi,
    outAmountUi: "477.30 USDC",
    realizedPnlUsd: 64.25,
    feePaidUsd,
    protocolEarnedUsd,
    creatorEarnedUsd,
    alphaContributorsEarnedUsd,
    referrerEarnedUsd,
    explorerUrl: "",
  };
}
