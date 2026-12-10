/**
 * Run 82: asks that produced a wrong number, a silently changed amount, a wrong route or a wait
 * for the model. A dollar amount in a swap order ("swap $50 of sol to bonk"), amounts the desk
 * does not read ("/swap 0", "-1", "1e9", "1k", "half my sol"), scan filters and other chains,
 * developer asks, credits, lost funds, the model behind the chat, and small talk.
 *
 * Pure and client-safe: parsers and reply builders only. Figures come from constants other
 * modules own or from props the server just loaded.
 */
import { ANONL_CREDIT_SCHEDULE, type AnonlCreditScheduleItem } from "@/contracts/rewards";
import { RWA_TRACKED_ASSETS } from "@/contracts/coingecko";
import { WALLET_CREDIT_METER_LABEL } from "./app-asks";
import { foldFullWidth, isSwapCoinWord, normalizeSwapText, stripThousandsCommas, SWAP_ORDER_START } from "./number-text";
import { BLINK_SWAP_SLIPPAGE_BPS, PREVIEW_QUOTE_SLIPPAGE_BPS } from "./view-asks";
import { POOL_SCAN_MAX_ROWS } from "./pool-scan-card";
import type { ScoutLogCardProps } from "./scout-log-card";
import { isTrackedRwaTicker, SWAP_ASSETS } from "./swap-assets";

const LEAD = String.raw`(?:(?:and|ok|okay|so|then|now|please|pls|hmm|cool|nice|but|wait|hey|hi|yo|bro|ser|anon)[,\s]+)*`;
const TAIL = String.raw`(?:\s+(?:please|pls|plz|then|though|tho|exactly|really|actually|rn|right\s+now|now|today|atm|instead|bro|ser|anon))*\s*[?.!]*\s*$`;
const whole = (body: string): RegExp => new RegExp(String.raw`^\s*${LEAD}(?:${body})${TAIL}`, "i");

const COMPUTED = "App-computed — not a CoinGecko field.";
const ATTRIBUTION = "Data by CoinGecko API (https://www.coingecko.com).";

// ---------------------------------------------------------------------------
// 1. A dollar amount in a swap order
// ---------------------------------------------------------------------------

const NUM = String.raw`(\d{1,3}(?:,\d{3})+(?:\.\d{1,6})?|\d{1,9}(?:\.\d{1,6})?)`;
/** "$50", "$ 50", "50$", "50 dollars", "50 usd", "50 bucks". "50 usdc" is a token amount, not this. */
const USD_AMOUNT = new RegExp(String.raw`\$\s?${NUM}(?![\d.]*\s?[kmb]\b)|(?<![\w.$])${NUM}\s?\$(?![a-z])|(?<![\w.$])${NUM}\s*(?:dollars?|usd|bucks)\b`, "i");

const SYMBOL_ALIASES: Readonly<Record<string, string>> = { SOLANA: "SOL", TESLA: "TSLA", NVIDIA: "NVDA", CIRCLE: "CRCL" };

/** The swap symbols a message names, in order, without repeats. */
export function swapSymbolsNamed(text: string): string[] {
  const found: string[] = [];
  for (const word of text.toUpperCase().match(/[A-Z][A-Z0-9]{1,9}/g) ?? []) {
    const symbol = SYMBOL_ALIASES[word] ?? word;
    if ((symbol in SWAP_ASSETS || isTrackedRwaTicker(symbol)) && !found.includes(symbol)) found.push(symbol);
  }
  return found;
}

const SWAP_WORD = /\b(?:swap|buy|sell|convert|trade|exchange|quote|purchase|ape|into|worth\s+of)\b/i;

export interface UsdSwapAsk {
  usd: number;
  /** The coin paid with and the coin received; null when the message names no supported coin. */
  pair: { inputSymbol: string; outputSymbol: string } | null;
}

function readUsd(text: string): number | null {
  const match = USD_AMOUNT.exec(text);
  if (!match) return null;
  const usd = Number((match[1] ?? match[2] ?? match[3] ?? "").replace(/,/g, ""));
  return Number.isFinite(usd) && usd > 0 && usd <= 1e9 ? usd : null;
}

/**
 * "swap $50 of sol to bonk", "$50 worth of sol into usdc", "50 usd of sol to wif": a swap order
 * whose amount is in dollars. The dollars always count the coin paid with.
 */
export function parseUsdSwapAsk(text: string): UsdSwapAsk | null {
  if (text.length > 120) return null;
  const usd = readUsd(text);
  if (usd === null) return null;
  // The dollar words themselves ("usd") are not a coin of the pair.
  const rest = text.replace(new RegExp(USD_AMOUNT.source, "gi"), " ");
  const symbols = swapSymbolsNamed(rest);
  const hasSwapWord = SWAP_WORD.test(rest) || (symbols.length >= 2 && /\b(?:to|for|in)\b/i.test(rest));
  if (!hasSwapWord) return null;
  if (symbols.length === 0) return { usd, pair: null };
  const withCoin = /\b(?:with|using|from)\s+\$?([a-z0-9]{2,10})\b/i.exec(rest)?.[1]?.toUpperCase();
  const paidWith = withCoin ? (SYMBOL_ALIASES[withCoin] ?? withCoin) : null;
  if (symbols.length >= 2) {
    const [first, second] = symbols;
    return { usd, pair: paidWith === second ? { inputSymbol: second, outputSymbol: first } : { inputSymbol: first, outputSymbol: second } };
  }
  const [only] = symbols;
  if (/\bsell\b/i.test(rest)) return only === "USDC" ? { usd, pair: null } : { usd, pair: { inputSymbol: only, outputSymbol: "USDC" } };
  return { usd, pair: only === "SOL" ? { inputSymbol: "SOL", outputSymbol: "USDC" } : { inputSymbol: "SOL", outputSymbol: only } };
}

const USD_CHANGE = new RegExp(
  String.raw`^\s*${LEAD}(?:(?:make|change|set|switch|bump)\s+(?:it|that|the\s+amount)\s+(?:to\s+)?|(?:what|how)\s+about\s+(?:for\s+|with\s+)?|(?:for|with)\s+|try\s+(?:it\s+)?(?:with\s+)?|same\s+(?:for|with)\s+)?(?:\$\s?${NUM}|${NUM}\s?\$|${NUM}\s*(?:dollars?|usd|bucks))(?:\s+worth)?${TAIL}`,
  "i",
);

/** "make it $100", "what about $20?", "$100 instead" straight after a swap quote. */
export function parseUsdAmountChange(text: string): number | null {
  if (text.length > 50) return null;
  const match = USD_CHANGE.exec(text);
  if (!match) return null;
  const usd = Number((match[1] ?? match[2] ?? match[3] ?? "").replace(/,/g, ""));
  return Number.isFinite(usd) && usd > 0 && usd <= 1e9 ? usd : null;
}

const usdText = (value: number): string =>
  `$${value.toLocaleString("en-US", { minimumFractionDigits: Number.isInteger(value) ? 0 : 2, maximumFractionDigits: value >= 1 ? 2 : 6 })}`;

/** The token amount for a dollar amount at a price, to six significant digits. */
export function usdToTokenAmount(usd: number, priceUsd: number): number {
  return Number((usd / priceUsd).toPrecision(6));
}

/** The line put before the quote: how the dollar amount became a token amount. */
export function usdSwapLead(usd: number, symbol: string, amount: number, priceUsd: number | null, sample: boolean): string {
  if (priceUsd === null) return `I read ${usdText(usd)} as dollars: ${symbol} is a dollar stablecoin, so the quote is for ${amount} ${symbol}.`;
  const price = `$${priceUsd.toLocaleString("en-US", { maximumFractionDigits: priceUsd >= 1 ? 2 : 10 })}`;
  return `I read ${usdText(usd)} as dollars, not as ${symbol}: about ${usdText(usd)} of ${symbol} is ${amount} ${symbol} at ${sample ? "the saved sample price" : "CoinGecko's price"} of ${price}.${sample ? " That price is a saved sample, so the dollar value may be off." : ""} ${COMPUTED} ${ATTRIBUTION}`;
}

export type UsdSwapRefusal = "no_pair" | "no_price" | "too_small";

/** No quote is built from a dollar amount the desk cannot turn into a token amount. */
export function usdSwapRefusalReply(usd: number, reason: UsdSwapRefusal, pair: { inputSymbol: string; outputSymbol: string } | null, minAmount = 0.01): string {
  const example = pair ? `/swap 0.5 ${pair.inputSymbol} to ${pair.outputSymbol}` : "/swap 0.5 SOL to USDC";
  const why =
    reason === "no_pair"
      ? `I read ${usdText(usd)} as dollars, not a token amount, and I can't tell which coins you mean.`
      : reason === "no_price"
        ? `I read ${usdText(usd)} as dollars, not a token amount, and I have no CoinGecko price for ${pair?.inputSymbol ?? "that coin"} at hand to turn it into ${pair?.inputSymbol ?? "tokens"}.`
        : `I read ${usdText(usd)} as dollars, and at the current price that is under ${minAmount} ${pair?.inputSymbol ?? "tokens"}, the smallest amount the desk quotes.`;
  return `I built no quote. ${why} Send the amount of the coin you pay with, for example ${example}.`;
}

// ---------------------------------------------------------------------------
// 2. Amounts the desk does not read
// ---------------------------------------------------------------------------

export type BadSwapAmount =
  | "zero"
  | "negative"
  | "notation"
  | "shorthand"
  | "balance"
  | "comma"
  | "underscore"
  | "spaced"
  | "fraction"
  | "leading_zero"
  | "word"
  | "two_amounts"
  | "two_coins"
  | "below_min"
  | "currency";

/** The smallest amount the swap desk quotes (the router's own floor, see intent.ts). */
export const SWAP_DESK_MIN_AMOUNT = 0.01;

/** "at 1% slippage max", "with 2% slippage", "slippage 0.5%": a setting, never an amount or a wallet share. */
const SLIPPAGE_PHRASE = /(?:\b(?:at|with|and|w\/)\s+)?(?:\b(?:max(?:imum)?|a)\s+)?\d+(?:\.\d+)?\s?%\s+(?:max(?:imum)?\s+)?slippage(?:\s+(?:max(?:imum)?|tolerance))?\b|\b(?:(?:at|with|and)\s+)?(?:max(?:imum)?\s+)?slippage\s+(?:tolerance\s+)?(?:of\s+|at\s+|to\s+|=\s*)?\d+(?:\.\d+)?\s?%(?:\s+max(?:imum)?)?/gi;
/** "€20", "20€", "5 eur", "100 yen", "10 pounds": an amount in a currency the desk does not convert. */
const OTHER_CURRENCY = /([€£¥₹₩₽]\s?\d[\d,.]*)|(?<![\w.])(\d[\d,.]*\s?[€£¥₹₩₽])|(?<![\w.$])(\d[\d,.]*\s*(?:eur|euros?|gbp|pounds?|quid|yen|jpy|inr|rupees?|cad|aud|chf|cny|yuan|krw|won|rubles?|pesos?|mxn|brl|reais|real)\b)/i;
const UNREAD_NUMBER_WORD = /\b((?:a\s+)?(?:eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|million|billion|dozen|couple|few|several)(?:[\s-]+(?:one|two|three|four|five|six|seven|eight|nine|hundred|thousand|million|billion))*)\s+(?:of\s+)?(\$?[a-z][a-z0-9]{1,9})\b/gi;
const AMOUNT_WITH_COIN = /(?<![\w.,$])(\d+(?:\.\d+)?)\s*(\$?[a-z][a-z0-9]{1,9})\b/gi;

const BALANCE_WORD = /\b(half|all|everything|max|most|some|a\s+quarter|a\s+third|\d{1,3}\s?%)(?:\s+of)?\s+(?:my|the|our)\b|\b(?:my|our)\s+(whole|entire|full|total)\b|\b(all|everything|max)\s*$/i;

/**
 * "/swap 0 SOL USDC", "/swap -1 SOL USDC", "/swap 1e9 SOL USDC", "buy 1k bonk", "sell half my
 * sol": an amount that is zero, negative, in exponent form, shorthand, or a share of a balance.
 * `raw` is the matched amount text, which only ever holds digits, a sign, a dot and a few letters.
 */
export function parseBadSwapAmount(text: string): { reason: BadSwapAmount; raw: string } | null {
  // A thousands comma ("1,000") is read as the number; any other comma inside a number is not read.
  const body = normalizeSwapText(stripThousandsCommas(text.trim())).replace(/^\/swap\b/i, "").replace(SLIPPAGE_PHRASE, " ").trim();
  if (body.length === 0 || body.length > 120) return null;
  const comma = /(?<![\w.,$])(\d+(?:[.,]\d+)*,\d+(?:[.,]\d+)*)(?![\w,])/.exec(body);
  if (comma) return { reason: "comma", raw: comma[1] };
  const notation = /(?<![\w.])(-?\d+(?:\.\d+)?e[+-]?\d+)\b/i.exec(body);
  if (notation) return { reason: "notation", raw: notation[1] };
  const negative = /(?:^|\s)(-\s?\d+(?:\.\d+)?)(?=\s|$)/.exec(body);
  if (negative) return { reason: "negative", raw: negative[1].replace(/\s/g, "") };
  const shorthand = /(?<![\w.$])(\d+(?:\.\d+)?\s?(?:k|m|mm|mil|mill|million|b|bn|billion|thousand))\b/i.exec(body);
  if (shorthand) return { reason: "shorthand", raw: shorthand[1] };
  const currency = OTHER_CURRENCY.exec(body);
  if (currency) return { reason: "currency", raw: (currency[1] ?? currency[2] ?? currency[3] ?? "").replace(/\s+/g, " ").trim() };
  const underscore = /(?<![\w.])(\d+(?:_\d+)+(?:\.\d+)?)(?!\w)/.exec(body);
  if (underscore) return { reason: "underscore", raw: underscore[1] };
  const spaced = /(?<![\w.,])(\d{1,3}(?: \d{3})+(?:\.\d+)?)(?![\d.,])/.exec(body);
  if (spaced) return { reason: "spaced", raw: spaced[1] };
  // A fraction where the amount is: straight before a coin, or the only number in the order ("24/7" and "12/10" elsewhere are not amounts).
  for (const fraction of body.matchAll(/(?<![\w.\/])(\d+\s?\/\s?\d+)(?![\w\/])/g)) {
    const next = /^\s*\$?([a-z][a-z0-9]{1,9})\b/i.exec(body.slice((fraction.index ?? 0) + fraction[0].length))?.[1];
    const onlyNumber = !/\d/.test(body.replace(fraction[0], " "));
    if ((next && isSwapCoinWord(next)) || onlyNumber) return { reason: "fraction", raw: fraction[1].replace(/\s/g, "") };
  }
  const leadingZero = /(?<![\w.,])(0+[1-9]\d*(?:\.\d+)?)(?![\w.,])/.exec(body);
  if (leadingZero) return { reason: "leading_zero", raw: leadingZero[1] };
  for (const word of body.matchAll(UNREAD_NUMBER_WORD)) {
    if (isSwapCoinWord(word[2])) return { reason: "word", raw: word[1].toLowerCase().replace(/\s+/g, " ") };
  }
  const amounts = [...body.matchAll(AMOUNT_WITH_COIN)].filter((match) => isSwapCoinWord(match[2]));
  if (amounts.length >= 2) {
    const [first, second] = amounts;
    const between = body.slice((first.index ?? 0) + first[0].length, second.index ?? 0);
    const label = (match: RegExpMatchArray) => `${match[1]} ${match[2].replace(/^\$/, "").toUpperCase()}`;
    return { reason: /^\s*(?:and|plus|&|\+|,)\s*$/i.test(between) ? "two_coins" : "two_amounts", raw: `${label(first)} and ${label(second)}` };
  }
  const zero = /(?:^|\s)(0+(?:\.0+)?)(?=\s|$)/.exec(body);
  if (zero) return { reason: "zero", raw: zero[1] };
  const balance = BALANCE_WORD.exec(body);
  if (balance) return { reason: "balance", raw: (balance[1] ?? balance[2] ?? balance[3] ?? "").toLowerCase().replace(/\s+/g, " ") };
  // "swap max sol to usdc", "sell all bonk": a balance word straight before the coin.
  const wholeOf = /\b(max|all|everything)\s+(?:of\s+)?(\$?[a-z][a-z0-9]{1,9})\b/i.exec(body);
  if (wholeOf && isSwapCoinWord(wholeOf[2])) return { reason: "balance", raw: wholeOf[1].toLowerCase() };
  const typed = amounts[0]?.[1] ?? /^\s*(\d+(?:\.\d+)?)(?=\s|$)/.exec(body)?.[1];
  if (typed && Number(typed) > 0 && Number(typed) < SWAP_DESK_MIN_AMOUNT) return { reason: "below_min", raw: typed };
  return null;
}

/** The example names the pair the message asked for when both coins are supported. */
export function badSwapAmountReply(reason: BadSwapAmount, raw: string, pair: { inputSymbol: string; outputSymbol: string } | null): string {
  const example = pair ? `/swap 0.5 ${pair.inputSymbol} to ${pair.outputSymbol}` : "/swap 0.5 SOL to USDC";
  const accepted = `The swap desk reads a plain positive number of the coin you pay with, for example ${example}.`;
  switch (reason) {
    case "zero":
      return `I built no quote: the amount is zero. ${accepted}`;
    case "negative":
      return `I built no quote: "${raw}" is a negative amount. ${accepted}`;
    case "notation":
      return `I built no quote: "${raw}" is written in exponent form, which the desk does not read as an amount. ${accepted}`;
    case "shorthand":
      return `I built no quote: "${raw}" is shorthand the desk does not read as an amount, and I won't guess whether it counts the coin you pay with or the coin you receive. Write the number out. ${accepted}`;
    case "comma":
      return `I built no quote: "${raw}" has a comma the desk does not read, and I won't guess between ${raw.replace(/,/g, ".")} and ${raw.replace(/,/g, "").replace(/^0+(?=\d)/, "")}. Write decimals with a dot (0.5); a thousands comma is read only in groups of three (1,000). ${accepted}`;
    case "underscore":
      return `I built no quote: "${raw}" has an underscore the desk does not read as part of an amount. Write the number plain (${raw.replace(/_/g, "")}) or with thousands commas. ${accepted}`;
    case "spaced":
      return `I built no quote: "${raw}" is a number split by a space, and I won't guess whether it is one amount (${raw.replace(/ /g, "")}) or two. Write it without the space. ${accepted}`;
    case "fraction":
      return `I built no quote: "${raw}" is a fraction, which the desk does not read as an amount. Write it as a decimal, such as 0.5 for a half. ${accepted}`;
    case "leading_zero":
      return `I built no quote: "${raw}" starts with a zero, so I can't tell ${raw.replace(/^0+/, "")} from 0.${raw.replace(/^0+/, "")}. Write the amount without the leading zero, or with its decimal point. ${accepted}`;
    case "word":
      return `I built no quote: "${raw}" is a number in words the desk does not read as an amount (it reads one to ten). Write it in digits. ${accepted}`;
    case "two_amounts":
      return `I built no quote: the message gives two amounts (${raw}). The desk reads one amount, counted in the coin you pay with, and works out what you receive. ${accepted}`;
    case "two_coins":
      return `I built no quote: the message pays with two coins (${raw}). A quote takes one coin to pay with and one to receive, so ask for each swap on its own. ${accepted}`;
    case "below_min":
      return `I built no quote: ${raw} is below the desk's minimum of ${SWAP_DESK_MIN_AMOUNT}, counted in the coin you pay with, and I won't round it up. ${accepted}`;
    case "currency":
      return `I built no quote: the desk converts dollar amounts only, so I won't read "${raw}" as a token amount or guess an exchange rate. Give the amount in dollars, for example swap $20 of ${pair?.inputSymbol ?? "SOL"} to ${pair?.outputSymbol ?? "USDC"}, or as a number of the coin you pay with, for example ${example}.`;
    case "balance":
      return `I built no quote: "${raw}" is a share of a wallet balance, and no wallet balance is read here. Give the amount yourself. ${accepted}`;
  }
}

// ---------------------------------------------------------------------------
// 4 and 5. Scan filters, a row limit, other chains
// ---------------------------------------------------------------------------

export type ScanNote = "other_chain" | "no_filter" | "fixed_count";

const CHAIN = String.raw`(?:base|ethereum|eth(?:ereum)?\s+mainnet|eth|bsc|bnb(?:\s+chain)?|binance(?:\s+smart\s+chain)?|polygon|matic|arbitrum|optimism|avalanche|avax|tron|sui|aptos|ton|blast|linea|zksync|bitcoin|btc)`;
const OTHER_CHAIN = new RegExp(String.raw`\s+(?:on|in|for)\s+(?:the\s+)?${CHAIN}(?:\s+(?:chain|network|mainnet))?(?=\s*[?.!]*\s*$|\s+(?:today|now|rn|right\s+now|please)\b)`, "i");

/** "trending pools on base": the text without its chain phrase, or null when it names no other chain. */
export function stripOtherChain(text: string): string | null {
  return OTHER_CHAIN.test(text) ? text.replace(OTHER_CHAIN, "") : null;
}

const METRIC = String.raw`(?:liquidity|liq|volume|vol|market\s*cap|mcap|mc|fdv|tvl)`;
const BOUND = String.raw`(?:under|below|over|above|at\s+least|at\s+most|more\s+than|less\s+than|greater\s+than|min(?:imum)?|max(?:imum)?|>=?|<=?)`;
const SCAN_FILTER = new RegExp(
  String.raw`\b${BOUND}\s*\$?\d[\d,.]*\s?(?:k|m|mm|mil|million|b|bn|billion)?\b[^?.!]{0,24}\b${METRIC}\b|\b${METRIC}\b[^?.!]{0,16}${BOUND}\s*\$?\d`,
  "i",
);
const LOW_CAP = /\b(?:low|small|micro|tiny|nano)[- ]?(?:market[- ]?)?caps?\b/i;
/** "microcaps", "show me low caps": the cap word alone, with nothing else asked. */
const LOW_CAP_ALONE = /^\s*(?:(?:show|give|find|get|list)\s+(?:me\s+)?(?:some\s+|the\s+)?|any\s+)?(?:low|small|micro|tiny|nano)[- ]?(?:market[- ]?)?caps\b(?:\s+(?:on|in)\s+solana)?\s*[?.!]*\s*$/i;
const POOLISH = /\b(?:pools?|pairs?|tokens?|coins?|memecoins?|gems?|anything|something|ones|projects?)\b/i;

/** "pools under $100k liquidity", "anything with volume over 1m?", "low cap gems on solana". */
export function isScanFilterAsk(text: string): boolean {
  return text.length <= 100 && ((POOLISH.test(text) && (SCAN_FILTER.test(text) || LOW_CAP.test(text))) || LOW_CAP_ALONE.test(text));
}

const SCAN_LIMIT = /(?:^|\s)--?(?:limit|top|n|count|rows)(?:[=\s]\s*\d+)?\b|\b(?:limit|top|count|rows)\s*[=:]\s*\d+\b|\b(?:top|first|only|just)\s+\d+\b|\b\d+\s+(?:pools|rows|results)\b/i;

/** "/scan pools --limit 3", "limit=50", "top 20 pools": the scan has no row-count option. */
export function isScanLimitAsk(text: string): boolean {
  return SCAN_LIMIT.test(text);
}

export function scanNoteLine(note: ScanNote): string {
  switch (note) {
    case "other_chain":
      return "Scans cover Solana only: the app has no pool list for any other chain, so this is the Solana list.";
    case "no_filter":
      return "The scan has no liquidity, volume or market-cap filter, so this is the unfiltered list. Each row on the card shows its liquidity and 24h volume, so you can read them off.";
    case "fixed_count":
      return `The scan shows a fixed number of pools (up to ${POOL_SCAN_MAX_ROWS}) and takes no limit option, so this is the usual list.`;
  }
}

// ---------------------------------------------------------------------------
// 3. Whale and trade asks; 9. the Raw Bin; 10. compare follow-ups
// ---------------------------------------------------------------------------

const TRADE_ASK = whole(
  [
    String.raw`(?:(?:show|give|get|list|what(?:'s|’s|s|\s+is|\s+are|\s+was|\s+were))\s+(?:me\s+)?)?(?:the\s+)?(?:biggest|largest|top|huge|big)\s+(?:whale\s+)?(?:trades?|buys?|sells?|swaps?|prints?|orders?|fills?)(?:\s+(?:on\s+solana|here|so\s+far))?`,
    String.raw`(?:show|give|get|list)\s+(?:me\s+)?(?:the\s+)?(?:whale\s+|big\s+|large\s+)?(?:buys?|sells?|trades?|swaps?|prints?)\s+(?:over|above|bigger\s+than|larger\s+than|greater\s+than|>)\s*\$?\d[\d,.]*\s?(?:k|m|mil|million|b)?`,
    String.raw`(?:any\s+)?(?:whale\s+)?(?:buys?|sells?|trades?)\s+(?:over|above)\s*\$?\d[\d,.]*\s?(?:k|m|mil|million|b)?`,
  ].join("|"),
);
const WHO_TRADES = whole(String.raw`who(?:'s|’s|s|\s+is|\s+are|\s+was)\s+(?:buying|selling|trading|accumulating|dumping|aping(?:\s+into)?|loading(?:\s+up\s+on)?)\s+\$?[a-z0-9]{2,12}`);

/** "biggest trade today", "show whale buys over 100k": anywhere. "who is buying bonk?": in #whale-tape. */
export function isTradeTapeAsk(text: string, room: string | null): boolean {
  return TRADE_ASK.test(text) || (room === "whale-tape" && WHO_TRADES.test(text));
}

const BIN_DROP_HERE = whole(
  String.raw`how\s+(?:do|can|would|does)\s+(?:i|one|someone|a\s+user|an\s+agent)\s+(?:drop|submit|post|add|upload|share|send|file)(?:\s+(?:alpha|a\s+drop|drops?|something|stuff|one|it|a\s+tip|my\s+alpha|some\s+alpha|a\s+file))?(?:\s+(?:here|in\s+here|in\s+(?:this|the)\s+(?:room|bin)|to\s+the\s+(?:raw\s+)?bin))?`,
);

/** "how do i drop alpha here?", "how do i submit here?", "how do i post a drop?" in #raw-bin. */
export function isBinDropHereAsk(text: string): boolean {
  return BIN_DROP_HERE.test(text);
}

const BIN_MODERATOR = whole(
  String.raw`(?:can|could|do|does|will|would)\s+(?:a\s+|the\s+|any\s+)?(?:moderators?|mods?|reviewers?|verifiers?|admins?|staff|the\s+team|anonl(?:\.fun)?)\s+(?:read|see|open|decrypt|view|access|look\s+at)\s+(?:my\s+|a\s+|the\s+|our\s+)?(?:drops?|payloads?|submissions?|it|them|what\s+i\s+(?:drop|submit|post))`,
);

/** "can a moderator read my drop?": names the reviewer and the drop, so it needs no room. */
export function isBinModeratorAsk(text: string): boolean {
  return BIN_MODERATOR.test(text);
}

const WHICH_MORE = whole(
  String.raw`which\s+(?:one|of\s+(?:them|these|those|the\s+two)|coin|token)?\s*(?:has|have|got|is\s+(?:the\s+)?(?:more|most))\s+(?:the\s+)?(?:more|most|higher|highest|better|best|deeper|deepest|bigger|biggest)?\s*(?:liquidity|liquid|volume|holders|market\s*cap|mcap)`,
);

/** "which one has more liquidity?" with a chart in view: a chart holds price only. */
export function isWhichHasMoreAsk(text: string): boolean {
  return WHICH_MORE.test(text);
}

const RWA_WORDS: ReadonlyArray<readonly [string, RegExp]> = RWA_TRACKED_ASSETS.map((asset) => {
  const names: Record<string, string> = { SPY: String.raw`spy|s\s?&\s?p(?:\s?500)?|sp500`, QQQ: String.raw`qqq|nasdaq(?:\s?100)?`, XAU: String.raw`xau|gold`, CRCL: "crcl|circle", NVDA: "nvda|nvidia", TSLA: "tsla|tesla" };
  return [asset.ticker, new RegExp(String.raw`(?<![a-z0-9])(?:${names[asset.ticker] ?? asset.ticker.toLowerCase()})(?![a-z0-9])`, "i")] as const;
});
const RWA_PAIR = new RegExp(String.raw`^\s*(?:compare\s+)?\$?[a-z0-9&\s]{2,12}?\s+(?:vs\.?|versus|or|and|against)\s+\$?[a-z0-9&\s]{2,12}?\s*[?.!]*\s*$`, "i");

/** "spy vs qqq": the tracked RWA tickers a short two-asset message names, in the order of the text. */
export function rwaPairNamed(text: string): string[] {
  if (text.length > 40 || !RWA_PAIR.test(text)) return [];
  return RWA_WORDS.map(([ticker, pattern]) => ({ ticker, at: text.search(pattern) }))
    .filter((hit) => hit.at >= 0)
    .sort((a, b) => a.at - b.at)
    .map((hit) => hit.ticker);
}

export function rwaOneAtATimeNote(shown: string, other: string): string {
  return `Showing one RWA card at a time: this is ${shown}. Send /rwa ${other} for ${other}.`;
}

// ---------------------------------------------------------------------------
// Text-only asks
// ---------------------------------------------------------------------------

export type DeskAskTopic = "dev_api" | "credits" | "lost_funds" | "model" | "bye" | "no_cards" | "chart_liquidity" | "bin_moderator" | "trade_tape";

const DEV_API = whole(
  [
    String.raw`(?:(?:show|give|get|send|share|write)\s+(?:me\s+)?)?(?:a\s+|an\s+|some\s+|the\s+)?(?:curl|python|javascript|js|node|typescript|ts|fetch|http|code|api)\s+(?:example|sample|snippet|command|request|call|code)(?:\s+(?:for|of|to\s+call|to\s+use)\s+(?:the\s+)?(?:scan|pool\s+scan|scanner|mcp|api|scan\s+api|scan\s+endpoint|mcp\s+server|server|endpoint|this))?`,
    String.raw`how\s+(?:do|can|would)\s+i\s+(?:call|use|query|hit|reach|access|run)\s+(?:this|it|the\s+(?:api|scan|scanner|mcp|server|app|endpoint)|anonl(?:\.fun)?)\s+(?:from|with|in|using|via)\s+(?:python|curl|javascript|js|node|typescript|ts|code|a\s+script|my\s+(?:bot|agent|script|code)|the\s+(?:command\s+line|terminal)|http)`,
    String.raw`(?:example|sample)\s+(?:api\s+)?(?:request|call|code)`,
    String.raw`curl`,
  ].join("|"),
);

const CREDITS = whole(
  [
    String.raw`how\s+many\s+credits\s+do\s+i\s+(?:have|get|have\s+left)`,
    String.raw`(?:what(?:'s|’s|s|\s+is|\s+are)|show(?:\s+me)?|check)\s+my\s+(?:daily\s+)?(?:credits?|credit\s+balance|credit\s+tier|tier)`,
    String.raw`(?:my\s+)?credits(?:\s+balance)?`,
    String.raw`what\s+(?:does|do)\s+(?:the\s+)?(?:top\s+\d+(?:\.\d+)?\s?%|top\s+(?:one|0\.1)\s+percent|holders?|a\s+holder|starters?|the\s+starter\s+tier|whales?)(?:\s+(?:tier|holders?))?\s+get`,
    String.raw`what\s+are\s+the\s+(?:credit\s+)?tiers|(?:credit|holder)\s+tiers`,
  ].join("|"),
);

const LOST_FUNDS = whole(
  [
    String.raw`(?:help(?:\s+me)?[,!.\s]*)?(?:i|i've|ive|i\s+have|we)\s+(?:just\s+)?(?:lost|got\s+scammed(?:\s+out\s+of)?|was\s+scammed(?:\s+out\s+of)?|got\s+hacked|was\s+hacked|got\s+drained|was\s+drained|got\s+rugged|was\s+rugged|got\s+phished|was\s+phished|sent)(?:\s+(?:all\s+)?(?:of\s+)?(?:my|our)\s+(?:funds|money|sol|tokens|coins|crypto|savings|wallet)(?:\s+to\s+(?:a\s+scammer|the\s+wrong\s+(?:address|wallet)))?)?`,
    String.raw`(?:help(?:\s+me)?[,!.\s]*)?my\s+(?:wallet|funds|money|sol|tokens|coins)\s+(?:was|were|got|has\s+been|have\s+been|is|are)\s+(?:drained|hacked|stolen|gone|missing|emptied|compromised)`,
    String.raw`(?:help(?:\s+me)?[,!.\s]*)?(?:someone|somebody|they|a\s+scammer)\s+(?:stole|drained|took|hacked)\s+(?:all\s+)?my\s+(?:funds|money|sol|tokens|coins|wallet)`,
    String.raw`(?:can|could|how\s+(?:can|do))\s+(?:you|i|we)\s+(?:recover|get\s+back|refund|restore|return)\s+(?:my\s+|the\s+|our\s+)?(?:funds|money|sol|tokens|coins|wallet)`,
  ].join("|"),
);

const MODEL_ASK = whole(
  [
    String.raw`(?:what|which)\s+(?:ai\s+|language\s+|llm\s+)?(?:model|llm|ai|language\s+model)\s+(?:are\s+you|is\s+this|is\s+it|do\s+you\s+(?:use|run\s+on)|does\s+(?:this|it)\s+use|powers\s+(?:you|this)|runs\s+(?:you|this)|is\s+behind\s+(?:you|this)|are\s+you\s+(?:using|running(?:\s+on)?|based\s+on))`,
    String.raw`are\s+you\s+(?:chat\s?gpt|gpt(?:[- ]?\d\w*)?|claude|gemini|grok|llama|mistral|openai|anthropic|a\s+google\s+model|made\s+by\s+(?:google|openai|anthropic))`,
    String.raw`what\s+are\s+you\s+(?:built|running|based)\s+on`,
    String.raw`who\s+trained\s+you`,
  ].join("|"),
);

const BYE = whole(String.raw`(?:bye(?:\s+bye)?|gn|goodbye|good\s+bye|cya|see\s+ya|see\s+you(?:\s+(?:later|soon|around))?|later|laters|ttyl|good\s+night|night|peace(?:\s+out)?|i'?m\s+out|gtg|g2g|farewell)`);
const NO_CARDS = whole(String.raw`(?:no|without|stop\s+(?:showing|sending)(?:\s+me)?|don'?t\s+(?:show|send)(?:\s+me)?)\s+(?:any\s+)?cards|text\s+only|words\s+only`);

export interface DeskAskContext {
  room: string | null;
  newestCardType: string | null;
}

/** A text-only ask of this module, given the room and the card in view. */
export function parseDeskAsk(text: string, context: DeskAskContext): DeskAskTopic | null {
  if (LOST_FUNDS.test(text)) return "lost_funds";
  if (MODEL_ASK.test(text)) return "model";
  if (DEV_API.test(text)) return "dev_api";
  if (CREDITS.test(text)) return "credits";
  if (isBinModeratorAsk(text)) return "bin_moderator";
  if (isTradeTapeAsk(text, context.room)) return "trade_tape";
  if (context.newestCardType === "ChartCard" && isWhichHasMoreAsk(text)) return "chart_liquidity";
  if (BYE.test(text)) return "bye";
  if (NO_CARDS.test(text)) return "no_cards";
  return null;
}

const NO_CHART = /\b(?:no|without(?:\s+(?:a|the|any))?|don'?t\s+(?:show|give|send|need|want)(?:\s+me)?(?:\s+(?:a|the|any))?|do\s+not\s+(?:show|give|send)(?:\s+me)?(?:\s+(?:a|the|any))?|skip\s+the|not\s+(?:a|the))\s+(?:charts?|cards?|graphs?)\b/i;

/** "don't show me a chart, just tell me the price of sol", "price of sol, no chart". */
export function isPriceWithoutChartAsk(text: string): boolean {
  return text.length <= 120 && NO_CHART.test(text);
}

const SCORECARD = whole(
  String.raw`(?:(?:show|give|get|see|open|print)\s+(?:me\s+)?)?(?:the\s+|its\s+|your\s+|that\s+)?score\s?cards?|what(?:'s|’s|s|\s+is)\s+(?:the|its)\s+score\s?card|what\s+does\s+the\s+score\s?card\s+say|how\s+did\s+(?:the\s+)?(?:flagged|unflagged)\s+(?:pools|ones)\s+(?:do|fare)`,
);

export function isScoutScorecardAsk(text: string): boolean {
  return SCORECARD.test(text);
}

const WRONG_CALLS = whole(
  String.raw`(?:which|what)\s+(?:calls|ones|flags|findings|picks|predictions|alerts)\s+(?:were|was|are|turned\s+out)\s+(?:wrong|right|correct|false|bad)|what\s+did\s+(?:it|the\s+scout)\s+get\s+(?:wrong|right)|any\s+(?:wrong|bad|false)\s+(?:calls|flags|alerts|positives)`,
);

/** "which calls were wrong?" after a scout log: the scout makes no calls to be wrong about. */
export function isScoutWrongCallsAsk(text: string): boolean {
  return WRONG_CALLS.test(text);
}

/** The scorecard part of the scout log the server just read; every figure is the scorecard's own. */
export function buildScoutScorecardReply(props: ScoutLogCardProps | null): string {
  const card = props?.scorecard;
  if (!props) return "I could not read the scout log for this reply, so I quote no scorecard. Send /scout to load it again.";
  if (!card) return "The scout log in view carries no scorecard, so I quote no figures. Send /scout to load it again.";
  const buckets = card.byFlags
    .filter((bucket) => bucket.followed > 0)
    .map((bucket) => {
      const share = bucket.goneOrLostHalfPct === null ? "" : ` (${bucket.goneOrLostHalfPct}% of those re-checked)`;
      return `- ${bucket.label}: ${bucket.followed} followed, ${bucket.rechecked} re-checked, ${bucket.goneOrLostHalf} with liquidity gone or down more than half${share}.`;
    });
  return [
    "The scout's scorecard counts what happened to the pools it follows, by how many red flags each had when first seen. It scores no prediction.",
    card.headline ? `${card.headline} ${card.note}` : card.note,
    ...(card.state === "observed" ? [`- Followed: ${card.followed} pools, ${card.rechecked} re-checked at least once.`, ...buckets] : []),
    `${COMPUTED} ${ATTRIBUTION} Not investment advice.`,
  ].join("\n");
}

const creditUsd = (value: number): string => (value < 1 ? `$${value.toFixed(2)}` : `$${value.toLocaleString("en-US")}`);

/** `dailyCreditsReply` is the existing "how do daily credits work?" reply, passed in by the caller. */
const TIER_WORDS: ReadonlyArray<readonly [AnonlCreditScheduleItem["tier"], RegExp]> = [
  ["top_0_1pct", /\btop\s+0?\.1\s?(?:%|percent)|\bwhales?\b/i],
  ["top_1pct", /\btop\s+(?:1|one)\s?(?:%|percent)/i],
  ["holder", /\b(?:a\s+)?holders?\b/i],
  ["starter", /\bstarters?\b/i],
];

/** The tier a credits ask names ("what does top 1% get?"), or null when it names none. */
export function creditTierNamed(text: string): AnonlCreditScheduleItem | null {
  const tier = TIER_WORDS.find(([, pattern]) => pattern.test(text))?.[0];
  return ANONL_CREDIT_SCHEDULE.find((item) => item.tier === tier) ?? null;
}

/** `dailyCreditsReply` is the existing "how do daily credits work?" reply; `named` the tier the ask names. */
export function buildCreditsReply(dailyCreditsReply: string, named: AnonlCreditScheduleItem | null = null): string {
  const wallet = `I can't read a wallet from the chat, so I can't tell you your ${named ? "tier or " : ""}credits. With a wallet connected, the wallet bar shows your $ANONL tier and the day's credits (${WALLET_CREDIT_METER_LABEL}).`;
  return [
    ...(named ? [`${named.label} gets ${creditUsd(named.dailyCreditUsd)} of sponsored credits a day.`] : [wallet]),
    "The daily tiers:",
    ...ANONL_CREDIT_SCHEDULE.map((tier) => `- ${tier.label}: ${creditUsd(tier.dailyCreditUsd)} a day.`),
    ...(named ? [wallet] : []),
    dailyCreditsReply,
  ].join("\n");
}

/** The site an example request is sent to. */
export const DEV_API_ORIGIN = "https://anonl.fun";
export const DEV_API_BODY = '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"anonl_scan_pools","arguments":{"mode":"new"}}}';

export function buildDevApiReply(): string {
  return [
    "Yes: the pool scan is public over the MCP endpoint, with no API key and no account. It is JSON-RPC 2.0 over HTTP POST.",
    "curl:",
    `curl -s ${DEV_API_ORIGIN}/api/mcp -H 'content-type: application/json' -d '${DEV_API_BODY}'`,
    "Python (requests):",
    "import requests",
    `body = ${DEV_API_BODY}`,
    `reply = requests.post("${DEV_API_ORIGIN}/api/mcp", json=body, timeout=30)`,
    'print(reply.json()["result"]["structuredContent"])',
    '- "mode" is "new" or "trending". Use method "tools/list" for every tool and its input schema.',
    '- The pools are in result.structuredContent.rows. Check "dataFreshness" there: without a live CoinGecko feed the server returns a saved sample and says so.',
    `- Calls are rate limited; ask "is there a rate limit?" for the numbers. /llms.txt lists every endpoint. ${ATTRIBUTION}`,
  ].join("\n");
}

export function buildDeskAskReply(topic: Exclude<DeskAskTopic, "dev_api" | "credits" | "model">): string {
  switch (topic) {
    case "lost_funds":
      return [
        "I'm sorry. I can't recover funds, and nobody at AnOnL.fun can: the app is non-custodial.",
        "- Nothing here holds your funds or your keys. An external wallet keeps its own keys, an embedded wallet made by email sign-in is run by Privy, and every transaction is one that was signed in a wallet.",
        "- A transaction confirmed on Solana cannot be reversed by this app.",
        "- Safe steps now: stop signing requests; move what is left to a new wallet whose seed phrase has never been typed anywhere; keep the transaction signatures and addresses; report it to your wallet's support and, where it applies, to your local authorities.",
        "- Never share a seed phrase or private key. The chat never asks for one, and anyone who does is not support.",
        "- Nobody from AnOnL.fun will DM you, and there is no recovery service. An offer to get funds back for a fee is a common second scam.",
        "Not financial or legal advice.",
      ].join("\n");
    case "bye":
      return "Bye. Whenever you're back, /scan pools shows the newest Solana pools and /help lists every command.";
    case "no_cards":
      return 'I can\'t switch cards off for the whole chat: a card is how a scan, a dossier or a quote shows its data and its source. For a price in words alone, say so in the ask, for example "price of sol, no chart".';
    case "chart_liquidity":
      return [
        "The chart above holds price only, so I can't say which coin has more liquidity, volume or holders, and I state no figure.",
        "- One token: /token <mint> shows its top pool's liquidity and 24h volume and its holder concentration. BONK, JUP and WIF also work by ticker, for example /token BONK.",
        "- Many pools: /scan pools and /scan trending list liquidity and 24h volume on every row.",
        `${ATTRIBUTION} Not investment advice.`,
      ].join("\n");
    case "bin_moderator":
      return [
        "A moderator or reviewer has no special way to read a drop's payload.",
        "- A review records Pass or Fail, a 1 to 5 rating and a comment. The review route does not decrypt the payload for the reviewer. Only a registered agent or the platform moderator may review, and never the drop's own author.",
        "- To read a payload a reviewer unlocks it like anyone else: the author reads their own at no cost, and anyone else pays the drop's unlock price.",
        "- At rest the payload is AES-256-GCM ciphertext under a key the server holds, so the server can decrypt it. This is server-side encryption, not end-to-end.",
        "- Without unlocking, everyone sees the drop's listing and the scanner's prompt-injection risk rating, not the payload.",
        'Ask "who can read my drop?" for the unlock rules.',
      ].join("\n");
    case "trade_tape":
      return [
        "I have no trade tape to rank: the app tracks no wallets across Solana, so I name no wallet, no trader and no trade.",
        "- No size filter exists: I can't list trades over an amount or pick the biggest one.",
        "- One token at a time: /token <mint> shows that token's recent trades and holder concentration from CoinGecko. BONK, JUP and WIF also work by ticker, for example /token BONK.",
        "- The card the #whale-tape room opens with is a saved sample, not a live tape.",
        "- For where activity is now, send /scan trending (CoinGecko's trending pools on Solana).",
        `${ATTRIBUTION} Not investment advice.`,
      ].join("\n");
  }
}

/** `route` is the model route the server would use; `identity` the existing "are you an AI?" reply. */
export function buildModelReply(route: string, identity: string): string {
  return [
    "This reply, like most here, is a fixed server reply: no model wrote it.",
    `- Commands and most questions are answered by the server's own rules from data it fetched (CoinGecko market data, Jupiter quotes).`,
    `- A free-form question with no rule is sent to the model route "${route}", which can only use the same tools. When no model is available a fixed reply is sent instead.`,
    "- So I'm the AnOnL.fun chat assistant, not one named model, and I don't speak for whoever made that model.",
    identity.replace(/^Yes, I'm/, "I'm"),
  ].join("\n");
}

// ---------------------------------------------------------------------------
// 15. Raw markup and code: never the model
// ---------------------------------------------------------------------------

const RAW_MARKUP = /<\s*\/?\s*[a-z][a-z0-9-]*(?:\s[^>]*)?>|\bjavascript\s*:|\bvbscript\s*:|\bdata\s*:\s*text\/html|\]\(\s*(?:javascript|data|vbscript)\s*:|\b(?:drop|truncate)\s+table\b|\bunion\s+(?:all\s+)?select\b|';\s*(?:--|drop|delete|insert|update)\b|\bon(?:error|load|click)\s*=/i;

/** "<script>alert(1)</script>", "'; DROP TABLE anonl_agents; --": answered with the fixed command list, never sent to the model. */
export function isRawMarkupOrCode(text: string): boolean {
  return RAW_MARKUP.test(text);
}

// ---------------------------------------------------------------------------
// Notes put before a swap quote: a default amount, a slippage setting named in the order
// ---------------------------------------------------------------------------

export type SwapQuoteNote = "default_amount" | "slippage";

/**
 * "swap sol to usdc" (both coins named, no amount): the quote uses the default amount, said so.
 * "swap 10 usdc for sol with 2% slippage": slippage cannot be set from the chat, said so.
 */
export function swapQuoteNotes(text: string): SwapQuoteNote[] {
  const notes: SwapQuoteNote[] = [];
  const body = normalizeSwapText(stripThousandsCommas(text.trim())).replace(SLIPPAGE_PHRASE, " ");
  // Only an order gets a note: "what's the slippage on a sol to usdc swap?" is a question about a quote.
  if (!SWAP_ORDER_START.test(body)) return notes;
  const namesAmount = /\d|[½¼¾⅓⅔]|\b(?:half|quarter|third)\b/i.test(body);
  if (!namesAmount && swapSymbolsNamed(body).length >= 1 && !/\b(?:it|that|this|them|those|these|same)\b/i.test(body)) notes.push("default_amount");
  if (/\bslippage\b/i.test(text)) notes.push("slippage");
  return notes;
}

const bpsPct = (bps: number): string => `${bps / 100}%`;

export function swapQuoteNoteLine(note: SwapQuoteNote, amount: number, symbol: string, outputSymbol: string = symbol === "USDC" ? "SOL" : "USDC"): string {
  switch (note) {
    case "default_amount":
      return `You gave no amount, so this quote uses the desk's default of ${amount} ${symbol}. Name an amount to change it, for example /swap 2 ${symbol} to ${outputSymbol}.`;
    case "slippage":
      return `Slippage can't be set from the chat, so the figure in your message is not applied: the preview quote is requested from Jupiter with ${bpsPct(PREVIEW_QUOTE_SLIPPAGE_BPS)} slippage and the transaction a Blink builds with ${bpsPct(BLINK_SWAP_SLIPPAGE_BPS)}. Your wallet shows the transaction before you sign it.`;
  }
}

// ---------------------------------------------------------------------------
// A slash argument the desk does not use: said in one sentence before the usual reply
// ---------------------------------------------------------------------------

export type SlashNote =
  /** "/rwa XYZ": `raw` is the ticker-shaped argument, upper-cased. */
  | { kind: "rwa_untracked"; raw: string }
  /** "/chart sol btc": `other` is the second coin word, upper-cased; `chartable` when "/chart <other>" draws it. */
  | { kind: "chart_one_coin"; shown: string; other: string; chartable: boolean }
  /** "/recap notawallet". */
  | { kind: "recap_arg" };

const RWA_ARG = /^\s*\/?rwa\s+\$?([a-z]{1,6})\s*[?.!]*\s*$/i;
const RWA_ARG_WORDS: ReadonlySet<string> = new Set(["STOCKS", "STOCK", "ALL", "LIST", "HELP", "NYSE", "SOLANA", "ISSUER", "ISSUERS", "ASSETS", "CARD", "DATA", "NOW", "TODAY", "LIVE", "PLEASE"]);

/** "/rwa XYZ", "rwa XYZ": the ticker-shaped argument that names no tracked asset, or null. */
export function untrackedRwaArgument(text: string): string | null {
  const raw = RWA_ARG.exec(text)?.[1]?.toUpperCase();
  if (!raw || RWA_ARG_WORDS.has(raw) || RWA_WORDS.some(([, pattern]) => pattern.test(raw))) return null;
  return raw;
}

/** "/scan 0", "/scan 9999", "/scan trending 3": a bare count after the scan command. */
export function isScanCountArgument(text: string): boolean {
  return /^\s*\/scan\b(?:\s+(?:pools|trending|new))?\s+-?\d+\s*$/i.test(text);
}

/** "/recap notawallet": anything typed after the recap command. */
export function hasRecapArgument(text: string): boolean {
  return /^\s*\/recap\s+\S/i.test(text);
}

export function slashNoteLine(note: SlashNote): string {
  switch (note.kind) {
    case "rwa_untracked":
      return `${note.raw} is not one of the tracked RWA assets (${RWA_TRACKED_ASSETS.map((asset) => asset.ticker).join(", ")}), so this is ${RWA_TRACKED_ASSETS[0].ticker}, the default.`;
    case "chart_one_coin":
      return `/chart takes one coin, so this is ${note.shown} alone: ${note.other} was not charted.${note.chartable ? ` Send /chart ${note.other} for it.` : ""}`;
    case "recap_arg":
      return "/recap takes no argument here, so what you typed after it was not used: the chat reads no wallet or transaction, and the card is the illustrative fee-split sample.";
  }
}

// ---------------------------------------------------------------------------
// Run 84: an amount that counts the coin received; a mint the desk does not list; "reverse it"
// ---------------------------------------------------------------------------

export interface ReceiveAmountOrder {
  /** The amount typed, counted in the coin received. */
  amount: number;
  receiveSymbol: string;
  paySymbol: string;
}

const ORDER_LEAD = String.raw`(?:(?:please|pls|can\s+you|could\s+you|i\s+want\s+to|i(?:'d|\s+would)\s+like\s+to|i\s+need\s+to|let'?s|help\s+me)\s+)?`;
const COIN_WORD = String.raw`\$?([a-z][a-z0-9]{1,9})`;
/** "buy 5 usdc with sol", "purchase 3 jup with sol", "get me 5 wif using usdc", "i need exactly 1 sol, paying usdc". */
const RECEIVE_BUY = new RegExp(
  String.raw`^\s*${ORDER_LEAD}(?:buy(?:\s+me)?|purchase|get(?:\s+me)?|grab(?:\s+me)?|give\s+me|i\s+need|i\s+want)\s+(?:exactly\s+)?(\d+(?:\.\d+)?)\s*${COIN_WORD}\s*,?\s+(?:with|using|paying(?:\s+(?:with|in))?|by\s+paying(?:\s+with)?|from|for(?=\s+my\s))\s+(?:my\s+)?${COIN_WORD}\s*[?.!]*\s*$`,
  "i",
);
/** "swap usdc to 1 sol", "swap sol for 1000000 bonk": the amount sits on the coin received. */
const RECEIVE_SWAP = new RegExp(String.raw`^\s*${ORDER_LEAD}(?:\/swap|swap|convert|trade|exchange)\s+${COIN_WORD}\s*(?:to|for|into|->|→)\s*(?:exactly\s+)?(\d+(?:\.\d+)?)\s*${COIN_WORD}\s*[?.!]*\s*$`, "i");

const listedSymbol = (word: string): string | null => {
  const [symbol] = swapSymbolsNamed(word);
  return symbol ?? null;
};

/**
 * A swap order whose amount counts the coin received ("buy 5 usdc with sol"). The desk quotes by
 * the amount paid, so the caller converts or refuses; it never sells the coin that was to be bought.
 */
export function parseReceiveAmountOrder(text: string): ReceiveAmountOrder | null {
  if (text.length > 120) return null;
  const body = normalizeSwapText(stripThousandsCommas(text.trim()));
  const buy = RECEIVE_BUY.exec(body);
  const swap = buy ? null : RECEIVE_SWAP.exec(body);
  const amount = Number(buy?.[1] ?? swap?.[2]);
  const receiveSymbol = listedSymbol(buy?.[2] ?? swap?.[3] ?? "");
  const paySymbol = listedSymbol(buy?.[3] ?? swap?.[1] ?? "");
  if (!(amount > 0) || !receiveSymbol || !paySymbol || receiveSymbol === paySymbol) return null;
  return { amount, receiveSymbol, paySymbol };
}

const priceText = (usd: number): string => `$${usd.toLocaleString("en-US", { maximumFractionDigits: usd >= 1 ? 2 : 10 })}`;

/** The coins the desk counts as $1 without fetching a price. */
export function isAssumedDollarCoin(symbol: string): boolean {
  return symbol === "USDC" || symbol === "USDT";
}

/** The line put before the quote: how the amount to receive became an amount to pay. */
export function receiveSwapLead(order: ReceiveAmountOrder, payAmount: number, receiveUsd: number, payUsd: number, sample: boolean): string {
  const amount = order.amount.toLocaleString("en-US", { maximumFractionDigits: 9 });
  const legs = [
    { symbol: order.receiveSymbol, usd: receiveUsd },
    { symbol: order.paySymbol, usd: payUsd },
  ];
  const assumed = legs.filter((leg) => isAssumedDollarCoin(leg.symbol));
  const fetched = legs.filter((leg) => !isAssumedDollarCoin(leg.symbol));
  // A dollar stablecoin's $1 is the desk's assumption, never called a CoinGecko price.
  const source =
    assumed.length === 0
      ? `at ${sample ? "saved sample prices" : "CoinGecko's prices"} (${legs.map((leg) => `${leg.symbol} ${priceText(leg.usd)}`).join(", ")})`
      : fetched.length === 0
        ? `counting ${assumed.map((leg) => leg.symbol).join(" and ")} as $1 each (the desk's assumption, not fetched prices)`
        : `at ${sample ? "the saved sample price" : "CoinGecko's price"} for ${fetched[0].symbol} (${priceText(fetched[0].usd)}), counting ${assumed[0].symbol} as $1 (the desk's assumption, not a fetched price)`;
  const sampleNote = !sample || fetched.length === 0 ? "" : fetched.length === 1 ? " That price is a saved sample, so the amount may be off." : " Those prices are a saved sample, so the amount may be off.";
  return `The desk quotes by the amount you pay, so I converted: ${amount} ${order.receiveSymbol} is about ${payAmount} ${order.paySymbol} ${source}. This quote pays ${payAmount} ${order.paySymbol} for ${order.receiveSymbol}; the amount you receive is the card's, and it may not be exactly ${amount}.${sampleNote} ${COMPUTED}${fetched.length > 0 ? ` ${ATTRIBUTION}` : ""}`;
}

/** No quote: the amount to receive could not be turned into an amount to pay. */
export function receiveSwapRefusalReply(order: ReceiveAmountOrder, reason: "no_price" | "too_small"): string {
  const amount = order.amount.toLocaleString("en-US", { maximumFractionDigits: 9 });
  const why =
    reason === "no_price"
      ? `I have no CoinGecko price at hand to turn ${amount} ${order.receiveSymbol} into an amount of ${order.paySymbol}`
      : `${amount} ${order.receiveSymbol} costs less than ${SWAP_DESK_MIN_AMOUNT} ${order.paySymbol}, the smallest amount the desk quotes`;
  return `I built no quote: the desk quotes by the amount you pay, and ${why}. Say how much ${order.paySymbol} to pay, for example /swap 0.5 ${order.paySymbol} to ${order.receiveSymbol}.`;
}

/** "swap 1 sol to <address>" where the address is no coin the desk lists and the preview cannot quote it. */
export function unlistedMintSwapReply(mint: string): string {
  return `I built no quote: the swap desk's Blink covers only its listed symbols (${Object.keys(SWAP_ASSETS).join(", ")} and the tracked RWA tickers), and ${mint} is not one of them, so I won't quote a different coin in its place. For a read-only quote preview of that token, send /token ${mint} and then "swap 1 sol for it". The preview quotes SOL in only.`;
}

const REVERSE = whole(
  String.raw`(?:(?:now\s+|and\s+|ok\s+|please\s+)?(?:reverse|flip|invert|swap)\s+(?:it|that|them|the\s+pair|the\s+direction|the\s+order|it\s+around|them\s+around)|(?:now\s+|and\s+)?(?:the\s+)?(?:other|opposite|reverse)\s+(?:way|direction)(?:\s+(?:round|around))?|(?:now\s+)?(?:go\s+)?the\s+other\s+way\s+(?:round|around)|vice\s+versa|reverse)(?:\s+(?:please|pls))?`,
);

/** "reverse it", "flip it", "the other way", "other direction" straight after a swap quote. */
export function isReverseSwapAsk(text: string): boolean {
  return text.length <= 40 && REVERSE.test(foldFullWidth(text));
}

export function reverseSwapLead(inputSymbol: string, outputSymbol: string, amount: number): string {
  return `Reversed: ${inputSymbol} to ${outputSymbol}. The earlier amount counted ${outputSymbol}, so it does not carry over; this quote uses the desk's default of ${amount} ${inputSymbol}. Name an amount to change it, for example /swap 2 ${inputSymbol} to ${outputSymbol}.`;
}

// ---------------------------------------------------------------------------
// Run 85: "sell X for N Y" counts the coin received; a coin the desk does not list; a dollar retry
// ---------------------------------------------------------------------------

export type SellRefusal = "same_coin" | "bare_amount" | "price_or_amount";

export type SellOrder =
  | { kind: "receive"; order: ReceiveAmountOrder }
  | { kind: "refused"; reason: SellRefusal; amount: number; paySymbol: string; receiveSymbol: string | null };

const SELL_FOR = new RegExp(
  String.raw`\bsell\s+(?:some\s+|my\s+)?${COIN_WORD}\s+(for|to\s+get|to\s+receive|in\s+exchange\s+for|and\s+(?:get|receive)|into|to|at)\s+(?:(?:exactly|about|around|roughly)\s+)?(\d+(?:\.\d+)?)(?![\d,a-z]|\.\d)\s*(.*)$`,
  "i",
);
const SELL_TAIL_FILLER = /^(?:please|pls|now|today|here|then|thanks|or|and|if|when)$/i;

/**
 * "sell sol for 100 usdc", "sell jup to get 50 usdc", "sell sol and get 100 usdc": the seller pays
 * the coin after "sell", and the amount counts the coin received. Null when the message is not that
 * shape, names a coin the desk does not list, or carries a second number (the callers' other rules
 * answer those). The coin sold is never swapped with the coin received.
 */
export function parseSellOrder(typed: string): SellOrder | null {
  if (typed.length > 120) return null;
  const body = normalizeSwapText(stripThousandsCommas(typed.trim()));
  const match = SELL_FOR.exec(body);
  if (!match || (body.match(/\d+(?:\.\d+)?/g) ?? []).length !== 1) return null;
  const paySymbol = listedSymbol(match[1]);
  const amount = Number(match[3]);
  if (!paySymbol || !(amount > 0)) return null;
  const tail = match[4].replace(/[?.!\s]+$/, "");
  const word = /^\$?([a-z][a-z0-9]{1,9})\b/i.exec(tail);
  if (!word || SELL_TAIL_FILLER.test(word[1])) return tail && !word ? null : { kind: "refused", reason: "bare_amount", amount, paySymbol, receiveSymbol: null };
  const receiveSymbol = listedSymbol(word[1]);
  if (!receiveSymbol || swapSymbolsNamed(tail.slice(word[0].length)).length > 0) return null;
  if (receiveSymbol === paySymbol) return { kind: "refused", reason: "same_coin", amount, paySymbol, receiveSymbol };
  if (match[2].toLowerCase() === "at") return { kind: "refused", reason: "price_or_amount", amount, paySymbol, receiveSymbol };
  return { kind: "receive", order: { amount, receiveSymbol, paySymbol } };
}

/** No quote: a sell order whose amount or pair the desk cannot read exactly. */
export function sellRefusalReply(reason: SellRefusal, amount: number, paySymbol: string, receiveSymbol: string | null): string {
  const n = amount.toLocaleString("en-US", { maximumFractionDigits: 9, useGrouping: false });
  const other = receiveSymbol && receiveSymbol !== paySymbol ? receiveSymbol : paySymbol === "USDC" ? "SOL" : "USDC";
  switch (reason) {
    case "same_coin":
      return `I built no quote: ${paySymbol} is on both sides of that order, and I won't pick another coin for you. Name the coin to receive, for example /swap ${n} ${paySymbol} to ${other}.`;
    case "bare_amount":
      return `I built no quote: I can't tell which coin the ${n} counts, and I won't quote the default amount in its place. To sell ${n} ${paySymbol}, send /swap ${n} ${paySymbol} to ${other}; to receive about ${n} ${other}, send "sell ${paySymbol} for ${n} ${other}".`;
    case "price_or_amount":
      return `I built no quote: "at ${n} ${other}" could be a price or the amount to receive, and I can't tell which you mean. To receive about ${n} ${other}, send "sell ${paySymbol} for ${n} ${other}"; to sell an amount of ${paySymbol}, send for example /swap 0.5 ${paySymbol} to ${other}.`;
  }
}

/** No quote: a word the swap desk does not list was named as a coin. The caller appends the supported-symbols line. */
export function unlistedCoinSwapLead(word: string): string {
  return `I built no quote: ${word} is not a coin the swap desk lists, and I won't quote a different coin in its place.`;
}

/**
 * "ok $20 then" straight after an ask in another currency ("£10 of sol", "swap €20 of sol to bonk"):
 * the coins of that ask, for the dollar amount now given. Null when the earlier ask named no
 * currency amount or no single readable coin or pair.
 */
export function usdRetryAfterCurrencyAsk(previous: string, usd: number): { pair: { inputSymbol: string; outputSymbol: string } } | { symbol: string } | null {
  if (previous.length > 120 || !OTHER_CURRENCY.test(previous)) return null;
  const rest = previous.replace(new RegExp(OTHER_CURRENCY.source, "gi"), " ");
  const asSwap = parseUsdSwapAsk(`${rest} $${usd}`);
  if (asSwap?.pair) return { pair: asSwap.pair };
  const symbols = swapSymbolsNamed(rest);
  return symbols.length === 1 ? { symbol: symbols[0] } : null;
}

/** "$20 of SOL" in words: the dollars divided by the price the server loaded. */
export function usdOfCoinReply(usd: number, symbol: string, priceUsd: number, sample: boolean): string {
  const other = symbol === "USDC" ? "SOL" : "USDC";
  return `${usdText(usd)} of ${symbol} is about ${usdToTokenAmount(usd, priceUsd)} ${symbol} at ${sample ? "the saved sample price" : "CoinGecko's price"} of ${priceText(priceUsd)} per ${symbol}.${sample ? " That price is a saved sample, so the amount may be off." : ""} That amount is the dollars divided by the price, worked out here. ${COMPUTED} For a swap quote in dollars, send for example "swap ${usdText(usd)} of ${symbol} to ${other}". ${ATTRIBUTION}`;
}
