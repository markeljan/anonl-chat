/**
 * Follow-up questions that only make sense with the conversation: "the second one" after a pool
 * scan, "which of those is the safest?", "and over 30 days?" after a chart.
 *
 * Pure and client-safe. The history is what the browser sent back, so it is untrusted input: from
 * it this module takes only (1) the row order and token mints of the most recent scan, each mint
 * validated as a Solana address, (2) that scan's mode ("new" | "trending"), and (3) the symbol of
 * the most recent chart, accepted only when the server's own symbol table knows it, (4) the mint of
 * the most recent token dossier, validated the same way, (5) the two symbols of the most recent swap
 * quote, each accepted only when the server's swap table knows it, (6) the asset id of the most
 * recent RWA card, accepted only when it is a tracked asset, and (7) the scout log's mode. No
 * figure, name, flag or tag is read from the history; the answer is built from the server's own lookup.
 */
import { RWA_TRACKED_ASSETS } from "@/contracts/coingecko";
import { detectChatIntent, knownChartCoin, type ParsedChatIntent } from "./intent";
import { buildFollowupReply, isHostileOrOffTopic, parseChartTimeframe } from "./free-text-rules";
import { POOL_SCAN_MAX_ROWS, type PoolScanMode } from "./pool-scan-card";
import { SWAP_ASSETS, isTrackedRwaTicker } from "./swap-assets";
import { isValidSolanaMint } from "./token-dossier-card";

export type ScanRankDirection = "fewest_flags" | "most_flags";
export type TokenAskAspect = "holders" | "safety" | "dossier" | "quote";
export type ScoutMoveDirection = "any" | "down" | "up";

export type ChatFollowUp =
  /** "the second one", "#2", "inspect the third": the dossier for that row's mint. */
  | { type: "scan_row"; row: number; mint: string }
  /** A row the most recent scan does not have, or one without a token mint. */
  | { type: "scan_row_missing"; row: number | "last"; reason: "no_such_row" | "no_mint" }
  /** "which of those is the safest?": a ranking from the server's own scan. */
  | { type: "scan_rank"; direction: ScanRankDirection; mode: PoolScanMode; shownMints: Array<string | null> }
  /** "and over 30 days?": the most recent chart's coin at the asked window. */
  | { type: "chart_timeframe"; coinId: string; symbol: string }
  /** "quote the second one", "buy #2": a read-only Jupiter quote preview for that row's mint. */
  | { type: "scan_row_quote"; row: number; mint: string; amountSol: number | null }
  /** "who holds it?", "is it safe?", "quote it" after a token dossier: answered from that mint's dossier. */
  | { type: "token_ask"; aspect: TokenAskAspect; mint: string; amountSol: number | null }
  /** "chart it" after the dossier of a token the chart table does not list. */
  | { type: "token_chart_unlisted"; mint: string }
  /** "which one moved the most?" after a scout log: the largest then-vs-now change the scout measured. */
  | { type: "scout_move"; mode: PoolScanMode; direction: ScoutMoveDirection }
  /** "make it 2 sol" after a swap quote: the same pair at the new amount. */
  | { type: "swap_amount"; inputSymbol: string; outputSymbol: string; amount: number }
  /** "which issuer is biggest?" after an RWA card: that asset's largest issuer token by market cap. */
  | { type: "rwa_top_issuer"; assetId: string }
  /** "and who gets it?" after a fee question: who the swap fee is split between. */
  | { type: "fee_split" }
  /** Nothing earlier in the chat for the ask to point to. */
  | { type: "unresolved"; missing: "scan" | "chart" | "context" | "row" };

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
  if (part.type === "data-token-dossier") return { cardType: "TokenDossierCard", props: part.data };
  if (part.type === "data-blink-quote") return { cardType: "BlinkSwapCard", props: part.data };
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

/** The mint a dossier card describes, when it is a valid Solana address. */
function dossierMint(props: unknown): string | null {
  return isRecord(props) && isValidSolanaMint(props.mint) ? props.mint : null;
}

/** The chart coin for a mint: the swap table's own symbol for it, when the chart table knows that symbol. */
export function chartCoinForMint(mint: string): { coinId: string; symbol: string } | null {
  for (const [symbol, asset] of Object.entries(SWAP_ASSETS)) {
    if (asset.mint === mint) return knownChartCoin(symbol);
  }
  return null;
}

/**
 * What a chart ask points at: the newer of the most recent chart (its coin, when known) and the
 * most recent token dossier (its mint). Other cards in between are skipped.
 */
function latestChartSubject(
  messages: ReadonlyArray<FollowUpHistoryMessage>,
): { kind: "coin"; coinId: string; symbol: string } | { kind: "mint"; mint: string } | null {
  for (const card of cardsNewestFirst(messages)) {
    if (card.cardType === "ChartCard") {
      const symbol = isRecord(card.props) ? card.props.symbol : null;
      const coin = typeof symbol === "string" && symbol.length <= 16 ? knownChartCoin(symbol) : null;
      return coin ? { kind: "coin", ...coin } : null;
    }
    if (card.cardType === "TokenDossierCard") {
      const mint = dossierMint(card.props);
      return mint ? { kind: "mint", mint } : null;
    }
  }
  return null;
}

/** The newest card in the conversation, whatever its type. */
function newestCard(messages: ReadonlyArray<FollowUpHistoryMessage>): { cardType: string; props: unknown } | null {
  for (const card of cardsNewestFirst(messages)) return card;
  return null;
}

/** The mint of the token dossier that is the newest card: the one token "it" can mean. */
export function latestHistoryDossierMint(messages: ReadonlyArray<FollowUpHistoryMessage>): string | null {
  const card = newestCard(messages);
  return card?.cardType === "TokenDossierCard" ? dossierMint(card.props) : null;
}

function isSwapSymbol(value: unknown): value is string {
  return typeof value === "string" && value.length <= 12 && (Object.prototype.hasOwnProperty.call(SWAP_ASSETS, value) || isTrackedRwaTicker(value));
}

/** The pair of the swap quote that is the newest card, when the swap table knows both symbols. */
export function latestHistorySwapPair(messages: ReadonlyArray<FollowUpHistoryMessage>): { inputSymbol: string; outputSymbol: string } | null {
  const card = newestCard(messages);
  if (card?.cardType !== "BlinkSwapCard" || !isRecord(card.props)) return null;
  const { inputSymbol, outputSymbol } = card.props;
  return isSwapSymbol(inputSymbol) && isSwapSymbol(outputSymbol) && inputSymbol !== outputSymbol ? { inputSymbol, outputSymbol } : null;
}

/** The tracked asset of the most recent RWA card in the conversation. */
export function latestHistoryRwaAssetId(messages: ReadonlyArray<FollowUpHistoryMessage>): string | null {
  for (const card of cardsNewestFirst(messages)) {
    if (card.cardType !== "RwaBreakdownCard") continue;
    const assetId = isRecord(card.props) ? card.props.assetId : null;
    return typeof assetId === "string" && RWA_TRACKED_ASSETS.some((asset) => asset.id === assetId) ? assetId : null;
  }
  return null;
}

/** The mode of the scout log that is the newest card. */
function latestHistoryScoutMode(messages: ReadonlyArray<FollowUpHistoryMessage>): PoolScanMode | null {
  const card = newestCard(messages);
  if (card?.cardType !== "ScoutLogCard") return null;
  return isRecord(card.props) && card.props.mode === "trending" ? "trending" : "new";
}

/** The text of a user turn's text parts. */
function userText(message: FollowUpHistoryMessage): string {
  return (message.parts ?? [])
    .map((part) => (isRecord(part) && part.type === "text" && typeof part.text === "string" ? part.text : ""))
    .join(" ")
    .trim();
}

/**
 * The visitor's message before the current one. The list may or may not end with the current
 * message (the chat route sends it; a caller holding only the earlier turns does not).
 */
function previousUserText(messages: ReadonlyArray<FollowUpHistoryMessage>, currentText: string): string | null {
  const users = messages.filter((message) => message.role === "user");
  const last = users.at(-1);
  const before = last && userText(last) === currentText ? users.at(-2) : last;
  const text = before ? userText(before) : "";
  return text ? text.slice(0, 400) : null;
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

const AMOUNT_SOL = String.raw`(?:\s+(?:for|with|using)\s+(?<amt>\d+(?:\.\d+)?)\s*sol)?`;
const QUOTE_VERB = String.raw`(?:(?:can|could)\s+(?:you|i)\s+)?(?:(?:get|give|show)\s+(?:me\s+)?(?:a\s+)?quote\s+(?:for|on|of)|preview\s+(?:a\s+)?quote\s+(?:for|on|of)|quote(?:\s+(?:me|for|on))?|price\s+out|swap(?:\s+(?:in|into))?|buy|trade|ape(?:\s+into)?)`;
const ROW_QUOTE_ASK = new RegExp(
  String.raw`^\s*${LEAD}${QUOTE_VERB}\s+(?:(?:the\s+)?(?<word>${ORDINAL_WORD})(?:\s+${ROW_NOUN})?|(?<marker>#\s*|no\.?\s*|number\s+|row\s+|pool\s+|token\s+)(?<num>[1-9]))${ROW_IN_LIST}${AMOUNT_SOL}${TAIL}`,
  "i",
);

const ROW_CHART_ASK = new RegExp(
  String.raw`^\s*${LEAD}(?:chart|graph|plot|price\s+of|(?:show|see|give|open)(?:\s+me)?\s+(?:the\s+|a\s+)?(?:price\s+)?chart\s+(?:of|for))\s+(?:(?:the\s+)?(?<word>${ORDINAL_WORD})(?:\s+${ROW_NOUN})?|(?<marker>#\s*|no\.?\s*|number\s+|row\s+|pool\s+|token\s+)(?<num>[1-9]))${ROW_IN_LIST}${TAIL}`,
  "i",
);

/** "chart the second one", "price of #2": a chart ask on a scan row. */
export function parseScanRowChartAsk(text: string): number | "last" | null {
  if (text.length > 80) return null;
  const groups = ROW_CHART_ASK.exec(text)?.groups;
  if (!groups) return null;
  return (groups.word ? ORDINAL_VALUE[groups.word.toLowerCase()] : Number(groups.num)) ?? null;
}

/** The SOL amount a quote ask names ("for 1 sol"), or null for the preview's default. */
function askedAmountSol(raw: string | undefined): number | null {
  const amount = raw === undefined ? NaN : Number(raw);
  return Number.isFinite(amount) && amount > 0 ? amount : null;
}

/**
 * "quote the second one", "buy #2", "swap the third one for 1 sol": a quote ask on a scan row.
 * A bare digit is never a row here ("quote 2 sol" is an amount).
 */
export function parseScanRowQuoteAsk(text: string): { row: number | "last"; amountSol: number | null } | null {
  if (text.length > 80) return null;
  const groups = ROW_QUOTE_ASK.exec(text)?.groups;
  if (!groups) return null;
  const row = groups.word ? ORDINAL_VALUE[groups.word.toLowerCase()] : Number(groups.num);
  return row === undefined ? null : { row, amountSol: askedAmountSol(groups.amt) };
}

const PRON = String.raw`(?:it|this|that|(?:this|that)\s+one|(?:this|that|the)\s+(?:token|coin|mint))`;
const whole = (body: string) => new RegExp(String.raw`^\s*${LEAD}(?:${body})${TAIL}`, "i");

const TOKEN_HOLDERS_ASK = whole(
  [
    String.raw`who(?:\s+else)?\s+(?:holds|owns|is\s+holding|are\s+holding)\s+${PRON}`,
    String.raw`who\s+are\s+(?:its|the|their)\s+(?:(?:top|biggest|largest|main)\s+)?holders`,
    String.raw`(?:(?:show|list|see|give)(?:\s+me)?\s+|(?:what|how)\s+about\s+)?(?:(?:its|the|their)\s+)?(?:(?:top|biggest|largest)\s+)?holders(?:\s+(?:of|for)\s+${PRON})?`,
    String.raw`how\s+(?:concentrated|distributed)\s+is\s+${PRON}`,
    String.raw`how\s+many\s+holders(?:\s+does\s+${PRON}\s+have)?`,
  ].join("|"),
);
const TOKEN_SAFETY_ASK = whole(
  [
    String.raw`(?:is|are)\s+${PRON}\s+(?:safe|risky|legit|ok|okay|good|bad|a\s+rug(?:\s*pull)?|a\s+scam|a\s+honeypot|rugged|a\s+good\s+buy|worth\s+buying)(?:\s+to\s+(?:buy|trade|hold|ape(?:\s+into)?))?`,
    String.raw`how\s+(?:safe|risky)\s+is\s+${PRON}`,
    String.raw`(?:any|show(?:\s+me)?(?:\s+(?:the|its))?|its|(?:does|did)\s+${PRON}\s+have(?:\s+any)?|how\s+many)\s+(?:red\s+)?flags(?:\s+(?:on|for|with)\s+${PRON})?(?:\s+(?:does|did)\s+${PRON}\s+have)?`,
    String.raw`should\s+i\s+(?:buy|sell|hold|ape(?:\s+into)?|avoid|trust)\s+${PRON}`,
    String.raw`can\s+i\s+trust\s+${PRON}`,
    String.raw`(?:will|could|can)\s+${PRON}\s+rug(?:\s+me)?`,
    String.raw`(?:is|are)\s+(?:the\s+|its\s+)?(?:mint|freeze)(?:\s+(?:and|or)\s+(?:mint|freeze))?\s+authorit(?:y|ies)\s+revoked`,
    String.raw`(?:what|how)\s+about\s+(?:the\s+|its\s+)?(?:(?:mint|freeze)\s+)?authorit(?:y|ies)`,
  ].join("|"),
);
const TOKEN_CHART_ASK = whole(
  [
    String.raw`(?:chart|graph|plot)\s+${PRON}`,
    String.raw`(?:show|see|give|open|pull\s+up)(?:\s+me)?\s+(?:the\s+|a\s+|its\s+)?(?:price\s+)?chart(?:\s+(?:of|for)\s+${PRON})?`,
    String.raw`(?:what(?:'s|’s|\s+is)\s+)?(?:its|the)\s+price`,
    String.raw`(?:(?:what(?:'s|’s|\s+is)\s+)?the\s+)?price\s+of\s+${PRON}`,
    String.raw`how(?:'s|’s|\s+is)\s+${PRON}\s+(?:doing|performing|trading|moving)`,
    String.raw`(?:its\s+)?(?:price\s+)?chart`,
  ].join("|"),
);
const TOKEN_QUOTE_ASK = whole(
  [
    String.raw`${QUOTE_VERB}\s+${PRON}${AMOUNT_SOL}`,
    String.raw`(?:(?:get|give|show)\s+(?:me\s+)?|preview\s+)?(?:a\s+|the\s+)?quote${AMOUNT_SOL}`,
  ].join("|"),
);
const TOKEN_DOSSIER_ASK = whole(
  [
    String.raw`(?:inspect|check(?:\s+out)?|analy[sz]e|audit|open|look\s+(?:at|up|into)|dig\s+into)\s+${PRON}`,
    String.raw`(?:tell\s+me\s+(?:more\s+)?about|(?:what|how)\s+about|more\s+(?:info|details?)\s+(?:on|about))\s+${PRON}`,
  ].join("|"),
);

/**
 * A whole-message ask about "it" (the one token on screen): its holders, its red flags, its chart,
 * a quote, or its dossier again. Returns null for anything longer or naming another subject.
 */
export function parseTokenPronounAsk(text: string): { aspect: TokenAskAspect | "chart"; amountSol: number | null } | null {
  if (text.length > 80) return null;
  if (TOKEN_HOLDERS_ASK.test(text)) return { aspect: "holders", amountSol: null };
  if (TOKEN_SAFETY_ASK.test(text)) return { aspect: "safety", amountSol: null };
  if (TOKEN_CHART_ASK.test(text)) return { aspect: "chart", amountSol: null };
  const quote = TOKEN_QUOTE_ASK.exec(text);
  if (quote) return { aspect: "quote", amountSol: askedAmountSol(quote.groups?.amt) };
  if (TOKEN_DOSSIER_ASK.test(text)) return { aspect: "dossier", amountSol: null };
  return null;
}

const MOVE_DOWN = String.raw`dropped|fell|fallen|lost|dumped|shrank|crashed|went\s+down|drop|loser|loss|dump|decline|fall`;
const MOVE_UP = String.raw`gained|rose|risen|pumped|grew|went\s+up|gain|gainer|pump|rise|winner`;
const MOVE_ANY = String.raw`moved|changed|move|mover|change|swing`;
const SCOUT_MOVE_ASK = whole(
  [
    String.raw`(?:which|what)(?:\s+(?:one|ones|pools?|tokens?|coins?|finding))?(?:\s+of\s+(?:them|those|these))?\s+(?:has\s+|have\s+|had\s+)?(?<verb>${MOVE_DOWN}|${MOVE_UP}|${MOVE_ANY})(?:\s+(?:in\s+)?(?:price|liquidity|value))?\s+(?:the\s+)?most`,
    String.raw`(?:(?:what|which)(?:'s|’s|\s+is|\s+was)\s+)?(?:the\s+)?(?:biggest|largest|top)\s+(?<noun>${MOVE_DOWN}|${MOVE_UP}|${MOVE_ANY})`,
  ].join("|"),
);

/** "which one moved the most?", "what was the biggest drop?": the direction asked, or null. */
export function parseScoutMoveAsk(text: string): ScoutMoveDirection | null {
  if (text.length > 80) return null;
  const groups = SCOUT_MOVE_ASK.exec(text)?.groups;
  const word = (groups?.verb ?? groups?.noun)?.toLowerCase().replace(/\s+/g, " ");
  if (!word) return null;
  if (new RegExp(`^(?:${MOVE_DOWN})$`).test(word)) return "down";
  return new RegExp(`^(?:${MOVE_UP})$`).test(word) ? "up" : "any";
}

const SWAP_AMOUNT_ASK = whole(
  String.raw`(?<pre>(?:make|change|set|switch|bump)\s+(?:it|that|the\s+amount)\s+(?:to\s+)?|(?:what|how)\s+about\s+(?:for\s+|with\s+)?|(?:for|with)\s+|try\s+(?:it\s+)?(?:with\s+)?|same\s+(?:for|with)\s+|(?:re-?)?quote\s+(?:it\s+)?(?:for\s+|with\s+)?)?(?<amt>\d+(?:\.\d+)?)(?:\s*\$?(?<unit>(?!(?:instead|please|pls|then|too)\b)[a-z][a-z0-9]{1,9}))?(?:\s+instead)?`,
);

/**
 * "make it 2 sol", "what about 5?", "and for 10 usdc?": a new amount and nothing else. A bare
 * number needs a lead-in ("make it", "what about"); "2 sol" alone is enough.
 */
export function parseSwapAmountAsk(text: string): { amount: number; unit: string | null } | null {
  if (text.length > 60) return null;
  const groups = SWAP_AMOUNT_ASK.exec(text)?.groups;
  if (!groups || (!groups.pre && !groups.unit)) return null;
  const amount = Number(groups.amt);
  if (!Number.isFinite(amount) || amount <= 0) return null;
  return { amount, unit: groups.unit ? groups.unit.toUpperCase() : null };
}

const RWA_TOP_ISSUER_ASK = whole(
  [
    String.raw`(?:which|what|who)\s+(?:(?:of\s+(?:the|those|these)\s+)?issuers?(?:\s+token)?)\s+(?:is|are|has|have|holds?)\s+(?:the\s+)?(?:biggest|largest|top|most|highest|leading)(?:\s+(?:one|market\s*cap|mcap|share|by\s+market\s*cap|(?:in|by)\s+size))*`,
    String.raw`(?:who|what|which)(?:'s|’s|\s+is)\s+the\s+(?:biggest|largest|top|main|leading)\s+issuer(?:\s+(?:by\s+market\s*cap|token))*`,
    String.raw`(?:the\s+)?(?:biggest|largest|top|main|leading)\s+issuer`,
  ].join("|"),
);

/** "which issuer is biggest?", "who is the top issuer?". */
export function isRwaTopIssuerAsk(text: string): boolean {
  return text.length <= 80 && RWA_TOP_ISSUER_ASK.test(text);
}

const FEE_RECIPIENT_ASK = whole(
  [
    String.raw`who\s+(?:gets|receives|earns|takes|collects|keeps|is\s+paid)\s+(?:it|that|them|those|the\s+(?:fee|fees|money|cut))`,
    String.raw`who\s+(?:does|do)\s+(?:it|that|they|the\s+(?:fee|fees|money))\s+go\s+to`,
    String.raw`where\s+(?:does|do)\s+(?:it|that|they|the\s+(?:fee|fees|money))\s+go`,
    String.raw`how\s+is\s+(?:it|that|the\s+fee)\s+(?:split|shared|divided|distributed)`,
    String.raw`who\s+is\s+(?:it|that)\s+paid\s+to`,
    String.raw`what(?:'s|’s|\s+is)\s+the\s+split`,
  ].join("|"),
);

/** "and who gets it?", "where does it go?": who a fee goes to, with the fee named only by "it". */
export function isFeeRecipientAsk(text: string): boolean {
  return text.length <= 80 && FEE_RECIPIENT_ASK.test(text);
}

/** The chart follow-up for the subject a chart ask points at. */
function chartFollowUp(subject: NonNullable<ReturnType<typeof latestChartSubject>>): ChatFollowUp {
  if (subject.kind === "coin") return { type: "chart_timeframe", coinId: subject.coinId, symbol: subject.symbol };
  const coin = chartCoinForMint(subject.mint);
  return coin ? { type: "chart_timeframe", ...coin } : { type: "token_chart_unlisted", mint: subject.mint };
}

/**
 * The follow-up the server answers alone, or null when the message keeps its usual route.
 *
 * Only asks the router did not place on a card route are read as follow-ups: a referent-less
 * follow-up, plain unrecognised text, and "what about 24h?" (otherwise a name search for "24h").
 * A slash command, a mint, a swap order or a hostile ask is never one. Two asks are also read on
 * a route the router did place, because without the conversation it places them wrongly: a new
 * amount after a swap quote ("make it 2 sol" is otherwise a SOL chart), and a quote ask naming
 * only a row or "it" ("quote it" is otherwise a SOL to USDC quote).
 */
export function resolveChatFollowUp(
  promptText: string,
  intent: ParsedChatIntent,
  messages: ReadonlyArray<FollowUpHistoryMessage>,
): ChatFollowUp | null {
  if (intent.slashCommand) return null;
  const text = promptText.trim();
  if (isHostileOrOffTopic(text)) return null;

  // "make it 2 sol" straight after a swap quote: the same pair, never a price chart.
  const amountAsk = parseSwapAmountAsk(text);
  if (amountAsk && intent.kind !== "meta") {
    const pair = latestHistorySwapPair(messages);
    if (pair && (amountAsk.unit === null || amountAsk.unit === pair.inputSymbol)) {
      return { type: "swap_amount", ...pair, amount: amountAsk.amount };
    }
    // "and for 10 usdc?" after SOL to USDC: the amount is in the other coin, so the pair is read the other way.
    if (pair && amountAsk.unit === pair.outputSymbol) {
      return { type: "swap_amount", inputSymbol: pair.outputSymbol, outputSymbol: pair.inputSymbol, amount: amountAsk.amount };
    }
  }

  const isFollowup = intent.kind === "followup";
  const isPlainUnknown = intent.kind === "unknown" && intent.unknownStyle === null;
  const isNameSearch = intent.kind === "token" && intent.tokenQuery !== null && intent.tokenMint === null;
  // "quote it", "buy the second one": the router reads the verb, with nothing named to swap.
  const isBareOrder = intent.kind === "swap" || (intent.kind === "unknown" && intent.unknownStyle === "unsupported_swap");

  const rowQuote = isFollowup || isPlainUnknown || isBareOrder ? parseScanRowQuoteAsk(text) : null;
  if (rowQuote) {
    const scan = latestHistoryScan(messages);
    if (!scan) return isFollowup ? { type: "unresolved", missing: "scan" } : null;
    if (scan.laterList) return null;
    const index = rowQuote.row === "last" ? scan.mints.length - 1 : rowQuote.row - 1;
    if (index < 0 || index >= scan.mints.length) return { type: "scan_row_missing", row: rowQuote.row, reason: "no_such_row" };
    const mint = scan.mints[index];
    return mint
      ? { type: "scan_row_quote", row: index + 1, mint, amountSol: rowQuote.amountSol }
      : { type: "scan_row_missing", row: index + 1, reason: "no_mint" };
  }
  const pronounQuote = isBareOrder ? parseTokenPronounAsk(text) : null;
  if (pronounQuote?.aspect === "quote") {
    const mint = latestHistoryDossierMint(messages);
    return mint ? { type: "token_ask", aspect: "quote", mint, amountSol: pronounQuote.amountSol } : null;
  }

  if (!isFollowup && !isPlainUnknown && !isNameSearch) return null;

  if (isTimeframeOnlyAsk(text)) {
    const subject = latestChartSubject(messages);
    if (subject) return chartFollowUp(subject);
    // Without an earlier chart "what about 24h?" keeps its name search.
    return isNameSearch ? null : { type: "unresolved", missing: "chart" };
  }
  if (isNameSearch) return null;

  const chartRow = parseScanRowChartAsk(text);
  const row = chartRow ?? parseScanRowAsk(text);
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
    if (!mint) return { type: "scan_row_missing", row: index + 1, reason: "no_mint" };
    return chartRow !== null ? chartFollowUp({ kind: "mint", mint }) : { type: "scan_row", row: index + 1, mint };
  }

  // "who holds it?", "is it safe?", "chart it": the one token on screen, when a dossier is the newest card.
  const pronounAsk = parseTokenPronounAsk(text);
  if (pronounAsk) {
    if (pronounAsk.aspect === "chart") {
      const subject = latestChartSubject(messages);
      const newest = newestCard(messages);
      // "chart it" means the card just above: a list or another card in between leaves it unresolved.
      if (subject && (newest?.cardType === "ChartCard" || newest?.cardType === "TokenDossierCard")) return chartFollowUp(subject);
    } else {
      const mint = latestHistoryDossierMint(messages);
      if (mint) return { type: "token_ask", aspect: pronounAsk.aspect, mint, amountSol: pronounAsk.amountSol };
    }
    // "chart it" straight after a scan: "it" could be any row, and the model has no more to go on.
    // ("inspect that" after a scan keeps the model path, as before.)
    if (pronounAsk.aspect === "chart" && /\b(?:it|this|that)\b/i.test(text) && newestCard(messages)?.cardType === "PoolScanCard") {
      return { type: "unresolved", missing: "row" };
    }
  }

  const moveDirection = parseScoutMoveAsk(text);
  if (moveDirection) {
    const mode = latestHistoryScoutMode(messages);
    if (mode) return { type: "scout_move", mode, direction: moveDirection };
  }

  if (isRwaTopIssuerAsk(text)) {
    const assetId = latestHistoryRwaAssetId(messages);
    if (assetId) return { type: "rwa_top_issuer", assetId };
  }

  // "and who gets it?": "it" is the fee only when the question before this one was about fees.
  if (isFeeRecipientAsk(text)) {
    const before = previousUserText(messages, text);
    if (before && detectChatIntent(before).metaTopic === "payments") return { type: "fee_split" };
  }

  // "inspect that", "is it safe": with nothing said before there is nothing it can refer to.
  if (isFollowup && !messages.some((message) => message.role === "assistant")) return { type: "unresolved", missing: "context" };
  return null;
}

/** Reply when a follow-up has nothing earlier in the chat to point to. No card, no figure. */
export function unresolvedFollowUpReply(missing: "scan" | "chart" | "context" | "row", timeframe = "30d"): string {
  switch (missing) {
    case "scan":
      return 'I can\'t resolve that without a pool scan earlier in this chat, so I won\'t guess. Send /scan pools first, then ask about a row ("the second one", "which has the fewest red flags?"), or send /token <mint> for one token.';
    case "chart":
      return `There is no chart earlier in this chat to change the window on. Send /chart SOL ${timeframe} (or another symbol; windows are 24h, 7d, 30d and 90d).`;
    case "row":
      return 'That could be any row of the scan above, so I won\'t guess. Say which one ("the second one", "chart the first one", "quote the third one"), or send /token <mint> for one token.';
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
