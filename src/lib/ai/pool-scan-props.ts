import "server-only";

import { COINGECKO_ATTRIBUTION } from "@/lib/coingecko/sample-fallback";
import { poolScanSampleCaptureLabel, scanSolanaLongTailPools, type SolanaPoolScanOptions, type SolanaPoolScanResult } from "@/lib/coingecko/pool-scan";
import {
  GOOD_GT_SCORE_FLOOR,
  POOL_SCAN_COMPUTED_DISCLAIMER,
  POOL_SCAN_UNTRUSTED_TEXT,
  PoolScanCardPropsSchema,
  gtScoreStatus,
  type PoolScanCardProps,
  type PoolScanRow,
} from "./pool-scan-card";
import { SWAP_ASSETS } from "./swap-assets";
import { countNoun } from "./count-noun";

/** A row offers a swap only when the existing verified Blink path lists this exact mint. */
export function verifiedSwapSymbol(tokenSymbol: string, tokenMint: string | null): string | null {
  if (!tokenMint) return null;
  const symbol = tokenSymbol.toUpperCase();
  if (symbol === "SOL" || symbol === "USDC") return null;
  return SWAP_ASSETS[symbol]?.mint === tokenMint ? symbol : null;
}

type GtRow = Pick<PoolScanRow, "gtScore"> & Partial<Pick<PoolScanRow, "riskTag">>;

/** Live rows whose token info came back with a GT Score below the good_gt_score floor or none at all. */
export function rowsWithoutGtBacking(rows: ReadonlyArray<GtRow>): number {
  return rows.filter((row) => {
    const status = gtScoreStatus(row);
    return status === "below_floor" || status === "missing";
  }).length;
}

/** Live rows whose token info call failed, so their own GT Score is unknown (not "returned none"). */
export function rowsWithoutTokenInfo(rows: ReadonlyArray<GtRow>): number {
  return rows.filter((row) => gtScoreStatus(row) === "info_unavailable").length;
}

function gtBackingSentence(count: number): string {
  if (count === 0) return "";
  return ` ${countNoun(count, "row")} ${count === 1 ? "has its" : "have their"} own GT Score below ${GOOD_GT_SCORE_FLOOR} or missing from token info, so CoinGecko's good_gt_score pool-list filter is not backed by ${count === 1 ? "its" : "their"} own score (marked on the row).`;
}

export function buildPoolScanCardProps(result: SolanaPoolScanResult): PoolScanCardProps {
  const rows: PoolScanRow[] = result.rows.map((row) => ({
    ...row,
    swapSymbol: verifiedSwapSymbol(row.tokenSymbol, row.tokenMint),
  }));
  const label = result.mode === "new" ? "Newest" : "Trending";
  const note =
    result.dataFreshness === "saved_sample"
      ? `Saved sample, not live: live CoinGecko data is unavailable. Rows are a recorded scan from ${poolScanSampleCaptureLabel(result.asOf ?? undefined)}. Not investment advice.`
      : result.missingSafetyFacts > 0
        ? `Live CoinGecko onchain data. Safety facts unavailable for ${countNoun(result.missingSafetyFacts, "row")}: token info unavailable, so ${result.missingSafetyFacts === 1 ? "its" : "their"} own GT Score is unknown too.${gtBackingSentence(rowsWithoutGtBacking(rows))} Not investment advice.`
        : `Live CoinGecko onchain data, filtered with checks=good_gt_score.${gtBackingSentence(rowsWithoutGtBacking(rows))} Not investment advice.`;
  return PoolScanCardPropsSchema.parse({
    // The sample is a dated capture, so it never claims to be the newest live pools.
    title: result.dataFreshness === "saved_sample" ? "Solana pools · saved sample" : `${label} Solana pools`,
    mode: result.mode,
    network: "solana",
    checksUsed: result.checksUsed,
    dataFreshness: result.dataFreshness,
    ...(result.liveLookups ? { liveLookups: result.liveLookups } : {}),
    asOf: result.asOf,
    rows,
    note,
    untrustedText: { fields: [...POOL_SCAN_UNTRUSTED_TEXT.fields], note: POOL_SCAN_UNTRUSTED_TEXT.note },
    attribution:
      result.dataFreshness === "saved_sample"
        ? `${COINGECKO_ATTRIBUTION.sourceLabel} · saved sample`
        : COINGECKO_ATTRIBUTION.sourceLabel,
    computedDisclaimer: POOL_SCAN_COMPUTED_DISCLAIMER,
  });
}

export async function fetchPoolScanProps(opts: SolanaPoolScanOptions = {}): Promise<PoolScanCardProps> {
  return buildPoolScanCardProps(await scanSolanaLongTailPools(opts));
}

export function poolScanSummary(props: PoolScanCardProps): string {
  if (props.dataFreshness === "saved_sample") {
    return `Live CoinGecko pool data is unavailable, so this is a saved sample of a recorded scan from ${poolScanSampleCaptureLabel(props.asOf ?? undefined)}, not live pools.`;
  }
  const what = `${props.rows.length} ${props.mode === "new" ? "newest" : "trending"} Solana ${props.rows.length === 1 ? "pool" : "pools"}`;
  const unbacked = rowsWithoutGtBacking(props.rows);
  const noInfo = rowsWithoutTokenInfo(props.rows);
  const gt =
    (unbacked > 0 ? ` ${unbacked} of them ${unbacked === 1 ? "has its" : "have their"} own GT Score below ${GOOD_GT_SCORE_FLOOR} or missing from token info, marked on the card.` : "") +
    (noInfo > 0 ? ` Token info unavailable for ${noInfo} of them, so their own GT Score is unknown.` : "");
  return `Scanned ${what} from CoinGecko onchain data with mint, freeze and holder checks.${gt} Risk tags are app-computed, not advice.`;
}
