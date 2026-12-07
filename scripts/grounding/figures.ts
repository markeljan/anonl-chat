/**
 * Grounding audit: find every figure a reader sees in a piece of text.
 *
 * A figure is a number shown as data: a price, a USD amount, a percentage, a count, a duration or
 * a date. Identifiers that happen to contain digits (mints, tx hashes, URLs, `anon#` handles,
 * command examples such as `/swap 0.5 SOL to USDC`, window names such as "24h volume") are not
 * figures; they are returned as `ignored` with a reason so the report can show what was skipped.
 */

export type FigureUnit = "usd" | "pct" | "duration" | "datetime" | "plain";

export interface Figure {
  /** The text as shown, e.g. "$575.0K", "96.0%", "14h", "2026-12-05 18:30 UTC". */
  raw: string;
  unit: FigureUnit;
  /** Value in base units: USD, percent points, seconds (durations), epoch ms (datetimes), or the plain number. */
  value: number;
  /** One unit in the last place shown, in the same base units (rounding or truncation stays within it). */
  ulp: number;
  /** Datetimes only: the precision shown. */
  precision?: "day" | "minute" | "second";
  /** Datetimes only: shown without a year ("12-03 18:00") or as a time of day only ("18:30 UTC"). */
  partial?: "yearless" | "time_of_day";
  /** Offset in the source text. */
  index: number;
  /** About 60 characters around the figure, for the report. */
  context: string;
}

export interface IgnoredToken {
  raw: string;
  reason: string;
}

export interface ExtractResult {
  figures: Figure[];
  ignored: IgnoredToken[];
}

/** Text regions that look numeric but are identifiers or labels, in the order they are masked. */
const IGNORE_RULES: Array<{ reason: string; pattern: RegExp }> = [
  { reason: "url", pattern: /\bhttps?:\/\/[^\s)"'<>]+/g },
  { reason: "path", pattern: /(?<![\w/])\/(?:api|blink|actions)\/[^\s)"'<>]*/g },
  { reason: "address or hash", pattern: /\b(?:0x[0-9a-fA-F]{16,}|[1-9A-HJ-NP-Za-km-z]{20,})\b/g },
  { reason: "shortened address", pattern: /\b[1-9A-HJ-NP-Za-km-z]{2,8}(?:…|\.\.\.)[1-9A-HJ-NP-Za-km-z]{2,8}\b/g },
  { reason: "handle", pattern: /\b(?:anon|agent)#[\w-]+/gi },
  { reason: "session key mask", pattern: /\banonl_(?:sk_)?…?\w*/g },
  {
    reason: "command example",
    pattern: /(?<![\w/])\/(?:swap|chart|rwa|launch|scan|token|scout|recap|vault|alpha|bin|help)\b(?:\s+(?:\$?[A-Z][A-Za-z]{1,9}|\d+(?:\.\d+)?[a-z]{0,2}|to|pools|trending|<mint>))*/g,
  },
  {
    reason: "window or field name",
    pattern:
      /\b(?:top[ -]10(?:\s+(?:holders?|hold|share))?|24h(?=\s*(?:vol(?:ume)?|change|price|txns|trades|high|low|range)\b)|(?:vol(?:ume)?|change|price)\s+24h|h24|h1|m5|h6|1h\/24h|Token-2022|x402|SPL|RFC\s*6902|ERC-?20|Web3|HTTP\s+\d{3}|EIP-\d+|eip155:\d+|solana:\w+|v\d+(?:\.\d+){0,2}|MCP\s+\d{4}-\d{2}-\d{2})\b/gi,
  },
  { reason: "room or channel", pattern: /#[a-z][a-z0-9-]+/g },
  { reason: "address format", pattern: /\b\d+ to \d+ base58 characters\b/g },
  // A log line's HTTP status ("GET /api/mcp 200:", "tools/call anonl_scan_pools 200:") is not a figure.
  { reason: "http status", pattern: /\b(?:GET|POST|PUT|PATCH|DELETE)\s+\S+\s+\d{3}(?=:)|\btools\/call\s+\w+\s+\d{3}(?=:)/g },
  { reason: "market session hours", pattern: /\b\d{2}:\d{2}\s?[–-]\s?\d{2}:\d{2}\s?ET\b|\b24\/7\b/g },
  { reason: "ticker with digits", pattern: /\$?\b[A-Z]{2,}\d+[A-Z0-9]*\b/g },
];

const DATETIME = /\b(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?)?(?:Z|\s?UTC|\+00:00)?/g;
const YEARLESS = /\b(\d{2})-(\d{2})\s(\d{2}):(\d{2})\b/g;
const TIME_ONLY = /\b(\d{2}):(\d{2})(?::(\d{2}))?(?:\s?UTC)?\b/g;

/** Yearless datetimes are compared in this fixed (leap) year. */
export const YEARLESS_YEAR = 2000;

/**
 * Number with optional sign, dollar sign, thousands separators, decimals, exponent, magnitude
 * suffix (K/M/B/T), percent sign or a duration unit.
 */
const NUMBER =
  /([+\-−]?)(\$?)(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d+))?(?:e([+-]?\d+))?(?:\s?([KMBT])(?![A-Za-z]))?(?:\s?(%)|(?:\s?(mo|min|mins|minutes?|hours?|hrs?|days?|months?|years?|seconds?|secs?|[smhdy])(?![A-Za-z])))?/g;

const SCALE: Record<string, number> = { K: 1e3, M: 1e6, B: 1e9, T: 1e12 };

const DURATION_SECONDS: Array<[RegExp, number]> = [
  [/^(?:s|secs?|seconds?)$/, 1],
  [/^(?:m|min|mins|minutes?)$/, 60],
  [/^(?:h|hrs?|hours?)$/, 3600],
  [/^(?:d|days?)$/, 86_400],
  [/^(?:mo|months?)$/, 30 * 86_400],
  [/^(?:y|years?)$/, 365 * 86_400],
];

function context(text: string, index: number, length: number): string {
  const start = Math.max(0, index - 30);
  const end = Math.min(text.length, index + length + 30);
  return text.slice(start, end).replace(/\s+/g, " ").trim();
}

function normalize(text: string): string {
  return text
    .replace(/[   ]/g, " ")
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"');
}

/** Replace a matched region with spaces so offsets stay stable and nothing inside it is read again. */
function blank(text: string, index: number, length: number): string {
  return text.slice(0, index) + " ".repeat(length) + text.slice(index + length);
}

/**
 * Text with identifiers and quoted upstream names blanked out, for reading the app's own words
 * (a pump.fun mint ending in "pump" or a pool named "MOON / SOL" is data, not a claim).
 */
export function maskIdentifiers(input: string): string {
  let text = normalize(input).replace(/"[^"\n]{0,80}"|“[^”\n]{0,80}”/g, (m) => " ".repeat(m.length));
  for (const rule of IGNORE_RULES.slice(0, 6)) text = text.replace(rule.pattern, (m) => " ".repeat(m.length));
  return text;
}

export function extractFigures(input: string): ExtractResult {
  const original = normalize(input);
  let text = original;
  const figures: Figure[] = [];
  const ignored: IgnoredToken[] = [];

  for (const rule of IGNORE_RULES.filter((r) => r.reason === "address format" || r.reason === "market session hours" || r.reason === "http status")) {
    for (const match of [...text.matchAll(rule.pattern)]) {
      ignored.push({ raw: match[0], reason: rule.reason });
      text = blank(text, match.index, match[0].length);
    }
  }

  for (const match of [...text.matchAll(DATETIME)]) {
    const [raw, y, mo, d, h, mi, s] = match;
    const precision = s !== undefined ? "second" : h !== undefined ? "minute" : "day";
    const ms = Date.UTC(Number(y), Number(mo) - 1, Number(d), Number(h ?? 0), Number(mi ?? 0), Number(s ?? 0));
    if (!Number.isFinite(ms)) continue;
    figures.push({
      raw: raw.trim(),
      unit: "datetime",
      value: ms,
      ulp: precision === "second" ? 1_000 : precision === "minute" ? 60_000 : 86_400_000,
      precision,
      index: match.index,
      context: context(original, match.index, raw.length),
    });
    text = blank(text, match.index, raw.length);
  }
  for (const match of [...text.matchAll(YEARLESS)]) {
    const [raw, mo, d, h, mi] = match;
    figures.push({
      raw,
      unit: "datetime",
      value: Date.UTC(YEARLESS_YEAR, Number(mo) - 1, Number(d), Number(h), Number(mi)),
      ulp: 60_000,
      precision: "minute",
      partial: "yearless",
      index: match.index,
      context: context(original, match.index, raw.length),
    });
    text = blank(text, match.index, raw.length);
  }
  for (const match of [...text.matchAll(TIME_ONLY)]) {
    // A bare clock time ("18:30 UTC") is matched against timestamps by time of day only.
    const [raw, h, mi, s] = match;
    figures.push({
      raw: raw.trim(),
      unit: "datetime",
      value: (Number(h) * 3600 + Number(mi) * 60 + Number(s ?? 0)) * 1000,
      ulp: s !== undefined ? 1_000 : 60_000,
      precision: s !== undefined ? "second" : "minute",
      partial: "time_of_day",
      index: match.index,
      context: context(original, match.index, raw.length),
    });
    text = blank(text, match.index, raw.length);
  }

  for (const rule of IGNORE_RULES) {
    for (const match of [...text.matchAll(rule.pattern)]) {
      if (!/\d/.test(match[0])) continue;
      ignored.push({ raw: match[0], reason: rule.reason });
      text = blank(text, match.index, match[0].length);
    }
  }

  for (const match of text.matchAll(NUMBER)) {
    const [raw, sign, dollar, intPart, frac, exp, suffix, pct, dur] = match;
    const index = match.index;
    const before = text[index - 1] ?? "";
    // Part of a word or identifier (e.g. "CRCLX2", "gt3"): not a figure.
    if (/[A-Za-z_]/.test(before) && !dollar && !sign) {
      ignored.push({ raw, reason: "inside a word" });
      continue;
    }
    const digits = Number(`${intPart.replaceAll(",", "")}${frac ? `.${frac}` : ""}`);
    const decimals = frac?.length ?? 0;
    const exponent = exp ? Number(exp) : 0;
    const scale = suffix ? SCALE[suffix] : 1;
    const negative = sign === "-" || sign === "−";
    let value = digits * 10 ** exponent * scale * (negative ? -1 : 1);
    let ulp = 10 ** (exponent - decimals) * scale;
    let unit: FigureUnit = dollar ? "usd" : pct ? "pct" : "plain";
    if (dur && !dollar && !pct && !suffix) {
      const seconds = DURATION_SECONDS.find(([re]) => re.test(dur.toLowerCase()))?.[1];
      if (seconds) {
        unit = "duration";
        value *= seconds;
        ulp *= seconds;
      }
    }
    figures.push({ raw: raw.trim(), unit, value, ulp, index, context: context(original, index, raw.length) });
  }

  figures.sort((a, b) => a.index - b.index);
  return { figures, ignored };
}
