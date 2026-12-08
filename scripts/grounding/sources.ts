/**
 * Grounding audit: the app's saved samples, rule constants and declared computed fields, read from
 * the source modules so the audit stays in step with the code.
 */
import { DEFAULT_FEE_CONFIG } from "@/contracts/rewards";
import * as sampleFallback from "@/lib/coingecko/sample-fallback";
import * as poolScanSample from "@/lib/coingecko/pool-scan-sample";
import * as tokenDossierSample from "@/lib/coingecko/token-dossier-sample";
import sampleRwaHourly from "@/lib/coingecko/sample-rwa-hourly.json";
import sampleChartSeries from "@/lib/ai/sample-chart-series.json";
import * as rwaCard from "@/lib/ai/rwa-card";
import * as swapAssets from "@/lib/ai/swap-assets";
import * as sampleLabels from "@/lib/ai/sample-labels";
import {
  CONCENTRATED_TOP10_PCT,
  GOOD_GT_SCORE_FLOOR,
  LOW_HOLDER_COUNT,
  LOW_LIQUIDITY_USD,
  POOL_FLAG_CHECKS,
  POOL_SCAN_MAX_ROWS,
} from "@/lib/ai/pool-scan-card";
import {
  LIQUIDITY_MOVE_MIN_USD,
  LIQUIDITY_MOVE_PCT,
  MAX_REMEMBERED_POOLS,
  SCOUT_REENTRY_WINDOW_MS,
  VOLUME_MOVE_MIN_USD,
  VOLUME_MOVE_PCT,
} from "@/lib/agents/scout-diff";
import { SCOUT_LOG_MAX_EVENTS, SCOUT_STALE_AFTER_MS } from "@/lib/ai/scout-log-card";
import { SCORECARD_MIN_SAMPLE } from "@/lib/ai/scout-scorecard";
import {
  SCOUT_FOLLOW_MAX,
  SCOUT_FOLLOW_MAX_AGE_MS,
  SCOUT_LIQUIDITY_GONE_FLOOR_USD,
} from "@/lib/ai/scout-outcomes";
import {
  TOKEN_DOSSIER_MAX_CANDLES,
  TOKEN_DOSSIER_MAX_HOLDERS,
  TOKEN_DOSSIER_MAX_TRADERS,
  TOKEN_DOSSIER_MAX_TRADES,
} from "@/lib/ai/token-dossier-card";
import {
  THIN_VOLUME_MAX_VOLUME_SHARE,
  THIN_VOLUME_MIN_LIQUIDITY_USD,
  TOKEN_SEARCH_MAX_CANDIDATES,
} from "@/lib/ai/token-search-card";
import { TOP_POOL_MIN_VOLUME_TO_RESERVE, TOP_POOL_RESERVE_CHECK_USD } from "@/lib/coingecko/token-dossier";
import { LIVE_TRADE_IDLE_MS, LIVE_TRADE_POLL_MS } from "@/components/cards/useRwaLiveTrades";
import { collectLeaves, type Leaf, type RuleConstant } from "./trace";

/** Every exported value of the saved-sample modules, with builder functions called for their sample ids. */
export function sampleLeaves(): Leaf[] {
  const leaves: Leaf[] = [];
  const add = (ref: string, doc: unknown) => leaves.push(...collectLeaves(doc, "sample", ref));
  const modules: Array<[string, Record<string, unknown>]> = [
    ["sample-fallback", sampleFallback],
    ["pool-scan-sample", poolScanSample],
    ["token-dossier-sample", tokenDossierSample],
    ["rwa-card", rwaCard],
    ["swap-assets", swapAssets],
    ["sample-labels", sampleLabels],
  ];
  for (const [name, mod] of modules) {
    for (const [key, value] of Object.entries(mod)) {
      if (typeof value === "function") continue;
      add(`${name}.${key}`, value);
    }
  }
  add("sample-rwa-hourly.json", sampleRwaHourly);
  add("sample-chart-series.json", sampleChartSeries);
  // Builders: the token and RWA samples are produced per id.
  const mint = sampleFallback.SAMPLE_CRCLX_SOLANA_MINT;
  add("sample-fallback.buildSampleSolanaTokenInfo", sampleFallback.buildSampleSolanaTokenInfo(mint));
  add("sample-fallback.buildSampleSolanaTokenPools", sampleFallback.buildSampleSolanaTokenPools(mint));
  add("sample-fallback.buildSampleSolanaTokenTrades", sampleFallback.buildSampleSolanaTokenTrades(mint));
  for (const id of ["circle-internet-group", "nvidia", "tesla", "spdr-s-p-500-etf-trust", "invesco-qqq-etf", "gold"]) {
    add(`sample-fallback.buildSampleRwaGetIdResponse(${id})`, sampleFallback.buildSampleRwaGetIdResponse(id));
    add(`sample-fallback.buildSampleRwaTokenMarkets(${id})`, sampleFallback.buildSampleRwaTokenMarkets(id));
    add(`sample-fallback.buildSampleRwaTickers(${id})`, sampleFallback.buildSampleRwaTickers(id));
  }
  add("sample-fallback.buildSampleRwaMarketsOverview", sampleFallback.buildSampleRwaMarketsOverview());
  return leaves;
}

const pct = (name: string, value: number): RuleConstant => ({ name, value, unit: "pct" });
const usd = (name: string, value: number): RuleConstant => ({ name, value, unit: "usd" });
const plain = (name: string, value: number): RuleConstant => ({ name, value, unit: "plain" });
const dur = (name: string, ms: number): RuleConstant => ({ name, value: ms / 1000, unit: "duration" });

/** Thresholds and limits the app states as rules. Shown as figures, they are app-defined, not data. */
export const RULE_CONSTANTS: RuleConstant[] = [
  plain("POOL_FLAG_CHECKS", POOL_FLAG_CHECKS),
  plain("POOL_SCAN_MAX_ROWS", POOL_SCAN_MAX_ROWS),
  plain("GOOD_GT_SCORE_FLOOR", GOOD_GT_SCORE_FLOOR),
  usd("LOW_LIQUIDITY_USD", LOW_LIQUIDITY_USD),
  pct("CONCENTRATED_TOP10_PCT", CONCENTRATED_TOP10_PCT),
  plain("LOW_HOLDER_COUNT", LOW_HOLDER_COUNT),
  pct("LIQUIDITY_MOVE_PCT", LIQUIDITY_MOVE_PCT),
  usd("LIQUIDITY_MOVE_MIN_USD", LIQUIDITY_MOVE_MIN_USD),
  pct("VOLUME_MOVE_PCT", VOLUME_MOVE_PCT),
  usd("VOLUME_MOVE_MIN_USD", VOLUME_MOVE_MIN_USD),
  plain("MAX_REMEMBERED_POOLS", MAX_REMEMBERED_POOLS),
  dur("SCOUT_REENTRY_WINDOW_MS", SCOUT_REENTRY_WINDOW_MS),
  dur("SCOUT_STALE_AFTER_MS", SCOUT_STALE_AFTER_MS),
  plain("SCOUT_LOG_MAX_EVENTS", SCOUT_LOG_MAX_EVENTS),
  plain("SCOUT_FOLLOW_MAX", SCOUT_FOLLOW_MAX),
  dur("SCOUT_FOLLOW_MAX_AGE_MS", SCOUT_FOLLOW_MAX_AGE_MS),
  usd("SCOUT_LIQUIDITY_GONE_FLOOR_USD", SCOUT_LIQUIDITY_GONE_FLOOR_USD),
  plain("TOKEN_DOSSIER_MAX_CANDLES", TOKEN_DOSSIER_MAX_CANDLES),
  plain("TOKEN_DOSSIER_MAX_HOLDERS", TOKEN_DOSSIER_MAX_HOLDERS),
  plain("TOKEN_DOSSIER_MAX_TRADERS", TOKEN_DOSSIER_MAX_TRADERS),
  plain("TOKEN_DOSSIER_MAX_TRADES", TOKEN_DOSSIER_MAX_TRADES),
  // Unbacked-liquidity rules (dossier TOP_POOL_RULE, token search ranking rule and mark).
  usd("TOP_POOL_RESERVE_CHECK_USD", TOP_POOL_RESERVE_CHECK_USD),
  pct("TOP_POOL_MIN_VOLUME_TO_RESERVE", TOP_POOL_MIN_VOLUME_TO_RESERVE * 100),
  usd("THIN_VOLUME_MIN_LIQUIDITY_USD", THIN_VOLUME_MIN_LIQUIDITY_USD),
  pct("THIN_VOLUME_MAX_VOLUME_SHARE", THIN_VOLUME_MAX_VOLUME_SHARE * 100),
  plain("TOKEN_SEARCH_MAX_CANDIDATES", TOKEN_SEARCH_MAX_CANDIDATES),
  // Fee config: shown in bps and as percentages.
  plain("DEFAULT_FEE_CONFIG.totalFeeBps", DEFAULT_FEE_CONFIG.totalFeeBps),
  plain("DEFAULT_FEE_CONFIG.protocolShareBps", DEFAULT_FEE_CONFIG.protocolShareBps),
  plain("DEFAULT_FEE_CONFIG.creatorShareBps", DEFAULT_FEE_CONFIG.creatorShareBps),
  plain("DEFAULT_FEE_CONFIG.moderatorShareOfProtocolBps", DEFAULT_FEE_CONFIG.moderatorShareOfProtocolBps),
  pct("DEFAULT_FEE_CONFIG.totalFeeBps/100", DEFAULT_FEE_CONFIG.totalFeeBps / 100),
  pct("DEFAULT_FEE_CONFIG.protocolShareBps/100", DEFAULT_FEE_CONFIG.protocolShareBps / 100),
  pct("DEFAULT_FEE_CONFIG.creatorShareBps/100", DEFAULT_FEE_CONFIG.creatorShareBps / 100),
  pct("DEFAULT_FEE_CONFIG.moderatorShareOfProtocolBps/100", DEFAULT_FEE_CONFIG.moderatorShareOfProtocolBps / 100),
  pct("DEFAULT_FEE_CONFIG.referrerShareOfFeePct", DEFAULT_FEE_CONFIG.referrerShareOfFeePct),
  pct("max fee (500 bps)", 5),
  // Mint address shape (SOLANA_MINT_PATTERN) stated in hints.
  plain("mint length min", 32),
  plain("mint length max", 44),
  // Server caches stated on the cards ("cached for 60 seconds").
  dur("scout/scan cache", 60_000),
  // Holders chart window stated in HOLDERS_TRADERS_COMPUTED_NOTE.
  dur("holders chart window", 7 * 86_400_000),
  // UI controls and stated polling rules (BlinkSwapCard AMOUNT_PRESETS, ChartCard TIMEFRAMES, useRwaLiveTrades).
  ...[0.1, 0.5, 1, 2.5].map((v) => plain("BlinkSwapCard AMOUNT_PRESETS", v)),
  ...[1, 7, 30, 90].map((d) => dur("ChartCard TIMEFRAMES", d * 86_400_000)),
  dur("LIVE_TRADE_IDLE_MS", LIVE_TRADE_IDLE_MS),
  dur("LIVE_TRADE_POLL_MS", LIVE_TRADE_POLL_MS),
  // CoinGecko's stated top-traders coverage cutoff (TRADERS_NOT_COVERED_TEXT).
  { name: "TRADERS_NOT_COVERED_TEXT cutoff", value: Date.UTC(2023, 8, 1), unit: "datetime" },
  { name: "SCORECARD_MIN_SAMPLE", value: SCORECARD_MIN_SAMPLE, unit: "plain" },
];

/** Payload fields the app computes by design (paths with array indexes written as []). */
export const COMPUTED_PATHS: RegExp[] = [
  /(?:^|\.)computed\./,
  /^outcomes\.rows\[\]\.(?:liquidityChangePct|priceChangePct|age)$/,
  /(?:^|\.)scansCompared$/,
  // RWA card: issuers counted by the app from CoinGecko's token list (deduplicated by issuer), and those with a Solana mint.
  /(?:^|\.)(?:issuerCount|solanaIssuerCount)$/,
  // ChartCard: first vs last point of the shown window (live and recorded sample alike).
  /^changePct$/,
  /(?:^|\.)poolPick\.skipped$/,
  /(?:^|\.)nyse(?:Regular|OffHours)Pct$/,
  /(?:^|\.)convictionScore$/,
  /(?:^|\.)(?:fee|protocol|creator|alpha|referrer|moderator|effectiveFee)Bps$/,
  /(?:^|\.)flagChecks$/,
  /(?:^|\.)missingSafetyFacts$/,
  /(?:^|\.)retryAfterSeconds$/,
  // Token search: counts the app makes over CoinGecko's search page (pools per mint, tokens sharing a ticker, tokens matched).
  /(?:^|\.)candidates\[\]\.(?:poolsInResults|sameTickerCount)$/,
  /(?:^|\.)totalCandidates$/,
  // Context weights are normalized by the app to sum to 1.
  /(?:^|\.)contextSources\[\]\.weight$/,
  // The scout CLI's own diff counts.
  /^diff\./,
  // Scout scorecard: the app's counts, shares and medians over its followed pools, and its
  // minimum sample (a rule constant). Its window timestamps are data, not listed here.
  /(?:^|\.)scorecard\.(?:followed|rechecked|minSample|by(?:Flags|GtScore)\[\]\.(?:followed|rechecked|liquidityGone|lostMoreThanHalf|goneOrLostHalf|goneOrLostHalfPct|liquidityMeasured|medianLiquidityChangePct|priceMeasured|medianPriceChangePct))$/,
];

/** Arrays whose length is an app-computed count. */
export const COMPUTED_COUNTS: RegExp[] = [
  /(?:^|\.)flags\.length$/,
  /(?:^|\.)events\.length$/,
  /(?:^|\.)missing\.length$/,
  /(?:^|\.)findings\.length$/,
  /(?:^|\.)outcomes\.rows\.length$/,
  /(?:^|\.)contextSources\.length$/,
];

const SAMPLE_ESTIMATE_MARKER = " · Saved-sample estimate · not a quote";

/**
 * Swap estimates derived from saved prices. When Jupiter gives no quote, the swap card's
 * `estimatedOutUi` is amount × (input fallback USD ÷ output fallback USD) × (1 − fee), marked
 * "Saved-sample estimate · not a quote" (fetchBlinkSwapProps). This recomputes that value from the
 * card's own amount, symbols and fee and the saved SWAP_ASSETS prices, so a shown estimate is traced
 * to its saved inputs; a number that does not follow from them stays untraced.
 */
export function sampleEstimateLeaves(doc: unknown, ref: string): Leaf[] {
  const out: Leaf[] = [];
  const visit = (node: unknown, path: string) => {
    if (Array.isArray(node)) return node.forEach((item, i) => visit(item, `${path}[${i}]`));
    if (!node || typeof node !== "object") return;
    const card = node as Record<string, unknown>;
    if (typeof card.estimatedOutUi === "string" && card.estimatedOutUi.endsWith(SAMPLE_ESTIMATE_MARKER)) {
      const assets = swapAssets.SWAP_ASSETS;
      const inLeg = assets[String(card.inputSymbol ?? "").toUpperCase()];
      const outLeg = assets[String(card.outputSymbol ?? "").toUpperCase()];
      const amount = Number(card.suggestedAmount);
      const feeBps = Number(card.feeBps);
      if (inLeg && outLeg && outLeg.fallbackUsd > 0 && amount > 0 && Number.isFinite(feeBps)) {
        out.push({
          source: "sample",
          ref: `${ref} saved-sample estimate (SWAP_ASSETS fallbackUsd × amount × (1 − feeBps))`,
          path: `${path}.estimatedOutUi`.replace(/^\./, ""),
          kind: "number",
          value: amount * (inLeg.fallbackUsd / outLeg.fallbackUsd) * (1 - feeBps / 10_000),
        });
      }
    }
    for (const [key, value] of Object.entries(card)) visit(value, `${path}.${key}`);
  };
  visit(doc, "");
  return out;
}

/**
 * A chart (an object with coinId, symbol and solanaMint) must link only its own coin: the mint is
 * the symbol's verified SWAP_ASSETS mint, or absent; never another asset's mint. Names are not
 * checked (see GROUNDING.md limits).
 */
export function chartIdentityFindings(doc: unknown, ref: string): string[] {
  const out: string[] = [];
  const mintOwner = new Map(Object.entries(swapAssets.SWAP_ASSETS).map(([sym, a]) => [a.mint, sym]));
  const visit = (node: unknown) => {
    if (Array.isArray(node)) return node.forEach(visit);
    if (!node || typeof node !== "object") return;
    const o = node as Record<string, unknown>;
    if (typeof o.coinId === "string" && typeof o.symbol === "string" && typeof o.solanaMint === "string") {
      const symbol = o.symbol.toUpperCase();
      const own = swapAssets.SWAP_ASSETS[symbol]?.mint;
      const owner = mintOwner.get(o.solanaMint);
      if (own ? o.solanaMint !== own : owner !== undefined && owner !== symbol) {
        out.push(`${ref}: ${symbol} (${o.coinId}) carries ${owner ?? "an unknown"} mint ${o.solanaMint}`);
      }
    }
    Object.values(o).forEach(visit);
  };
  visit(doc);
  return out;
}
