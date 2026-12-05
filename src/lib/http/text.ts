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
