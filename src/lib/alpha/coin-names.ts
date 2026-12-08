import { RWA_TRACKED_ASSETS } from "@/contracts/coingecko";

const RWA_COIN_NAMES: Record<string, string> = Object.fromEntries(
  RWA_TRACKED_ASSETS.map((asset) => [asset.id, asset.name]),
);

/**
 * Client- and server-safe map from CoinGecko coin IDs to human display names.
 * Live trending/gainers batches pass extra ID -> name entries on top of this map.
 */
export const KNOWN_COIN_NAMES: Readonly<Record<string, string>> = {
  ...RWA_COIN_NAMES,
  solana: "Solana",
  bitcoin: "Bitcoin",
  ethereum: "Ethereum",
  "usd-coin": "USDC",
  tether: "Tether",
  bonk: "Bonk",
  dogwifcoin: "dogwifhat",
  "jupiter-exchange-solana": "Jupiter",
  "pyth-network": "Pyth Network",
  "jito-governance-token": "Jito",
  "render-token": "Render",
  "circle-xstock": "Circle xStock",
  "wrapped-solana": "Wrapped SOL",
  ethena: "Ethena",
  "kucoin-shares": "KuCoin Token",
  "official-trump": "Official Trump",
  zetachain: "ZetaChain",
  zcash: "Zcash",
  starknet: "Starknet",
  hyperliquid: "Hyperliquid",
  raydium: "Raydium",
  orca: "Orca",
  meteora: "Meteora",
  "pump-fun": "pump.fun",
  binancecoin: "BNB",
  ripple: "XRP",
  cardano: "Cardano",
  dogecoin: "Dogecoin",
  sui: "Sui",
  "avalanche-2": "Avalanche",
  chainlink: "Chainlink",
  polkadot: "Polkadot",
  tron: "TRON",
  litecoin: "Litecoin",
  aave: "Aave",
  uniswap: "Uniswap",
};

/** Resolve a CoinGecko ID into a readable name when known, else keep the raw ID verbatim. */
export function formatCoinIdLabel(
  coinId: string,
  extraNames?: ReadonlyMap<string, string>,
): string {
  const trimmed = coinId.trim();
  if (!trimmed) return coinId;
  const lower = trimmed.toLowerCase();
  return extraNames?.get(lower) ?? KNOWN_COIN_NAMES[lower] ?? trimmed;
}

const MAX_SOURCE_URL_LENGTH = 500;
const SOURCE_TRAILER_RE = /(?:\r?\n|^)Source:\s*(\S+)\s*$/i;

/** Allow only plain HTTPS links without embedded credentials. */
export function safeHttpsSourceUrl(raw?: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:" || parsed.username || parsed.password) {
      return null;
    }
    return parsed.href.length <= MAX_SOURCE_URL_LENGTH ? parsed.href : null;
  } catch {
    return null;
  }
}

/**
 * Bridge an item's HTTPS source URL into the frozen `NewsTweetCardProps.body` string
 * without altering `src/contracts/cards.ts`.
 */
export function attachSourceUrl(body: string, url?: string | null): string {
  const safe = safeHttpsSourceUrl(url);
  if (!safe) return body;
  const { text } = extractSourceUrl(body);
  return text ? `${text}\nSource: ${safe}` : `Source: ${safe}`;
}

/** Strip a trailing `Source: <url>` line from `body` and validate the URL as safe HTTPS. */
export function extractSourceUrl(body: string): { text: string; url: string | null } {
  const match = SOURCE_TRAILER_RE.exec(body);
  if (!match) return { text: body, url: null };
  const text = body.slice(0, match.index).trimEnd();
  return {
    text,
    url: safeHttpsSourceUrl(match[1]),
  };
}

/** Derive `NewsTweetCard` freshness strictly from server-issued `itemId` prefixes. */
export function newsCardFreshness(itemId: string): "live" | "saved_sample" | null {
  if (itemId.startsWith("sample:")) return "saved_sample";
  if (/^(?:cg-news|cg-trending|cg-gainer|fomo|pump|stonkfun|x-alpha):/.test(itemId)) {
    return "live";
  }
  return null;
}

/** CoinGecko trending/gainers and x4o2 pulses supply 24h percentage changes, not change since post. */
export function newsCardIs24hDelta(itemId: string): boolean {
  return /^(?:sample:)?(?:cg-trending|cg-gainer|fomo|pump|stonkfun):/.test(itemId);
}

/** Pure x4o2 pulses carry no CoinGecko data; CoinGecko news/trending/gainers/digest and legacy cards do. */
export function newsCardIsCoinGecko(itemId: string): boolean {
  return !/^(?:sample:)?(?:fomo|pump|stonkfun):/.test(itemId);
}

/** Return an honest external link button label+href for `NewsTweetCard`, or `null` to omit it. */
export function newsCardSourceLink(
  itemId: string,
  url: string | null,
): { href: string; label: string } | null {
  if (!url || itemId.startsWith("sample:")) return null;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:" || parsed.username || parsed.password) {
    return null;
  }
  if (itemId.startsWith("cg-news:")) {
    // News cards link to the upstream article; never pretend the bare CoinGecko homepage is an article.
    if (
      parsed.hostname === "www.coingecko.com" &&
      (parsed.pathname === "/" || parsed.pathname === "")
    ) {
      return null;
    }
    return { href: parsed.href, label: "Read article" };
  }
  if (itemId.startsWith("cg-trending:") || itemId.startsWith("cg-gainer:")) {
    return { href: parsed.href, label: "View coin page" };
  }
  return { href: parsed.href, label: "Open source" };
}
