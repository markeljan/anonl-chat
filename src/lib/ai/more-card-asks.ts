/**
 * More questions about the card in view that the server answers at once: follow-ups with a typo
 * in one of a few follow-up words, the launch card ("how do i buy it?", "what is the price?"),
 * the RWA card ("who issues it?"), the alpha card ("more", "what does the score mean?"), the
 * chart ("compare to wif", "what is the market cap?") and the recap card ("which trade made the
 * most?").
 *
 * Pure and client-safe. Every figure comes from props the server fetched itself or from a
 * constant mirrored from the file that sets it (drift-tested in more-card-asks.test.ts).
 */
import type { NewsTweetCardProps, RwaBreakdownCardProps, TokenLaunchCardProps } from "@/contracts/cards";
import { formatCompactUsd } from "@/lib/agents/scout-text";
import { isLiveRwaAttribution } from "./rwa-card";

const LEAD = String.raw`(?:(?:and|ok|okay|so|then|now|please|pls|hmm|cool|nice|wait|but|hey)[,\s]+)*`;
const TAIL = String.raw`(?:\s+(?:please|pls|then|instead|too|though|later|now|here))?\s*[?.!]*\s*$`;
const whole = (body: string): RegExp => new RegExp(String.raw`^\s*${LEAD}(?:${body})${TAIL}`, "i");
const COMPUTED = "App-computed — not a CoinGecko field.";

// ---------------------------------------------------------------------------
// Typos in follow-up words
// ---------------------------------------------------------------------------

/**
 * Misspellings of the few words a follow-up turns on. Each entry is a non-word (or, for "whos"
 * and "whats", the apostrophe-less form), so no correctly spelled message is changed. The
 * corrected text is used only when it resolves to a follow-up about the card in view.
 */
const TYPO_WORDS: Readonly<Record<string, string>> = {
  wich: "which", whcih: "which", whihc: "which", wihch: "which", wihc: "which",
  frist: "first", fisrt: "first", firts: "first", frst: "first",
  secnd: "second", secodn: "second", seocnd: "second", scond: "second",
  thrid: "third", thid: "third",
  abuot: "about", abotu: "about", aobut: "about",
  liqudity: "liquidity", liquidty: "liquidity", liqiudity: "liquidity", liquidiy: "liquidity", liqidity: "liquidity", liquitidy: "liquidity",
  qoute: "quote", quoet: "quote", qutoe: "quote", qoutes: "quotes",
  holdr: "holder", hoder: "holder", hloder: "holder", holdrs: "holders", hoders: "holders", hloders: "holders",
  hw: "how",
  whos: "who's", whats: "what's",
  safst: "safest", saftest: "safest", safets: "safest", safesst: "safest",
  teh: "the",
  // The scout log's own asks: "wat was the bigest move?", "why was it hled?"
  wat: "what", waht: "what", wht: "what", whta: "what",
  wyh: "why", whyy: "why",
  bigest: "biggest", biggst: "biggest", bigggest: "biggest", biggets: "biggest",
  smalest: "smallest", smallst: "smallest",
  largst: "largest", lagrest: "largest",
  hled: "held", hedl: "held", helld: "held",
  mvoe: "move", moev: "move", mvoes: "moves",
  fidning: "finding", findng: "finding", finidng: "finding",
  newst: "newest", newset: "newest",
  // The launch card's own asks: "hw much does it cst?", "wat hapens after i lanch?", "can i lauch my own tokn?"
  cst: "cost", csot: "cost", cots: "cost", costt: "cost",
  hapens: "happens", happns: "happens", hapen: "happen", happnes: "happens",
  lanch: "launch", lauch: "launch", luanch: "launch", launhc: "launch",
  tokn: "token", tokne: "token", toekn: "token", tokns: "tokens",
};

/** The message with those misspellings corrected; the same string when it holds none. */
export function fixFollowUpTypos(text: string): string {
  if (text.length > 80) return text;
  return text.replace(/[A-Za-z]+/g, (word) => {
    const fixed = TYPO_WORDS[word.toLowerCase()];
    return fixed ?? word;
  });
}

// ---------------------------------------------------------------------------
// Launch card: buying, selling, price, who made it
// ---------------------------------------------------------------------------

export type LaunchViewAsk = "trade" | "price" | "creator" | "own" | "venue";

const TOKEN_IT = String.raw`(?:it|this|that|one|some|them|(?:this|that|the)\s+(?:token|coin|launch|one))`;
const LAUNCH_TRADE_ASK = whole(
  [
    String.raw`(?:how|where)\s+(?:do|can|could|would)\s+i\s+(?:buy|get|sell|trade|swap|ape(?:\s+into)?|invest\s+in)\s+${TOKEN_IT}`,
    String.raw`(?:can|could|may)\s+i\s+(?:buy|get|sell|trade|swap|ape(?:\s+into)?|invest\s+in)\s+${TOKEN_IT}`,
    String.raw`(?:buy|sell|ape(?:\s+into)?|trade)\s+${TOKEN_IT}`,
    String.raw`(?:is|are)\s+${TOKEN_IT}\s+(?:tradable|tradeable|for\s+sale|on\s+sale|buyable|live\s+yet|trading\s+yet)`,
    String.raw`where\s+(?:does|can|will)\s+${TOKEN_IT}\s+trade`,
  ].join("|"),
);
const LAUNCH_PRICE_ASK = whole(
  [
    String.raw`(?:what(?:'?s|’s|\s+is)|how\s+much\s+is)\s+(?:the\s+|its\s+)?(?:(?:token\s+|current\s+|market\s+)?price|market\s*cap|mcap|fdv|valuation)(?:\s+(?:of|for)\s+${TOKEN_IT})?`,
    String.raw`how\s+much\s+is\s+${TOKEN_IT}\s+(?:worth|trading\s+(?:at|for))`,
    String.raw`what(?:'?s|’s|\s+is)\s+${TOKEN_IT}\s+(?:worth|trading\s+at|priced\s+at)`,
    String.raw`(?:price|market\s*cap|mcap)`,
    String.raw`what\s+(?:does|do)\s+(?:the\s+)?(?:curve|bonding\s+curve|progress|virtual\s+market\s+cap)(?:\s+(?:figures?|numbers?))?\s+(?:mean|show)`,
  ].join("|"),
);
const LAUNCH_CREATOR_ASK = whole(
  [
    String.raw`who\s+(?:made|created|launched|deployed|minted|built|is\s+behind|started|owns)\s+${TOKEN_IT}`,
    String.raw`who(?:'?s|’s|\s+is)\s+(?:the\s+|its\s+)?(?:creator|dev|developer|deployer|team|founder|owner|issuer)(?:\s+(?:of|for|behind)\s+${TOKEN_IT})?`,
    String.raw`whose\s+(?:token|launch|plan)\s+is\s+(?:it|this|that)`,
  ].join("|"),
);

const VENUE = String.raw`(?:pump\.?\s?fun|pump|raydium|jupiter|orca|meteora|moonshot|stonk\.?\s?fun|bonk\.?\s?fun|letsbonk|a\s+dex|an\s+exchange|a\s+launchpad|binance|coinbase)`;
const LAUNCH_VENUE_ASK = whole(
  [
    String.raw`(?:is|was)\s+${TOKEN_IT}\s+(?:(?:listed|live|launched|trading|tradable|available|deployed)\s+)?(?:on|from|through|via)\s+${VENUE}`,
    String.raw`(?:does|will|did)\s+${TOKEN_IT}\s+(?:launch|list|trade|go\s+live|graduate|migrate)\s+(?:on|to)\s+${VENUE}`,
    String.raw`is\s+(?:this|it|that)\s+(?:a\s+)?${VENUE}(?:\s+(?:token|launch|clone|fork))?`,
    String.raw`(?:which|what)\s+(?:dex|exchange|launchpad)\s+is\s+${TOKEN_IT}\s+on`,
  ].join("|"),
);
const LAUNCH_OWN_ASK = whole(
  [
    String.raw`(?:can|could|may)\s+i\s+(?:launch|create|make|mint|deploy|start|list)\s+(?:my\s+own|my|an?|our\s+own)\s+(?:token|coin|launch|memecoin)(?:\s+(?:here|on\s+(?:this|it|anonl(?:\.fun)?)|with\s+(?:this|it)))?`,
    String.raw`how\s+(?:do|can)\s+i\s+(?:launch|create|make|mint|deploy)\s+(?:my\s+own|my)\s+(?:token|coin|memecoin)(?:\s+here)?`,
    String.raw`can\s+anyone\s+(?:launch|create|make)\s+(?:a\s+|one|their\s+own\s+)(?:token|coin)?`,
  ].join("|"),
);

/** "how do i buy it?", "what is the price?", "who made this token?" with the launch card in view. */
export function parseLaunchViewAsk(text: string): LaunchViewAsk | null {
  if (text.length > 70) return null;
  if (LAUNCH_VENUE_ASK.test(text)) return "venue";
  if (LAUNCH_OWN_ASK.test(text)) return "own";
  if (LAUNCH_TRADE_ASK.test(text)) return "trade";
  if (LAUNCH_CREATOR_ASK.test(text)) return "creator";
  return LAUNCH_PRICE_ASK.test(text) ? "price" : null;
}

/** A symbol as the launch card can carry it; anything else reads as the default card. */
export function launchSymbolInView(props: unknown): string | null {
  const symbol = typeof props === "object" && props !== null ? (props as Record<string, unknown>).symbol : null;
  return typeof symbol === "string" && /^[A-Z0-9]{1,10}$/.test(symbol) ? symbol : null;
}

const pctText = (value: number): string => `${Number(value.toFixed(2))}%`;

/** The launch card is a plan preview: nothing is minted, so nothing trades and there is no price. */
/**
 * `named` is false when the symbol is only the one the client sent back (no saved launch plan
 * carries it): the reply then names no symbol, so nothing from the history is repeated.
 */
export function buildLaunchViewReply(ask: LaunchViewAsk, props: TokenLaunchCardProps, named = true): string {
  const what = `${named ? `$${props.symbol}` : "The token"} on the launch card above is a launch plan preview, not a token: nothing is minted on Solana, there is no pool, and the card's Blink is disabled.`;
  const curve = `The card holds two curve figures, both example values of the app's bonding-curve preview and not market values: curve progress ${pctText(props.bondingCurveProgressPct)} and a virtual market cap of ${formatCompactUsd(props.virtualMarketCapUsd)} (quote asset ${props.quoteAsset}). ${COMPUTED}`;
  switch (ask) {
    case "trade":
      return `You can't buy or sell it, now or later through this app: ${what} The app has no step that turns a saved plan into a token, so I won't quote it or build a swap for it. ${curve} To trade something that exists, send /swap 0.5 SOL to USDC or look a real mint up with /token <mint>.`;
    case "price":
      return `It has no market price: ${what} Nobody has bought or sold it, so there is no trade to price it from. ${curve} Saving a launch plan is free; ask "how much does it cost?" for that.`;
    case "venue":
      return `No: it is not on pump.fun, and not on any other launchpad or exchange. ${what} The launchpad here is the app's own plan preview; the app sends nothing to pump.fun, a DEX or any other venue. ${curve}`;
    case "own":
      return `You can save your own launch plan here, and a plan is all it is: the app has no step that mints a token, opens a pool or sells anything, so nothing you save becomes a tradable token. ${what} Saving a plan is free; ask "how much does it cost?" or "what happens after i launch?" for the details. ${curve}`;
    case "creator":
      return `Nobody has made it as a token: ${what} The card is built by the app from a launch plan (the default card is an illustrative example), and the creator handle on it is the label that plan carries, not a verified person, team or wallet. ${curve}`;
  }
}

// ---------------------------------------------------------------------------
// RWA card: who issues it
// ---------------------------------------------------------------------------

const RWA_IT = String.raw`(?:it|this|that|them|these|(?:this|that|the)\s+(?:token|asset|stock|one))`;
const RWA_ISSUERS_ASK = whole(
  [
    String.raw`who\s+(?:issues|issued|is\s+issuing|tokeni[sz]es|tokeni[sz]ed|mints|minted|makes|is\s+behind|offers|sells)\s+${RWA_IT}`,
    String.raw`who\s+(?:are|is)\s+(?:the\s+|its\s+)?issuers?(?:\s+(?:of|for|behind)\s+${RWA_IT})?`,
    String.raw`(?:(?:list|show|see|give|name)(?:\s+me)?\s+)?(?:all\s+)?(?:the\s+|its\s+)?issuers?(?:\s+(?:of|for)\s+${RWA_IT})?`,
    String.raw`(?:which|what)\s+issuers?(?:\s+(?:are\s+there|does\s+${RWA_IT}\s+have|are\s+on\s+solana|issue\s+${RWA_IT}))?`,
    String.raw`which\s+(?:ones?|issuers?|tokens?)\s+(?:is|are)\s+on\s+solana`,
    String.raw`how\s+many\s+issuers(?:\s+(?:are\s+there|does\s+${RWA_IT}\s+have))?`,
  ].join("|"),
);

/** "who issues it?", "list the issuers", "which ones are on solana?" with an RWA card in view. */
export function isRwaIssuersAsk(text: string): boolean {
  return text.length <= 60 && RWA_ISSUERS_ASK.test(text);
}

/** Every issuer token the snapshot holds, largest market cap first, with which have a Solana mint. */
export function rwaIssuersReply(props: RwaBreakdownCardProps): string {
  const lead = isLiveRwaAttribution(props.attribution)
    ? ""
    : props.attribution.toLowerCase().includes("partly saved")
      ? "Partly saved sample data, not fully live. "
      : "Saved sample, not live data. ";
  const issuers = [...props.topIssuers].sort((a, b) => b.marketCapUsd - a.marketCapUsd);
  if (issuers.length === 0) {
    return `${lead}CoinGecko lists no issuer tokens for ${props.name} (${props.symbol}) right now, so there is no issuer to name. ${props.attribution}.`;
  }
  const line = (issuer: (typeof issuers)[number], index: number) =>
    `${index + 1}. ${issuer.issuer} (${issuer.symbol}), ${formatCompactUsd(issuer.marketCapUsd)}${issuer.hasSolanaMint ? ", on Solana" : ""}`;
  const shown = issuers.length < props.issuerCount ? `the ${issuers.length} largest of ${props.issuerCount}` : `all ${issuers.length}`;
  const many = props.issuerCount === 1 ? "1 issuer token" : `${props.issuerCount} issuer tokens`;
  return [
    `${lead}${props.name} (${props.symbol}) is tokenized by more than one issuer: CoinGecko lists ${many}, ${props.solanaIssuerCount} with a Solana mint. The card holds ${shown}, by market cap:`,
    ...issuers.map(line),
    `Issuer names, market caps and the Solana mints are CoinGecko data; the ordering is app-side sorting. ${props.attribution}.`,
  ].join("\n");
}

// ---------------------------------------------------------------------------
// Alpha card: the next item, and what the score means
// ---------------------------------------------------------------------------

const ALPHA_NEXT_ASK = whole(
  [
    String.raw`(?:(?:show|give|get|see)\s+(?:me\s+)?)?(?:some\s+|one\s+|any\s+)?more(?:\s+(?:alpha|news|items?|posts?|headlines?|signals?|stories|like\s+(?:this|that)))?`,
    String.raw`(?:(?:show|give|get|see)\s+(?:me\s+)?)?(?:the\s+)?next(?:\s+(?:one|item|post|headline|signal|story))?`,
    String.raw`(?:another|another\s+one|one\s+more|what\s+else|anything\s+else|any\s+(?:more|others?))`,
  ].join("|"),
);

/** "more", "next", "another one" with the alpha card in view. */
export function isAlphaNextAsk(text: string): boolean {
  return text.length <= 40 && ALPHA_NEXT_ASK.test(text);
}

const SCORE = String.raw`(?:(?:conviction|sentiment)\s+)?(?:score|rating|number)|conviction`;
const ALPHA_SCORE_ASK = whole(
  [
    String.raw`what\s+(?:does|do)\s+(?:the\s+|that\s+|this\s+|its\s+)?(?:${SCORE})\s+(?:mean|stand\s+for|show|measure|tell\s+me)`,
    String.raw`what(?:'?s|’s|\s+is)\s+(?:the\s+|that\s+|this\s+|its\s+)?(?:${SCORE})(?:\s+(?:for|about|based\s+on|here))?`,
    String.raw`how\s+(?:is|was)\s+(?:the\s+|that\s+|this\s+|its\s+)?(?:${SCORE})\s+(?:calculated|computed|worked\s+out|made|derived|decided|set)`,
    String.raw`where\s+does\s+(?:the\s+|that\s+|this\s+|its\s+)?(?:${SCORE})\s+come\s+from`,
    String.raw`(?:explain|what\s+about)\s+(?:the\s+|that\s+|this\s+|its\s+)?(?:${SCORE})`,
    String.raw`is\s+(?:the\s+|that\s+|this\s+|its\s+)?(?:${SCORE})\s+(?:good|bad|high|low|from\s+coingecko|a\s+coingecko\s+(?:field|number))`,
  ].join("|"),
);

/** "what does the score mean?", "how is the conviction score calculated?" with the alpha card in view. */
export function isAlphaScoreAsk(text: string): boolean {
  return text.length <= 70 && ALPHA_SCORE_ASK.test(text);
}

/** `convictionFromChange` and `clampScore` in src/lib/alpha/news-feed.ts. */
export const CONVICTION_RULE = { base: 50, perChangePct: 1.5, noChangeBase: 45, rankBonusFrom: 8, min: 0, max: 100 } as const;

/** What the alpha card's score is, and the figure on the item in view (from the server's own feed). */
export function alphaScoreReply(item: Pick<NewsTweetCardProps, "convictionScore" | "priceDeltaSincePostPct" | "symbol"> | null, isSample: boolean): string {
  const rule = CONVICTION_RULE;
  const shown =
    item === null
      ? "The item above is no longer in the feed, so I state no score for it."
      : item.convictionScore === undefined
        ? "The item above carries no score: a news headline has no price change to compute one from."
        : `The item above${item.symbol ? ` (${item.symbol})` : ""} shows ${item.convictionScore} out of ${rule.max}${isSample ? ", a fixed figure of the saved sample" : ""}.`;
  return [...convictionRuleLines(), `- ${shown}`, "Data only — not investment advice."].join("\n");
}

/** What the conviction score is and how it is made; glossary-asks.ts says the same with no alpha card in view. */
export function convictionRuleLines(): string[] {
  const rule = CONVICTION_RULE;
  return [
    `The score on an alpha card is a conviction score from ${rule.min} to ${rule.max}. ${COMPUTED}`,
    `- How it is made for a market item: ${rule.base} plus ${rule.perChangePct} points for each 1% of the coin's price change (a fall subtracts), plus up to ${rule.rankBonusFrom} points for a higher place in the list it came from, rounded and kept within ${rule.min} to ${rule.max}. With no price change it starts from ${rule.noChangeBase}.`,
    "- What it is not: a CoinGecko figure, a safety rating, a forecast or a recommendation. It restates recent price movement and list position, nothing else.",
  ];
}

/** One line before the next feed item, or the plain statement that there is none. */
export function alphaNextNote(position: number, total: number): string {
  return `Next item in the alpha feed (${position} of ${total}).`;
}
export function alphaNoNextReply(total: number, known: boolean): string {
  return known
    ? `That was the last of the ${total} items the alpha feed holds right now, so there is no next one and I won't make one up. Send /alpha for the top item again, /alpha SOL for one coin, or /news for headlines.`
    : "The item above is no longer in the alpha feed, so I can't tell which one follows it. Send /alpha for the current top item, or /news for headlines.";
}

// ---------------------------------------------------------------------------
// Chart: compare with a named coin, and figures a chart does not hold
// ---------------------------------------------------------------------------

const COMPARE_TO_ASK = whole(
  [
    String.raw`(?:how\s+does\s+(?:it|this|that)\s+)?compare(?:d)?\s+(?:(?:it|this|that)\s+)?(?:to|with|against|vs\.?|versus)\s+\$?(?<a>[a-z0-9]{2,10})`,
    String.raw`(?:it\s+|this\s+|that\s+)?(?:vs\.?|versus|against)\s+\$?(?<b>[a-z0-9]{2,10})`,
    String.raw`(?:and\s+)?how\s+about\s+(?:vs\.?|versus|against|compared\s+(?:to|with))\s+\$?(?<c>[a-z0-9]{2,10})`,
  ].join("|"),
);

/** "compare to wif", "vs bonk": the one other coin named, or null. The caller checks the symbol table. */
export function parseCompareToAsk(text: string): string | null {
  if (text.length > 40) return null;
  const groups = COMPARE_TO_ASK.exec(text)?.groups;
  const symbol = groups?.a ?? groups?.b ?? groups?.c;
  return symbol ? symbol.toUpperCase() : null;
}

const SOME_ORDER_ASK = whole(
  String.raw`(?:(?:can|could|may)\s+i\s+|i\s+(?:want|wanna|would\s+like)\s+to\s+|let(?:'?s|’s)\s+|how\s+do\s+i\s+)?(?:buy|get|grab|ape(?:\s+into)?|quote(?:\s+me)?|swap\s+(?:for|into))\s+(?:some|a\s+(?:bit|little)|a\s+bag)`,
);

/** "buy some", "get some": an order with no coin, which the chart in view names. */
export function isBuySomeAsk(text: string): boolean {
  return text.length <= 40 && SOME_ORDER_ASK.test(text);
}

export type ChartMissingField = "market_cap" | "fdv" | "liquidity" | "volume";
const FIELD_NAME: Readonly<Record<ChartMissingField, string>> = { market_cap: "market cap", fdv: "FDV", liquidity: "liquidity figure", volume: "24h volume" };

/** A chart holds a price series and nothing else: said plainly, with where the other figures are. */
export function chartFieldMissingReply(symbol: string, field: ChartMissingField): string {
  return `The ${symbol} chart above holds no ${FIELD_NAME[field]}: a chart here is CoinGecko's price series for its window, with the current price and the change over that window, and the chat fetches no other market figure for a listed coin, so I state none. A Solana token's dossier (/token <mint>) does hold its top pool's FDV, liquidity and 24h volume. Ask "what is the price?" for the figure this chart has. Data by CoinGecko API.`;
}

// ---------------------------------------------------------------------------
// Recap card: it is one sample trade
// ---------------------------------------------------------------------------

export type RecapSampleAsk = "ranking" | "real_wallet";

const TRADE = String.raw`(?:trade|swap|position|one)`;
const RECAP_RANKING_ASK = whole(
  [
    String.raw`(?:which|what)\s+(?:${TRADE}s?\s+)?(?:made|earned|lost|gained|did|was|is|were)\s+(?:me\s+)?(?:the\s+)?(?:most|least|best|worst|biggest|largest)(?:\s+(?:money|profit|pnl|loss|${TRADE}))?`,
    String.raw`(?:which|what)\s+(?:was|is|were)\s+(?:my|the)\s+(?:best|worst|biggest|top|most\s+profitable|least\s+profitable)\s+${TRADE}s?`,
    String.raw`(?:my|the)\s+(?:best|worst|biggest|top)\s+${TRADE}s?`,
    String.raw`(?:show|list)\s+(?:me\s+)?(?:all\s+)?(?:my|the)\s+(?:other\s+)?trades`,
    String.raw`how\s+many\s+trades(?:\s+(?:did\s+i\s+make|are\s+there|is\s+(?:it|this|that)))?`,
    String.raw`what\s+(?:was|is)\s+my\s+(?:total\s+)?(?:pnl|profit|loss|win\s+rate)`,
    String.raw`(?:did|have)\s+i\s+(?:make|made|lose|lost)\s+money`,
  ].join("|"),
);
const RECAP_REAL_ASK = whole(
  [
    String.raw`is\s+(?:this|that|it)\s+(?:really\s+|actually\s+)?(?:my|a|the)\s+(?:real\s+|own\s+|actual\s+|connected\s+)*(?:wallet|trade|trades|account|pnl|data|history|swap)`,
    String.raw`is\s+(?:this|that|it)\s+(?:really\s+|actually\s+)?(?:real|mine|me|live|a\s+sample|an\s+example|fake|made\s+up|illustrative)`,
    String.raw`(?:are|were)\s+(?:these|those|they)\s+(?:really\s+)?(?:my|real)(?:\s+(?:real\s+)?(?:trades|numbers|figures))?`,
    String.raw`whose\s+(?:wallet|trade|trades|recap)\s+is\s+(?:this|that|it)`,
    String.raw`who(?:'?s|’s|\s+is)\s+anon#[0-9a-z]{1,8}`,
    String.raw`did\s+i\s+(?:really\s+)?(?:make|do)\s+(?:this|that)\s+(?:trade|swap)`,
  ].join("|"),
);

/** "which trade made the most?", "is this my real wallet?" with the recap card in view. */
export function parseRecapSampleAsk(text: string): RecapSampleAsk | null {
  if (text.length > 70) return null;
  if (RECAP_REAL_ASK.test(text)) return "real_wallet";
  return RECAP_RANKING_ASK.test(text) ? "ranking" : null;
}

/** The recap card is one illustrative swap: no list to rank, no wallet read. No figure is stated as the visitor's. */
export function buildRecapSampleReply(ask: RecapSampleAsk, illustrative: boolean): string {
  if (!illustrative) {
    return ask === "ranking"
      ? "The recap above is one trade, not a list, so there is no best or worst to pick: it shows that trade's pair, amounts and fee split. The chat reads no wallet's trade history."
      : "The recap above is the one trade its transaction signature names; the card links it on a Solana explorer. The chat does not check whose wallet signed it.";
  }
  const sample = "The recap card above is an illustrative sample, not an executed trade: one made-up SOL/USDC swap with a fixed fee split, shown to explain how fees are shared. It carries no transaction signature and no explorer link.";
  return ask === "ranking"
    ? `There is no best or worst trade to name. ${sample} It is a single example, not a list of trades, and none of it is yours: the chat reads no wallet and no trade history, so I state no profit or loss for you. For a token's own trading, /token <mint> lists its top traders.`
    : `No. ${sample} It is the same card for every visitor, connected or not: the chat does not read your wallet, your trades or your balance, and the handle on the card is part of the example. What the app does hold per wallet is on the wallet bar (your $ANONL tier and the day's credits) once a wallet is connected.`;
}
