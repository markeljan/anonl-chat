/**
 * Which free-text chat asks the server answers alone, with no model call.
 *
 * Pure and client-safe (no model calls, no server-only imports), so the chat route, unit tests and
 * QA scripts all read the same rule.
 */
import type { ParsedChatIntent } from "./intent";

/** An explicit two-card ask (e.g. "chart and swap SOL", "rwa and blink crcl"). */
export function isChartAndSwapAsk(intent: ParsedChatIntent, promptText: string): boolean {
  const lower = promptText.toLowerCase();
  return (
    intent.kind !== "unknown" &&
    intent.kind !== "meta" &&
    intent.kind !== "followup" &&
    !intent.unknownSymbol &&
    !intent.adviceSeeking &&
    /\bchart\b/.test(lower) &&
    /\b(swap|blink)\b/.test(lower)
  );
}

/**
 * A question that asks for an explanation rather than for a card: "how does Tesla trade during
 * NYSE off-hours?", "explain the raw bin", "what is a bonding curve", "compare CRCL and NVDA".
 * "what are RWAs?" too. "what's the latest alpha" and "what is the price of …" ask for the card
 * itself, so they are not.
 */
const EXPLANATORY_ASK_PATTERN = new RegExp(
  [
    String.raw`\b(?:explain|describe|define|meaning\s+of|difference\s+between|compare|versus|vs\.?|why)\b`,
    String.raw`\bhow\s+(?:do|does|did|is|are|can|could|would|should|to|come)\b`,
    String.raw`\bwhat\s+(?:does|do|did)\b[^?.!]{0,60}\bmean\b`,
    String.raw`^\s*what(?:'s|’s|\s+is|\s+are)\s+(?:rwas?|real[- ]world\s+assets?|tokeni[sz]ed\s+[a-z]+|xstocks?|blinks?|sentiment|conviction|alpha)\s*\??\s*$`,
    String.raw`\bwhat(?:'s|’s|\s+is|\s+are)\s+(?:a|an|the)\s+(?!latest\b|newest\b|current\b|top\b|best\b|hottest\b|alpha\b|news\b|sentiment\b|narrative\b|headlines?\b|price\b)`,
  ].join("|"),
  "i",
);

export function isExplanatoryAsk(text: string): boolean {
  return EXPLANATORY_ASK_PATTERN.test(text);
}

/** One pattern per card topic; an ask that joins two of them wants more than one card. */
const CARD_TOPIC_PATTERNS: readonly RegExp[] = [
  /\b(?:charts?|prices?|graph|sparkline)\b/i,
  /\b(?:swap|blink|quote|buy|sell|convert|trade)\b/i,
  /\b(?:rwas?|tokeni[sz]ed|stocks?|nyse|issuers?|circle|crcl|nvidia|nvda|tesla|tsla|spy|qqq|gold|xau)\b/i,
  /\b(?:news|alpha|tweets?|sentiment|headlines?|narrative)\b/i,
  /\b(?:pools?|pairs?|scan|trenches)\b/i,
  /\b(?:dossier|holders?|traders?|inspect|authorit(?:y|ies))\b/i,
  /\bscout\b/i,
  /\b(?:vault|shield(?:ed)?|confidential)\b/i,
  /\b(?:raw\s+bin|quarantine)\b/i,
  /\b(?:launch|bonding\s+curve)\b/i,
  /\b(?:recap|pnl)\b/i,
];
const JOINING_WORD = /\b(?:and|plus|then|also|along\s+with|as\s+well\s+as|together\s+with)\b|&/i;

/** "scan new pools and list the top holders", "CRCL breakdown plus the latest news". */
export function isMixedCardAsk(text: string): boolean {
  if (!JOINING_WORD.test(text)) return false;
  return CARD_TOPIC_PATTERNS.filter((pattern) => pattern.test(text)).length >= 2;
}

/**
 * True when a free-text ask is answered by the server alone, like a slash command: the reply is
 * the same deterministic card and words the model path would end with, minus the wait.
 *
 * - chart, swap, scan, token: the chat route drops every word the model writes for these (see
 *   `guardGatewayNarrative`) and the card is built from the server's own data load, so the model
 *   can only delay the reply. A chart ask naming a coin the app cannot look up ends in the
 *   "not a coin this app can chart" reply on either path.
 * - rwa, alpha, bin, vault, launch, recap: an ask for the card ("any alpha on CRCL right now?")
 *   is answered with that grounded card. A question that asks for an explanation keeps the model.
 * - A chart-and-swap ask and any other ask that joins two card topics keep the model path.
 * - meta: a question about the app itself ("what can you do", "explain how the six red flags
 *   work", "where does the data come from", "what are the fees") has its own written reply built
 *   from the app's constants. On anonl.fun on 2026-12-09 "explain how the six red flags work" got
 *   that same reply after 6.7 s, once the model deadline had passed.
 * - unknown with a reply of its own (a greeting or thanks, a buy/sell ask naming no supported
 *   coin): that reply, at once.
 * - Any other unknown ask and a follow-up keep the model path: the server has only the generic
 *   "didn't understand" command list or "can't resolve which one" for them, and only the model
 *   can say more.
 *
 * A single-coin chart ask was already answered this way (#156); `/scout` and a name search always were.
 */
export function isServerAnsweredFreeText(intent: ParsedChatIntent, promptText: string): boolean {
  if (intent.slashCommand) return false;
  if (isChartAndSwapAsk(intent, promptText)) return false;
  switch (intent.kind) {
    case "chart":
      // A single-coin chart question keeps #156's rule: the server's own read, whatever else is said.
      return true;
    case "swap":
    case "scan":
    case "token":
    case "scout":
      return !isMixedCardAsk(promptText);
    case "rwa":
    case "alpha":
    case "bin":
    case "vault":
    case "launch":
    case "recap":
      return !isMixedCardAsk(promptText) && !isExplanatoryAsk(promptText);
    case "meta":
      return true;
    case "unknown":
      // `unknownStyle` is set exactly when the deterministic reply is not the generic command list.
      return intent.unknownStyle !== null;
    default:
      return false;
  }
}
