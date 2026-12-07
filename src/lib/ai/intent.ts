import { RWA_TRACKED_ASSETS } from "@/contracts/coingecko";
import { ROOM_SLUGS, type RoomSlug } from "@/contracts/rooms";
import { detectPoolScanMode, type PoolScanMode } from "./pool-scan-card";
import { isScoutLogRequest } from "./scout-log-card";
import { extractSolanaMint } from "./token-dossier-card";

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
  /**
   * Chart asks only: the coin the user named when it is not one the app knows ("price of FOO",
   * "/chart FOO"). The reply then shows no price instead of falling back to SOL. null otherwise.
   */
  unknownSymbol: string | null;
  query: string;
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
  /\b(?:tell\s+me\s+(?:more\s+)?about|what(?:'s|\s+is)|info(?:rmation)?\s+(?:on|about|for)|inspect|dossier|look\s*up|lookup|deep[- ]?dive|token)\b/i;

/** A mint-shaped string plus an "about this token" phrase, and no trade or transfer verb. */
export function tokenDossierMint(text: string): string | null {
  const mint = extractSolanaMint(text);
  if (!mint) return null;
  const rest = text.replace(mint, " ");
  if (/\b(swap|trade|convert|exchange|buy|sell|blink)\b/i.test(rest)) return null;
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

const RWA_ALIAS_MAP: Record<string, string> = {
  circle: "circle-internet-group",
  "circle-internet-group": "circle-internet-group",
  crcl: "circle-internet-group",
  bcrcl: "circle-internet-group",
  nvidia: "nvidia",
  nvda: "nvidia",
  tesla: "tesla",
  tsla: "tesla",
  spy: "spdr-s-p-500-etf-trust",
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
    const symbol =
      cleaned === "SOLANA"
        ? "SOL"
        : cleaned === "CIRCLE"
          ? "CRCL"
          : cleaned === "NVIDIA"
            ? "NVDA"
            : cleaned === "TESLA"
              ? "TSLA"
              : cleaned === "GOLD"
                ? "XAU"
                : cleaned;
    return { coinId: SYMBOL_TO_COINGECKO_ID[cleaned], symbol };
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
  if (/\b90d\b|3\s*month|quarter/.test(lower)) return "90d";
  if (/\b30d\b|1\s*month|monthly/.test(lower)) return "30d";
  if (/\b24h\b|1d\b|today|intraday/.test(lower)) return "24h";
  return "7d";
}

function extractSwapPair(text: string): {
  inputSymbol: string;
  outputSymbol: string;
  suggestedAmount: number;
} {
  // Parse trade operands after the verb so conversational preambles cannot become symbols.
  const operands = text.replace(/^.*?\b(?:swap|trade|blink|convert|buy|sell|exchange|route)\b\s*/i, "");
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
  if (/\bcrcl|circle\b/i.test(text)) {
    return { inputSymbol: "USDC", outputSymbol: "CRCL", suggestedAmount: 50 };
  }
  if (/\banonl\b/i.test(text)) {
    return { inputSymbol: "SOL", outputSymbol: "ANONL", suggestedAmount: 0.5 };
  }
  return { inputSymbol: "SOL", outputSymbol: "USDC", suggestedAmount: 0.5 };
}

function namesKnownSymbol(text: string): boolean {
  return text
    .split(/[\s,!?()]+/)
    .some((token) => Boolean(SYMBOL_TO_COINGECKO_ID[token.replace(/^\$/, "").toUpperCase()]));
}

/** Words that can follow "price of" without naming a coin. */
const NOT_A_COIN = new Set(["the", "a", "an", "this", "that", "it", "my", "our", "your", "coin", "token", "tokens", "crypto", "market", "today", "now"]);
const TIMEFRAME_WORD = /^(?:24h|1d|7d|30d|90d)$/i;

/**
 * The coin a chart ask names when the app does not know it: "/chart FOO", "/price FOO",
 * "price of FOO", "chart for $FOO" or a bare "$FOO". null when no coin is named or it is known.
 */
export function unknownChartSymbol(text: string): string | null {
  const named =
    text.match(/^\s*\/(?:chart|price)\s+\$?([A-Za-z][A-Za-z0-9]{1,15})\b/i)?.[1] ??
    text.match(/\b(?:price|chart|graph)\s+(?:of|for)\s+\$?([A-Za-z][A-Za-z0-9]{1,15})\b/i)?.[1] ??
    text.match(/(?:^|\s)\$([A-Za-z][A-Za-z0-9]{1,15})\b/)?.[1];
  if (!named || NOT_A_COIN.has(named.toLowerCase()) || TIMEFRAME_WORD.test(named)) return null;
  const resolved = resolveCoinGeckoId(named);
  // resolveCoinGeckoId falls back to Solana for anything it does not know.
  if (resolved.coinId !== "solana" || /^(?:sol|solana)$/i.test(named)) return null;
  return named.toUpperCase();
}

function extractSymbolHint(text: string, room: RoomSlug): { coinId: string; symbol: string } {
  const tokens = text
    .replace(/^\s*\/\w+\s*/i, "")
    .split(/[\s,!?()]+/)
    .map((t) => t.trim())
    .filter(Boolean);

  for (const token of tokens) {
    const clean = token.replace(/^\$/, "").toUpperCase();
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

  if (!kind) {
    if (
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
      /\b(launch|stonkfun|bonding curve|deploy token|token launch)\b/i.test(lower)
    ) {
      kind = "launch";
    } else if (isScoutLogRequest(lower)) {
      kind = "scout";
    } else if (/\b(recap|realized pnl|tx receipt|explorer|filled)\b/i.test(lower)) {
      kind = "recap";
    } else if (tokenDossierMint(text)) {
      // A mint plus "tell me about"/"what is"/"inspect": after the specific routes above, before
      // the broader swap, RWA, alpha and chart keywords.
      kind = "token";
    } else if (/\b(swap|trade|convert|exchange|buy|sell)\b/i.test(lower)) {
      kind = "swap";
    } else if (
      /\b(rwa|nyse|tokenized stock|equities|circle|crcl|nvidia|nvda|tesla|tsla|spy|qqq|gold|xau)\b/i.test(lower)
    ) {
      kind = "rwa";
    } else if (
      /\b(blink|jupiter|route|quote)\b/i.test(lower) ||
      (citedMessages && citedMessages.length > 0)
    ) {
      kind = "swap";
    } else if (
      /\b(news|tweet|alpha|sentiment|conviction|narrative|headline)\b/i.test(lower)
    ) {
      kind = "alpha";
    } else if (/\b(chart|price|sparkline|graph|trend|market cap)\b/i.test(lower)) {
      kind = "chart";
    } else if (isPoolScanRequest(lower)) {
      // Last plain-language route: a swap, RWA or chart ask that mentions pools keeps its route.
      kind = "scan";
    }
  }

  if (!kind && !slashCommand) {
    // A bare ticker such as "SOL" or "bonk 30d" is a chart ask.
    if (namesKnownSymbol(text)) kind = "chart";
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
    scanMode: detectPoolScanMode(text),
    tokenMint: kind === "token" ? extractSolanaMint(text.replace(/^\s*\/\w+/, " ")) : null,
    unknownSymbol: kind === "chart" ? unknownChartSymbol(text) : null,
    query: text,
  };
}
