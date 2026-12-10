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
import { rwaSnapshotCard, SAMPLE_RWA_CARDS } from "./rwa-card";
import { RWA_TRACKED_ASSETS } from "@/contracts/coingecko";
import { DEFAULT_FEE_CONFIG, type ContextSourceRef } from "@/contracts/rewards";
import { USDC_SOLANA_MINT, WRAPPED_SOL_MINT } from "@/contracts/solana";
import { SOL_SAMPLE_USD, SWAP_ASSETS, canRegisterResolvedSwap, swapCardTitle } from "./swap-assets";
import { resolveSwapLeg } from "./rwa-swap-mint";
import { SAMPLE_BIN_CARD } from "@/lib/bin/sample-card";
import { listRawBinDurable } from "@/lib/bin/store";
import { publicView } from "@/lib/bin/vault";
import { attachSourceUrl } from "@/lib/alpha/coin-names";
import { loadUnifiedAlphaFeed, savedUnifiedAlphaFeed } from "@/lib/alpha/news-feed";
import { getRwaAnalyticsDetail } from "@/lib/coingecko/rwa";
import { listLaunches } from "@/lib/launchpad/store";
import { readConfidentialBalance } from "@/lib/solana/confidential-transfer";
import { isAddress } from "@solana/kit";
import { isLoopbackHttpUrl } from "@/lib/http/loopback-url";
import { markBlinkOutput } from "./blink-quote";
import { coveredTimeframe, recordedWindow, sampleChartSeries } from "./sample-chart";
import { cgFetchJson } from "@/lib/coingecko/client";
import { blinkStore } from "@/lib/solana/blinks";
import { getJupiterV1Quotes } from "@/lib/solana/jupiter";
import {
  AnonlNoLiquidityError,
  isAnonlSwapWithoutLiquidity,
  resolveAnonlMint,
} from "@/lib/solana/anonl-token";
import type { CitedMessageInput } from "./intent";
import {
  ILLUSTRATIVE_RECAP_FIGURES,
  CHART_LIVE_ATTRIBUTION,
  CHART_SAMPLE_ATTRIBUTION,
  ILLUSTRATIVE_TRADE_RECAP_SIGNATURE,
} from "./sample-labels";

/** Shown on BlinkSwapCard.estimatedOutUi when a pair has no pool to quote from. */
export const NO_LIQUIDITY_ESTIMATE = "No liquidity pool yet";

const TIMEFRAME_DAYS: Record<ChartCardProps["timeframe"], number> = {
  "24h": 1,
  "7d": 7,
  "30d": 30,
  "90d": 90,
};

const TRACKED_RWA_IDS = new Set<string>(RWA_TRACKED_ASSETS.map((asset) => asset.id));

/**
 * Name, symbol and verified Solana mint per CoinGecko coin id. The chart title and mint come only
 * from a coin's own entry: a coin with no entry is titled by its symbol and gets no mint (never
 * another coin's). price and change24h are older saved samples that the chart does not read.
 */
const SAMPLE_SPOT_PRICES: Record<string, { name: string; symbol: string; price?: number; change24h?: number; solanaMint?: string }> = {
  solana: {
    name: "Solana",
    symbol: "SOL",
    price: SOL_SAMPLE_USD,
    change24h: -14.13,
    solanaMint: WRAPPED_SOL_MINT,
  },
  bitcoin: {
    name: "Bitcoin",
    symbol: "BTC",
    price: 43295,
    change24h: -14.55,
  },
  ethereum: {
    name: "Ethereum",
    symbol: "ETH",
    price: 1312.36,
    change24h: -15.56,
  },
  bonk: {
    name: "Bonk",
    symbol: "BONK",
    price: 0.00000171,
    change24h: -14.02,
    solanaMint: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263",
  },
  "jupiter-exchange-solana": {
    name: "Jupiter",
    symbol: "JUP",
    price: 0.182719,
    change24h: -17.36,
    solanaMint: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN",
  },
  dogwifcoin: {
    name: "dogwifhat",
    symbol: "WIF",
    price: 0.11209,
    change24h: -17.92,
    solanaMint: "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm",
  },
  "usd-coin": { name: "USDC", symbol: "USDC", solanaMint: USDC_SOLANA_MINT },
  // No verified Solana mint in the repo for these three, so none is set.
  "pyth-network": { name: "Pyth Network", symbol: "PYTH" },
  "jito-governance-token": { name: "Jito", symbol: "JTO" },
  "render-token": { name: "Render", symbol: "RENDER" },
  "circle-internet-group": {
    name: "Circle Internet Group",
    symbol: "CRCL",
    price: 41.03,
    change24h: -9.07,
  },
  nvidia: {
    name: "NVIDIA",
    symbol: "NVDA",
    price: 132.75,
    change24h: -4.07,
  },
  tesla: {
    name: "Tesla",
    symbol: "TSLA",
    price: 406.17,
    change24h: -1.44,
  },
  "spdr-s-p-500-etf-trust": {
    name: "SPDR S&P 500 ETF",
    symbol: "SPY",
    price: 725.03,
    change24h: -0.90,
  },
  "invesco-qqq-etf": {
    name: "Invesco QQQ Trust",
    symbol: "QQQ",
    price: 649.74,
    change24h: -1.32,
  },
  gold: {
    name: "Gold",
    symbol: "XAU",
    price: 3750.14,
    change24h: 0.04,
  },
};

const SAMPLE_RWA_DATA: Record<string, RwaBreakdownCardProps> = SAMPLE_RWA_CARDS;

function getAppBaseUrl(origin?: string): string {
  // Preserve explicit loopback origins on non-Vercel servers (local dev / CI QA) even when
  // NEXT_PUBLIC_APP_URL points to production; otherwise prefer NEXT_PUBLIC_APP_URL so a
  // forged non-loopback Host cannot spoof minted Blink URLs.
  if (origin && process.env.VERCEL !== "1" && isLoopbackHttpUrl(origin)) {
    return origin.replace(/\/$/, "");
  }
  return (
    process.env.NEXT_PUBLIC_APP_URL?.trim() ||
    origin ||
    "http://localhost:3000"
  ).replace(/\/$/, "");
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
  // Only this coin's own entry: no name or mint borrowed from another coin.
  const known = SAMPLE_SPOT_PRICES[coinId];
  const symbol = (params.symbol || known?.symbol || coinId).toUpperCase();
  const title = known ? `${known.name} (${symbol})` : symbol;
  const solanaMint = params.solanaMint ?? known?.solanaMint;
  const days = TIMEFRAME_DAYS[timeframe];

  if (coinId === "anonl" || symbol === "ANONL") {
    // $ANONL has no pool and no CoinGecko listing: never draw a price chart for it.
    throw new AnonlNoLiquidityError();
  }

  // Server-side CoinGecko Pro call through the shared cached client (no HTTP self-hop).
  // Tracked RWA assets live under /rwas/{id}/market_chart (returning tokenized_prices), not /coins/{id}/market_chart.
  const isRwa = TRACKED_RWA_IDS.has(coinId);
  const chartResult = await cgFetchJson<{
    prices?: Array<[number, number]>;
    tokenized_prices?: Array<[number, number]>;
  }>(
    isRwa
      ? `rwas/${encodeURIComponent(coinId)}/market_chart`
      : `coins/${encodeURIComponent(coinId)}/market_chart`,
    isRwa ? { days } : { vs_currency: "usd", days },
    { ttlMs: 60_000 },
  );
  const rawSeries =
    chartResult.dataFreshness === "live"
      ? (isRwa ? chartResult.data?.tokenized_prices ?? chartResult.data?.prices : chartResult.data?.prices)
      : null;
  const chartPrices = Array.isArray(rawSeries)
    ? rawSeries.filter(
        (pt): pt is [number, number] =>
          Array.isArray(pt) && pt.length >= 2 && Number.isFinite(pt[0]) && Number.isFinite(pt[1]) && pt[1] > 0,
      )
    : [];

  if (chartPrices.length >= 2) {
    const sampled = chartPrices.filter(
      (_, idx, arr) => idx === 0 || idx === arr.length - 1 || idx % Math.max(1, Math.floor(arr.length / 32)) === 0,
    );
    const first = sampled[0][1];
    const last = sampled[sampled.length - 1][1];
    const changePct = first > 0 ? Number((((last - first) / first) * 100).toFixed(2)) : 0;

    return {
      title,
      symbol,
      coinId,
      solanaMint,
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

  // No live data: the recorded CoinGecko series for this coin (never a generated one). The window
  // shrinks to what the recording covers (the RWA recordings span 30 days).
  const recorded = sampleChartSeries(coinId);
  const shown = recorded ? coveredTimeframe(recorded, timeframe) : timeframe;
  const window = recordedWindow(recorded, shown);
  if (!window) throw new ChartSampleUnavailableError(coinId);

  return {
    title,
    symbol,
    coinId,
    solanaMint,
    timeframe: shown,
    currentPriceUsd: window.currentPriceUsd,
    changePct: window.changePct,
    points: window.points,
    attribution: CHART_SAMPLE_ATTRIBUTION,
  };
}

/** No live chart data and no recorded series for this coin: there is nothing honest to draw. */
export class ChartSampleUnavailableError extends Error {
  constructor(coinId: string) {
    super(`No live or recorded chart data for ${coinId}`);
    this.name = "ChartSampleUnavailableError";
  }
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

  // 1. In-process RWA detail lookup (no HTTP self-hop to request Host/origin).
  if (params.origin) {
    try {
      const detail = await getRwaAnalyticsDetail(matched.id);
      if (detail && Array.isArray(detail.tokens) && Array.isArray(detail.solTokens)) {
        return rwaSnapshotCard(detail);
      }
    } catch {
      // Fall through to cached CoinGecko Pro / saved fallback below.
    }
  }

  // 2. Fallback when step 1 is skipped or throws: fetch RWA spot + 7d tokenized chart from /rwas/{id}.
  // Tracked RWA assets live under /rwas/{id} (tokenized_market_data) and /rwas/{id}/market_chart (tokenized_prices),
  // not /coins/{id}. Stamp "partly saved" only when at least one live market figure lands on the card.
  const [rwaRes, chartRes] = await Promise.all([
    cgFetchJson<{
      name?: string;
      symbol?: string;
      tokenized_market_data?: {
        current_price?: number | null;
        price_change_percentage_24h?: number | null;
        market_cap?: number | null;
      };
    } | null>(
      `rwas/${encodeURIComponent(matched.id)}`,
      { tokenized_market_data: true },
      { ttlMs: 45_000, fallback: () => null },
    ),
    cgFetchJson<{
      tokenized_prices?: Array<[number, number]>;
    } | null>(
      `rwas/${encodeURIComponent(matched.id)}/market_chart`,
      { days: 7 },
      { ttlMs: 60_000, fallback: () => null },
    ),
  ]);

  const rwaInfo = rwaRes.dataFreshness === "live" ? rwaRes.data : null;
  const tmd = rwaInfo?.tokenized_market_data;
  const livePrice =
    typeof tmd?.current_price === "number" && Number.isFinite(tmd.current_price) && tmd.current_price > 0
      ? tmd.current_price
      : null;
  const liveChange24h =
    typeof tmd?.price_change_percentage_24h === "number" && Number.isFinite(tmd.price_change_percentage_24h)
      ? Number(tmd.price_change_percentage_24h.toFixed(2))
      : null;
  const liveMarketCap =
    typeof tmd?.market_cap === "number" && Number.isFinite(tmd.market_cap) && tmd.market_cap > 0
      ? tmd.market_cap
      : null;

  const rawSeries =
    chartRes.dataFreshness === "live" && Array.isArray(chartRes.data?.tokenized_prices)
      ? chartRes.data.tokenized_prices.filter(
          (pt): pt is [number, number] =>
            Array.isArray(pt) && pt.length >= 2 && Number.isFinite(pt[0]) && Number.isFinite(pt[1]) && pt[1] > 0,
        )
      : [];
  const nyse = computeNyseSplitFromPrices(rawSeries);
  const hasLiveMeta = livePrice !== null || liveChange24h !== null || liveMarketCap !== null;
  const hasLiveField = hasLiveMeta || nyse !== null;

  return {
    ...fallback,
    name: hasLiveMeta && typeof rwaInfo?.name === "string" && rwaInfo.name.trim() ? rwaInfo.name.trim() : fallback.name,
    symbol: (
      hasLiveMeta && typeof rwaInfo?.symbol === "string" && rwaInfo.symbol.trim()
        ? rwaInfo.symbol.trim()
        : fallback.symbol
    ).toUpperCase(),
    priceUsd: livePrice ?? fallback.priceUsd,
    change24hPct: liveChange24h ?? fallback.change24hPct,
    totalMarketCapUsd: liveMarketCap ?? fallback.totalMarketCapUsd,
    nyseRegularPct: nyse?.regularPct ?? fallback.nyseRegularPct,
    nyseOffHoursPct: nyse?.offHoursPct ?? fallback.nyseOffHoursPct,
    attribution: hasLiveField ? "Data by CoinGecko API · partly saved" : "Data by CoinGecko API · saved sample",
  };
}

function toContextSources(citedMessages?: CitedMessageInput[]): ContextSourceRef[] {
  if (!citedMessages || citedMessages.length === 0) return [];
  const selected = citedMessages.slice(0, 4);
  const weight = 1 / selected.length;
  return selected.map((msg, idx) => ({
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
  const frac = rem.toString().padStart(decimals, "0").replace(/0+$/, "");
  return frac ? `${whole}.${frac}` : whole.toString();
}

/**
 * One live Jupiter v1 quote, checked against the request (mints, input amount, a positive integer
 * output) and marked with its source for `readBlinkOutput`. Null when no host returns a usable quote.
 */
export async function liveJupiterEstimate(req: {
  inputMint: string;
  outputMint: string;
  inBaseUnits: bigint;
  feeBps: number;
  outDecimals: number;
  outUnit: string;
  timeoutMs?: number;
}): Promise<{ estimatedOutUi: string; priceImpactPct: number } | null> {
  const search = new URLSearchParams({
    inputMint: req.inputMint, outputMint: req.outputMint, amount: req.inBaseUnits.toString(), slippageBps: "50", platformFeeBps: String(req.feeBps),
  });
  // `timeoutMs` is the budget for the whole quote, across every Jupiter host tried.
  const budgetMs = req.timeoutMs ?? 3_000;
  for await (const { response: quote } of getJupiterV1Quotes(search, budgetMs, budgetMs)) {
    if (quote.inputMint !== req.inputMint || quote.outputMint !== req.outputMint ||
        quote.inAmount !== req.inBaseUnits.toString() || typeof quote.outAmount !== "string" ||
        !/^[1-9]\d{0,19}$/.test(quote.outAmount)) continue;
    const outUnits = BigInt(quote.outAmount);
    const impact = quote.priceImpactPct;
    const fraction = typeof impact === "string" && /^(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?$/i.test(impact.trim())
      ? Number(impact) : impact;
    const hasImpact = typeof fraction === "number" && fraction >= 0 && fraction <= 1;
    return {
      estimatedOutUi: markBlinkOutput(`${formatBaseUnitsToUi(outUnits, req.outDecimals)} ${req.outUnit}`, hasImpact ? "jupiter" : "jupiterWithoutImpact"),
      priceImpactPct: hasImpact ? fraction : 0,
    };
  }
  return null;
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
  const [inLeg, outLeg] = await Promise.all([
    resolveSwapLeg(inputSymbol, params.inputMint),
    resolveSwapLeg(outputSymbol, params.outputMint),
  ]);
  const inputMint = inLeg?.mint ?? "";
  const outputMint = outLeg?.mint ?? "";
  const suggestedAmount = Math.max(0.01, params.suggestedAmount ?? 0.5);

  const referralApplied = Boolean(params.referralCode && params.referralCode.trim().length >= 3);
  // Default 200 bps (2.0%): 100 Protocol / 50 Creator / 50 Alpha Context.
  // Referral applies 10% invitee discount -> 180 bps (90 / 45 / 45).
  const baseFeeBps = DEFAULT_FEE_CONFIG.totalFeeBps;
  const feeBps = referralApplied ? Math.round(baseFeeBps * (1 - DEFAULT_FEE_CONFIG.inviteeDiscountPct / 100)) : baseFeeBps;
  const protocolBps = Math.floor((feeBps * DEFAULT_FEE_CONFIG.protocolShareBps) / baseFeeBps);
  const creatorBps = Math.floor((feeBps * DEFAULT_FEE_CONFIG.creatorShareBps) / baseFeeBps);
  const alphaBps = feeBps - protocolBps - creatorBps;

  const cardId = `blink-${inputSymbol.toLowerCase()}-${outputSymbol.toLowerCase()}-${crypto.randomUUID()}`;
  const appBase = getAppBaseUrl(params.origin);
  const blinkUrl = `${appBase}/blink/${cardId}${
    referralApplied && params.referralCode ? `?ref=${encodeURIComponent(params.referralCode.trim())}` : ""
  }`;

  const contextSources = toContextSources(params.citedMessages);

  const outUnit = outLeg?.tokenSymbol || outputSymbol;
  const blinkProps: BlinkSwapCardProps = {
    cardId,
    title: swapCardTitle({ inputSymbol, outputSymbol, inputLeg: inLeg, outputLeg: outLeg }),
    inputMint,
    outputMint,
    inputSymbol,
    outputSymbol,
    suggestedAmount,
    estimatedOutUi: "Unavailable",
    priceImpactPct: 0,
    feeBps,
    protocolBps,
    creatorBps,
    alphaBps,
    creatorHandle: params.creatorHandle || "anon#7F2A",
    contextSources,
    blinkUrl: "",
    referralApplied,
  };

  if (!inLeg || !outLeg || !canRegisterResolvedSwap(inLeg, outLeg)) {
    return blinkProps;
  }

  const scaleIn = BigInt(10) ** BigInt(inLeg.decimals);
  const inBaseUnits = BigInt(Math.round(suggestedAmount * Number(scaleIn)));

  const live = await liveJupiterEstimate({ inputMint, outputMint, inBaseUnits, feeBps, outDecimals: outLeg.decimals, outUnit });
  let estimatedOutUi = live?.estimatedOutUi ?? "";
  const priceImpactPct = live?.priceImpactPct ?? 0;
  if (!estimatedOutUi) {
    if (inLeg.fallbackUsd <= 0 || outLeg.fallbackUsd <= 0) {
      return blinkProps;
    }
    const ratioScaled = BigInt(Math.max(1, Math.round((inLeg.fallbackUsd / outLeg.fallbackUsd) * 1_000_000)));
    const outScale = BigInt(10) ** BigInt(outLeg.decimals);
    const grossOut = (inBaseUnits * ratioScaled * outScale) / (scaleIn * BigInt(1_000_000));
    const netOut = (grossOut * BigInt(10_000 - feeBps)) / BigInt(10_000);
    estimatedOutUi = markBlinkOutput(`${formatBaseUnitsToUi(netOut, outLeg.decimals)} ${outUnit}`, "sample");
  }

  blinkProps.blinkUrl = blinkUrl;
  blinkProps.estimatedOutUi = estimatedOutUi;
  blinkProps.priceImpactPct = priceImpactPct;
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
    blinkProps.blinkUrl = ""; // A preview without a registered action cannot be shared.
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
    symbol === "ANONL" ? anonlMint : given || SWAP_ASSETS[symbol]?.mint || WRAPPED_SOL_MINT;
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

export type AlphaNewsFreshness = "live" | "partly_saved" | "saved_sample";

export async function fetchAlphaNewsProps(params: {
  topic?: string;
  symbol?: string;
  origin?: string;
}): Promise<NewsTweetCardProps> {
  return (await fetchAlphaNews(params)).props;
}

const ALPHA_STOP_WORDS = new Set([
  "alpha", "news", "tweet", "tweets", "headline", "headlines", "article", "articles",
  "latest", "recent", "current", "board", "feed", "pulse", "sentiment", "conviction",
  "narrative", "trending", "gainer", "gainers", "whats", "what", "show", "give", "get",
  "tell", "me", "the", "on", "of", "in", "for", "about", "and", "or", "with", "right", "now", "is", "are",
]);

const ALPHA_TERM_ALIASES: Readonly<Record<string, readonly string[]>> = {
  crcl: ["circle-internet-group", "circle"],
  circle: ["circle-internet-group"],
  sol: ["solana"],
  btc: ["bitcoin"],
  eth: ["ethereum"],
  jup: ["jupiter-exchange-solana"],
  wif: ["dogwifcoin"],
  nvda: ["nvidia"],
  tsla: ["tesla"],
  trump: ["official-trump"],
};

function extractAlphaQueryTerms(topic?: string, explicitSymbol?: string): string[] {
  const raw = topic?.trim() ?? "";
  const tokens = raw
    ? raw
        .replace(/^\s*\/[a-z0-9_-]+\s*/i, "")
        .split(/[\s,!?().:;'"[\]{}]+/)
        .map((t) => t.replace(/^\$/, "").toLowerCase().trim())
        .filter((t) => t.length >= 2 && !ALPHA_STOP_WORDS.has(t))
    : explicitSymbol?.trim()
      ? [explicitSymbol.trim().replace(/^\$/, "").toLowerCase()]
      : [];
  const expanded = new Set<string>();
  for (const token of tokens) {
    expanded.add(token);
    for (const alias of ALPHA_TERM_ALIASES[token] ?? []) expanded.add(alias);
  }
  return [...expanded];
}

function alphaAuthorLabel(item: { id: string; source: string }): string {
  if (item.source === "coingecko_news") return "CoinGecko News";
  if (item.id.startsWith("cg-gainer:")) return "CoinGecko Top Gainers";
  if (item.source === "coingecko_trending") return "CoinGecko Trending";
  if (item.source === "x_alpha") return "AnOnL Alpha Desk";
  if (item.source === "fomo") return "x4o2 FOMO Pulse";
  if (item.source === "pump") return "x4o2 Pump Pulse";
  return "x4o2 StonkFun Pulse";
}

function defaultAlphaHandle(source: string): string {
  if (source === "coingecko_news") return "CoinGecko News";
  if (source === "coingecko_trending") return "CoinGecko";
  if (source === "x_alpha") return "anon#3133";
  return source;
}

/** The alpha card plus the freshness of the item shown, so desk prose and card stay truthful. */
export async function fetchAlphaNews(params: {
  topic?: string;
  symbol?: string;
  origin?: string;
}): Promise<{ props: NewsTweetCardProps; dataFreshness: AlphaNewsFreshness }> {
  const feed = await loadUnifiedAlphaFeed().catch(() => savedUnifiedAlphaFeed());
  const items = feed.items.length > 0 ? feed.items : savedUnifiedAlphaFeed().items;

  const topic = (params.topic ?? "").trim();
  const wantsNews =
    /^\s*\/news\b/i.test(topic) ||
    (/\b(news|headlines?|articles?)\b/i.test(topic) &&
      !/\b(alpha|sentiment|conviction|trending|gainers?|board)\b/i.test(topic));
  const terms = extractAlphaQueryTerms(topic, params.symbol);

  const pickFrom = (pool: typeof items) => {
    if (pool.length === 0) return undefined;
    if (terms.length > 0) {
      const matched = pool.find((item) => {
        const sym = item.symbol?.toLowerCase();
        const title = item.title.toLowerCase();
        return (
          (sym && terms.includes(sym)) ||
          item.relatedCoinIds.some((id) => terms.includes(id.toLowerCase())) ||
          terms.some((term) => title.includes(term))
        );
      });
      if (matched) return matched;
    }
    return pool[0];
  };

  const { liveNews, savedNews, liveMarket, savedMarket, liveDigest } = alphaPools(items);

  const chosen = wantsNews
    ? pickFrom(liveNews) ?? pickFrom(savedNews) ?? pickFrom(items)
    : pickFrom(liveMarket) ??
      pickFrom(liveNews) ??
      pickFrom(liveDigest) ??
      pickFrom(savedMarket) ??
      pickFrom(items);

  return alphaNewsFromItem(chosen ?? savedUnifiedAlphaFeed().items[0]);
}

type AlphaFeedItem = Awaited<ReturnType<typeof loadUnifiedAlphaFeed>>["items"][number];

function alphaPools(items: AlphaFeedItem[]) {
  const isLive = (item: AlphaFeedItem) => !item.id.startsWith("sample:");
  return {
    liveNews: items.filter((item) => isLive(item) && item.source === "coingecko_news"),
    savedNews: items.filter((item) => !isLive(item) && item.source === "coingecko_news"),
    liveMarket: items.filter((item) => isLive(item) && item.source === "coingecko_trending"),
    savedMarket: items.filter((item) => !isLive(item) && item.source === "coingecko_trending"),
    liveDigest: items.filter((item) => isLive(item) && item.source === "x_alpha"),
  };
}

/** The item a bare `/alpha` shows: the same preference order as `fetchAlphaNews` with no topic. */
function defaultAlphaPick(items: AlphaFeedItem[]): AlphaFeedItem | undefined {
  const { liveNews, liveMarket, savedMarket, liveDigest } = alphaPools(items);
  return liveMarket[0] ?? liveNews[0] ?? liveDigest[0] ?? savedMarket[0] ?? items[0];
}

/** The alpha card for one feed item, with the freshness of that item. */
function alphaNewsFromItem(top: AlphaFeedItem): { props: NewsTweetCardProps; dataFreshness: AlphaNewsFreshness } {
  const isSample = top.id.startsWith("sample:");

  return {
    dataFreshness: isSample ? "saved_sample" : "live",
    props: {
      itemId: top.id,
      authorLabel: alphaAuthorLabel(top),
      handle: top.handle || defaultAlphaHandle(top.source),
      headline: top.title,
      body: attachSourceUrl(top.summary, isSample ? undefined : top.url),
      relatedCoinIds: top.relatedCoinIds,
      solanaMint: top.solanaMint,
      symbol: top.symbol,
      priceDeltaSincePostPct: top.priceDeltaSincePostPct ?? null,
      convictionScore: top.convictionScore,
      publishedAt: top.publishedAt,
      disclaimer: "App-computed — not a CoinGecko field.",
    },
  };
}

/**
 * One item of the server's own alpha feed (the same cached feed `/alpha` reads), by id; null when
 * the feed no longer holds it. The id may come from the client: it is only compared, never shown.
 */
export async function findAlphaNewsItem(
  itemId: string,
): Promise<{ props: NewsTweetCardProps; dataFreshness: AlphaNewsFreshness; source: string; url: string | null } | null> {
  const feed = await loadUnifiedAlphaFeed().catch(() => savedUnifiedAlphaFeed());
  const item = [...feed.items, ...savedUnifiedAlphaFeed().items].find((candidate) => candidate.id === itemId);
  // A saved sample's link is not shown on its card either (see alphaNewsFromItem).
  const url = item && !item.id.startsWith("sample:") && item.url && /^https:\/\/[^\s]{1,300}$/.test(item.url) ? item.url : null;
  return item ? { ...alphaNewsFromItem(item), source: item.source, url } : null;
}

/**
 * The item after `itemId` in the server's own alpha feed (the same cached feed `/alpha` reads, in
 * its own order). `known` is false when the feed no longer holds `itemId`; `next` is null at the
 * end of the feed. The id may come from the client: it is only compared, never shown.
 */
export async function findNextAlphaNewsItem(
  itemId: string,
): Promise<{ known: boolean; total: number; position: number; next: { props: NewsTweetCardProps; dataFreshness: AlphaNewsFreshness } | null }> {
  const feed = await loadUnifiedAlphaFeed().catch(() => savedUnifiedAlphaFeed());
  const live = feed.items.length > 0 ? feed.items : savedUnifiedAlphaFeed().items;
  // An item of the saved sample is followed by the saved sample's next item.
  const items = live.some((item) => item.id === itemId) ? live : savedUnifiedAlphaFeed().items;
  const { known, total, position, item } = neighbourIn(items, itemId, 1);
  return { known, total, position, next: item };
}

/**
 * The order "next" and "previous" walk: the item a bare `/alpha` shows first, then every other
 * item in the feed's own order. So the first "next" after `/alpha` is item 2 of the walk, and no
 * item that sits before the `/alpha` pick in the feed is skipped.
 */
function alphaWalkOrder(items: AlphaFeedItem[]): AlphaFeedItem[] {
  const first = defaultAlphaPick(items);
  return first ? [first, ...items.filter((item) => item !== first)] : items;
}

function neighbourIn(feedItems: AlphaFeedItem[], itemId: string, step: 1 | -1) {
  const items = alphaWalkOrder(feedItems);
  const index = items.findIndex((item) => item.id === itemId);
  const neighbour = index >= 0 ? items[index + step] : undefined;
  return { known: index >= 0, total: items.length, position: index + step + 1, item: neighbour ? alphaNewsFromItem(neighbour) : null };
}

/** The item before `itemId` in the same walk order; `previous` is null at its start. */
export async function findPreviousAlphaNewsItem(
  itemId: string,
): Promise<{ known: boolean; total: number; position: number; previous: { props: NewsTweetCardProps; dataFreshness: AlphaNewsFreshness } | null }> {
  const feed = await loadUnifiedAlphaFeed().catch(() => savedUnifiedAlphaFeed());
  const live = feed.items.length > 0 ? feed.items : savedUnifiedAlphaFeed().items;
  const items = live.some((item) => item.id === itemId) ? live : savedUnifiedAlphaFeed().items;
  const { known, total, position, item } = neighbourIn(items, itemId, -1);
  return { known, total, position, previous: item };
}

/**
 * The Raw Bin drop `/bin` shows, with the verdicts on its public record (handle, verdict and
 * rating; never a wallet). `reviews` is null when the record could not be read.
 */
export async function fetchRawBinReviewFacts(params: { origin?: string }): Promise<{
  props: RawBinDropCardProps;
  reviews: Array<{ handle: string; verdict: "pass" | "fail"; rating: number }> | null;
}> {
  const props = await fetchRawBinDropProps({ origin: params.origin });
  if (props.submissionId === SAMPLE_BIN_CARD.submissionId) return { props, reviews: [] };
  try {
    const { items } = await listRawBinDurable({ limit: 1 });
    const raw = items[0];
    if (!raw || raw.id !== props.submissionId) return { props, reviews: null };
    return {
      props,
      reviews: publicView(raw).verifications.map((verdict) => ({ handle: verdict.verifierHandle, verdict: verdict.verdict, rating: verdict.rating })),
    };
  } catch {
    return { props, reviews: null };
  }
}

export async function fetchConfidentialVaultProps(params: {
  walletAddress?: string;
  mint?: string;
  origin?: string;
}): Promise<ConfidentialVaultCardProps> {
  const mint = params.mint || resolveAnonlMint();
  if (params.origin && params.walletAddress && isAddress(params.walletAddress)) {
    try {
      const internal = await readConfidentialBalance(params.walletAddress);
      if (internal && typeof internal.publicBalanceUi === "number") {
        return {
          mint: internal.mint || mint,
          symbol: internal.symbol || "ANONL",
          publicBalanceUi: internal.publicBalanceUi,
          pendingCiphertextPreview:
            internal.pendingEncryptedCiphertext ||
            "0x8f3a91c4...e012b7",
          availableCiphertextPreview:
            internal.availableEncryptedCiphertext ||
            "0x4c19d802...9a77fe",
          claimableRewardUi:
            internal.decryptedRewardClaimableUi ?? 420.5,
          note: "Token-2022 Confidential Transfer module",
        };
      }
    } catch {
      // Fall through to saved sample balances below.
    }
  }

  return {
    mint,
    symbol: "ANONL",
    publicBalanceUi: 12_500,
    pendingCiphertextPreview: "0x8f3a91c47d22a1b0...e012b7",
    availableCiphertextPreview: "0x4c19d802bb54e901...9a77fe",
    claimableRewardUi: 420.5,
    note: "Saved sample balances",
  };
}

export async function fetchRawBinDropProps(params: {
  submissionId?: string;
  query?: string;
  origin?: string;
}): Promise<RawBinDropCardProps> {
  if (params.origin) {
    try {
      const { items } = await listRawBinDurable({ limit: 1 });
      const raw = items[0];
      if (raw) {
        const item = publicView(raw);
        return {
          submissionId: item.id || "bin-drop-001",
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
    } catch {
      // Fall through to sample bin drop below.
    }
  }

  return SAMPLE_BIN_CARD;
}

export async function fetchTokenLaunchProps(params: {
  symbol?: string;
  quoteAsset?: string;
  launchId?: string;
  origin?: string;
}): Promise<TokenLaunchCardProps> {
  if (params.origin) {
    try {
      const { launches } = await listLaunches();
      const found = launches.find((launch) =>
        params.launchId ? launch.launchId === params.launchId : launch.symbol === params.symbol?.toUpperCase(),
      );
      if (found) {
        return {
          launchId: found.launchId,
          name: found.name,
          symbol: found.symbol,
          quoteAsset: found.quoteAsset,
          mintAddress: found.mintAddress,
          bondingCurveProgressPct: found.bondingCurveProgressPct,
          virtualMarketCapUsd: found.virtualMarketCapUsd,
          creatorHandle: found.creatorHandle,
          blinkUrl: found.blinkUrl,
        };
      }
    } catch {
      // Fall through to illustrative launch preview below.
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
    blinkUrl: "",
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
  const feePaidUsd = 2.78;
  const hasRef = Boolean(params.referralCode && params.referralCode.trim().length >= 3);
  // Integer cents so 2.78 × 0.25 rounds to $0.70, matching the room seed and Blink 0.5% slice.
  const feeCents = Math.round(feePaidUsd * 100);
  const referrerCents = hasRef ? Math.round(feeCents * 0.25) : 0;
  const remainingCents = feeCents - referrerCents;
  const protocolCents = Math.round(remainingCents * 0.5);
  const creatorCents = Math.round(remainingCents * 0.25);
  const alphaCents = remainingCents - protocolCents - creatorCents;
  const referrerEarnedUsd = referrerCents / 100;
  const protocolEarnedUsd = protocolCents / 100;
  const creatorEarnedUsd = creatorCents / 100;
  const alphaContributorsEarnedUsd = alphaCents / 100;
  // Fixed illustrative example, not an executed trade. The sentinel signature makes
  // TradeRecapCard show an "Illustrative sample" badge and drop the explorer link.
  // 2.50 SOL × SOL_SAMPLE_USD (55.6) = 139.00 USDC; 2% fee split matches the Blink sample.
  return {
    txSignature: ILLUSTRATIVE_TRADE_RECAP_SIGNATURE,
    traderHandle: params.traderHandle || "anon#4C19",
    pair,
    inAmountUi,
    outAmountUi: "139.00 USDC",
    realizedPnlUsd: ILLUSTRATIVE_RECAP_FIGURES.realizedPnlUsd,
    feePaidUsd,
    protocolEarnedUsd,
    creatorEarnedUsd,
    alphaContributorsEarnedUsd,
    referrerEarnedUsd,
    explorerUrl: "",
  };
}
