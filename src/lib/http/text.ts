/**
 * Strip characters that let stored text restyle or spoof the UI or the wterm terminal:
 * C0/C1 control characters (ANSI/OSC escape sequences start with ESC or CSI), DEL, and Unicode
 * bidi overrides/isolates. Newlines and tabs are kept. Output is capped at `max` characters.
 */
const UNSAFE = /[\u0000-\u0008\u000B-\u001F\u007F-\u009F‎‏‪-‮⁦-⁩]/g;

export function cleanText(value: unknown, max: number): string {
  if (typeof value !== "string") return "";
  return value.replace(UNSAFE, "").slice(0, max);
}

/** Single-line variant for titles, handles and tags: newlines and tabs become spaces. */
export function cleanLine(value: unknown, max: number): string {
  return cleanText(value, max * 2).replace(/[\r\n\t]+/g, " ").trim().slice(0, max);
}

/**
 * Upstream text chosen by whoever deployed a token or pool (names, symbols, handles). Strip
 * control/format characters and line/paragraph separators (no forged rows, footers or bidi
 * tricks), drop quote marks (no breaking out of quotes), collapse whitespace and cap the length.
 */
export function sanitizeUpstreamText(raw: unknown, maxChars: number): string {
  if (typeof raw !== "string") return "";
  const clean = raw
    .slice(0, 4 * maxChars + 64)
    .replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+/gu, " ")
    .replace(/["“”«»`]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return clean.length > maxChars ? `${clean.slice(0, maxChars - 1).trimEnd()}…` : clean;
}
