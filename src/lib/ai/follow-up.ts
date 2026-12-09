/**
 * Follow-up questions that only make sense with the conversation: "the second one" after a pool
 * scan, "which of those is the safest?", "and over 30 days?" after a chart.
 *
 * Pure and client-safe. The history is what the browser sent back, so it is untrusted input: from
 * it this module takes only (1) the row order and token mints of the most recent scan, each mint
 * validated as a Solana address, (2) that scan's mode ("new" | "trending"), and (3) the symbol of
 * the most recent chart, accepted only when the server's own symbol table knows it. No figure,
 * name, flag or tag is read from the history; the answer is built from the server's own lookup.
 */
import { knownChartCoin, type ParsedChatIntent } from "./intent";
import { buildFollowupReply, isHostileOrOffTopic, parseChartTimeframe } from "./free-text-rules";
import { POOL_SCAN_MAX_ROWS, type PoolScanMode } from "./pool-scan-card";
import { isValidSolanaMint } from "./token-dossier-card";

export type ScanRankDirection = "fewest_flags" | "most_flags";

export type ChatFollowUp =
  /** "the second one", "#2", "inspect the third": the dossier for that row's mint. */
  | { type: "scan_row"; row: number; mint: string }
  /** A row the most recent scan does not have, or one without a token mint. */
  | { type: "scan_row_missing"; row: number | "last"; reason: "no_such_row" | "no_mint" }
  /** "which of those is the safest?": a ranking from the server's own scan. */
  | { type: "scan_rank"; direction: ScanRankDirection; mode: PoolScanMode; shownMints: Array<string | null> }
  /** "and over 30 days?": the most recent chart's coin at the asked window. */
  | { type: "chart_timeframe"; coinId: string; symbol: string }
  /** Nothing earlier in the chat for the ask to point to. */
  | { type: "unresolved"; missing: "scan" | "chart" | "context" };

/** The shape of a chat message as far as this module reads it. */
export interface FollowUpHistoryMessage {
  role: string;
  parts?: ReadonlyArray<unknown>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The card a history part carries, from a server data part or a completed tool call. */
function partCard(part: unknown): { cardType: string; props: unknown } | null {
  if (!isRecord(part) || typeof part.type !== "string") return null;
  if (part.type === "data-pool-scan") return { cardType: "PoolScanCard", props: part.data };
  if (part.type === "data-token-search") return { cardType: "TokenSearchCard", props: part.data };
  if (part.type === "data-scout-log") return { cardType: "ScoutLogCard", props: part.data };
  const carrier =
    part.type === "data-card-evidence" ? part.data : part.type.startsWith("tool-") && part.state === "output-available" ? part.output : null;
  if (!isRecord(carrier) || typeof carrier.cardType !== "string") return null;
  return { cardType: carrier.cardType, props: carrier.props };
}

/** Every card in the assistant turns, newest first. */
function* cardsNewestFirst(messages: ReadonlyArray<FollowUpHistoryMessage>): Generator<{ cardType: string; props: unknown }> {
  for (let m = messages.length - 1; m >= 0; m -= 1) {
    const message = messages[m];
    if (message.role !== "assistant" || !Array.isArray(message.parts)) continue;
    for (let p = message.parts.length - 1; p >= 0; p -= 1) {
      const card = partCard(message.parts[p]);
      if (card) yield card;
    }
  }
}

export interface HistoryScan {
  /** Row order of the most recent scan; null for a row without a valid Solana mint. */
  mints: Array<string | null>;
  mode: PoolScanMode;
  /** A token search or scout log came after it, so "the first one" may mean a row of that list. */
  laterList: boolean;
}

/** The most recent pool scan in the conversation: mints and row order only. */
export function latestHistoryScan(messages: ReadonlyArray<FollowUpHistoryMessage>): HistoryScan | null {
  let laterList = false;
  for (const card of cardsNewestFirst(messages)) {
    if (card.cardType === "TokenSearchCard" || card.cardType === "ScoutLogCard") laterList = true;
    if (card.cardType !== "PoolScanCard" || !isRecord(card.props) || !Array.isArray(card.props.rows)) continue;
    const mints = card.props.rows
      .slice(0, POOL_SCAN_MAX_ROWS)
      .map((row) => (isRecord(row) && isValidSolanaMint(row.tokenMint) ? row.tokenMint : null));
    return { mints, mode: card.props.mode === "trending" ? "trending" : "new", laterList };
  }
  return null;
}

/** The coin of the most recent chart, when its symbol is one the server's own table knows. */
export function latestHistoryChartCoin(messages: ReadonlyArray<FollowUpHistoryMessage>): { coinId: string; symbol: string } | null {
  for (const card of cardsNewestFirst(messages)) {
    if (card.cardType !== "ChartCard") continue;
    const symbol = isRecord(card.props) ? card.props.symbol : null;
    return typeof symbol === "string" && symbol.length <= 16 ? knownChartCoin(symbol) : null;
  }
  return null;
}

const LEAD = String.raw`(?:(?:and|ok|okay|so|then|now|please|pls|hmm|cool|nice)[,\s]+)*`;
const TAIL = String.raw`(?:\s+(?:please|pls|then|instead|too))?\s*[?.!]*\s*$`;
const ROW_NOUN = String.raw`(?:one|pool|token|coin|row|pair|result|entry)`;
const ORDINAL_WORD = String.raw`first|1st|second|2nd|third|3rd|fourth|4th|fifth|5th|sixth|6th|last|bottom|top`;
const ROW_TARGET = String.raw`(?:(?:the\s+)?(?<word>${ORDINAL_WORD})(?:\s+${ROW_NOUN})?|(?<marker>#\s*|no\.?\s*|number\s+|row\s+|pool\s+|token\s+)(?<num>[1-9])|(?<bare>[1-9]))`;
const ROW_IN_LIST = String.raw`(?:\s+(?:in|on|from|of)\s+(?:the|that|this)\s+(?:list|scan|card|table))?`;
const ROW_VERB = String.raw`(?:tell\s+me\s+(?:more\s+)?about|more\s+(?:info|details?)\s+(?:on|about)|details?\s+(?:on|for|of)|(?:what|how)\s+about|inspect|check(?:\s+out)?|open|show(?:\s+me)?|look\s+(?:at|up|into)|analy[sz]e|audit|dossier\s+(?:for|on|of)|who\s+holds|holders?\s+(?:of|for)|expand|dig\s+into|go\s+deeper\s+on|drill\s+into)`;

const ROW_ASK = new RegExp(String.raw`^\s*${LEAD}(?:(?<verb>${ROW_VERB})\s+)?${ROW_TARGET}${ROW_IN_LIST}${TAIL}`, "i");
/** "is the first one safe?", "is #2 a rug?": the same dossier (the advice line is added by the caller). */
const ROW_STATE_ASK = new RegExp(
  String.raw`^\s*${LEAD}(?:is|are)\s+${ROW_TARGET}${ROW_IN_LIST}\s+(?:safe|risky|legit|ok|okay|good|bad|a\s+rug(?:\s*pull)?|a\s+scam|a\s+honeypot|rugged)${TAIL}`,
  "i",
);

const ORDINAL_VALUE: Readonly<Record<string, number | "last">> = {
  first: 1, "1st": 1, top: 1, second: 2, "2nd": 2, third: 3, "3rd": 3, fourth: 4, "4th": 4, fifth: 5, "5th": 5, sixth: 6, "6th": 6,
  last: "last", bottom: "last",
};

/**
 * The row an ordinal ask points at: "the first one", "#2", "the second pool", "inspect the third",
 * "tell me more about the last one". Whole-message only, so a longer ask keeps its own route.
 * A bare digit needs a verb or a marker ("inspect 2", "#2"); "2" alone is not a row ask.
 */
export function parseScanRowAsk(text: string): number | "last" | null {
  if (text.length > 80) return null;
  const groups = (ROW_ASK.exec(text) ?? ROW_STATE_ASK.exec(text))?.groups;
  if (!groups) return null;
  if (groups.word) {
    // "top" or "last" on its own is not a row ask; "the last one" and "inspect the third" are.
    const anchored = Boolean(groups.verb) || new RegExp(String.raw`\bthe\b|\b${ROW_NOUN}\b`, "i").test(text) || ROW_STATE_ASK.test(text);
    return anchored ? (ORDINAL_VALUE[groups.word.toLowerCase()] ?? null) : null;
  }
  if (groups.num) return Number(groups.num);
  if (groups.bare && (groups.verb || ROW_STATE_ASK.test(text))) return Number(groups.bare);
  return null;
}

const RANK_SUBJECT = String.raw`which(?:\s+(?:one|ones|pools?|tokens?|coins?|rows?|pairs?))?(?:\s+(?:of|among|out\s+of)\s+(?:these|those|them|the\s+(?:pools?|tokens?|rows?|list|scan))(?:\s+(?:pools?|tokens?|ones|rows?|coins?))?)?`;
const FEWEST = String.raw`safest|least\s+risky|lowest[- ]risk|cleanest|healthiest|best|strongest|(?:the\s+)?(?:fewest|least|lowest\s+number\s+of|no)\s+(?:red\s+)?flags`;
const MOST = String.raw`riskiest|worst|most\s+risky|highest[- ]risk|sketchiest|shadiest|weakest|most\s+dangerous|most\s+suspicious|(?:the\s+)?most\s+(?:red\s+)?flags`;
const RANK_ASK = new RegExp(
  String.raw`^\s*${LEAD}${RANK_SUBJECT}\s+(?:is|are|looks?|seems?|has|have|had|would\s+be|do\s+you\s+think\s+is)\s+(?:the\s+)?(?:(?<fewest>${FEWEST})|(?<most>${MOST}))(?:\s+(?:one|pool|token|coin|row|looking|right\s+now|here|of\s+(?:them|these|those|the\s+(?:list|pools|scan))))*${TAIL}`,
  "i",
);
const AVOID_ASK = new RegExp(String.raw`^\s*${LEAD}${RANK_SUBJECT}\s+(?:would|should)\s+(?:you|i|we)\s+avoid${TAIL}`, "i");

/** "which of those is the safest?", "which has the fewest red flags?", "which one looks worst?". */
export function parseScanRankAsk(text: string): ScanRankDirection | null {
  if (text.length > 100) return null;
  const groups = RANK_ASK.exec(text)?.groups;
  if (groups) return groups.fewest ? "fewest_flags" : "most_flags";
  return AVOID_ASK.test(text) ? "most_flags" : null;
}

const TIMEFRAME_FILLER = new Set([
  "and", "what", "how", "about", "same", "for", "over", "zoom", "out", "in", "to", "the", "last", "past", "a", "an", "show", "me",
  "it", "that", "this", "on", "chart", "view", "window", "timeframe", "instead", "please", "pls", "then", "ok", "okay", "so",
  "try", "make", "switch", "change", "go", "back", "of", "with", "do", "give", "period", "range", "again", "but", "just",
  "can", "could", "you", "i", "see", "get", "now", "full", "max", "all", "time", "since", "launch", "ytd", "year-to-date",
  "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "twelve", "fourteen", "twenty", "twenty-four",
  "thirty", "ninety", "half", "today", "intraday", "daily", "weekly", "monthly", "quarter", "quarterly", "yearly", "annual",
  "hourly", "fortnight", "longer", "shorter", "wider", "further",
]);
const TIMEFRAME_UNIT = /^(?:\d+(?:\.\d+)?)?-?(?:d|days?|h|hrs?|hours?|w|wks?|weeks?|mo|months?|y|yrs?|years?|mins?|minutes?)?$/;

/**
 * True when the whole message is a chart window and nothing else: "and over 30 days?", "what about
 * 24h?", "zoom out to a year", "same for 90d". Any other word (a coin, "pools", "maybe") keeps
 * the message on its own route.
 */
export function isTimeframeOnlyAsk(text: string): boolean {
  if (text.length > 60 || !parseChartTimeframe(text).explicit) return false;
  const words = text.toLowerCase().split(/[\s,!?.;:()]+/).filter(Boolean);
  return words.length > 0 && words.every((word) => TIMEFRAME_FILLER.has(word) || TIMEFRAME_UNIT.test(word));
}

/**
 * The follow-up the server answers alone, or null when the message keeps its usual route.
 *
 * Only asks the router did not place on a card route are read as follow-ups: a referent-less
 * follow-up, plain unrecognised text, and "what about 24h?" (otherwise a name search for "24h").
 * A slash command, a mint, a known coin, a swap order or a hostile ask is never one.
 */
export function resolveChatFollowUp(
  promptText: string,
  intent: ParsedChatIntent,
  messages: ReadonlyArray<FollowUpHistoryMessage>,
): ChatFollowUp | null {
  if (intent.slashCommand) return null;
  const text = promptText.trim();
  const isFollowup = intent.kind === "followup";
  const isPlainUnknown = intent.kind === "unknown" && intent.unknownStyle === null && !isHostileOrOffTopic(text);
  const isNameSearch = intent.kind === "token" && intent.tokenQuery !== null && intent.tokenMint === null;
  if (!isFollowup && !isPlainUnknown && !isNameSearch) return null;

  if (isTimeframeOnlyAsk(text)) {
    const coin = latestHistoryChartCoin(messages);
    if (coin) return { type: "chart_timeframe", ...coin };
    // Without an earlier chart "what about 24h?" keeps its name search.
    return isNameSearch ? null : { type: "unresolved", missing: "chart" };
  }
  if (isNameSearch) return null;

  const row = parseScanRowAsk(text);
  const direction = row === null ? parseScanRankAsk(text) : null;
  if (row !== null || direction !== null) {
    const scan = latestHistoryScan(messages);
    // Unrecognised text with no scan to point to keeps its usual reply.
    if (!scan) return isFollowup ? { type: "unresolved", missing: "scan" } : null;
    if (direction !== null) return { type: "scan_rank", direction, mode: scan.mode, shownMints: scan.mints };
    // A later candidates list or scout log: "the first one" is ambiguous, so it is left alone.
    if (scan.laterList) return null;
    const index = row === "last" ? scan.mints.length - 1 : (row as number) - 1;
    if (index < 0 || index >= scan.mints.length) return { type: "scan_row_missing", row: row as number | "last", reason: "no_such_row" };
    const mint = scan.mints[index];
    return mint ? { type: "scan_row", row: index + 1, mint } : { type: "scan_row_missing", row: index + 1, reason: "no_mint" };
  }

  // "inspect that", "is it safe": with nothing said before there is nothing it can refer to.
  if (isFollowup && !messages.some((message) => message.role === "assistant")) return { type: "unresolved", missing: "context" };
  return null;
}

/** Reply when a follow-up has nothing earlier in the chat to point to. No card, no figure. */
export function unresolvedFollowUpReply(missing: "scan" | "chart" | "context", timeframe = "30d"): string {
  switch (missing) {
    case "scan":
      return 'I can\'t resolve that without a pool scan earlier in this chat, so I won\'t guess. Send /scan pools first, then ask about a row ("the second one", "which has the fewest red flags?"), or send /token <mint> for one token.';
    case "chart":
      return `There is no chart earlier in this chat to change the window on. Send /chart SOL ${timeframe} (or another symbol; windows are 24h, 7d, 30d and 90d).`;
    case "context":
      return buildFollowupReply();
  }
}

export function scanRowMissingReply(followUp: Extract<ChatFollowUp, { type: "scan_row_missing" }>): string {
  const which = followUp.row === "last" ? "a last row" : `a row ${followUp.row}`;
  return followUp.reason === "no_mint"
    ? `Row ${followUp.row} of the most recent scan in this chat has no token mint to look up. Ask about another row, or send /scan pools for a fresh list.`
    : `The most recent scan in this chat does not have ${which}. Ask about one of its rows ("the first one"), or send /scan pools for a fresh list.`;
}
