/**
 * Model-written chat prose as plain text. The chat shows text as typed (`whitespace-pre-wrap`, no
 * Markdown renderer), so `**bold**`, `# headings`, backticks and `$P = f(S)$` would be read as
 * literal asterisks, hashes and dollar signs. The system prompt asks for plain text; this removes
 * what the model writes anyway.
 *
 * Pure and client-safe. It runs on gateway (model) text only, after the grounding guard
 * (`neutraliseGatewayText`), and never on server-written text. It only takes markup characters
 * out: every digit, every `$46.49` price, every `$ANONL` / `$WIF` ticker, every mint address and
 * every snake_case field name comes out as it went in.
 */

const WORD = String.raw`\p{L}\p{N}`;

/** `\text{supply}` → `supply`, `\cdot` → `·`: the few commands a short formula uses. */
const LATEX_COMMANDS: ReadonlyArray<[RegExp, string]> = [
  [/\\(?:text|mathrm|mathbf|mathit|operatorname)\{([^{}]*)\}/g, "$1"],
  [/\\frac\{([^{}]*)\}\{([^{}]*)\}/g, "($1)/($2)"],
  [/\\(?:cdot|times)(?![a-zA-Z])/g, "×"],
  [/\\approx(?![a-zA-Z])/g, "≈"],
  [/\\(?:leq|le)(?![a-zA-Z])/g, "≤"],
  [/\\(?:geq|ge)(?![a-zA-Z])/g, "≥"],
  [/\\Delta(?![a-zA-Z])/g, "Δ"],
  [/\\[,;! ]/g, " "],
];

function plainFormula(formula: string): string {
  let out = formula.trim();
  for (const [pattern, replacement] of LATEX_COMMANDS) out = out.replace(pattern, replacement);
  return out;
}

/** A formula, not a price or a ticker: it has an operator or brace, or is one letter (`$P$`). */
const FORMULA_CONTENT = /[=\\^_{}()+<>]|^\p{L}$/u;

/**
 * `$P = f(S)$`. The opening `$` is followed by neither a digit nor a space and the closing `$` is
 * neither after a space nor before a letter or digit, so `$46.49`, `$ANONL and $WIF` and
 * `$5 or $6` never match.
 */
const INLINE_MATH = new RegExp(String.raw`(?<![${WORD}$\\])\$(?![\d\s$])([^$\n]{1,160}?)(?<![\s\\])\$(?![${WORD}$])`, "gu");

function unwrapMath(text: string): string {
  return text
    .replace(/\$\$([^$]{1,400}?)\$\$/g, (_, formula: string) => plainFormula(formula))
    .replace(/\\\[([\s\S]{1,400}?)\\\]/g, (_, formula: string) => plainFormula(formula))
    .replace(/\\\(([^\n]{1,160}?)\\\)/g, (_, formula: string) => plainFormula(formula))
    .replace(INLINE_MATH, (match, formula: string) => (FORMULA_CONTENT.test(formula) ? plainFormula(formula) : match))
    // Markdown's escaped dollar: `\$46.49` is the price $46.49.
    .replace(/\\\$/g, "$");
}

const BOLD_STARS = /\*\*(?=\S)([^\n]*?\S)\*\*/g;
const BOLD_UNDERSCORES = new RegExp(String.raw`(?<![${WORD}_])__(?=\S)([^\n]*?\S)__(?![${WORD}_])`, "gu");
const ITALIC_STAR = new RegExp(String.raw`(?<![${WORD}*])\*(?=[^\s*])([^*\n]*?[^\s*])\*(?![${WORD}*])`, "gu");
/** `_emphasis_` only: `mint_authority` and `good_gt_score` have a letter before the underscore. */
const ITALIC_UNDERSCORE = new RegExp(String.raw`(?<![${WORD}_])_(?=[^\s_])([^_\n]*?[^\s_])_(?![${WORD}_])`, "gu");
const TABLE_RULE = /^\s*\|?\s*:?-{2,}:?\s*(?:\|\s*:?-{2,}:?\s*)*\|?\s*$/;
const TABLE_ROW = /^\s*\|(.+)\|\s*$/;

function plainLine(line: string): string | null {
  // A code fence line or a horizontal rule carries no words.
  if (/^\s*(?:```|~~~)[\w-]*\s*$/.test(line) || /^\s*([-*_])(?:\s*\1){2,}\s*$/.test(line)) return null;
  if (TABLE_RULE.test(line) && line.includes("|")) return null;
  const row = TABLE_ROW.exec(line);
  if (row) return row[1].split("|").map((cell) => cell.trim()).filter(Boolean).join(" · ");
  return line
    .replace(/^[ \t]{0,3}#{1,6}[ \t]+/, "")
    .replace(/^[ \t]{0,3}>[ \t]?/, "")
    .replace(/^([ \t]*)[*+•][ \t]+/, "$1- ");
}

/** The text with Markdown and LaTeX markup taken out. Returns the same string when there is none. */
export function plainModelText(text: string): string {
  const lines = text.split("\n").map(plainLine).filter((line): line is string => line !== null);
  const out = unwrapMath(lines.join("\n"))
    // `[CoinGecko](https://www.coingecko.com)` → `CoinGecko (https://www.coingecko.com)`.
    .replace(/!?\[([^\]\n]+)\]\(((?:https?:\/\/|\/)[^\s)]+)\)/g, (_, label: string, url: string) => (label === url ? url : `${label} (${url})`))
    .replace(/`+/g, "")
    .replace(BOLD_STARS, "$1")
    .replace(BOLD_UNDERSCORES, "$1")
    .replace(ITALIC_STAR, "$1")
    .replace(ITALIC_UNDERSCORE, "$1")
    // An unclosed `**` (a reply cut at the token limit).
    .replace(/\*\*+/g, "")
    .replace(/\n{3,}/g, "\n\n");
  return out === text ? text : out.replace(/^\n+|\s+$/g, "");
}
