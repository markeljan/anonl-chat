import { RWA_TRACKED_ASSETS } from "@/contracts/coingecko";
import { foldFullWidth, normalizeSwapText, stripThousandsCommas } from "./number-text";
import { isNothingToRoute } from "./nav-asks";
import { USDC_SOLANA_MINT, WRAPPED_SOL_MINT } from "@/contracts/solana";
import { ROOM_SLUGS, type RoomSlug } from "@/contracts/rooms";
import { detectPoolScanMode, type PoolScanMode } from "./pool-scan-card";
import { parsePoolSuperlativeAsk } from "./pool-superlatives";
import { isScoutLogRequest } from "./scout-log-card";
import { SWAP_ASSETS } from "./swap-assets";
import { extractSolanaMint, isValidSolanaMint } from "./token-dossier-card";
import { isExplanatoryAsk } from "./free-text-path";
import { normalizeTokenSearchQuery } from "./token-search-card";
import { isAppAskTopic } from "./app-asks";
import { parseDiscoveryAsk } from "./discovery-asks";
import {
  detectMetaTopic,
  extractTokenSearchName,
  extractTokenFactAskName,
  hasRwaSpecificCue,
  isAdviceSeeking,
  isDemonstrativeFollowup,
  isFreeTextPoolScanRequest,
  isFreeTextScoutRequest,
  isGreetingOrThanks,
  isHostileOrOffTopic,
  isIntransitiveTradeQuestion,
  isNonOrderTradeQuestion,
  isUnresolvableFollowup,
  isUnsupportedActionRequest,
  namedTokenDossierMint,
  parseChartTimeframe,
  tokenTrustAsk,
  prefersChartOverRwa,
  type ChartTimeframe,
  type MetaTopic,
  type UnknownReplyStyle,
} from "./free-text-rules";

export type { MetaTopic, UnknownReplyStyle };

export type ChatIntentKind =
  | "chart"
  | "swap"
  | "rwa"
  | "alpha"
  | "bin"
  | "vault"
  | "launch"
  | "recap"
  | "scan"
  | "token"
  | "scout"
  /** Question about what the agent does, where data comes from, or financial-advice boundaries: text only. */
  | "meta"
  /** Context-dependent follow-up ("and the second one?", "inspect that") without a referent: text only. */
  | "followup"
  /** Nothing in the text matched a command, keyword or known symbol: reply with help, no card. */
  | "unknown";

export interface CitedMessageInput {
  id?: string;
  messageId?: string;
  authorAnonId?: string;
  authorHandle?: string;
  authorWallet?: string;
  sourceType?:
    | "alpha"
    | "coingecko"
    | "fomo"
    | "pump"
    | "stonkfun"
    | "rwa"
    | "news"
    | "tweet"
    | "bin";
  text?: string;
  headline?: string;
  snippet?: string;
  symbol?: string;
}

export interface ParsedChatIntent {
  kind: ChatIntentKind;
  slashCommand: string | null;
  symbol: string;
  coinId: string;
  rwaAssetId: string;
  inputSymbol: string;
  outputSymbol: string;
  suggestedAmount: number;
  timeframe: ChartTimeframe;
  /** True when the user explicitly asked for a timeframe (exact or unsupported). */
  timeframeExplicit: boolean;
  /** Requested timeframe label when unsupported by ChartCard (e.g. "1y", "a year", "6 months"). */
  unsupportedTimeframe: string | null;
  scanMode: PoolScanMode;
  /** Solana mint for the token dossier (`/token <mint>`, "tell me about <mint>"); null when absent. */
  tokenMint: string | null;
  /**
   * Token name or ticker to search (`/token moodeng`, "what about moodeng", "look up $popcat"),
   * sanitized; set only when `kind === "token"` and there is no mint. Answered with candidates,
   * never with a guessed token's dossier.
   */
  tokenQuery: string | null;
  /**
   * `/token <ticker>` (also `/dossier`, `/inspect`) naming a token in the app's own catalog: the
   * canonical ticker. With `tokenMint` set it is that catalog token's pinned mint (BONK, JUP, WIF);
   * with `tokenMint` null it is a native or quote asset (SOL, USDC, USDT) that gets no dossier.
   */
  tokenCatalogTicker: string | null;
  /**
   * Chart asks only: the coin the user named when it is not one the app knows ("price of FOO",
   * "/chart FOO"). The reply then shows no price instead of falling back to SOL. null otherwise.
   */
  unknownSymbol: string | null;
  query: string;
  /** Set only when `kind === "meta"`. */
  metaTopic: MetaTopic | null;
  /** Set only when `kind === "unknown"` for greetings/thanks or bare non-symbol buy/sell asks. */
  unknownStyle: UnknownReplyStyle | null;
  /** Second known ticker when the user asks to compare two coins ("compare wif and bonk"). */
  compareOtherSymbol: string | null;
  /** True when the prompt asks for safety, predictions, or buy/sell advice. */
  adviceSeeking: boolean;
}

/** Plain-language asks for the long-tail pool scanner, e.g. "show me new solana pools". */
const POOL_SCAN_PATTERN =
  /\b(?:(?:new|newest|fresh|latest|recent|trending|hot|top)\s+(?:solana\s+|sol\s+)?(?:pools?|pairs?)|solana\s+(?:pools?|pairs?)|pool\s+scan(?:ner)?|scan\s+(?:the\s+)?(?:pools?|trenches)|long[- ]?tail(?:\s+tokens?)?)\b/i;

const LONG_TAIL_PHRASE = /\blong[- ]?tail(?:\s+tokens?)?\b/gi;
/** "why would a judge care about long tail tokens?", "what is a long tail token?", "what does long tail mean?". */
const ABOUT_LONG_TAIL_QUESTION =
  /^\s*(?:(?:so|but|and|ok(?:ay)?)[,\s]+)?(?:why\b|what(?:'s|\s+is|\s+are)\s+(?:an?\s+|the\s+)?long[- ]?tail(?:\s+tokens?)?\s*\??\s*$|what\s+(?:does|do)\b.*\bmean\b)/i;

export function isPoolScanRequest(text: string): boolean {
  if (!POOL_SCAN_PATTERN.test(text)) return false;
  // "long tail" alone in a why/what question is about the product, not an order for a scan. With
  // another scan phrase beside it ("why no new pools in the long tail scan?") it stays a scan.
  if (ABOUT_LONG_TAIL_QUESTION.test(text) && !POOL_SCAN_PATTERN.test(text.replace(LONG_TAIL_PHRASE, " "))) return false;
  return true;
}

/**
 * Plain-language asks about one token, e.g. "tell me about <mint>" or "inspect <mint>". Generic
 * verbs like "check" or "details" are left out so "check pending balance for <wallet>" stays
 * with the vault; this route also runs after the vault, bin, launch and recap checks.
 */
const TOKEN_DOSSIER_PATTERN =
  /\b(?:tell\s+me\s+(?:more\s+)?about|what(?:'s|\s+is)|info(?:rmation)?\s+(?:on|about|for)|inspect|dossier|look\s*up|lookup|deep[- ]?dive|token|safe|safety|rug(?:pull)?|honeypot|scam|legit|risk|risky|flags?|red\s+flags?|holders?|who\s+holds|top\s+holders?|traders?|top\s+traders?|mint\s+authority|freeze\s+authority|authorit(?:y|ies)|liquidity|pools?|volume|fdv|candles?|recent\s+trades?|analy[sz]e|audit|research|review|gt\s+score|good\s+buy|worth\s+buying|should\s+i\s+(?:buy|sell|hold|ape|invest)|segur[oa]s?|s[ûu]r|fiable)\b/i;

/** A mint-shaped string plus an "about this token" phrase, and no imperative trade or transfer verb. */
export function tokenDossierMint(text: string): string | null {
  const mint = extractSolanaMint(text);
  if (!mint) return null;
  const rest = text.replace(mint, " ");
  if (/\b(swap|swpa|sawp|trade|convert|exchange|blink)\b/i.test(rest)) return null;
  if (!isAdviceSeeking(text) && /\b(buy|sell)\b/i.test(rest)) return null;
  // "send 5 token to <wallet>" is a transfer, not a question about a token.
  if (/\b(send|sends|sending|sent|transfer|transfers|transferring|pay|pays|paying|withdraw|withdrawal|deposit|deposits|depositing|airdrop|tip)\b/i.test(rest)) return null;
  return TOKEN_DOSSIER_PATTERN.test(rest) ? mint : null;
}

export const SYMBOL_TO_COINGECKO_ID: Readonly<Record<string, string>> = {
  SOL: "solana",
  SOLANA: "solana",
  BTC: "bitcoin",
  BITCOIN: "bitcoin",
  ETH: "ethereum",
  ETHEREUM: "ethereum",
  USDC: "usd-coin",
  BONK: "bonk",
  JUP: "jupiter-exchange-solana",
  JUPITER: "jupiter-exchange-solana",
  WIF: "dogwifcoin",
  PYTH: "pyth-network",
  JTO: "jito-governance-token",
  RENDER: "render-token",
  CRCL: "circle-internet-group",
  CIRCLE: "circle-internet-group",
  NVDA: "nvidia",
  NVIDIA: "nvidia",
  TSLA: "tesla",
  TESLA: "tesla",
  SPY: "spdr-s-p-500-etf-trust",
  QQQ: "invesco-qqq-etf",
  XAU: "gold",
  GOLD: "gold",
  ANONL: "anonl",
};

/** Full names and common typos mapped onto canonical keys in SYMBOL_TO_COINGECKO_ID. */
const SYMBOL_ALIASES_AND_TYPOS: Readonly<Record<string, string>> = {
  SOLNA: "SOL",
  BITCION: "BTC",
  ETHERIUM: "ETH",
  DOGWIFHAT: "WIF",
  DOGWIFCOIN: "WIF",
  CIRLCE: "CRCL",
  NVIDA: "NVDA",
  TESAL: "TSLA",
};

const CANONICAL_SYMBOL: Record<string, string> = {
  SOLANA: "SOL",
  BITCOIN: "BTC",
  ETHEREUM: "ETH",
  JUPITER: "JUP",
  CIRCLE: "CRCL",
  NVIDIA: "NVDA",
  TESLA: "TSLA",
  GOLD: "XAU",
};

function lookupKnownSymbol(raw: string): { coinId: string; symbol: string } | null {
  const cleaned = raw.trim().toUpperCase().replace(/^\$/, "");
  if (!cleaned) return null;
  const normalized = SYMBOL_ALIASES_AND_TYPOS[cleaned] ?? cleaned;
  const coinId = SYMBOL_TO_COINGECKO_ID[normalized];
  if (!coinId) return null;
  return { coinId, symbol: CANONICAL_SYMBOL[normalized] ?? normalized };
}

const RWA_ALIAS_MAP: Record<string, string> = {
  circle: "circle-internet-group",
  cirlce: "circle-internet-group",
  "circle-internet-group": "circle-internet-group",
  crcl: "circle-internet-group",
  crclx: "circle-internet-group",
  bcrcl: "circle-internet-group",
  nvidia: "nvidia",
  nvida: "nvidia",
  nvda: "nvidia",
  nvdax: "nvidia",
  tesla: "tesla",
  tesal: "tesla",
  tsla: "tesla",
  tslax: "tesla",
  spy: "spdr-s-p-500-etf-trust",
  spyx: "spdr-s-p-500-etf-trust",
  "s&p 500": "spdr-s-p-500-etf-trust",
  "s&p": "spdr-s-p-500-etf-trust",
  sp500: "spdr-s-p-500-etf-trust",
  "spdr-s-p-500-etf-trust": "spdr-s-p-500-etf-trust",
  qqq: "invesco-qqq-etf",
  nasdaq: "invesco-qqq-etf",
  "invesco-qqq-etf": "invesco-qqq-etf",
  gold: "gold",
  xau: "gold",
  xaut: "gold",
  paxg: "gold",
};

/** Every word the router reads as a tracked RWA asset. */
export const RWA_ALIAS_WORDS: readonly string[] = Object.keys(RWA_ALIAS_MAP);

export function normalizeRoomSlug(room?: string): RoomSlug {
  if (room && (ROOM_SLUGS as readonly string[]).includes(room)) {
    return room as RoomSlug;
  }
  return "solana-trenches";
}

export function resolveCoinGeckoId(raw: string): { coinId: string; symbol: string } {
  const known = lookupKnownSymbol(raw);
  if (known) return known;
  const lower = raw.trim().toLowerCase();
  const rwaMatch = RWA_TRACKED_ASSETS.find(
    (item) =>
      item.id === lower ||
      item.ticker.toLowerCase() === lower ||
      item.name.toLowerCase() === lower,
  );
  if (rwaMatch) {
    return { coinId: rwaMatch.id, symbol: rwaMatch.ticker };
  }
  return { coinId: "solana", symbol: "SOL" };
}

/**
 * The coin for a symbol the server's own tables know (chart symbols, aliases, tracked RWA
 * tickers), or null. Unlike resolveCoinGeckoId it never falls back to Solana.
 */
export function knownChartCoin(raw: string): { coinId: string; symbol: string } | null {
  const known = lookupKnownSymbol(raw);
  if (known) return known;
  const lower = raw.trim().toLowerCase().replace(/^\$/, "");
  const rwa = RWA_TRACKED_ASSETS.find((item) => item.id === lower || item.ticker.toLowerCase() === lower);
  return rwa ? { coinId: rwa.id, symbol: rwa.ticker } : null;
}

export function resolveRwaAssetId(text: string): string {
  return namedRwaAssetId(text) ?? "circle-internet-group";
}

/** The tracked RWA asset a message names, or null when it names none (resolveRwaAssetId then falls back to CRCL). */
export function namedRwaAssetId(text: string): string | null {
  const lower = text.toLowerCase();
  for (const [alias, assetId] of Object.entries(RWA_ALIAS_MAP)) {
    const escaped = alias.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const regex = new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`, "i");
    if (regex.test(lower)) {
      return assetId;
    }
  }
  return null;
}

function canonicalSymbolFor(raw: string): string {
  const upper = raw.trim().replace(/^\$/, "").toUpperCase();
  const normalized = SYMBOL_ALIASES_AND_TYPOS[upper] ?? upper;
  return CANONICAL_SYMBOL[normalized] ?? normalized;
}

function isQuotableOrKnownSymbol(raw: string): boolean {
  const canonical = canonicalSymbolFor(raw);
  if (!canonical) return false;
  return Boolean(SWAP_ASSETS[canonical] || lookupKnownSymbol(raw) !== null);
}

const AMOUNT_OF_SWAP_RE =
  /\b(\d+(?:\.\d+)?)\s*\$?([a-z][a-z0-9]{0,15})\s+(?:worth\s+)?of\s+\$?([a-z][a-z0-9]{0,15})\b/i;

const SWAP_VERB_PREFIX_RE =
  /^.*?\b(?:sw(?:ap|pa)|sawp|trade|blink|convert|buy|sell|exchange|route|quote(?:\s+me)?(?:\s+for)?)\b\s*/i;

interface ParsedAmountQuote {
  inputSymbol: string;
  outputSymbol: string;
  suggestedAmount: number;
  supported: boolean;
}

/**
 * Parse natural-language amount-based quote/conversion asks:
 * - "How much USDC do I get for 2 SOL right now?"
 * - "how many BONK for 1 SOL"
 * - "how much WIF can I get for 50 USDC?"
 * - "what would 0.5 SOL get me in USDC"
 * - "what is 5 SOL worth in USDC?"
 * - "what does 1.5 SOL convert to in BONK?"
 * - "how much $ANONL do I get for 1 SOL?"
 */
function parseAmountQuoteRequest(text: string): ParsedAmountQuote | null {
  // Output-first: "how much/many <OUT> [do/would/can I get] for/with/from <AMT> <IN>"
  const outFirstFor = text.match(
    /\bhow\s+(?:much|many)\s+\$?([a-z][a-z0-9]{0,15})\b(?:\s+(?:do|would|will|can|could|should)\s+(?:i|you|we)\s+(?:get|receive|buy|expect))?\s+(?:for|with|from)\s+(\d+(?:\.\d+)?)\s*\$?([a-z][a-z0-9]{0,15})\b/i,
  );
  if (outFirstFor) {
    const outRaw = outFirstFor[1];
    const inRaw = outFirstFor[3];
    if (!NOT_A_COIN.has(outRaw.toLowerCase()) && isQuotableOrKnownSymbol(inRaw)) {
      return {
        inputSymbol: canonicalSymbolFor(inRaw),
        outputSymbol: canonicalSymbolFor(outRaw),
        suggestedAmount: Math.max(0.01, Number(outFirstFor[2])),
        supported: isQuotableOrKnownSymbol(outRaw),
      };
    }
  }

  // Output-first: "how much/many <OUT> is/would/does <AMT> <IN>"
  const outFirstIs = text.match(
    /\bhow\s+(?:much|many)\s+\$?([a-z][a-z0-9]{0,15})\s+(?:is|are|would|does|will|can)\s+(\d+(?:\.\d+)?)\s*\$?([a-z][a-z0-9]{0,15})\b/i,
  );
  if (outFirstIs) {
    const outRaw = outFirstIs[1];
    const inRaw = outFirstIs[3];
    if (!NOT_A_COIN.has(outRaw.toLowerCase()) && isQuotableOrKnownSymbol(inRaw)) {
      return {
        inputSymbol: canonicalSymbolFor(inRaw),
        outputSymbol: canonicalSymbolFor(outRaw),
        suggestedAmount: Math.max(0.01, Number(outFirstIs[2])),
        supported: isQuotableOrKnownSymbol(outRaw),
      };
    }
  }

  // Output-first: "quote [me] <OUT> for <AMT> <IN>"
  const quoteOutFirst = text.match(
    /\bquote\s+(?:me\s+)?\$?([a-z][a-z0-9]{0,15})\s+for\s+(\d+(?:\.\d+)?)\s*\$?([a-z][a-z0-9]{0,15})\b/i,
  );
  if (quoteOutFirst) {
    const outRaw = quoteOutFirst[1];
    const inRaw = quoteOutFirst[3];
    if (!NOT_A_COIN.has(outRaw.toLowerCase()) && isQuotableOrKnownSymbol(inRaw)) {
      return {
        inputSymbol: canonicalSymbolFor(inRaw),
        outputSymbol: canonicalSymbolFor(outRaw),
        suggestedAmount: Math.max(0.01, Number(quoteOutFirst[2])),
        supported: isQuotableOrKnownSymbol(outRaw),
      };
    }
  }

  // Input-first: "<AMT> <IN> (get me in | worth in | convert to [in] | in) <OUT>"
  const inFirstExplicit = text.match(
    /\b(\d+(?:\.\d+)?)\s*\$?([a-z][a-z0-9]{0,15})\s+(?:(?:would\s+|will\s+|can\s+)?get\s+(?:me|us|you)\s+in|worth\s+in|converts?\s+(?:to|into)\s+in|converts?\s+(?:to|into))\s+\$?([a-z][a-z0-9]{0,15})\b/i,
  );
  if (inFirstExplicit) {
    const inRaw = inFirstExplicit[2];
    const outRaw = inFirstExplicit[3];
    if (isQuotableOrKnownSymbol(inRaw) && !NOT_A_COIN.has(outRaw.toLowerCase())) {
      return {
        inputSymbol: canonicalSymbolFor(inRaw),
        outputSymbol: canonicalSymbolFor(outRaw),
        suggestedAmount: Math.max(0.01, Number(inFirstExplicit[1])),
        supported: isQuotableOrKnownSymbol(outRaw),
      };
    }
  }

  // Input-first: "what/how much is <AMT> <IN> in <OUT>" (requires both sides known so "1 SOL in the morning" never fires)
  const inFirstIn = text.match(
    /\b(?:what(?:'s|’s|\s+is|\s+would)|how\s+much\s+is)\s+(\d+(?:\.\d+)?)\s*\$?([a-z][a-z0-9]{0,15})\s+in\s+\$?([a-z][a-z0-9]{0,15})\b/i,
  );
  if (inFirstIn) {
    const inRaw = inFirstIn[2];
    const outRaw = inFirstIn[3];
    if (isQuotableOrKnownSymbol(inRaw) && isQuotableOrKnownSymbol(outRaw)) {
      return {
        inputSymbol: canonicalSymbolFor(inRaw),
        outputSymbol: canonicalSymbolFor(outRaw),
        suggestedAmount: Math.max(0.01, Number(inFirstIn[1])),
        supported: true,
      };
    }
  }

  return null;
}

export function distinctKnownSymbols(text: string): string[] {
  const seen = new Map<string, string>();
  for (const token of tokenizeWords(text)) {
    const known = lookupKnownSymbol(token);
    if (!known) continue;
    if (!seen.has(known.coinId)) seen.set(known.coinId, known.symbol);
  }
  return [...seen.values()];
}

function hasExplicitFreeTextSwapTarget(text: string): boolean {
  // "swap it for usdc", "quote 1 sol of it": a pronoun is not a target.
  if (extractSwapPair(text).pronounOperand) return false;
  const quoted = parseAmountQuoteRequest(text);
  if (quoted) return quoted.supported;
  const buyWith = text.match(/\bbuy\s+\$?([a-z][a-z0-9]{0,15})\s+with\s+(?:(?:\d+(?:\.\d+)?)\s*)?\$?([a-z][a-z0-9]{0,15})\b/i);
  if (buyWith) {
    return isQuotableOrKnownSymbol(buyWith[1]) && isQuotableOrKnownSymbol(buyWith[2]);
  }
  const amountOf = text.match(AMOUNT_OF_SWAP_RE);
  if (amountOf) {
    return isQuotableOrKnownSymbol(amountOf[2]) && isQuotableOrKnownSymbol(amountOf[3]);
  }
  const operands = text.replace(SWAP_VERB_PREFIX_RE, "");
  if (/\b[a-z][a-z0-9]{0,15}\s*(?:->|\bto\b|\bfor\b|\/|\binto\b)\s*\$?[a-z][a-z0-9]{0,15}\b/i.test(operands)) {
    return true;
  }
  const amountSym = operands.match(/\b\d+(?:\.\d+)?\s*\$?([a-z][a-z0-9]{0,15})\b/i)?.[1];
  if (amountSym && isQuotableOrKnownSymbol(amountSym)) return true;
  const bareSym = text.match(/\b(?:sw(?:ap|pa)|sawp|trade|convert|exchange|buy|sell)\s+(?:some\s+)?\$?([a-z][a-z0-9]{0,15})\b/i)?.[1];
  if (bareSym && isQuotableOrKnownSymbol(bareSym)) return true;
  return false;
}

/**
 * A question that mentions buying or trading and names nothing to swap: no amount ask, and no
 * swap target with a known symbol after the verb. It is routed as if the verb were not a swap cue.
 */
function isTradeQuestionWithoutOrder(text: string): boolean {
  if (!isNonOrderTradeQuestion(text) || parseAmountQuoteRequest(text) !== null) return false;
  const operands = text.replace(SWAP_VERB_PREFIX_RE, "");
  return !(hasExplicitFreeTextSwapTarget(text) && tokenizeWords(operands).some(isQuotableOrKnownSymbol));
}

function extractCompareOtherSymbol(text: string): string | null {
  if (!/\b(?:compare|vs\.?|versus)\b/i.test(text)) return null;
  const seen = new Map<string, string>();
  for (const token of tokenizeWords(text)) {
    const known = lookupKnownSymbol(token);
    if (!known) continue;
    if (!seen.has(known.coinId)) seen.set(known.coinId, known.symbol);
  }
  const symbols = [...seen.values()];
  return symbols.length >= 2 ? symbols[1] : null;
}

/**
 * Words that point at something earlier in the chat. They are never a ticker: "quote 1 sol of it"
 * is not SOL to a coin called IT (seen on anonl.fun on 2026-12-09 as "Swap preview for SOL → IT").
 */
const SWAP_PRONOUNS: ReadonlySet<string> = new Set(["IT", "ITS", "THAT", "THIS", "THEM", "THESE", "THOSE", "ONE", "ONES"]);

export function isSwapPronoun(symbol: string): boolean {
  return SWAP_PRONOUNS.has(symbol.trim().replace(/^\$/, "").toUpperCase());
}

interface ParsedSwapPair {
  inputSymbol: string;
  outputSymbol: string;
  suggestedAmount: number;
}

/**
 * The swap pair a message names. A pronoun on either side ("swap it for usdc", "1 sol of that")
 * names no coin: the pair is then the default one with `pronounOperand` set, and the caller treats
 * the message as an order with nothing named (the conversation may still resolve it, see follow-up.ts).
 */
function extractSwapPair(text: string): ParsedSwapPair & { pronounOperand: boolean } {
  const raw = extractRawSwapPair(text);
  if (!isSwapPronoun(raw.inputSymbol) && !isSwapPronoun(raw.outputSymbol)) return { ...raw, pronounOperand: false };
  return { inputSymbol: "SOL", outputSymbol: "USDC", suggestedAmount: raw.suggestedAmount, pronounOperand: true };
}

function extractRawSwapPair(text: string): ParsedSwapPair {
  // Check natural-language amount-based quote phrases before verb-prefix stripping.
  const quoted = parseAmountQuoteRequest(text);
  if (quoted) {
    return {
      inputSymbol: quoted.inputSymbol,
      outputSymbol: quoted.outputSymbol,
      suggestedAmount: quoted.suggestedAmount,
    };
  }
  // Parse trade operands after the verb so conversational preambles cannot become symbols.
  const operands = text.replace(SWAP_VERB_PREFIX_RE, "");
  const buyWith = text.match(/\bbuy\s+\$?([a-z][a-z0-9]{0,15})\s+with\s+(?:(\d+(?:\.\d+)?)\s*)?\$?([a-z][a-z0-9]{0,15})\b/i);
  if (buyWith) {
    return {
      inputSymbol: canonicalSymbolFor(buyWith[3]),
      outputSymbol: canonicalSymbolFor(buyWith[1]),
      suggestedAmount: Math.max(0.01, Number(buyWith[2] ?? 0.5)),
    };
  }
  const amountOf = text.match(AMOUNT_OF_SWAP_RE);
  if (amountOf) {
    return {
      inputSymbol: canonicalSymbolFor(amountOf[2]),
      outputSymbol: canonicalSymbolFor(amountOf[3]),
      suggestedAmount: Math.max(0.01, Number(amountOf[1])),
    };
  }
  const amountMatch = operands.match(/\b(\d+(?:\.\d+)?)\s*\$?([a-z][a-z0-9]{0,15})\b/i);
  const pairMatch = operands.match(
    /\b([a-z][a-z0-9]{0,15})\s*(?:->|\bto\b|\bfor\b|\/|\binto\b)\s*\$?([a-z][a-z0-9]{0,15})\b/i,
  );

  const suggestedAmount = amountMatch ? Math.max(0.01, Number(amountMatch[1])) : 0.5;
  if (pairMatch) {
    return {
      inputSymbol: canonicalSymbolFor(pairMatch[1]),
      outputSymbol: canonicalSymbolFor(pairMatch[2]),
      suggestedAmount,
    };
  }
  // "/swap 0.5 SOL TSLA": an amount and two listed coins with no "to" between them. The second is the output.
  const bare = operands.match(/^\s*(\d+(?:\.\d+)?)\s*\$?([a-z][a-z0-9]{0,15})\s+\$?([a-z][a-z0-9]{0,15})\s*[?.!]*\s*$/i);
  if (bare && isQuotableOrKnownSymbol(bare[2]) && isQuotableOrKnownSymbol(bare[3]) && canonicalSymbolFor(bare[2]) !== canonicalSymbolFor(bare[3])) {
    return { inputSymbol: canonicalSymbolFor(bare[2]), outputSymbol: canonicalSymbolFor(bare[3]), suggestedAmount };
  }
  if (amountMatch) {
    const inSym = canonicalSymbolFor(amountMatch[2]);
    return {
      inputSymbol: inSym,
      outputSymbol: inSym === "USDC" ? "SOL" : "USDC",
      suggestedAmount,
    };
  }
  const singleSymbol = text.match(/^\s*\/(?:swap|trade|blink)\s+\$?([a-z][a-z0-9]{0,15})\s*$/i)?.[1].toUpperCase();
  if (singleSymbol && singleSymbol !== "BLINK") {
    return { inputSymbol: singleSymbol === "SOL" ? "USDC" : "SOL", outputSymbol: singleSymbol, suggestedAmount };
  }
  const bareBuy = text.match(/\bbuy\s+(?:some\s+)?\$?([a-z][a-z0-9]{0,15})\b/i)?.[1].toUpperCase();
  if (bareBuy && isQuotableOrKnownSymbol(bareBuy)) {
    const outSym = canonicalSymbolFor(bareBuy);
    return { inputSymbol: outSym === "SOL" ? "USDC" : "SOL", outputSymbol: outSym, suggestedAmount };
  }
  const bareSell = text.match(/\bsell\s+(?:some\s+)?\$?([a-z][a-z0-9]{0,15})\b/i)?.[1].toUpperCase();
  if (bareSell && isQuotableOrKnownSymbol(bareSell)) {
    const inSym = canonicalSymbolFor(bareSell);
    return { inputSymbol: inSym, outputSymbol: inSym === "USDC" ? "SOL" : "USDC", suggestedAmount };
  }
  if (/\bcrcl|circle\b/i.test(text)) {
    return { inputSymbol: "USDC", outputSymbol: "CRCL", suggestedAmount: 50 };
  }
  if (/\banonl\b/i.test(text)) {
    return { inputSymbol: "SOL", outputSymbol: "ANONL", suggestedAmount: 0.5 };
  }
  return { inputSymbol: "SOL", outputSymbol: "USDC", suggestedAmount: 0.5 };
}

function tokenizeWords(text: string): string[] {
  // Domain mentions ("AnOnL.fun") name the site, not the $ANONL token ticker.
  const scrubbed = text.replace(/(?<!\$)\banonl\.fun\b/gi, " ");
  return scrubbed
    .split(/[\s,!?¿¡().:;"[\]{}]+/)
    .map((t) => t.replace(/^['"‘’“”$]+|['"‘’“”]+$/g, "").replace(/(?:'|’)s$/i, "").trim())
    .filter(Boolean);
}

function namesKnownSymbol(text: string): boolean {
  return tokenizeWords(text).some((token) => lookupKnownSymbol(token) !== null);
}

/** Words that can follow "price of" / "how much is" or precede "price"/"chart" without naming a coin. */
const NOT_A_COIN = new Set([
  "the", "a", "an", "this", "that", "it", "my", "our", "your",
  "coin", "token", "tokens", "crypto", "market", "today", "now",
  "current", "live", "spot", "average", "price", "chart", "graph",
  "pool", "pools", "pair", "pairs", "stock", "stocks", "share", "shares",
  "gas", "floor", "new", "any", "some", "all", "everything", "nothing",
  "one", "what", "whats", "how", "much", "many", "is", "are", "show", "me", "give",
  "get", "check", "see", "view", "open", "display", "latest", "recent",
  "real", "true", "fair", "good", "best", "top", "hot", "trending", "risky",
  "day", "days", "week", "weeks", "month", "months", "year", "years", "hour", "hours",
  "daily", "weekly", "monthly", "quarterly", "yearly", "annual", "hourly", "intraday",
  "ytd", "time", "full", "max", "historical", "past", "last", "next",
  "el", "la", "le", "les", "un", "une", "una",
]);
const TIMEFRAME_WORD = /^(?:24h|1d|7d|14d|30d|90d|1w|2w|1mo|3mo|6mo|1y|1yr|2y|5y|1h|4h|6h|12h)$/i;

/**
 * The subject of "how is ZZZQQQ doing today" or "what's up with $FOO" when it is typed as a ticker:
 * a leading `$`, or three or more characters all in capitals. A plain word ("how is everyone
 * doing") is not a ticker, so those asks keep their route.
 */
function statusAskTicker(text: string): string | undefined {
  const raw =
    text.match(/\bhow(?:'s|’s|\s+is|\s+has|\s+was)\s+(\$?[A-Za-z][A-Za-z0-9]{1,15})\s+(?:doing|performing|trading|looking|moving|holding\s+up|been\s+(?:doing|performing|trading))\b/i)?.[1] ??
    text.match(/\bwhat(?:'s|’s|\s+is)\s+(?:up|happening|going\s+on)\s+with\s+(\$?[A-Za-z][A-Za-z0-9]{1,15})\b/i)?.[1];
  if (!raw) return undefined;
  const name = raw.replace(/^\$/, "");
  const typedAsTicker = raw.startsWith("$") || (name.length >= 3 && /[A-Z]/.test(name) && name === name.toUpperCase());
  return typedAsTicker ? name : undefined;
}

/**
 * The coin a chart or price ask names when the app does not know it: "/chart FOO", "/price FOO",
 * "price of FOO", "chart for $FOO", "how much is FOO", "FOO price", "FOO chart", a bare "$FOO", or
 * a status ask typed as a ticker ("how is FOO doing today"). null when no coin is named or it is known.
 */
export function unknownChartSymbol(text: string): string | null {
  // "/chart биткоин", "/chart ビットコイン": an argument in another script names no coin this app can chart. Quoted as typed.
  const otherScript = text.match(/^\s*\/(?:chart|price)\s+\$?([\p{L}\p{N}]{1,24})(?=\s|$)/u)?.[1];
  if (otherScript && /[^\x00-\x7F]/.test(otherScript)) return otherScript;
  const named =
    text.match(/^\s*\/(?:chart|price)\s+\$?([A-Za-z][A-Za-z0-9]{1,15})\b/i)?.[1] ??
    text.match(/\b(?:price|prcie|chart|chrat|graph|sparkline|precio|prix)\s+(?:of|for|on|de|du|pour)\s+\$?([A-Za-z][A-Za-z0-9]{1,15})\b/i)?.[1] ??
    text.match(/\bhow\s+much\s+is\s+\$?([A-Za-z][A-Za-z0-9]{1,15})\b/i)?.[1] ??
    text.match(/\bwhat(?:'s|’s|\s+is)\s+\$?([A-Za-z][A-Za-z0-9]{1,15})(?:['’]s)?\s+(?:price|prcie|chart|chrat|trading\s+at)\b/i)?.[1] ??
    text.match(/^\s*\$?([A-Za-z][A-Za-z0-9]{1,15})(?:['’]s)?\s+(?:price|prcie|chart|chrat|graph|sparkline|24h|7d|30d|90d)\b/i)?.[1] ??
    text.match(/\b(?:show|see|open|view|get|check)\s+(?:me\s+)?(?:the\s+|a\s+)?\$?([A-Za-z][A-Za-z0-9]{1,15})\s+(?:price|prcie|chart|chrat|graph)\b/i)?.[1] ??
    text.match(/(?:^|\s)\$([A-Za-z][A-Za-z0-9]{1,15})\b/)?.[1] ??
    statusAskTicker(text);
  if (!named || NOT_A_COIN.has(named.toLowerCase()) || TIMEFRAME_WORD.test(named)) return null;
  if (lookupKnownSymbol(named) !== null) return null;
  const resolved = resolveCoinGeckoId(named);
  // resolveCoinGeckoId falls back to Solana for anything it does not know.
  if (resolved.coinId !== "solana" || /^(?:sol|solana|solna)$/i.test(named)) return null;
  return named.toUpperCase();
}

function extractSymbolHint(text: string, room: RoomSlug): { coinId: string; symbol: string } {
  const tokens = tokenizeWords(text.replace(/^\s*\/\w+\s*/i, ""));

  for (const token of tokens) {
    const known = lookupKnownSymbol(token);
    if (known) return known;
  }

  if (room === "rwa-stocks") {
    return { coinId: "circle-internet-group", symbol: "CRCL" };
  }
  return { coinId: "solana", symbol: "SOL" };
}

/** Native and quote assets: a long-tail token dossier says little about them, so none is built. */
const NO_DOSSIER_MINTS: ReadonlySet<string> = new Set([WRAPPED_SOL_MINT, USDC_SOLANA_MINT]);
/** Quote stablecoins outside the swap catalog that `/token` answers the same way as USDC. */
const NO_DOSSIER_TICKERS: Readonly<Record<string, string>> = { USDT: "USDT", TETHER: "USDT" };

/**
 * `/token <ticker>` naming a token in the app's own swap catalog (or one of its aliases): the
 * catalog's pinned mint, or `mint: null` for a native or quote asset (SOL, USDC, USDT). null when
 * the argument is anything else, so names keep the name search.
 */
export function slashTokenCatalogPick(text: string): { ticker: string; mint: string | null } | null {
  const arg = text.replace(/^\s*\/\w+/, " ").trim();
  if (!arg) return null;
  const quote = NO_DOSSIER_TICKERS[arg.toUpperCase().replace(/^\$/, "")];
  if (quote) return { ticker: quote, mint: null };
  const known = lookupKnownSymbol(arg);
  if (!known || !Object.prototype.hasOwnProperty.call(SWAP_ASSETS, known.symbol)) return null;
  const mint = SWAP_ASSETS[known.symbol].mint;
  return { ticker: known.symbol, mint: NO_DOSSIER_MINTS.has(mint) ? null : mint };
}

/** `/token <name>`: the sanitized name, unless it is a catalog ticker (those use the catalog mint). */
function slashTokenSearchQuery(text: string): string | null {
  const arg = text.replace(/^\s*\/\w+/, " ").trim();
  if (!arg || slashTokenCatalogPick(text)) return null;
  return normalizeTokenSearchQuery(arg);
}

/** Free-text lookup asks naming a coin the chart router does not know ("what about moodeng"). */
function freeTextTokenSearchQuery(text: string): string | null {
  const name = extractTokenSearchName(text) ?? extractTokenFactAskName(text);
  if (!name || extractSolanaMint(name)) return null;
  if (name.split(/\s+/).some((word) => lookupKnownSymbol(word) !== null)) return null;
  if (namesRwaAsset(name)) return null;
  return normalizeTokenSearchQuery(name);
}

/** "gold", "tesla", "s&p 500": tracked RWA assets keep their RWA answers. */
function namesRwaAsset(name: string): boolean {
  const lower = name.toLowerCase().replace(/^\$/, "");
  return Object.prototype.hasOwnProperty.call(RWA_ALIAS_MAP, lower) || RWA_TRACKED_ASSETS.some((a) => a.id === lower || a.ticker.toLowerCase() === lower || a.name.toLowerCase() === lower);
}

/** A free-text ask for a named token's facts ("is moodeng safe", "popcat holders") routed to a name search. */
export function isTokenFactAsk(text: string): boolean {
  return extractTokenSearchName(text) === null && extractTokenFactAskName(text) !== null;
}

/** A long explanation ask ("... can you explain how I would ..."): a coin named in passing is not its subject. */
const LONG_EXPLANATION_MIN_CHARS = 200;
function isLongExplanationAsk(text: string): boolean {
  return text.length >= LONG_EXPLANATION_MIN_CHARS && isExplanatoryAsk(text);
}

/**
 * "which pool is newest", "what are the freshest pools", "which pool has the most liquidity": a
 * superlative asked of the pool list is the scan (seen on anonl.fun on 2026-12-11: "which pool is
 * newest right now" waited 6.2 s for the model and got "took too long"). An ask the discovery
 * rules already answer with the scan and a line on what the list is ("what's the newest token",
 * "what just launched") keeps that reply.
 */
function isPoolSuperlativeScanAsk(text: string): boolean {
  return parsePoolSuperlativeAsk(text) !== null && parseDiscoveryAsk(text) === null;
}

/**
 * True when a message is a scan ask only because it is a superlative about the pool list: none of
 * the older scan rules reads it. follow-up.ts uses this so that "which pool is newest?" after a
 * card keeps the follow-up it had before it was a scan ask (the scan above, ordered).
 */
export function isSuperlativeOnlyScanAsk(text: string): boolean {
  const lower = text.toLowerCase();
  return isPoolSuperlativeScanAsk(text) && !isPoolScanRequest(lower) && !isFreeTextPoolScanRequest(lower);
}

/**
 * Command names that had no free-text reading of their own as a single word ("alpha", "vault",
 * "launch", "recap", "rwa", "board" and "help" already have one and keep it).
 */
const BARE_COMMAND_WORD = /^(scan|scout|token|chart|bin)[\s!.?]*$/i;

export function detectChatIntent(
  promptText: string,
  roomInput?: string,
  citedMessages?: CitedMessageInput[],
): ParsedChatIntent {
  // "1,000" and "10,000.50" are 1000 and 10000.50: a thousands comma is never part of another number.
  // "quote me a price for sol" asks for a price, not a swap of a coin called PRICE.
  const text = normalizeSwapText(stripThousandsCommas(foldFullWidth(promptText.trim()))).replace(/^\s*((?:please\s+|can\s+you\s+|could\s+you\s+)?)quote\s+(?:me\s+)?(?:a\s+|the\s+)?price\s+(?:for|of|on)\s+/i, "$1price of ");
  // "SCAN", "Scout", "token": a command's own name with no slash, in any case, is that command.
  const bareCommand = BARE_COMMAND_WORD.exec(text);
  if (bareCommand) return detectChatIntent(`/${bareCommand[1].toLowerCase()}`, roomInput, citedMessages);
  const lower = text.toLowerCase();
  const room = normalizeRoomSlug(roomInput);
  const slashMatch = lower.match(/^\/([a-z0-9_-]+)/);
  const slashCommand = slashMatch ? `/${slashMatch[1]}` : null;

  let kind: ChatIntentKind | null = null;
  let metaTopic: MetaTopic | null = null;
  let unknownStyle: UnknownReplyStyle | null = null;
  let resolvedNamedMint: string | null = null;
  let freeTextSearch: string | null = null;
  // "is wif a scam", "can i trust bonk": a verdict is asked for, as with "is wif safe".
  const adviceSeeking = !slashCommand && (isAdviceSeeking(text) || tokenTrustAsk(text) !== null);
  const compareOtherSymbol = !slashCommand ? extractCompareOtherSymbol(text) : null;

  if (slashCommand) {
    switch (slashCommand) {
      case "/chart":
      case "/price":
        kind = "chart";
        break;
      case "/swap":
      case "/blink":
      case "/trade":
        kind = "swap";
        break;
      case "/rwa":
      case "/stocks":
      case "/crcl":
        kind = "rwa";
        break;
      case "/alpha":
      case "/news":
      case "/tweet":
        kind = "alpha";
        break;
      case "/bin":
      case "/drop":
      case "/verify":
        kind = "bin";
        break;
      case "/vault":
      case "/shield":
      case "/ct":
      case "/confidential":
        kind = "vault";
        break;
      case "/launch":
      case "/stonkfun":
        kind = "launch";
        break;
      case "/recap":
      case "/pnl":
        kind = "recap";
        break;
      case "/scan":
      case "/pools":
      case "/trenches":
        kind = "scan";
        break;
      case "/token":
      case "/dossier":
      case "/inspect":
        kind = "token";
        break;
      case "/scout":
        kind = "scout";
        break;
      case "/board":
        // The Board how-to in words: reading, tags, filters, posting and review.
        kind = "meta";
        metaTopic = "board_how_to";
        break;
      case "/commands":
        kind = "meta";
        metaTopic = "commands";
        break;
      default:
        break;
    }
  }

  if (!kind && !slashCommand) {
    const hasCited = Boolean(citedMessages && citedMessages.length > 0);
    if (isHostileOrOffTopic(text)) {
      // Prompt injections and off-topic asks always get the plain help reply, never a card.
      kind = "unknown";
    } else if (isValidSolanaMint(text)) {
      // A message that is only a mint address is `/token <mint>`.
      kind = "token";
    } else if (isGreetingOrThanks(text)) {
      // Keeps kind "unknown" (existing assertion on "hello there"), with a friendly reply naming two commands.
      kind = "unknown";
      unknownStyle = "greeting";
    } else if (isNothingToRoute(text)) {
      // "👍", "1", "/": nothing to read, so the short pointer at once instead of a wait for the model.
      kind = "unknown";
      unknownStyle = "no_content";
    } else if ((metaTopic = detectMetaTopic(text)) !== null) {
      kind = "meta";
    } else if (
      /\b(confidential|shield|shielded|vault|token-2022 ct|pending balance|anon tip)\b/i.test(
        lower,
      )
    ) {
      kind = "vault";
    } else if (
      /\b(raw bin|quarantine|arweave|cid|encrypted drop|sandbox audit|moderator)\b/i.test(
        lower,
      )
    ) {
      kind = "bin";
    } else if (
      (!/\bpools?\b/i.test(lower) && /\b(launch|stonkfun|bonding curve|deploy token|token launch)\b/i.test(lower)) ||
      /\b(stonkfun|bonding curve|deploy token|token launch)\b/i.test(lower)
    ) {
      kind = "launch";
    } else if (isScoutLogRequest(lower) || isFreeTextScoutRequest(lower)) {
      kind = "scout";
    } else if (/\b(recap|realized pnl|tx receipt|explorer|filled)\b/i.test(lower)) {
      kind = "recap";
    } else if (tokenDossierMint(text)) {
      // A mint plus dossier/safety/holder/authority phrasing: after the specific routes above, before
      // swap, RWA, alpha and chart keywords.
      kind = "token";
    } else if ((resolvedNamedMint = namedTokenDossierMint(text)) !== null) {
      kind = "token";
    } else if (!hasCited && !extractSolanaMint(text) && !namesKnownSymbol(text) && isDemonstrativeFollowup(text)) {
      // Demonstrative context referents ("which of these pools would you avoid", "the third pool")
      // never fall into a fresh pool scan.
      kind = "followup";
    } else if (
      /\b(circle|cirlce|crcl|nvidia|nvida|nvda|tesla|tesal|tsla|spy|qqq|gold|xau)\b/i.test(lower) &&
      prefersChartOverRwa(lower)
    ) {
      // An explicit timeframe/chart ask on a tracked RWA ticker ("nvda 30d", "nvda 30-day", "tsla chart 7d") opens the chart.
      kind = "chart";
    } else if (
      !adviceSeeking &&
      !isUnsupportedActionRequest(text) &&
      !(isTradeQuestionWithoutOrder(text) && !hasCited) &&
      (parseAmountQuoteRequest(text) !== null ||
        /\b(sw(?:ap|pa)|sawp|convert|exchange|buy|sell)\b/i.test(lower) ||
        (/\btrade\b/i.test(lower) &&
          !isIntransitiveTradeQuestion(text) &&
          !(hasRwaSpecificCue(text) && !hasExplicitFreeTextSwapTarget(text))) ||
        (/\bquote\b/i.test(lower) && hasExplicitFreeTextSwapTarget(text)) ||
        /\b\d+(?:\.\d+)?\s*\$?[a-z][a-z0-9]{0,15}\s+worth\s+of\s+\$?[a-z][a-z0-9]{0,15}\b/i.test(lower))
    ) {
      const candidatePair = extractSwapPair(text);
      const mentioned = distinctKnownSymbols(text);
      const pairCoversMentioned =
        mentioned.length < 2 ||
        (mentioned.every((sym) => sym === candidatePair.inputSymbol || sym === candidatePair.outputSymbol) &&
          candidatePair.inputSymbol !== candidatePair.outputSymbol);
      if ((hasExplicitFreeTextSwapTarget(text) && pairCoversMentioned) || hasCited) {
        kind = "swap";
      } else {
        // Bare non-symbol or ambiguous multi-symbol buy/sell phrases get a text reply, no card.
        kind = "unknown";
        unknownStyle = "unsupported_swap";
      }
    } else if (
      /\b(rwas?|real[- ]world\s+assets?|nyse|tokeni[sz]ed\s+(?:stocks?|equit(?:y|ies)|shares?|gold|etfs?)|equit(?:y|ies)|xstocks?|circle|cirlce|crcl|crclx|nvidia|nvida|nvda|nvdax|tesla|tesal|tsla|tslax|spy|spyx|s&p\s*500|sp500|qqq|nasdaq|gold|xau|xaut|paxg)\b/i.test(
        lower,
      )
    ) {
      kind = "rwa";
    } else if (
      (!adviceSeeking && /\b(blink|jupiter|route|quote)\b/i.test(lower)) ||
      hasCited
    ) {
      kind = "swap";
    } else if (
      /\b(news|tweet|alpha|sentiment|conviction|narrative|headline)\b/i.test(lower)
    ) {
      kind = "alpha";
    } else if ((freeTextSearch = freeTextTokenSearchQuery(text)) !== null) {
      // "what about moodeng", "look up $popcat": candidates by name, after the swap, RWA and alpha
      // routes and before the chart's unknown-coin answer.
      kind = "token";
    } else if (
      !isUnsupportedActionRequest(text) &&
      (unknownChartSymbol(text) !== null ||
        (/\b(ch(?:ar|ra)t|pr(?:ic|ci)e|precio|prix|sparkline|graph|trend|market cap|trading at)\b/i.test(lower) &&
          namesKnownSymbol(text)))
    ) {
      kind = "chart";
    } else if (isPoolScanRequest(lower) || isFreeTextPoolScanRequest(lower) || isPoolSuperlativeScanAsk(text)) {
      // Plain-language pool scan after explicit swap, RWA, alpha and chart asks.
      kind = "scan";
    } else if (isUnsupportedActionRequest(text)) {
      // Staking, gas fees, bridging, or direct wallet sends mentioning a coin fall back honestly.
      kind = "unknown";
    } else if (namesKnownSymbol(text) && !isLongExplanationAsk(text)) {
      // A known coin mention such as "SOL", "bonk 30d", "tell me about bonk", or "should I buy bonk?".
      // A long how-to question that only mentions a coin in passing is not a price ask.
      kind = "chart";
    } else if (isUnresolvableFollowup(text)) {
      kind = "followup";
    }
  }

  // An unknown slash command or unrecognised free text gets a help reply, not a room's default card.
  if (!kind) kind = "unknown";

  const { coinId, symbol } = extractSymbolHint(text, room);
  const rwaAssetId = resolveRwaAssetId(text);
  const { inputSymbol, outputSymbol, suggestedAmount, pronounOperand } = extractSwapPair(text);
  // "quote 1 sol of it": an order whose coin is a pronoun names nothing to swap, so it never
  // becomes a default SOL to USDC quote. With cited sources the swap is for those, as before.
  if (kind === "swap" && pronounOperand && !slashCommand && !(citedMessages && citedMessages.length > 0)) {
    kind = "unknown";
    unknownStyle = "unsupported_swap";
  }
  const parsedTimeframe = parseChartTimeframe(text);
  const catalogPick = kind === "token" && slashCommand ? slashTokenCatalogPick(text) : null;
  const tokenMint =
    kind === "token" ? (extractSolanaMint(text.replace(/^\s*\/\w+/, " ")) ?? resolvedNamedMint ?? catalogPick?.mint ?? null) : null;

  return {
    kind,
    slashCommand,
    symbol,
    coinId,
    rwaAssetId,
    inputSymbol,
    outputSymbol,
    suggestedAmount,
    timeframe: parsedTimeframe.timeframe,
    timeframeExplicit: parsedTimeframe.explicit,
    unsupportedTimeframe: parsedTimeframe.unsupportedRequested,
    scanMode: /\bhottest\b/i.test(text) ? "trending" : detectPoolScanMode(text),
    tokenMint,
    tokenQuery:
      kind === "token" && !tokenMint ? (slashCommand ? slashTokenSearchQuery(text) : freeTextSearch) : null,
    tokenCatalogTicker: catalogPick?.ticker ?? null,
    unknownSymbol: kind === "chart" ? unknownChartSymbol(text) : null,
    query: text,
    metaTopic,
    unknownStyle,
    compareOtherSymbol: kind === "chart" ? compareOtherSymbol : null,
    // "is my wallet safe?" is a question about the app, not a buy or sell ask: no advice line is added.
    adviceSeeking: (kind === "unknown" && isHostileOrOffTopic(text)) || (kind === "meta" && isAppAskTopic(metaTopic)) ? false : adviceSeeking,
  };
}
