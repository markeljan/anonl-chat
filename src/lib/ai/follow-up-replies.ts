/**
 * The words for follow-ups answered from the server's own data: a dossier's holders or red flags,
 * a quote preview, the scout's largest measured move, an RWA asset's largest issuer token.
 *
 * Pure and client-safe. Every function reads only the props or result it is given, which the
 * caller loaded server-side; nothing here comes from the conversation.
 */
import type { RwaBreakdownCardProps } from "@/contracts/cards";
import { formatCompactUsd } from "@/lib/agents/scout-text";
import { countNoun } from "./count-noun";
import type { ScoutMoveDirection } from "./follow-up";
import { POOL_FLAG_CHECKS, POOL_SCAN_COMPUTED_DISCLAIMER, formatPoolRiskTag } from "./pool-scan-card";
import { isLiveRwaAttribution } from "./rwa-card";
import type { ScoutLogCardProps } from "./scout-log-card";
import { formatPctChange, formatTokenPriceUsd, type ScoutOutcomeRow } from "./scout-outcomes";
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

function measuredMoves(rows: ReadonlyArray<ScoutOutcomeRow>): MeasuredMove[] {
  const moves: MeasuredMove[] = [];
  for (const row of rows) {
    if (row.priceChangePct !== null) moves.push({ row, metric: "price", pct: row.priceChangePct });
    if (row.liquidityChangePct !== null) moves.push({ row, metric: "liquidity", pct: row.liquidityChangePct });
  }
  return moves;
}

/** The largest then-vs-now change among followed pools, in the asked direction; null when none fits. */
export function largestScoutMove(props: ScoutLogCardProps, direction: ScoutMoveDirection): MeasuredMove | null {
  const moves = measuredMoves(props.outcomes?.state === "tracked" ? props.outcomes.rows : []).filter(({ pct }) =>
    direction === "down" ? pct < 0 : direction === "up" ? pct > 0 : pct !== 0,
  );
  if (moves.length === 0) return null;
  return moves.reduce((best, move) => (Math.abs(move.pct) > Math.abs(best.pct) ? move : best));
}

/** "which one moved the most?" after a scout log: one measured change, or where to look. */
export function scoutMoveReply(props: ScoutLogCardProps, direction: ScoutMoveDirection): string {
  const tail = `${POOL_SCAN_COMPUTED_DISCLAIMER} ${props.attribution}. Measured changes only — not investment advice.`;
  if (props.dataFreshness === "saved_sample") {
    return `I can't rank moves right now: live CoinGecko pool data is unavailable, so the scout log is a saved sample and has measured nothing. Send /scout to see it. ${tail}`;
  }
  if (props.outcomes?.state === "newest_feed_only") {
    return `I can't rank moves on the trending feed: the scout measures then-vs-now changes on the newest-pools feed only. Send /scout for that log. ${tail}`;
  }
  const move = largestScoutMove(props, direction);
  if (!move) {
    const asked = direction === "down" ? "drop" : direction === "up" ? "gain" : "move";
    return `The scout has no measured ${asked} to rank yet: a pool it logs as new is re-checked later, and then-vs-now changes appear on the log after that. Send /scout to see what it is following. ${tail}`;
  }
  const { row, metric, pct } = move;
  const thenNow =
    metric === "price"
      ? `${formatTokenPriceUsd(row.priceThenUsd)} → ${formatTokenPriceUsd(row.priceNowUsd)}`
      : `${formatCompactUsd(row.liquidityThenUsd)} → ${formatCompactUsd(row.liquidityNowUsd)}`;
  const other =
    metric === "price"
      ? row.liquidityChangePct !== null ? `; its liquidity ${formatPctChange(row.liquidityChangePct)}` : ""
      : row.priceChangePct !== null ? `; its price ${formatPctChange(row.priceChangePct)}` : "";
  const followed = props.outcomes?.rows.length ?? 0;
  const lead = direction === "down" ? "Largest drop" : direction === "up" ? "Largest gain" : "Largest move";
  return `${lead} among the ${countNoun(followed, "pool")} the scout is following: ${row.pool} (${row.mint}), ${metric} ${formatPctChange(pct)} since first sight ${row.age} ago (${thenNow})${other}. Then = first sight, now = last re-check. ${tail} The full list is on /scout.`;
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
