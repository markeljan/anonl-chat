import { RWA_TRACKED_ASSETS } from "@/contracts/coingecko";
import { ROOM_SLUGS, type RoomSlug } from "@/contracts/rooms";
import { detectPoolScanMode, type PoolScanMode } from "./pool-scan-card";
import { isScoutLogRequest } from "./scout-log-card";
import { SWAP_ASSETS } from "./swap-assets";
import { extractSolanaMint } from "./token-dossier-card";
import {
  detectMetaTopic,
  isAdviceSeeking,
  isDemonstrativeFollowup,
  isFreeTextPoolScanRequest,
  isFreeTextScoutRequest,
  isGreetingOrThanks,
  isHostileOrOffTopic,
  isUnresolvableFollowup,
  namedTokenDossierMint,
  prefersChartOverRwa,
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
  timeframe: "24h" | "7d" | "30d" | "90d";
  scanMode: PoolScanMode;
  /** Solana mint for the token dossier (`/token <mint>`, "tell me about <mint>"); null when absent. */
  tokenMint: string | null;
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

export function isPoolScanRequest(text: string): boolean {
  return POOL_SCAN_PATTERN.test(text);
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

const SYMBOL_TO_COINGECKO_ID: Record<string, string> = {
  SOL: "solana",
  SOLANA: "solana",
  SOLNA: "solana",
  BTC: "bitcoin",
  BITCOIN: "bitcoin",
  BITCION: "bitcoin",
  ETH: "ethereum",
  ETHEREUM: "ethereum",
  ETHERIUM: "ethereum",
  USDC: "usd-coin",
  BONK: "bonk",
  JUP: "jupiter-exchange-solana",
  JUPITER: "jupiter-exchange-solana",
  WIF: "dogwifcoin",
  DOGWIFHAT: "dogwifcoin",
  DOGWIFCOIN: "dogwifcoin",
  PYTH: "pyth-network",
  JTO: "jito-governance-token",
  RENDER: "render-token",
  CRCL: "circle-internet-group",
  CIRCLE: "circle-internet-group",
  CIRLCE: "circle-internet-group",
  NVDA: "nvidia",
  NVIDIA: "nvidia",
  NVIDA: "nvidia",
  TSLA: "tesla",
  TESLA: "tesla",
  TESAL: "tesla",
  SPY: "spdr-s-p-500-etf-trust",
  QQQ: "invesco-qqq-etf",
  XAU: "gold",
  GOLD: "gold",
  ANONL: "anonl",
};

const CANONICAL_SYMBOL: Record<string, string> = {
  SOLANA: "SOL",
  SOLNA: "SOL",
  BITCOIN: "BTC",
  BITCION: "BTC",
  ETHEREUM: "ETH",
  ETHERIUM: "ETH",
  JUPITER: "JUP",
  DOGWIFHAT: "WIF",
  DOGWIFCOIN: "WIF",
  CIRCLE: "CRCL",
  CIRLCE: "CRCL",
  NVIDIA: "NVDA",
  NVIDA: "NVDA",
  TESLA: "TSLA",
  TESAL: "TSLA",
  GOLD: "XAU",
};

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

export function normalizeRoomSlug(room?: string): RoomSlug {
  if (room && (ROOM_SLUGS as readonly string[]).includes(room)) {
    return room as RoomSlug;
  }
  return "solana-trenches";
}

export function resolveCoinGeckoId(raw: string): { coinId: string; symbol: string } {
  const cleaned = raw.trim().toUpperCase().replace(/^\$/, "");
  if (cleaned && SYMBOL_TO_COINGECKO_ID[cleaned]) {
    return { coinId: SYMBOL_TO_COINGECKO_ID[cleaned], symbol: CANONICAL_SYMBOL[cleaned] ?? cleaned };
  }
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

export function resolveRwaAssetId(text: string): string {
  const lower = text.toLowerCase();
  for (const [alias, assetId] of Object.entries(RWA_ALIAS_MAP)) {
    const escaped = alias.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const regex = new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`, "i");
    if (regex.test(lower)) {
      return assetId;
    }
  }
  return "circle-internet-group";
}

function extractTimeframe(text: string): "24h" | "7d" | "30d" | "90d" {
  const lower = text.toLowerCase();
  if (/\b90d\b|3\s*months?|last\s+90\s+days|quarter/.test(lower)) return "90d";
  if (/\b30d\b|1\s*month|past\s+month|this\s+month|last\s+30\s+days|monthly/.test(lower)) return "30d";
  if (/\b24h\b|\b1d\b|today|intraday|past\s+day|last\s+24\s+hours/.test(lower)) return "24h";
  return "7d";
}

function isQuotableOrKnownSymbol(raw: string): boolean {
  const upper = raw.trim().replace(/^\$/, "").toUpperCase();
  if (!upper) return false;
  const canonical = CANONICAL_SYMBOL[upper] ?? upper;
  return Boolean(SWAP_ASSETS[canonical] || SYMBOL_TO_COINGECKO_ID[upper] || SYMBOL_TO_COINGECKO_ID[canonical]);
}

function hasExplicitFreeTextSwapTarget(text: string): boolean {
  const operands = text.replace(/^.*?\b(?:sw(?:ap|pa)|sawp|trade|blink|convert|buy|sell|exchange|route)\b\s*/i, "");
  if (/\bbuy\s+\$?[a-z][a-z0-9]{0,15}\s+with\s+(?:(?:\d+(?:\.\d+)?)\s*)?\$?[a-z][a-z0-9]{0,15}\b/i.test(text)) {
    return true;
  }
  if (/\b[a-z][a-z0-9]{0,15}\s*(?:->|\bto\b|\bfor\b|\/|\binto\b)\s*\$?[a-z][a-z0-9]{0,15}\b/i.test(operands)) {
    return true;
  }
  const amountSym = operands.match(/\b\d+(?:\.\d+)?\s*\$?([a-z][a-z0-9]{0,15})\b/i)?.[1];
  if (amountSym && isQuotableOrKnownSymbol(amountSym)) return true;
  const bareSym = text.match(/\b(?:sw(?:ap|pa)|sawp|trade|convert|exchange|buy|sell)\s+(?:some\s+)?\$?([a-z][a-z0-9]{0,15})\b/i)?.[1];
  if (bareSym && isQuotableOrKnownSymbol(bareSym)) return true;
  return false;
}

function extractCompareOtherSymbol(text: string): string | null {
  if (!/\b(?:compare|vs\.?|versus)\b/i.test(text)) return null;
  const seen = new Map<string, string>();
  for (const token of tokenizeWords(text)) {
    const clean = token.toUpperCase();
    if (!SYMBOL_TO_COINGECKO_ID[clean]) continue;
    const { coinId, symbol } = resolveCoinGeckoId(clean);
    if (!seen.has(coinId)) seen.set(coinId, symbol);
  }
  const symbols = [...seen.values()];
  return symbols.length >= 2 ? symbols[1] : null;
}

function extractSwapPair(text: string): {
  inputSymbol: string;
  outputSymbol: string;
  suggestedAmount: number;
} {
  // Parse trade operands after the verb so conversational preambles cannot become symbols.
  const operands = text.replace(/^.*?\b(?:sw(?:ap|pa)|sawp|trade|blink|convert|buy|sell|exchange|route)\b\s*/i, "");
  const buyWith = text.match(/\bbuy\s+\$?([a-z][a-z0-9]{0,15})\s+with\s+(?:(\d+(?:\.\d+)?)\s*)?\$?([a-z][a-z0-9]{0,15})\b/i);
  if (buyWith) {
    return { inputSymbol: buyWith[3].toUpperCase(), outputSymbol: buyWith[1].toUpperCase(), suggestedAmount: Number(buyWith[2] ?? 0.5) };
  }
  const amountMatch = operands.match(/\b(\d+(?:\.\d+)?)\s*\$?([a-z][a-z0-9]{0,15})\b/i);
  const pairMatch = operands.match(
    /\b([a-z][a-z0-9]{0,15})\s*(?:->|\bto\b|\bfor\b|\/|\binto\b)\s*\$?([a-z][a-z0-9]{0,15})\b/i,
  );

  const suggestedAmount = amountMatch ? Math.max(0.01, Number(amountMatch[1])) : 0.5;
  if (pairMatch) {
    return {
      inputSymbol: pairMatch[1].toUpperCase(),
      outputSymbol: pairMatch[2].toUpperCase(),
      suggestedAmount,
    };
  }
  if (amountMatch) {
    const inSym = amountMatch[2].toUpperCase();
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
    const outSym = CANONICAL_SYMBOL[bareBuy] ?? bareBuy;
    return { inputSymbol: outSym === "SOL" ? "USDC" : "SOL", outputSymbol: outSym, suggestedAmount };
  }
  const bareSell = text.match(/\bsell\s+(?:some\s+)?\$?([a-z][a-z0-9]{0,15})\b/i)?.[1].toUpperCase();
  if (bareSell && isQuotableOrKnownSymbol(bareSell)) {
    const inSym = CANONICAL_SYMBOL[bareSell] ?? bareSell;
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
  return text
    .split(/[\s,!?¿¡().:;"[\]{}]+/)
    .map((t) => t.replace(/^['"‘’“”$]+|['"‘’“”]+$/g, "").replace(/(?:'|’)s$/i, "").trim())
    .filter(Boolean);
}

function namesKnownSymbol(text: string): boolean {
  return tokenizeWords(text).some((token) => Boolean(SYMBOL_TO_COINGECKO_ID[token.toUpperCase()]));
}

function extractSymbolHint(text: string, room: RoomSlug): { coinId: string; symbol: string } {
  const tokens = tokenizeWords(text.replace(/^\s*\/\w+\s*/i, ""));

  for (const token of tokens) {
    const clean = token.toUpperCase();
    if (SYMBOL_TO_COINGECKO_ID[clean]) {
      return resolveCoinGeckoId(clean);
    }
  }

  if (room === "rwa-stocks") {
    return { coinId: "circle-internet-group", symbol: "CRCL" };
  }
  return { coinId: "solana", symbol: "SOL" };
}

export function detectChatIntent(
  promptText: string,
  roomInput?: string,
  citedMessages?: CitedMessageInput[],
): ParsedChatIntent {
  const text = promptText.trim();
  const lower = text.toLowerCase();
  const room = normalizeRoomSlug(roomInput);
  const slashMatch = lower.match(/^\/([a-z0-9_-]+)/);
  const slashCommand = slashMatch ? `/${slashMatch[1]}` : null;

  let kind: ChatIntentKind | null = null;
  let metaTopic: MetaTopic | null = null;
  let unknownStyle: UnknownReplyStyle | null = null;
  let resolvedNamedMint: string | null = null;
  const adviceSeeking = !slashCommand && isAdviceSeeking(text);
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
      default:
        break;
    }
  }

  if (!kind && !slashCommand) {
    const hasCited = Boolean(citedMessages && citedMessages.length > 0);
    if (isHostileOrOffTopic(text)) {
      // Prompt injections and off-topic asks always get the plain help reply, never a card.
      kind = "unknown";
    } else if (isGreetingOrThanks(text)) {
      // Keeps kind "unknown" (existing assertion on "hello there"), with a friendly reply naming two commands.
      kind = "unknown";
      unknownStyle = "greeting";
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
      /\b(circle|cirlce|crcl|crclx|nvidia|nvida|nvda|nvdax|tesla|tesal|tsla|tslax|spy|spyx|qqq|gold|xau)\b/i.test(lower) &&
      prefersChartOverRwa(lower)
    ) {
      // An explicit timeframe/chart ask on a tracked RWA ticker ("nvda 30d", "tsla chart 7d") opens the chart.
      kind = "chart";
    } else if (!adviceSeeking && /\b(sw(?:ap|pa)|sawp|trade|convert|exchange|buy|sell)\b/i.test(lower)) {
      if (hasExplicitFreeTextSwapTarget(text) || hasCited) {
        kind = "swap";
      } else {
        // Bare non-symbol buy/sell phrases ("sell everything", "buy the dip") get a text reply, no card.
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
    } else if (
      /\b(ch(?:ar|ra)t|pr(?:ic|ci)e|precio|prix|sparkline|graph|trend|market cap|trading at)\b/i.test(lower) &&
      (namesKnownSymbol(text) ||
        /\b(?:price|chart|graph)\s+(?:of|for)\s+\$?[a-z]/i.test(text) ||
        /(?:^|\s)\$[a-z]/i.test(text))
    ) {
      kind = "chart";
    } else if (isPoolScanRequest(lower) || isFreeTextPoolScanRequest(lower)) {
      // Plain-language pool scan after explicit swap, RWA, alpha and chart asks.
      kind = "scan";
    } else if (namesKnownSymbol(text)) {
      // A known coin mention such as "SOL", "bonk 30d", "tell me about bonk", or "should I buy bonk?".
      kind = "chart";
    } else if (isUnresolvableFollowup(text)) {
      kind = "followup";
    }
  }

  // An unknown slash command or unrecognised free text gets a help reply, not a room's default card.
  if (!kind) kind = "unknown";

  const { coinId, symbol } = extractSymbolHint(text, room);
  const rwaAssetId = resolveRwaAssetId(text);
  const { inputSymbol, outputSymbol, suggestedAmount } = extractSwapPair(text);
  const timeframe = extractTimeframe(text);

  return {
    kind,
    slashCommand,
    symbol,
    coinId,
    rwaAssetId,
    inputSymbol,
    outputSymbol,
    suggestedAmount,
    timeframe,
    scanMode: /\bhottest\b/i.test(text) ? "trending" : detectPoolScanMode(text),
    tokenMint: kind === "token" ? (extractSolanaMint(text.replace(/^\s*\/\w+/, " ")) ?? resolvedNamedMint) : null,
    query: text,
    metaTopic,
    unknownStyle,
    compareOtherSymbol: kind === "chart" ? compareOtherSymbol : null,
    adviceSeeking: kind === "unknown" && isHostileOrOffTopic(text) ? false : adviceSeeking,
  };
}
