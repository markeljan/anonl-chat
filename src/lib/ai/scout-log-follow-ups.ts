/**
 * Follow-ups on the scout log answered from the server's own log: "inspect the first one",
 * "what's the newest finding?", and "inspect it" after a ranking ask.
 *
 * Pure and client-safe. The props are the log the server just loaded; the conversation gives only
 * a row number and, to keep pointing at the row the page showed, one validated mint.
 */
import type { ScoutPick } from "./follow-up";
import { largestScoutMove, scoutPoolLabel } from "./follow-up-replies";
import { POOL_SCAN_COMPUTED_DISCLAIMER } from "./pool-scan-card";
import { formatScoutEventTime, type ScoutLogCardProps } from "./scout-log-card";

export interface ScoutLogRow {
  /** "Finding 1", "Watched pool 2", "Sample pool 1". */
  label: string;
  /** `pool name "…"` as the log holds it (quoted upstream data). */
  pool: string;
  /** `mint ABCD…WXYZ` or `mint n/a`. */
  mint: string;
  tokenMint: string | null;
}

/** The list a row number counts in, as the card shows it: its findings when it has any, else the pools below them. */
function scoutRows(props: ScoutLogCardProps): { noun: string; rows: ReadonlyArray<{ pool: string; mint: string; tokenMint: string | null }> } {
  if (props.events.length > 0) return { noun: "Finding", rows: props.events };
  return { noun: props.dataFreshness === "saved_sample" ? "Sample pool" : "Watched pool", rows: props.watched };
}

/**
 * Row `row` of the server's scout log. When the page's card had another mint at that row and the
 * server's log still lists that mint, that entry is used: the log can gain findings between turns.
 */
export function scoutRowAt(props: ScoutLogCardProps, row: number | "last", shownMint: string | null): ScoutLogRow | { missing: string } {
  const { noun, rows } = scoutRows(props);
  const index = row === "last" ? rows.length - 1 : row - 1;
  const shownIndex = shownMint ? rows.findIndex((entry) => entry.tokenMint === shownMint) : -1;
  const at = shownIndex >= 0 ? shownIndex : index;
  const entry = rows[at];
  if (!entry) {
    const which = row === "last" ? "a last row" : `a row ${row}`;
    return {
      missing:
        rows.length === 0
          ? "The scout log has no findings and no watched pools to pick a row from right now. Send /scout to see it."
          : `The scout log does not have ${which}: it lists ${rows.length} ${rows.length === 1 ? "row" : "rows"} (${noun.toLowerCase()} 1 to ${rows.length}). Ask about one of those, or send /scout for the current log.`,
    };
  }
  return { label: `${noun} ${at + 1}`, pool: entry.pool, mint: entry.mint, tokenMint: entry.tokenMint };
}

/** "largest liquidity drop", "largest gain", "newest finding": the words for a pick. */
export function scoutPickLabel(pick: ScoutPick): string {
  if (pick.kind === "newest_finding") return "newest finding";
  const what = pick.direction === "down" ? "drop" : pick.direction === "up" ? "gain" : "move";
  return `largest ${pick.metric ? `${pick.metric} ` : ""}${what}`;
}

/** The row of the server's log a pick names, or null when the log has none that fits. */
export function scoutPickedRow(props: ScoutLogCardProps, pick: ScoutPick): ScoutLogRow | null {
  if (props.dataFreshness === "saved_sample") return null;
  if (pick.kind === "newest_finding") {
    const event = props.events[0];
    return event ? { label: "Finding 1", pool: event.pool, mint: event.mint, tokenMint: event.tokenMint } : null;
  }
  const move = largestScoutMove(props, pick.direction, pick.metric);
  return move ? { label: scoutPickLabel(pick), pool: move.row.pool, mint: move.row.mint, tokenMint: move.row.tokenMint } : null;
}

/** "what's the newest finding?": the first entry of the log, with its own notes. */
export function scoutNewestFindingReply(props: ScoutLogCardProps): string {
  const tail = `${POOL_SCAN_COMPUTED_DISCLAIMER} ${props.attribution}. Logged facts only — not investment advice.`;
  if (props.dataFreshness === "saved_sample") {
    return `There is no newest finding: live CoinGecko pool data is unavailable, so the scout log is a saved sample and has compared nothing. Send /scout to see it. ${tail}`;
  }
  const event = props.events[0];
  if (!event) {
    return `The scout log has no findings yet: it lists a finding when a later scan differs from the one before (a new pool, a flag change, a liquidity or volume move). Send /scout to see what it is watching. ${tail}`;
  }
  const kind = event.kind === "new_pool" ? "a new pool" : event.kind === "flag_change" ? "a flag change" : "a liquidity or volume move";
  const notes = event.notes.length > 0 ? ` Logged: ${event.notes.join("; ")}.` : "";
  const stale = props.staleNote ? ` ${props.staleNote}` : "";
  return `Newest of the ${props.events.length} ${props.events.length === 1 ? "finding" : "findings"} on the scout log: ${kind}, ${scoutPoolLabel(event.pool)} (${event.mint}), logged ${formatScoutEventTime(event.at, props.asOf)}.${notes}${stale} ${tail} Ask "inspect it" for its dossier; the full list is on /scout.`;
}
