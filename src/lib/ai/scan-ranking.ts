/**
 * "Which of those is the safest?" after a pool scan: the rows of the server's own scan ordered by
 * the red-flag count and GT Score already on the card. Pure and client-safe; it reads nothing but
 * the scan props it is given, which the caller loads server-side.
 */
import {
  POOL_SCAN_COMPUTED_DISCLAIMER,
  formatGtScore,
  formatPoolRiskTag,
  type PoolScanCardProps,
  type PoolScanRow,
} from "./pool-scan-card";
import { formatCompactUsd } from "@/lib/agents/scout-text";
import { formatPoolAge } from "./pool-scan-card";
import { scanLabel } from "./card-follow-ups";
import { countNoun } from "./count-noun";
import type { ScanRankDirection, ScanSortMetric } from "./follow-up";

export interface RankedScanRow {
  /** 1-based position on the card. */
  position: number;
  row: PoolScanRow;
}

const hasScore = (row: PoolScanRow): row is PoolScanRow & { gtScore: number } => typeof row.gtScore === "number";

/**
 * Checked rows in answer order. Fewest flags: flag count ascending, then GT Score descending.
 * Most flags: the reverse. A row without a GT Score sorts after the scored ones either way, and
 * card order breaks what is left. "Not checked" rows (no token info) are left out, not ranked.
 */
export function rankPoolScanRows(rows: ReadonlyArray<PoolScanRow>, direction: ScanRankDirection): RankedScanRow[] {
  const sign = direction === "fewest_flags" ? 1 : -1;
  return rows
    .map((row, index) => ({ position: index + 1, row }))
    .filter(({ row }) => row.riskTag !== "unchecked")
    .sort((a, b) => {
      const byFlags = sign * (a.row.flags.length - b.row.flags.length);
      if (byFlags !== 0) return byFlags;
      if (hasScore(a.row) !== hasScore(b.row)) return hasScore(a.row) ? -1 : 1;
      if (hasScore(a.row) && hasScore(b.row) && a.row.gtScore !== b.row.gtScore) return sign * (b.row.gtScore - a.row.gtScore);
      return a.position - b.position;
    });
}

function rowLine({ position, row }: RankedScanRow): string {
  return `row ${position} ${row.pair}: ${formatPoolRiskTag(row)}, GT Score ${formatGtScore(row.gtScore)}`;
}

/**
 * The ranking in words. It names rows and repeats the card's own counts; it gives no verdict.
 * `sameList` is true when the scan lists the same mints in the same order as the one in the chat.
 */
export function poolScanRankingReply(props: PoolScanCardProps, direction: ScanRankDirection, sameList: boolean): string {
  const tail = `Ordered by red-flag count, then by each token's own GT Score. ${POOL_SCAN_COMPUTED_DISCLAIMER} Zero flags is not a safety rating. Data only — not investment advice.`;
  const ranked = rankPoolScanRows(props.rows, direction);
  const label = scanLabel(props, sameList);
  if (ranked.length === 0) {
    return `No row in ${label} has token info to count flags from, so there is nothing to rank. ${tail}`;
  }
  const [first, ...rest] = ranked;
  const tied = rest.filter(({ row }) => row.flags.length === first.row.flags.length && row.gtScore === first.row.gtScore);
  const lead = direction === "fewest_flags" ? "Fewest red flags" : "Most red flags";
  const flags = direction === "most_flags" && first.row.flags.length > 0 ? ` (${first.row.flags.join("; ")})` : "";
  const tie = tied.length > 0 ? ` Level with it on both counts: ${tied.map(({ position }) => `row ${position}`).join(", ")}.` : "";
  const then = rest.length > 0 ? ` Then: ${rest.map(rowLine).join("; ")}.` : "";
  const unchecked = props.rows.map((row, index) => (row.riskTag === "unchecked" ? `row ${index + 1}` : null)).filter(Boolean);
  const skipped = unchecked.length > 0 ? ` Not checked, so not ranked: ${unchecked.join(", ")}.` : "";
  return `${lead} in ${label}: ${rowLine(first)}${flags}.${tie}${then}${skipped} ${tail}`;
}

interface SortSpec {
  /** The row's value for the metric, or null when CoinGecko gave none. */
  value: (row: PoolScanRow) => number | null;
  /** Largest first. */
  descending: boolean;
  lead: string;
  /** What a row without the value lacks. */
  missing: string;
  field: string;
}

const createdMs = (row: PoolScanRow): number | null => {
  const ms = row.poolCreatedAt ? Date.parse(row.poolCreatedAt) : NaN;
  return Number.isFinite(ms) ? ms : null;
};

const SORT_SPECS: Readonly<Record<ScanSortMetric, SortSpec>> = {
  newest: { value: createdMs, descending: true, lead: "Newest pool", missing: "no creation time", field: "Pool creation time" },
  oldest: { value: createdMs, descending: false, lead: "Oldest pool", missing: "no creation time", field: "Pool creation time" },
  most_liquid: { value: (row) => row.liquidityUsd, descending: true, lead: "Most liquidity", missing: "no liquidity figure", field: "Liquidity" },
  least_liquid: { value: (row) => row.liquidityUsd, descending: false, lead: "Least liquidity", missing: "no liquidity figure", field: "Liquidity" },
  most_volume: { value: (row) => row.volume24hUsd, descending: true, lead: "Highest 24h volume", missing: "no 24h volume figure", field: "24h volume" },
  most_holders: { value: (row) => row.holdersCount, descending: true, lead: "Most holders", missing: "no holder count", field: "Holder count" },
  fewest_holders: { value: (row) => row.holdersCount, descending: false, lead: "Fewest holders", missing: "no holder count", field: "Holder count" },
  least_volume: { value: (row) => row.volume24hUsd, descending: false, lead: "Lowest 24h volume", missing: "no 24h volume figure", field: "24h volume" },
};

/** Rows that have the metric's value, in answer order; card order breaks ties. */
export function sortPoolScanRows(rows: ReadonlyArray<PoolScanRow>, metric: ScanSortMetric): RankedScanRow[] {
  const spec = SORT_SPECS[metric];
  return rows
    .map((row, index) => ({ position: index + 1, row, value: spec.value(row) }))
    .filter((entry): entry is { position: number; row: PoolScanRow; value: number } => entry.value !== null)
    .sort((a, b) => (spec.descending ? b.value - a.value : a.value - b.value) || a.position - b.position)
    .map(({ position, row }) => ({ position, row }));
}

/**
 * "which is the newest?", "which is the most liquid?" in words: the scan's rows ordered by one
 * CoinGecko field. It repeats the card's own figures and gives no verdict.
 */
export function poolScanSortReply(props: PoolScanCardProps, metric: ScanSortMetric, sameList: boolean): string {
  return sortReply(props, metric, scanLabel(props, sameList));
}

/**
 * "which pool is newest?", "which pool has the most liquidity?" with no scan in the chat yet: the
 * same ordering, over the scan on the card this reply comes with. The card keeps the scan's own
 * row order, so "row 3" here is row 3 there.
 */
export function poolScanSuperlativeReply(props: PoolScanCardProps, metric: ScanSortMetric): string {
  const label =
    props.dataFreshness === "saved_sample"
      ? "the saved sample scan on the card (a recorded scan, not live pools)"
      : `the ${countNoun(props.rows.length, `${props.mode === "new" ? "newest" : "trending"} Solana pool`)} on the card`;
  return sortReply(props, metric, label);
}

function sortReply(props: PoolScanCardProps, metric: ScanSortMetric, label: string): string {
  const spec = SORT_SPECS[metric];
  const tail = `${spec.field} is a CoinGecko field; the ordering is app-side sorting, not a rating. ${props.attribution}. Data only — not investment advice.`;
  const sorted = sortPoolScanRows(props.rows, metric);
  if (sorted.length === 0) {
    return `No row in ${label} has ${spec.missing.replace(/^no /, "a ")} from CoinGecko, so there is nothing to order. ${tail}`;
  }
  const line = ({ position, row }: RankedScanRow): string => {
    if (metric === "newest" || metric === "oldest") {
      const age = formatPoolAge(row.poolCreatedAt, props.asOf);
      const created = new Date(row.poolCreatedAt as string).toISOString().slice(0, 16).replace("T", " ");
      return `row ${position} ${row.pair}, created ${created} UTC${age === "—" ? "" : ` (${age} before the scan)`}`;
    }
    if (metric === "most_holders" || metric === "fewest_holders") return `row ${position} ${row.pair}, ${(row.holdersCount as number).toLocaleString("en-US")} holders`;
    const amount = metric === "most_liquid" || metric === "least_liquid" ? row.liquidityUsd : row.volume24hUsd;
    return `row ${position} ${row.pair}, ${formatCompactUsd(amount)}`;
  };
  const [first, ...rest] = sorted;
  const then = rest.length > 0 ? ` Then: ${rest.map(line).join("; ")}.` : "";
  const without = props.rows.map((row, index) => (spec.value(row) === null ? `row ${index + 1}` : null)).filter(Boolean);
  const skipped = without.length > 0 ? ` Left out (${spec.missing} from CoinGecko): ${without.join(", ")}.` : "";
  return `${spec.lead} in ${label}: ${line(first)}.${then}${skipped} ${tail}`;
}
