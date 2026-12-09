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
import type { ScanRankDirection } from "./follow-up";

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

/** Which scan the ranking read, in the visitor's terms. */
function scanLabel(props: PoolScanCardProps, sameList: boolean): string {
  const sample = props.dataFreshness === "saved_sample";
  if (sameList) return sample ? "the scan above (a saved sample, not live)" : "the scan above";
  return sample
    ? "the saved sample scan on the card below (not live; the list may differ from the one above)"
    : "a fresh scan, on the card below (the list may differ from the one above)";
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
