/**
 * The words for follow-ups answered from the server's own data: a dossier's holders or red flags,
 * a quote preview, the scout's largest measured move, an RWA asset's largest issuer token.
 *
 * Pure and client-safe. Every function reads only the props or result it is given, which the
 * caller loaded server-side; nothing here comes from the conversation.
 */
import type { NewsTweetCardProps, RwaBreakdownCardProps } from "@/contracts/cards";
import { DEFAULT_FEE_CONFIG } from "@/contracts/rewards";
import { formatCompactUsd } from "@/lib/agents/scout-text";
import { countNoun } from "./count-noun";
import type { AlphaItemAspect, ScoutMoveDirection, ScoutMoveMetric, SymbolSwapSource } from "./follow-up";
import { POOL_FLAG_CHECKS, POOL_SCAN_COMPUTED_DISCLAIMER, formatPoolRiskTag } from "./pool-scan-card";
import { isLiveRwaAttribution } from "./rwa-card";
import type { ScoutLogCardProps } from "./scout-log-card";
import {
  SCOUT_IMPLAUSIBLE_PRICE_GAIN_PCT,
  SCOUT_INCONSISTENT_LIQUIDITY_MAX_PCT,
  SCOUT_INCONSISTENT_PRICE_GAIN_PCT,
  formatPctChange,
  formatTokenPriceUsd,
  hasBadFirstPriceReading,
  type ScoutOutcomeRow,
} from "./scout-outcomes";
import type { TokenDossierCardProps } from "./token-dossier-card";

const NOT_ADVICE = "Data only — not investment advice.";

/** "EKpQ…zcjm": first and last four characters of an address. */
export function shortAddress(address: string): string {
  return `${address.slice(0, 4)}…${address.slice(-4)}`;
}

function dossierSubject(props: TokenDossierCardProps): string {
  return `${props.symbol} (mint ${shortAddress(props.mint)})`;
}

/** "Saved sample, not live data. " for a dossier that is not live; empty otherwise. */
function dossierFreshnessLead(props: TokenDossierCardProps): string {
  return props.dataFreshness === "saved_sample" ? "Saved sample, not live data. " : "";
}

/** "who holds it?": holder count, top-10 share and the largest holders, from the dossier. */
export function dossierHoldersReply(props: TokenDossierCardProps): string {
  const facts: string[] = [];
  if (props.holdersCount !== null) facts.push(`${props.holdersCount.toLocaleString("en-US")} ${props.holdersCount === 1 ? "holder" : "holders"}`);
  if (props.top10HoldersPct !== null) facts.push(`the top 10 hold ${props.top10HoldersPct.toFixed(1)}% of supply`);
  const live = props.holdersTraders;
  const largest =
    live && live.status.holders === "ok" && live.holders.length > 0
      ? ` Largest: ${live.holders
          .slice(0, 3)
          .map((holder) => `#${holder.rank} ${shortAddress(holder.address)}${holder.sharePct !== null ? ` with ${holder.sharePct.toFixed(2)}%` : ""}`)
          .join(", ")}; the full list is on the dossier card.`
      : "";
  const change = live?.computed.holderChangePct ?? null;
  const trend =
    change !== null
      ? ` Holder count ${formatPctChange(change)} across CoinGecko's holders chart (${POOL_SCAN_COMPUTED_DISCLAIMER})`
      : "";
  const lead = dossierFreshnessLead(props);
  if (facts.length === 0 && !largest) {
    return `${lead}CoinGecko returned no holder figures for ${dossierSubject(props)} this time, so none are shown. ${props.attribution}. ${NOT_ADVICE}`;
  }
  const head = facts.length > 0 ? `Holders of ${dossierSubject(props)}: ${facts.join("; ")}.` : `Holders of ${dossierSubject(props)}.`;
  return `${lead}${head}${largest}${trend} Holder figures are CoinGecko onchain data (${props.attribution}). ${NOT_ADVICE}`;
}

/** "is it safe?", "any red flags?": the red-flag count and the two authorities, never a verdict. */
export function dossierSafetyReply(props: TokenDossierCardProps): string {
  const authority = (status: TokenDossierCardProps["mintAuthority"]) => (status === "revoked" ? "reported revoked" : "not reported revoked");
  const lead = dossierFreshnessLead(props);
  const tail = `That is a count of ${POOL_FLAG_CHECKS} listed checks, not a safety rating: zero flags does not mean safe. ${POOL_SCAN_COMPUTED_DISCLAIMER} Inputs are CoinGecko onchain data (${props.attribution}). ${NOT_ADVICE}`;
  if (props.riskTag === "unchecked") {
    return `${lead}I can't count red flags for ${dossierSubject(props)}: CoinGecko token info was unavailable, so no check ran. ${tail}`;
  }
  const fired = props.flags.length > 0 ? `fired: ${props.flags.join("; ")}` : "none of the listed checks fired";
  return `${lead}Red flags for ${dossierSubject(props)}: ${formatPoolRiskTag(props)} (${fired}). Mint authority ${authority(props.mintAuthority)}; freeze authority ${authority(props.freezeAuthority)}. ${tail}`;
}

/** The fields of a quote-preview result this reply reads (see quotePreview in @/lib/agents/quote-preview). */
export interface QuotePreviewLike {
  routeFound: boolean;
  [key: string]: unknown;
}

const str = (value: unknown): string | null => (typeof value === "string" && value.length > 0 ? value : null);
const num = (value: unknown): number | null => (typeof value === "number" && Number.isFinite(value) ? value : null);

/** Thousands separators for a decimal string, digits untouched: "1234567.89" -> "1,234,567.89". */
function groupDigits(value: string): string {
  const [whole, fraction] = value.split(".");
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return fraction ? `${grouped}.${fraction}` : grouped;
}

/**
 * The read-only Jupiter quote in words: the same figures the dossier's "Preview a quote" shows.
 * `result` null means the quote could not be asked for at all (the mint was rejected).
 */
export function quotePreviewReply(params: {
  mint: string;
  /** Symbol from the server's dossier lookup, when there is one. */
  symbol: string | null;
  result: QuotePreviewLike | null;
  /** The app-computed flag tag from the dossier ("2 of 6 flags"), when there is one. */
  riskTag: string | null;
}): string {
  const { mint, result } = params;
  const what = params.symbol ? `${params.symbol} (mint ${shortAddress(mint)})` : `mint ${shortAddress(mint)}`;
  const next = `Send /token ${mint} for its dossier.`;
  if (!result) {
    return `I can't quote ${what}: the quote preview takes SOL in and a token mint out, and this mint is not one it accepts. ${next}`;
  }
  const amountSol = num(result.amountSol);
  const size = amountSol !== null ? `${amountSol} SOL` : "this size";
  if (!result.routeFound) {
    const reason = str(result.reason);
    if (reason === "no_route") {
      return `No quote for ${what}: Jupiter found no route from SOL to this mint at ${size}, so nothing was quoted. ${next}`;
    }
    return `No quote for ${what} right now: Jupiter could not be asked or gave no usable answer, so nothing was quoted. Send the same message again in a few seconds, or press Preview a quote on the dossier card. ${next}`;
  }
  const unit = params.symbol ?? "tokens";
  const expectedOut = str(result.expectedOut);
  const minOut = str(result.minOut);
  const slippagePct = (num(result.slippageBps) ?? 0) / 100;
  const expected = expectedOut !== null ? `${groupDigits(expectedOut)} ${unit}` : `${str(result.outAmountBaseUnits) ?? "?"} base units (token decimals could not be read)`;
  const minimum = expectedOut !== null && minOut !== null ? `, at least ${groupDigits(minOut)} after ${slippagePct}% slippage` : "";
  const impact = num(result.priceImpactPct);
  const labels = Array.isArray(result.routeLabels) ? result.routeLabels.filter((label): label is string => typeof label === "string").slice(0, 4) : [];
  const route = labels.length > 0 ? ` Route: ${labels.join(" · ")}.` : "";
  const quotedAt = str(result.quotedAt);
  const when = quotedAt && Number.isFinite(Date.parse(quotedAt)) ? ` Quoted ${new Date(quotedAt).toISOString().slice(11, 19)} UTC; quotes move.` : "";
  const flags = params.riskTag ? ` Red-flag count for this token: ${params.riskTag}. ${POOL_SCAN_COMPUTED_DISCLAIMER}` : "";
  return `Jupiter quote preview for ${what}: ${size} → ${expected} expected${minimum}.${impact !== null ? ` Price impact ${impact}%.` : ""}${route}${when} Read-only: nothing was built, signed or sent, and no fee is charged on a preview.${flags} A quote is not a recommendation. Not investment advice.`;
}

interface MeasuredMove {
  row: ScoutOutcomeRow;
  metric: "price" | "liquidity";
  pct: number;
}

/**
 * The scout's pool field reads `pool name "AAA / SOL"` (or the withheld marker). In a sentence that
 * already says it is a pool, the two words are noise: keep the quoted name only.
 */
export function scoutPoolLabel(pool: string): string {
  return pool.replace(/^pool name (?=")/, "");
}

/** Liquidity now $0, or a drop that prints as −100.0%: a price on such a pool means little. */
export function isDrainedScoutRow(row: ScoutOutcomeRow): boolean {
  return (row.liquidityNowUsd !== null && row.liquidityNowUsd <= 0) || (row.liquidityChangePct !== null && row.liquidityChangePct <= -99.95);
}

function measuredMoves(rows: ReadonlyArray<ScoutOutcomeRow>): MeasuredMove[] {
  const moves: MeasuredMove[] = [];
  for (const row of rows) {
    // A drained pool is ranked by its liquidity drop only, never by its price change; a price
    // measured from a bad first-sight reading is not a change at all.
    if (row.priceChangePct !== null && !isDrainedScoutRow(row) && !hasBadFirstPriceReading(row)) moves.push({ row, metric: "price", pct: row.priceChangePct });
    if (row.liquidityChangePct !== null) moves.push({ row, metric: "liquidity", pct: row.liquidityChangePct });
  }
  return moves;
}

const wholePct = (value: number): string => `+${value.toLocaleString("en-US")}%`;

/**
 * One sentence naming the followed pools whose price change is left out because the first-sight
 * price looks like a bad reading (see isImplausibleScoutPriceChange); empty when there are none.
 */
export function scoutBadPriceNote(rows: ReadonlyArray<ScoutOutcomeRow>): string {
  // A drained pool has its own sentence (its price means little); it is not also called a bad reading.
  const bad = rows.filter((row) => hasBadFirstPriceReading(row) && !isDrainedScoutRow(row));
  if (bad.length === 0) return "";
  const named = bad.slice(0, 2).map((row) => `${scoutPoolLabel(row.pool)} (${row.mint})`).join(" and ");
  const more = bad.length > 2 ? ` and ${bad.length - 2} more` : "";
  const its = bad.length === 1 ? "its first-sight price looks" : "their first-sight prices look";
  return ` Left out of price rankings: ${named}${more}. ${its[0].toUpperCase()}${its.slice(1)} like a bad reading, not a gain (a price change above ${wholePct(SCOUT_IMPLAUSIBLE_PRICE_GAIN_PCT)}, or above ${wholePct(SCOUT_INCONSISTENT_PRICE_GAIN_PCT)} while liquidity rose less than ${wholePct(SCOUT_INCONSISTENT_LIQUIDITY_MAX_PCT)}), so no price change is quoted or ranked for ${bad.length === 1 ? "it" : "them"}.`;
}

/** The largest then-vs-now change among followed pools, in the asked direction; null when none fits. */
export function largestScoutMove(props: ScoutLogCardProps, direction: ScoutMoveDirection, metric: ScoutMoveMetric | null = null): MeasuredMove | null {
  const moves = measuredMoves(props.outcomes?.state === "tracked" ? props.outcomes.rows : [])
    .filter((move) => metric === null || move.metric === metric)
    .filter(({ pct }) => (direction === "down" ? pct < 0 : direction === "up" ? pct > 0 : pct !== 0));
  if (moves.length === 0) return null;
  return moves.reduce((best, move) => (Math.abs(move.pct) > Math.abs(best.pct) ? move : best));
}

/** "which one moved the most?" after a scout log: one measured change, or where to look. */
export function scoutMoveReply(props: ScoutLogCardProps, direction: ScoutMoveDirection, metricAsked: ScoutMoveMetric | null = null): string {
  const of = metricAsked ? `${metricAsked} ` : "";
  const tail = `${POOL_SCAN_COMPUTED_DISCLAIMER} ${props.attribution}. Measured changes only — not investment advice.`;
  if (props.dataFreshness === "saved_sample") {
    return `I can't rank moves right now: live CoinGecko pool data is unavailable, so the scout log is a saved sample and has measured nothing. Send /scout to see it. ${tail}`;
  }
  if (props.outcomes?.state === "newest_feed_only") {
    return `I can't rank moves on the trending feed: the scout measures then-vs-now changes on the newest-pools feed only. Send /scout for that log. ${tail}`;
  }
  const move = largestScoutMove(props, direction, metricAsked);
  // Said whenever a price ranking was asked for (or any ranking) and a row was left out of it.
  const badPrice = metricAsked !== "liquidity" ? scoutBadPriceNote(props.outcomes?.rows ?? []) : "";
  if (!move) {
    const asked = `${of}${direction === "down" ? "drop" : direction === "up" ? "gain" : "move"}`;
    const drained = metricAsked !== "liquidity" && (props.outcomes?.rows ?? []).some((row) => row.priceChangePct !== null && isDrainedScoutRow(row))
      ? " A pool whose liquidity is gone is left out of price rankings: a price on a drained pool means little."
      : "";
    return `The scout has no measured ${asked} to rank yet: a pool it logs as new is re-checked later, and then-vs-now changes appear on the log after that.${drained}${badPrice} Send /scout to see what it is following. ${tail}`;
  }
  const { row, metric, pct } = move;
  const thenNow =
    metric === "price"
      ? `${formatTokenPriceUsd(row.priceThenUsd)} → ${formatTokenPriceUsd(row.priceNowUsd)}`
      : `${formatCompactUsd(row.liquidityThenUsd)} → ${formatCompactUsd(row.liquidityNowUsd)}`;
  const other =
    metric === "price"
      ? row.liquidityChangePct !== null ? `; its liquidity ${formatPctChange(row.liquidityChangePct)}` : ""
      : isDrainedScoutRow(row)
        ? "; the price of a drained pool means little, so no price change is quoted"
        : hasBadFirstPriceReading(row)
          ? "; its first-sight price looks like a bad reading, so no price change is quoted"
          : row.priceChangePct !== null ? `; its price ${formatPctChange(row.priceChangePct)}` : "";
  const followed = props.outcomes?.rows.length ?? 0;
  const lead = `Largest ${of}${direction === "down" ? "drop" : direction === "up" ? "gain" : "move"}`;
  return `${lead} among the ${countNoun(followed, "pool")} the scout is following: ${scoutPoolLabel(row.pool)} (${row.mint}), ${metric} ${formatPctChange(pct)} since first sight ${row.age} ago (${thenNow})${other}. Then = first sight, now = last re-check.${badPrice} ${tail} The full list is on /scout.`;
}

/** "which issuer is biggest?" after an RWA card: the issuer tokens ordered by market cap. */
export function rwaTopIssuerReply(props: RwaBreakdownCardProps): string {
  const lead = isLiveRwaAttribution(props.attribution)
    ? ""
    : props.attribution.toLowerCase().includes("partly saved")
      ? "Partly saved sample data, not fully live. "
      : "Saved sample, not live data. ";
  // CoinGecko gives each issuer token's market cap; the ordering is done here.
  const issuers = [...props.topIssuers].sort((a, b) => b.marketCapUsd - a.marketCapUsd);
  const [top, ...rest] = issuers;
  if (!top) {
    return `${lead}CoinGecko lists no issuer tokens for ${props.name} (${props.symbol}) right now, so there is nothing to rank. ${props.attribution}.`;
  }
  const line = (issuer: (typeof issuers)[number]) =>
    `${issuer.issuer} (${issuer.symbol}) at ${formatCompactUsd(issuer.marketCapUsd)}${issuer.hasSolanaMint ? ", with a Solana mint" : ""}`;
  const then = rest.length > 0 ? ` Then: ${rest.slice(0, 2).map(line).join("; ")}.` : "";
  return `${lead}Largest ${props.symbol} issuer token by market cap: ${line(top)}, of ${countNoun(props.issuerCount, "issuer")}.${then} Market caps are CoinGecko data; the ordering by market cap is app-side sorting. ${props.attribution}.`;
}

/** "2026-12-09 20:05 UTC", or null for a time that does not parse. */
function utcMinute(iso: string): string | null {
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? `${new Date(ms).toISOString().slice(0, 16).replace("T", " ")} UTC` : null;
}

/**
 * "tell me more about the first one", "who posted it?" after an alpha card: the item's source,
 * headline, time and related coin, from the server's own feed. `item` null means the feed no
 * longer holds the item the card showed.
 */
export function alphaItemReply(
  item: { props: NewsTweetCardProps; dataFreshness: "live" | "partly_saved" | "saved_sample"; source: string } | null,
  aspect: AlphaItemAspect,
): string {
  if (!item) {
    return "The item on the alpha card above is no longer in the feed this server holds (the feed refreshes), so I can't describe it from server data and won't repeat it from the page. Send /alpha for the current item.";
  }
  const { props } = item;
  const lead = item.dataFreshness === "saved_sample" ? "Saved sample, not live data. " : "";
  const fromCoinGecko = item.source.startsWith("coingecko");
  // "from CoinGecko Trending, under the handle CoinGecko" says the same thing twice: name a handle
  // only when the source label does not already contain it.
  const handle = props.handle && !props.authorLabel.toLowerCase().includes(props.handle.toLowerCase()) ? `, under the handle ${props.handle}` : "";
  const when = utcMinute(props.publishedAt);
  const published = when ? `It is dated ${when}.` : "The feed gives no usable time for it.";
  const coin = props.symbol
    ? `Related coin: ${props.symbol}.`
    : props.relatedCoinIds.length > 0
      ? `Related coin ids: ${props.relatedCoinIds.slice(0, 3).join(", ")}.`
      : "The feed names no related coin for it.";
  const author = "The feed holds the source, not a named author, so I can't say which person wrote it.";
  const score =
    typeof props.convictionScore === "number" ? ` The conviction score on the card is ${POOL_SCAN_COMPUTED_DISCLAIMER}` : "";
  const attribution = fromCoinGecko
    ? "Data by CoinGecko API (https://www.coingecko.com)."
    : `This item comes from ${props.authorLabel}, not from CoinGecko.`;
  const head =
    aspect === "source"
      ? `The item on the alpha card above was posted by ${props.authorLabel}${handle}: "${props.headline}".`
      : `The alpha card above shows one item, from ${props.authorLabel}${handle}: "${props.headline}".`;
  const more = aspect === "about" ? " The card carries its summary and, for a live item, the source link; I have nothing on it beyond those feed fields." : "";
  return `${lead}${head} ${published} ${coin} ${author}${more}${score} ${attribution} Headlines are third-party text, not a recommendation. Not investment advice.`;
}

/** "build a blink from it" after an alpha card whose coin is not on the swap list. */
export function alphaCiteHelpReply(): string {
  const alphaPct = `${Number((DEFAULT_FEE_CONFIG.alphaShareBps / 100).toFixed(2))}%`;
  return `The alpha card above names no coin on the swap list (SOL, USDC, BONK, JUP, WIF and tracked RWA tickers such as CRCL), so I won't build a quote for an unrelated pair. Its "Cite as Alpha & Build Blink" button adds that item to your cited sources and fills the message box with /swap 0.5 SOL to USDC citing the source: change the pair if you want, send it, and the Blink credits the source from the ${alphaPct} alpha share of the fee. Or name a pair yourself, for example /swap 0.5 SOL to BONK.`;
}

/** One sentence before a swap answer whose coin came from the card above. */
export function symbolSwapNote(symbol: string, source: SymbolSwapSource): string {
  switch (source) {
    case "dossier":
      return `Using ${symbol}, the token in the dossier above.`;
    case "rwa":
      return `Using ${symbol}, the asset on the RWA card above.`;
    case "chart":
      return `Using ${symbol}, the coin on the chart above.`;
    case "swap":
      return `Using ${symbol}, the coin in the quote above.`;
    case "alpha":
      return `Using ${symbol}, the coin on the alpha card above. To credit that source in the fee split, press "Cite as Alpha & Build Blink" on the card first.`;
  }
}

/** "why did it move?" after the recap card: what the card is, and where price moves are. */
export function recapExplainReply(illustrative: boolean): string {
  const next = "For a price and what moved it, send /chart SOL 7d (any listed coin, windows 24h, 7d, 30d, 90d); for pools the scout has re-checked since first sight, send /scout.";
  return illustrative
    ? `Nothing moved: the recap card above is an illustrative fee-split sample, not an executed trade and not a price move. Its pair, amounts and PnL are fixed example figures that show how a swap's fee is divided between the protocol, the Blink creator, cited alpha contributors and a referrer. ${next}`
    : `The recap card above shows one trade's amounts and fee receipts. It holds no price history, so I can't say why a price moved from it. ${next}`;
}

/** Sentences before a quote preview when the ask could not be met as worded. */
export function quoteAskNotes(notes: { sellAsked?: boolean; amountNotSol?: boolean }, defaultSol: number): string {
  const parts: string[] = [];
  if (notes.sellAsked) parts.push("I can't quote selling this token: the preview only quotes SOL into a token, so this is the buy side.");
  if (notes.amountNotSol) parts.push(`The preview takes its size in SOL, so this uses the default ${defaultSol} SOL.`);
  return parts.join(" ");
}
