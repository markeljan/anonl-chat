import "server-only";

import { COINGECKO_ATTRIBUTION } from "@/lib/coingecko/sample-fallback";
import {
  DOSSIER_BUSY,
  DOSSIER_NOT_FOUND,
  TOP_POOL_RULE,
  loadSolanaTokenDossier,
  type SolanaTokenDossier,
  type SolanaTokenDossierOptions,
} from "@/lib/coingecko/token-dossier";
import { POOL_FLAG_CHECKS, POOL_SCAN_COMPUTED_DISCLAIMER, formatPoolRiskTag, gtScoreDossierNote, gtScoreStatus } from "./pool-scan-card";
import { SWAP_ASSETS } from "./swap-assets";
import {
  DOSSIER_UNTRUSTED_TEXT,
  DossierHoldersTradersSchema,
  HOLDERS_TRADERS_COMPUTED_NOTE,
  type DossierHoldersTraders,
  TokenDossierCardPropsSchema,
  type TokenDossierCardProps,
  type TokenDossierLookup,
} from "./token-dossier-card";

/** The symbol the existing verified Blink path lists for this exact mint (never SOL/USDC). */
export function verifiedSwapSymbolForMint(mint: string): string | null {
  for (const [symbol, asset] of Object.entries(SWAP_ASSETS)) {
    if (symbol !== "SOL" && symbol !== "USDC" && asset.mint === mint) return symbol;
  }
  return null;
}

const MISSING_LABEL: Record<TokenDossierCardProps["missing"][number], string> = {
  token_info: "token info",
  pool: "pool",
  candles: "candles",
  trades: "trades",
  holders: "top holders",
  top_traders: "top traders",
  holders_chart: "holders chart",
};

/**
 * Live holders/traders checked against the card schema on their own: a value the schema rejects
 * costs only that section (shown unavailable, listed missing), never the whole card.
 */
function checkedHoldersTraders(result: SolanaTokenDossier): { holdersTraders: DossierHoldersTraders | null; missing: TokenDossierCardProps["missing"] } {
  if (result.dataFreshness !== "live" || !result.holdersTraders) return { holdersTraders: null, missing: result.missing };
  const parsed = DossierHoldersTradersSchema.safeParse(result.holdersTraders);
  if (parsed.success) return { holdersTraders: parsed.data, missing: result.missing };
  const missing = [...result.missing];
  for (const section of ["holders", "top_traders", "holders_chart"] as const) if (!missing.includes(section)) missing.push(section);
  return {
    holdersTraders: {
      holders: [],
      holdersUpdatedAt: null,
      traders: [],
      holdersTrend: [],
      status: { holders: "unavailable", topTraders: "unavailable", holdersChart: "unavailable" },
      computed: { holderChangePct: null, holderChangeWindowMinutes: null, note: HOLDERS_TRADERS_COMPUTED_NOTE },
    },
    missing,
  };
}

export function buildTokenDossierCardProps(result: SolanaTokenDossier): TokenDossierCardProps {
  const saved = result.dataFreshness === "saved_sample";
  const { holdersTraders, missing } = checkedHoldersTraders(result);
  const capture = `a saved ${result.symbol} capture from ${result.asOf?.slice(0, 16).replace("T", " ")} UTC`;
  const note = saved
    ? result.requestedMint === result.mint
      ? `Saved sample, not live: live CoinGecko data is unavailable, so this shows ${capture}. No swap is offered. Not investment advice.`
      : `Saved sample, not live: ${result.requestedMint} was not looked up because live CoinGecko data is unavailable, so this shows ${capture}, not data for the mint you asked about. No swap is offered. Not investment advice.`
    : missing.length > 0
      ? `Live CoinGecko onchain data. Unavailable this time: ${missing.map((m) => MISSING_LABEL[m]).join(", ")}. Not investment advice.`
      : "Live CoinGecko onchain data for the token's top pool. Not investment advice.";
  return TokenDossierCardPropsSchema.parse({
    title: saved ? `Token dossier · saved sample (${result.symbol})` : `Token dossier · ${result.symbol}`,
    network: "solana",
    requestedMint: result.requestedMint,
    mint: result.mint,
    symbol: result.symbol,
    name: result.name,
    dataFreshness: result.dataFreshness,
    asOf: result.asOf,
    pool: result.pool,
    candleTimeframe: result.candleTimeframe,
    candles: result.candles,
    trades: result.trades,
    mintAuthority: result.mintAuthority,
    freezeAuthority: result.freezeAuthority,
    top10HoldersPct: result.top10HoldersPct,
    holdersCount: result.holdersCount,
    // The token's own GT Score from the token info call already made; absent for the saved sample.
    ...(result.gtScore !== undefined ? { gtScore: result.gtScore } : {}),
    gtScoreStatus: gtScoreStatus({ gtScore: result.gtScore, riskTag: result.riskTag }),
    gtScoreNote: gtScoreDossierNote({ gtScore: result.gtScore, riskTag: result.riskTag }),
    socials: result.socials,
    riskTag: result.riskTag,
    flags: result.flags,
    flagChecks: POOL_FLAG_CHECKS,
    missing,
    partial: result.dataFreshness === "live" && missing.length > 0,
    holdersTraders,
    poolPick: { skipped: result.poolsSkipped, rule: TOP_POOL_RULE },
    untrustedText: { fields: [...DOSSIER_UNTRUSTED_TEXT.fields], note: DOSSIER_UNTRUSTED_TEXT.note },
    // Sample data never produces a swap action, and neither does a CoinGecko honeypot flag.
    swapSymbol: result.dataFreshness === "live" && !result.isHoneypot ? verifiedSwapSymbolForMint(result.mint) : null,
    note,
    attribution: saved ? `${COINGECKO_ATTRIBUTION.sourceLabel} · saved sample` : COINGECKO_ATTRIBUTION.sourceLabel,
    computedDisclaimer: POOL_SCAN_COMPUTED_DISCLAIMER,
  });
}

/** Card props, or a short card-free result when CoinGecko has no data for the mint or the budget is spent. */
export async function fetchTokenDossier(mint: string, opts: SolanaTokenDossierOptions = {}): Promise<TokenDossierLookup> {
  const result = await loadSolanaTokenDossier(mint, opts);
  if (result.notFound) {
    return { found: false, reason: "not_found", requestedMint: result.requestedMint, message: DOSSIER_NOT_FOUND, attribution: COINGECKO_ATTRIBUTION.sourceLabel };
  }
  if (result.busy) {
    return {
      found: false,
      reason: "busy",
      requestedMint: result.requestedMint,
      message: `${DOSSIER_BUSY}. Try again in ${result.retryAfterSeconds} seconds`,
      retryAfterSeconds: result.retryAfterSeconds,
      attribution: COINGECKO_ATTRIBUTION.sourceLabel,
    };
  }
  return { found: true, props: buildTokenDossierCardProps(result) };
}

export const DOSSIER_NOT_LOOKED_UP = "Live CoinGecko data is unavailable, so this mint was not looked up";

/** live_unavailable message: what happened, then how to see the labelled saved capture instead. */
export function dossierNotLookedUpMessage(sampleMint: string, sampleSymbol: string): string {
  return `${DOSSIER_NOT_LOOKED_UP}. To see the saved ${sampleSymbol} capture instead, call again with mint set to sampleMint (${sampleMint}); it comes back labelled dataFreshness "saved_sample" (not live, and not data for this mint).`;
}

/**
 * The dossier an answer may show for `mint`. Without live data the lookup falls back to the saved
 * WIF sample; for any other mint that sample is not an answer (its figures describe another token),
 * so this returns "live_unavailable" with no card. Asking for the sample mint itself still shows it.
 */
export async function lookupTokenDossierForAnswer(mint: string, opts: SolanaTokenDossierOptions = {}): Promise<TokenDossierLookup> {
  const lookup = await fetchTokenDossier(mint, opts);
  if (!lookup.found || lookup.props.dataFreshness !== "saved_sample" || lookup.props.requestedMint === lookup.props.mint) return lookup;
  return {
    found: false,
    reason: "live_unavailable",
    requestedMint: lookup.props.requestedMint,
    message: dossierNotLookedUpMessage(lookup.props.mint, lookup.props.symbol),
    sampleMint: lookup.props.mint,
    attribution: COINGECKO_ATTRIBUTION.sourceLabel,
  };
}

export function tokenDossierSummary(props: TokenDossierCardProps): string {
  if (props.dataFreshness === "saved_sample") {
    return props.requestedMint === props.mint
      ? `Live CoinGecko data is unavailable, so this is a saved ${props.symbol} sample, not live data.`
      : `${props.requestedMint} was not looked up: live CoinGecko data is unavailable. Showing a saved ${props.symbol} sample instead, not data for that mint.`;
  }
  return `Dossier for ${props.symbol} from CoinGecko onchain data: ${formatPoolRiskTag(props)} (app-computed red-flag count, not advice).`;
}
