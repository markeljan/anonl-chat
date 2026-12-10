import { ANONL_MAINNET_MINT } from "@/lib/solana/anonl-token";
import { isTrackedRwaTicker, SWAP_ASSETS } from "./swap-assets";

const THOUSANDS_NUMBER = /(?<![\w.,])\d{1,3}(?:,\d{3})+(?![\d,])/g;

/**
 * "swap 1,000 usdc to sol" → "swap 1000 usdc to sol"; "10,000.50" → "10000.50". Only whole groups
 * of three digits count as thousands: "0,5" and "1,00" are left as typed, for the caller to refuse.
 */
export function stripThousandsCommas(text: string): string {
  return text.replace(THOUSANDS_NUMBER, (number) => number.replace(/,/g, ""));
}


/**
 * A message that opens as an order: the slash command or the order verb first, after at most a
 * polite lead-in. A question that merely contains buy, sell or trade ("is it risky to trade a sol
 * pool?", "how do i buy one nvda share") is not one.
 */
export const SWAP_ORDER_START = /^\s*(?:(?:please|pls|can\s+you|could\s+you|i\s+want\s+to|i(?:'d|\s+would)\s+like\s+to|let'?s)\s+)?(?:\/(?:swap|trade|blink)|swap|buy|sell|convert|trade|exchange|quote)\b/i;
const COIN_ALIASES: ReadonlySet<string> = new Set(["SOLANA", "ANONL"]);

/** A word the swap desk knows as a coin: a listed swap asset, a tracked RWA ticker, "solana" or "anonl". */
export function isSwapCoinWord(word: string): boolean {
  const symbol = word.replace(/^\$/, "").toUpperCase();
  return symbol in SWAP_ASSETS || isTrackedRwaTicker(symbol) || COIN_ALIASES.has(symbol);
}

/** The number words the desk reads exactly. Any other number word before a coin is refused (see desk-asks.ts). */
export const SWAP_NUMBER_WORDS: Readonly<Record<string, number>> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };

const NUMBER_WORD_BEFORE_COIN = new RegExp(String.raw`(?<=\b(?:swap|buy|sell|convert|trade|exchange|quote|with|using|for|from)\s+)(?<!\bbuy\s+(?=an?\s))\b(${Object.keys(SWAP_NUMBER_WORDS).join("|")})\s+(\$?[a-z][a-z0-9]{1,9})\b`, "gi");
/** "cambia 0,5 sol a usdc", "tausche 1 sol in usdc", "échanger 0.5 sol contre usdc", "trocar 1 sol por usdc", "scambia 1 sol con usdc". */
const FOREIGN_SWAP = /^\s*(?:cambia|cambiar|cambie|c[aá]mbiame|tausche|tauschen|[ée]changer|[ée]change|[ée]changez|trocar|troca|troque|scambia|scambiare)\s+([\d.,]+)\s+(\$?[a-z][a-z0-9]{1,9})\s+(?:a|por|para|en|in|zu|gegen|contre|pour|con|per|em)\s+(\$?[a-z][a-z0-9]{1,9})\s*[?.!]*\s*$/i;

/**
 * A swap order rewritten so every route reads the amount that was typed, and nothing else changed:
 * - a Spanish, German, French, Portuguese or Italian order with an amount and two known coins
 *   becomes "swap <amount> <coin> to <coin>" (the amount is left exactly as typed);
 * - ".5" is 0.5 (in any message: a leading-dot decimal means nothing else);
 * and, only in a message that opens as an order (see SWAP_ORDER_START):
 * - "1." is 1;
 * - "one sol", "a sol", "ten sol" are 1, 1 and 10 (one to ten only, straight after the order verb or
 *   "with"/"for"/"from", and only before a known coin);
 * - "sol 2 usdc" with no other digit is "sol to usdc".
 * Text that is no swap order is returned as typed.
 */
const DUMP_ORDER = /^(\s*(?:(?:please|pls|let'?s|i\s+want\s+to)\s+)?)dump\s+((?:my\s+|some\s+)?(?:\d+(?:\.\d+)?\s*)?\$?([a-z][a-z0-9]{1,9})\s+(?:into|for|to)\s+(?:\d+(?:\.\d+)?\s*)?\$?([a-z][a-z0-9]{1,9})(?:\s+(?:please|pls))?\s*[.!]*\s*)$/i;

export function normalizeSwapText(typed: string): string {
  const text = foldFullWidth(typed);
  const foreign = FOREIGN_SWAP.exec(text);
  let out = foreign && isSwapCoinWord(foreign[2]) && isSwapCoinWord(foreign[3]) ? `swap ${foreign[1]} ${foreign[2]} to ${foreign[3]}` : text;
  out = out.replace(/(?<![\w.,])\.(\d+)(?![\w.,]*\d)(?=\s*\$?[a-z])/gi, (match, digits: string, offset: number) => (isSwapCoinWord(/^\s*\$?([a-z][a-z0-9]*)/i.exec(out.slice(offset + match.length))?.[1] ?? "") ? `0.${digits}` : match));
  // "dump 2 sol into usdc" is "sell 2 sol into usdc": only as an order with an amount and two listed coins.
  const dump = DUMP_ORDER.exec(out);
  if (dump && /\d/.test(dump[2]) && isSwapCoinWord(dump[3]) && isSwapCoinWord(dump[4])) out = `${dump[1]}sell ${dump[2]}`;
  if (!SWAP_ORDER_START.test(out)) return out;
  // A listed coin named by its mint address is that coin ("swap 1 sol to <BONK mint>").
  out = out.replace(/(?<![1-9A-HJ-NP-Za-km-z])[1-9A-HJ-NP-Za-km-z]{32,44}(?![1-9A-HJ-NP-Za-km-z])/g, (address) => LISTED_MINT_SYMBOL[address] ?? address);
  // "buy a bonk" is "buy bonk": no amount is named.
  out = out.replace(/\b(buy|sell)\s+an?\s+(\$?[a-z][a-z0-9]{1,9})\b(?=\s*[?.!]*\s*$)/i, (match, verb: string, coin: string) => (verb.toLowerCase() === "buy" && isSwapCoinWord(coin) ? `${verb} ${coin}` : match));
  out = out.replace(/(?<![\w.,])(\d+)\.(?=\s+\$?[a-z])/gi, "$1");
  out = out.replace(NUMBER_WORD_BEFORE_COIN, (match, word: string, coin: string) => (isSwapCoinWord(coin) ? `${SWAP_NUMBER_WORDS[word.toLowerCase()]} ${coin}` : match));
  if ((out.match(/\d/g) ?? []).length === 1) {
    out = out.replace(/\b(\$?[a-z][a-z0-9]{1,9})\s+2\s+(\$?[a-z][a-z0-9]{1,9})\b/i, (match, first: string, second: string) => (isSwapCoinWord(first) && isSwapCoinWord(second) ? `${first} to ${second}` : match));
  }
  return out;
}

/** Full-width forms ("５", "ｓｏｌ", "ＢＯＮＫ") and the ideographic space, as their plain ASCII characters. Nothing else is changed. */
export function foldFullWidth(text: string): string {
  return text.replace(/[\uFF01-\uFF5E]/g, (char) => String.fromCharCode(char.charCodeAt(0) - 0xfee0)).replace(/\u3000/g, " ");
}

/** The mint address of each coin the swap desk lists, and of $ANONL. */
const LISTED_MINT_SYMBOL: Readonly<Record<string, string>> = Object.fromEntries([...Object.entries(SWAP_ASSETS).map(([symbol, asset]) => [asset.mint, symbol] as const), [ANONL_MAINNET_MINT, "ANONL"] as const]);

/** The listed symbol (or "ANONL") a mint address stands for, or null. */
export function listedSymbolForMint(mint: string): string | null {
  return LISTED_MINT_SYMBOL[mint] ?? null;
}
