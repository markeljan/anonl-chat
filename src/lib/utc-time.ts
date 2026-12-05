/**
 * Every time a card prints is UTC and says so ("17:04:04 UTC"), so cards rendered for viewers in
 * different time zones agree with each other and with CoinGecko's timestamps. Same convention as
 * the Scout log (`formatScoutEventTime`).
 */

type TimeInput = string | number | Date | null | undefined;

function toIso(value: TimeInput): string | null {
  if (value === null || value === undefined || value === "") return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isFinite(date.getTime()) ? date.toISOString() : null;
}

/** "17:04 UTC", or "17:04:04 UTC" with `seconds`. Unparseable or missing input gives `fallback`. */
export function formatUtcTime(value: TimeInput, opts: { seconds?: boolean; fallback?: string } = {}): string {
  const iso = toIso(value);
  if (!iso) return opts.fallback ?? "—";
  return `${iso.slice(11, opts.seconds ? 19 : 16)} UTC`;
}

/** "2026-12-05 17:04 UTC" (with `seconds`, "2026-12-05 17:04:04 UTC"). */
export function formatUtcDateTime(value: TimeInput, opts: { seconds?: boolean; fallback?: string } = {}): string {
  const iso = toIso(value);
  if (!iso) return opts.fallback ?? "—";
  return `${iso.slice(0, 10)} ${iso.slice(11, opts.seconds ? 19 : 16)} UTC`;
}
