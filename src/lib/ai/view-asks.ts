/**
 * Short questions about the card in view that the server can answer at once: a swap quote's
 * slippage, route and fee, what a token dossier does not hold (a dev wallet, a liquidity lock), a
 * chart's window ("zoom out") and its move ("why did it drop?"), a scan run again or "more" of it,
 * and two payment questions ("what does a call cost?", "do i need usdc?").
 *
 * Pure and client-safe. Every figure comes from the fee config, from constants mirrored from the
 * source that sets them (each with a drift test in view-asks.test.ts), or from props the server
 * fetched itself. Nothing is read from the visitor's copy of a card beyond its type, pair and an
 * enumerated source label.
 */
import { DEFAULT_FEE_CONFIG } from "@/contracts/rewards";
import { formatCompactUsd } from "@/lib/agents/scout-text";
import { buildFeeSplitReply, SUPPORTED_CHART_TIMEFRAMES, type ChartTimeframe } from "./free-text-rules";
import { POOL_SCAN_MAX_ROWS, type PoolScanMode } from "./pool-scan-card";
import type { TokenDossierCardProps } from "./token-dossier-card";

const LEAD = String.raw`(?:(?:and|ok|okay|so|then|now|please|pls|hmm|cool|nice|wait|but|hey)[,\s]+)*`;
const TAIL = String.raw`(?:\s+(?:please|pls|then|instead|too|though))?\s*[?.!]*\s*$`;
const whole = (body: string): RegExp => new RegExp(String.raw`^\s*${LEAD}(?:${body})${TAIL}`, "i");
const pct = (bps: number): string => `${Number((bps / 100).toFixed(2))}%`;
const NOT_ADVICE = "Data only — not investment advice.";

// ---------------------------------------------------------------------------
// Swap quote: slippage, route, who gets the fee, changing the fee
// ---------------------------------------------------------------------------

/** `slippageBps: "50"` in `liveJupiterEstimate` (src/lib/ai/data-sources.ts): the preview quote's request. */
export const PREVIEW_QUOTE_SLIPPAGE_BPS = 50;
/** `slippageBps: "100"` in `buildJupiterSwap` (src/lib/solana/jupiter.ts): the transaction a Blink builds. */
export const BLINK_SWAP_SLIPPAGE_BPS = 100;
/** `totalFeeBps` maximum in `FeeConfigSchema` (src/contracts/rewards.ts). */
export const SWAP_FEE_MAX_BPS = 500;
/** The route that changes the fee config, and the env key it checks (src/app/api/rewards/route.ts). */
export const FEE_CONFIG_ROUTE = "PATCH /api/rewards";

/** What the price impact on a quote card is; glossary-asks.ts answers "what is price impact" with it. */
export const PRICE_IMPACT_MEANING = "it is what the size of your own trade does to the pool price.";

export type SwapAsk = "slippage" | "route" | "fee_split" | "fee_change";

const FEE_NOUN = String.raw`(?:(?:swap|blink|trade|trading|protocol|platform)\s+)?fees?`;
const SLIPPAGE_ASK = /\bslippage\b/i;
const ROUTE_ASK = new RegExp(
  [
    String.raw`\b(?:why|how\s+come)\b[^?.!]{0,30}\bno\s+routes?\b`,
    String.raw`\bno\s+routes?(?:\s+found)?\s*[?.!]*\s*$`,
    String.raw`\b(?:is|was)\s+there\s+(?:a|any|no)\s+routes?\b`,
    String.raw`\b(?:did|does|has)\s+(?:it|this|that|jupiter)\s+(?:find|found|have|got|get)\s+(?:a|any|no)\s+routes?\b`,
    String.raw`\b(?:what|which)\s+route\b[^?.!]{0,30}\b(?:it|this|that|quote|swap|take|use|used)\b`,
    String.raw`\bwhy\s+(?:is|was)\s+(?:the|this|that)\s+route\s+(?:missing|unavailable|empty)\b`,
  ].join("|"),
  "i",
);
const FEE_SPLIT_ASK = whole(
  [
    String.raw`who\s+(?:gets|receives|earns|takes|collects|keeps|is\s+paid)\s+(?:the|that|this)\s+${FEE_NOUN}`,
    String.raw`who\s+(?:does|do)\s+(?:the|that|this)\s+${FEE_NOUN}\s+go\s+to`,
    String.raw`where\s+(?:does|do)\s+(?:the|that|this)\s+${FEE_NOUN}\s+go`,
    String.raw`who\s+(?:am\s+i|do\s+i)\s+pay(?:ing)?\s+(?:the|that|this)\s+${FEE_NOUN}\s+to`,
    String.raw`how\s+is\s+(?:the|that|this)\s+${FEE_NOUN}\s+(?:split|shared|divided)`,
    String.raw`what(?:'?s|’s|\s+is|\s+are)\s+the\s+${FEE_NOUN}\s+(?:to|for|on|when)\s+(?:buy(?:ing)?|swap(?:ping)?|trad(?:e|ing)|i\s+buy)(?:\s+(?:it|this|that))?`,
  ].join("|"),
);
const FEE_CHANGE_ASK = whole(
  [
    String.raw`(?:can|could|may|how\s+(?:do|can|could))\s+(?:i|we|you|someone|anyone)\s+(?:change|lower|reduce|cut|set|edit|adjust|remove|waive|skip|avoid|raise|increase|pick|choose)\s+(?:the|that|this|my)\s+${FEE_NOUN}`,
    String.raw`(?:is|are)\s+(?:the|that|this)\s+${FEE_NOUN}\s+(?:fixed|configurable|negotiable|adjustable|optional|changeable)`,
    String.raw`(?:can|could)\s+(?:the|that|this)\s+${FEE_NOUN}\s+(?:be\s+)?(?:change|changed|lowered|reduced|set|removed|waived)`,
    String.raw`who\s+(?:sets|decides|controls|can\s+change)\s+(?:the|that|this)\s+${FEE_NOUN}`,
  ].join("|"),
);

/** "who gets the fee?", "how is the fee split?": names the fee itself, so it needs no earlier fee question. */
export function isNamedFeeSplitAsk(text: string): boolean {
  return text.length <= 80 && FEE_SPLIT_ASK.test(text);
}

/** "can i change the fee?", "is the fee fixed?", "who sets the fee?". */
export function isFeeChangeAsk(text: string): boolean {
  return text.length <= 80 && FEE_CHANGE_ASK.test(text);
}

/** "what is the slippage?", "why is there no route?": a question about the swap quote in view. */
export function parseSwapAsk(text: string): SwapAsk | null {
  if (text.length > 80) return null;
  if (isFeeChangeAsk(text)) return "fee_change";
  if (isNamedFeeSplitAsk(text)) return "fee_split";
  if (ROUTE_ASK.test(text)) return "route";
  // An order that names its own slippage ("swap 1 sol to usdc with 1% slippage") is an order.
  if (SLIPPAGE_ASK.test(text) && !/\b(?:swap|buy|sell|quote|trade|convert|exchange)\s+\d/i.test(text)) return "slippage";
  return null;
}

/**
 * Where the quote card in view says its amount came from: an enumerated reading of the card's own
 * source label (see `readBlinkOutput`), never its figures.
 */
export type SwapCardSource = "jupiter_live" | "sample" | "unknown";
export interface SwapInView {
  inputSymbol: string;
  outputSymbol: string;
  source: SwapCardSource;
  /** The card carries a Blink link, so a registered Action exists for the pair. */
  hasAction: boolean;
}

const pairName = (swap: SwapInView | null): string => (swap ? `the ${swap.inputSymbol} → ${swap.outputSymbol} quote above` : "a swap quote");
const NO_QUOTE_ABOVE = "There is no swap quote just above in this chat, so there is no route to report and I won't build an unrelated one. Send /swap 1 SOL USDC (or another listed pair) for a quote preview.";

export function buildSwapAskReply(ask: SwapAsk, swap: SwapInView | null): string {
  switch (ask) {
    case "slippage": {
      const lead = swap
        ? `The ${swap.inputSymbol} → ${swap.outputSymbol} quote card above holds no slippage figure: it shows the expected output, the price impact when Jupiter gives one, and the fee split.`
        : "A swap quote card here holds no slippage figure: it shows the expected output, the price impact when Jupiter gives one, and the fee split.";
      return [
        lead,
        `- Slippage is how far the price may move against you between the quote and the swap before the swap is refused.`,
        `- The preview quote is requested from Jupiter with a ${pct(PREVIEW_QUOTE_SLIPPAGE_BPS)} (${PREVIEW_QUOTE_SLIPPAGE_BPS} bps) slippage setting.`,
        `- The transaction a Blink builds for signing is requested with ${pct(BLINK_SWAP_SLIPPAGE_BPS)} (${BLINK_SWAP_SLIPPAGE_BPS} bps). The chat cannot change either setting; your wallet shows the transaction before you sign it.`,
        `Price impact, shown on the card for a live quote, is a different figure: ${PRICE_IMPACT_MEANING}`,
      ].join("\n");
    }
    case "route": {
      if (!swap) return NO_QUOTE_ABOVE;
      const action = swap.hasAction
        ? "The card carries a Blink link, so a registered Action exists for this pair."
        : "The card carries no Blink link: a registered Action is unavailable for this pair, so there is nothing to sign from it.";
      const source =
        swap.source === "jupiter_live"
          ? `${pairName(swap)} is labelled a live Jupiter quote, so Jupiter did return a route for it when the card was made. The card does not list the route's pools or hops.`
          : swap.source === "sample"
            ? `${pairName(swap)} is labelled a saved-sample estimate, not a quote: no live Jupiter route was returned when the card was made (Jupiter did not answer in time, or has no route for that pair and size), so the amount is an estimate from saved prices.`
            : `${pairName(swap)} carries no live-quote label, so I can't say a Jupiter route stands behind its amount: treat it as an indicative estimate.`;
      const first = source.charAt(0).toUpperCase() + source.slice(1);
      return `${first} ${action} I have not built a new quote for this question; send /swap ${swap.inputSymbol === "SOL" ? "1" : "50"} ${swap.inputSymbol} ${swap.outputSymbol} to ask Jupiter again. Quote data is from Jupiter, not CoinGecko.`;
    }
    case "fee_split":
      return `${swap ? `For ${pairName(swap)}: the fee is part of the trade itself, and no payment rail is involved. ` : ""}${buildFeeSplitReply()} The card's fee line shows the split that applies to it.`;
    case "fee_change": {
      const fee = DEFAULT_FEE_CONFIG;
      return [
        `No: the swap fee${swap ? ` on ${pairName(swap)}` : ""} is not something a visitor, a card or the chat can set.`,
        `- It comes from the server's fee config: ${pct(fee.totalFeeBps)} (${fee.totalFeeBps} bps) by default, and the config allows at most ${pct(SWAP_FEE_MAX_BPS)}.`,
        `- Only the server's operator can change that config, through ${FEE_CONFIG_ROUTE} with the fee admin key; without that key the request is refused.`,
        `- What does lower it for you: a trade made through a referral link pays ${fee.inviteeDiscountPct}% less in fees.`,
        'Ask "who gets the fee?" for how it is split.',
      ].join("\n");
    }
  }
}

// ---------------------------------------------------------------------------
// Token dossier: what it does not hold
// ---------------------------------------------------------------------------

export type DossierHeldAsk = "dev_wallet" | "liquidity_lock";

const DEV = String.raw`(?:devs?|developers?|deployers?|creators?|team|founders?|insiders?|owners?)`;
const DEV_WALLET_ASK = new RegExp(
  [
    String.raw`\b${DEV}(?:'s|’s)?\s+(?:wallets?|address(?:es)?|bags?|holdings?|tokens?|supply|allocation|share)\b`,
    String.raw`\b(?:is|are|did|has|have|does|do|will|can)\s+(?:the\s+)?${DEV}\s+(?:still\s+)?(?:sell|selling|sold|dump|dumping|dumped|hold|holding|holds|held|own|owns|buy|buying|bought|rug|rugged|rugging|exit|exited)\b`,
    String.raw`\bwho\s+(?:is|are|was)\s+(?:the\s+)?${DEV}\b`,
    String.raw`\bwho\s+(?:deployed|created|launched|made|minted)\s+(?:it|this|that|the\s+token)\b`,
    String.raw`\bhow\s+much\s+(?:does|do|did)\s+(?:the\s+)?${DEV}\s+(?:hold|own|have|sell|keep)\b`,
  ].join("|"),
  "i",
);
const LIQUIDITY_LOCK_ASK = new RegExp(
  [
    String.raw`\b(?:liquidity|lp|lps|pool)\b[^?.!]{0,30}\b(?:locked|lock|locks|burned|burnt|burn|unlocked|unlock|unlocks|pulled|pullable|removable)\b`,
    String.raw`\b(?:locked|burned|burnt|unlocked)\s+(?:the\s+)?(?:liquidity|lp)\b`,
    String.raw`\bcan\s+(?:they|the\s+${DEV}|someone|anyone)\s+(?:pull|remove|withdraw|rug)\s+(?:the\s+)?(?:liquidity|lp)\b`,
  ].join("|"),
  "i",
);

/** "is the dev wallet selling?", "is liquidity locked?": two things a dossier does not hold. */
export function parseDossierHeldAsk(text: string): DossierHeldAsk | null {
  if (text.length > 80) return null;
  if (LIQUIDITY_LOCK_ASK.test(text)) return "liquidity_lock";
  if (DEV_WALLET_ASK.test(text)) return "dev_wallet";
  return null;
}

const shortMint = (address: string): string => `${address.slice(0, 4)}…${address.slice(-4)}`;
const authority = (status: TokenDossierCardProps["mintAuthority"]): string => (status === "revoked" ? "reported revoked" : "not reported revoked");

/** What the dossier holds instead, from the props the server fetched: never a guess about the dev or a lock. */
export function buildDossierHeldReply(ask: DossierHeldAsk, props: TokenDossierCardProps): string {
  const lead = props.dataFreshness === "saved_sample" ? "Saved sample, not live data. " : "";
  const who = `${props.symbol} (mint ${shortMint(props.mint)})`;
  const tail = `${props.attribution}. ${NOT_ADVICE}`;
  if (ask === "liquidity_lock") {
    const pool = props.pool;
    const held = !pool
      ? "It has no top pool this time, so it holds no liquidity figure either."
      : pool.liquidityUsd === null
        ? "CoinGecko returned no liquidity figure for its top pool this time."
        : `What it does hold is the top pool's liquidity, ${formatCompactUsd(pool.liquidityUsd)} (CoinGecko's reserve figure for that one pool, not the token's total across pools)${pool.createdAt ? ', and when that pool was created (ask "how old is it?")' : ""}.`;
    return `${lead}The dossier for ${who} holds no liquidity-lock or LP-burn status: the CoinGecko data it reads has no such field here, so I can't say whether the liquidity is locked. ${held} Mint authority is ${authority(props.mintAuthority)} and freeze authority ${authority(props.freezeAuthority)}; neither says anything about a lock. ${tail}`;
  }
  const lists = props.holdersTraders;
  const holders =
    props.top10HoldersPct !== null
      ? `the share of supply its top 10 holders own (${Number(props.top10HoldersPct.toFixed(2))}%)${lists && lists.holders.length > 0 ? ` and CoinGecko's top ${lists.holders.length} holder addresses` : ""}`
      : lists && lists.holders.length > 0
        ? `CoinGecko's top ${lists.holders.length} holder addresses`
        : "no holder list this time";
  const traders =
    lists && lists.traders.length > 0
      ? `CoinGecko's top ${lists.traders.length} traders with each one's buy and sell counts`
      : "no top-trader list this time";
  return `${lead}The dossier for ${who} holds no deployer or dev wallet: the CoinGecko data it reads does not name one, so I can't say whether the dev is selling, and no address in its lists is marked as the dev by this app. What it does hold: ${holders}; ${traders}; mint authority ${authority(props.mintAuthority)} and freeze authority ${authority(props.freezeAuthority)}. Ask "who holds it?" or "and its top traders?" for those lists. ${tail}`;
}

// ---------------------------------------------------------------------------
// Chart: zoom, and "why did it drop?"
// ---------------------------------------------------------------------------

export type ChartZoom = "out" | "in";

const WINDOW_NOUN = String.raw`(?:window|range|view|timeframe|time\s+frame|period|chart|history|span)`;
const ZOOM_OUT_ASK = whole(
  [
    String.raw`zoom(?:\s+(?:it|that|this|the\s+chart))?\s+(?:out|back)(?:\s+(?:a\s+)?(?:bit|little|more|further))?`,
    String.raw`(?:a\s+)?(?:longer|wider|bigger|larger|broader)(?:\s+${WINDOW_NOUN})?`,
    String.raw`(?:show|give)\s+(?:me\s+)?(?:a\s+)?(?:longer|wider|bigger|broader)\s+${WINDOW_NOUN}`,
    String.raw`(?:show|give)\s+(?:me\s+)?more\s+history`,
    String.raw`(?:go|look)\s+(?:back\s+)?(?:further|farther)(?:\s+back)?`,
    String.raw`further\s+back`,
  ].join("|"),
);
const ZOOM_IN_ASK = whole(
  [
    String.raw`zoom(?:\s+(?:it|that|this|the\s+chart))?\s+in(?:\s+(?:a\s+)?(?:bit|little|more|further))?`,
    String.raw`(?:a\s+)?(?:shorter|narrower|tighter|smaller|closer)(?:\s+${WINDOW_NOUN})?`,
    String.raw`(?:show|give)\s+(?:me\s+)?(?:a\s+)?(?:shorter|narrower|tighter|smaller|closer)\s+${WINDOW_NOUN}`,
    String.raw`(?:more\s+recent|less\s+history)`,
  ].join("|"),
);

/** "zoom out", "longer", "wider", "zoom in": the chart in view at the next window. */
export function parseChartZoomAsk(text: string): ChartZoom | null {
  if (text.length > 60) return null;
  if (ZOOM_OUT_ASK.test(text)) return "out";
  if (ZOOM_IN_ASK.test(text)) return "in";
  return null;
}

/** The next supported window up or down, or null at the end of the list. */
export function nextChartWindow(from: ChartTimeframe, zoom: ChartZoom): ChartTimeframe | null {
  const index = SUPPORTED_CHART_TIMEFRAMES.indexOf(from);
  if (index < 0) return null;
  return SUPPORTED_CHART_TIMEFRAMES[index + (zoom === "out" ? 1 : -1)] ?? null;
}

export function chartZoomNote(symbol: string, from: ChartTimeframe, to: ChartTimeframe, zoom: ChartZoom): string {
  return `Zoomed ${zoom} on ${symbol}: from ${from} to ${to}, the next window ${zoom === "out" ? "up" : "down"} (windows are ${SUPPORTED_CHART_TIMEFRAMES.join(", ")}).`;
}

export function chartZoomLimitReply(symbol: string, from: ChartTimeframe, zoom: ChartZoom): string {
  const end = zoom === "out" ? "widest" : "shortest";
  const other = nextChartWindow(from, zoom === "out" ? "in" : "out");
  return `The ${symbol} chart above is already at ${from}, the ${end} window there is (windows are ${SUPPORTED_CHART_TIMEFRAMES.join(", ")}), so I have not drawn it again.${other ? ` Say "zoom ${zoom === "out" ? "in" : "out"}" for ${other}, or name a window: /chart ${symbol} ${other}.` : ""}`;
}

const MOVE_WORD = String.raw`(?:drop(?:ped|ping|s)?|fall(?:ing|en|s)?|fell|dump(?:ed|ing|s)?|down|crash(?:ed|ing|es)?|tank(?:ed|ing|s)?|dip(?:ped|ping|s)?|sink(?:ing|s)?|sank|red|up|pump(?:ed|ing|s)?|ris(?:e|es|ing|en)|rose|rally(?:ing)?|rallied|green|jump(?:ed|ing|s)?|spik(?:e|ed|es|ing)|moon(?:ed|ing)?|flat|going\s+(?:up|down)|go(?:ing)?\s+(?:up|down))`;
const IT = String.raw`(?:it|this|that|the\s+price|price)`;
const CHART_WHY_ASK = whole(
  [
    String.raw`(?:why|how\s+come)\s+(?:did|is|has|was|does)\s+${IT}\s+(?:just\s+|suddenly\s+|still\s+|so\s+)?${MOVE_WORD}(?:\s+(?:so\s+much|so\s+hard|like\s+that|today|this\s+week|this\s+month|recently|lately|again))?`,
    String.raw`how\s+come\s+${IT}\s+(?:just\s+|suddenly\s+|still\s+)?${MOVE_WORD}(?:\s+(?:so\s+much|so\s+hard|like\s+that|today|again))?`,
    String.raw`(?:why|how\s+come)\s+(?:the|that|this)\s+(?:drop|dump|dip|crash|fall|pump|rise|rally|jump|spike)`,
    String.raw`what(?:'s|’s|\s+is|\s+was)\s+(?:driving|moving|behind|causing)\s+(?:it|this|that|the\s+(?:price|drop|dump|pump|rally))`,
    String.raw`what\s+(?:happened|caused\s+(?:it|this|that|the\s+(?:drop|dump|pump|rally)))(?:\s+(?:to\s+(?:it|the\s+price)|here|there))?`,
    String.raw`why(?:\s+(?:is|did)\s+that)?`,
  ].join("|"),
);

/**
 * "why did it drop?", "why is it up?", "what happened?": the move of the one chart in view.
 * "why did it move?" is left out: straight after the recap card it is about that card, and after
 * any other card it keeps its usual reply.
 */
export function isChartWhyAsk(text: string): boolean {
  return text.length <= 60 && CHART_WHY_ASK.test(text);
}

// ---------------------------------------------------------------------------
// Scan: again, and "show me more"
// ---------------------------------------------------------------------------

const SCAN_NOUN = String.raw`(?:scan|list|pools?|table|results?|rows?)`;
const SCAN_AGAIN_ASK = whole(
  [
    String.raw`(?:refresh|reload|rescan|re-scan|rerun|re-run|update)(?:\s+(?:it|that|this|the\s+${SCAN_NOUN}))?`,
    String.raw`(?:scan|run\s+(?:it|that|the\s+scan)|do\s+(?:it|that)|show\s+(?:it|that)|try|go|once)\s+again`,
    String.raw`again`,
    String.raw`one\s+more\s+time`,
    String.raw`(?:a\s+)?(?:new|fresh)\s+${SCAN_NOUN}`,
  ].join("|"),
);
const SCAN_MORE_ASK = whole(
  [
    String.raw`(?:show|give|list|get|load|see)\s+(?:me\s+)?(?:some\s+|a\s+few\s+|any\s+)?more(?:\s+(?:${SCAN_NOUN}|tokens?|coins?|of\s+(?:them|these|those)|like\s+(?:these|this|that)))?`,
    String.raw`(?:any|are\s+there(?:\s+any)?|is\s+there(?:\s+any)?|got(?:\s+any)?|some)\s+more(?:\s+(?:${SCAN_NOUN}|tokens?|coins?))?`,
    String.raw`more(?:\s+(?:${SCAN_NOUN}|tokens?|coins?))?`,
    String.raw`(?:(?:show|give)\s+(?:me\s+)?)?(?:the\s+)?(?:next\s+(?:page|ones|rows|pools|batch|\d{1,2})|rest|others|other\s+ones)`,
    String.raw`what\s+else(?:\s+is\s+there)?`,
    String.raw`(?:is\s+that|that(?:'s|’s|\s+is))\s+(?:all|it|everything)`,
  ].join("|"),
);

/** "refresh", "again", "rescan": the scan in view, run again. */
export function isScanAgainAsk(text: string): boolean {
  return text.length <= 40 && SCAN_AGAIN_ASK.test(text);
}

/** "show me more", "next page", "is that all?": a scan has one page. */
export function isScanMoreAsk(text: string): boolean {
  return text.length <= 40 && SCAN_MORE_ASK.test(text);
}

/** How many rows a scan holds and how to see other pools. No row is invented. */
export function buildScanMoreReply(mode: PoolScanMode, shownRows: number): string {
  const name = mode === "new" ? "newest" : "trending";
  const other = mode === "new" ? "trending" : "new";
  const shown = shownRows > 0 && shownRows <= POOL_SCAN_MAX_ROWS ? ` (the one above lists ${shownRows})` : "";
  return [
    `There is no second page: a scan holds at most ${POOL_SCAN_MAX_ROWS} rows${shown}, and the list above is the whole ${name}-pools scan the server has. I won't make up further rows.`,
    `- Other pools: ask "what about ${other} ones?" (or send /scan ${other === "new" ? "pools" : "trending"}) for the ${other === "new" ? "newest" : "trending"} list.`,
    '- Narrow this list: "only the ones above 50k liquidity", "which ones have mint authority?", "which is the newest?".',
    '- A later list: say "refresh" to run the scan again; rows change as CoinGecko\'s list does.',
    "- One token in depth: /token <mint>, or \"the second one\".",
  ].join("\n");
}

// ---------------------------------------------------------------------------
// Payments: the cost of a call, and "do i need usdc?"
// ---------------------------------------------------------------------------

const CALL_NOUN = String.raw`(?:(?:an?|one|each|every|a\s+single|the)\s+)?(?:(?:x402|api|paid|mcp)\s+)?(?:call|request|query|hit)s?`;
const CALL_COST_ASK = whole(
  [
    String.raw`(?:what|how\s+much)\s+(?:does|do|will|would|is|are)\s+${CALL_NOUN}(?:\s+cost)?(?:\s+me)?`,
    String.raw`(?:what(?:'s|’s|\s+is)\s+the\s+)?(?:cost|price|fee)\s+(?:of|for|per)\s+${CALL_NOUN}`,
    String.raw`how\s+much\s+(?:per|for|a)\s+${CALL_NOUN}`,
    String.raw`(?:what|how\s+much)\s+do\s+i\s+pay\s+(?:per|for)\s+${CALL_NOUN}`,
  ].join("|"),
);

/** "what does a call cost?", "how much per request?". */
export function isCallCostAsk(text: string): boolean {
  return text.length <= 80 && CALL_COST_ASK.test(text);
}

export type PayAsset = "USDC" | "SOL" | "$ANONL" | "crypto";

const PAY_ASSET_WORD = String.raw`(?<asset>usdc|sol|solana|\$?anonl|crypto|tokens?|coins?|money|funds)`;
const PAY_NEED_PURPOSE = String.raw`(?:\s+(?:to\s+(?:pay|use\s+(?:this|it|the\s+(?:app|chat|site|board))|start|begin|chat|get\s+started|unlock(?:\s+(?:it|the\s+board|a\s+drop))?)|for\s+(?:this|it|that|payments?|the\s+(?:app|chat|board))|here|first))?`;
const PAY_ASSET_NEED_ASK = whole(
  [
    String.raw`(?:do|will|would|must|should)\s+i\s+(?:really\s+)?(?:need|have\s+to\s+(?:have|hold|own|use|buy|get|pay\s+(?:in|with))|require)\s+(?:any\s+|some\s+|to\s+(?:have|hold|own|buy)\s+)?${PAY_ASSET_WORD}${PAY_NEED_PURPOSE}`,
    String.raw`(?:is|are)\s+${PAY_ASSET_WORD}\s+(?:needed|required|necessary|mandatory|a\s+must)${PAY_NEED_PURPOSE}`,
    String.raw`(?:can|could|may)\s+i\s+pay\s+(?:in|with|using)\s+${PAY_ASSET_WORD}`,
    String.raw`what\s+if\s+i\s+(?:have|hold|own|got)\s+no\s+${PAY_ASSET_WORD}`,
    String.raw`(?:do|must|should)\s+i\s+(?:have\s+to\s+)?pay\s+(?:in|with)\s+${PAY_ASSET_WORD}`,
  ]
    // Named groups must be unique within one pattern: number each alternative's group.
    .map((body, index) => body.replace("?<asset>", `?<asset${index}>`))
    .join("|"),
);

/** "do i need usdc?", "can i pay with sol?": which coin a payment needs, never a price chart. */
export function parsePayAssetNeedAsk(text: string): PayAsset | null {
  if (text.length > 80) return null;
  const groups = PAY_ASSET_NEED_ASK.exec(text)?.groups;
  if (!groups) return null;
  const word = Object.values(groups).find((value) => typeof value === "string")?.toLowerCase() ?? "";
  if (word === "usdc") return "USDC";
  if (word === "sol" || word === "solana") return "SOL";
  if (word.endsWith("anonl")) return "$ANONL";
  return "crypto";
}

/** The three rails, led by a direct answer about the coin asked for. No price, no chart. */
export function buildPayAssetNeedReply(asset: PayAsset): string {
  const lead =
    asset === "USDC"
      ? "No, USDC is one way to pay, not a requirement."
      : asset === "SOL"
        ? "SOL is one way to pay, not the only one."
        : asset === "$ANONL"
          ? "No: $ANONL is not needed to pay. Holding it only raises your daily credits."
          : "Not to read: nothing here needs a coin until you pay for something or sign a transaction.";
  return [
    lead,
    "- Free, with no wallet and no coin: the chat, pool scans, token dossiers, charts and swap quote previews.",
    "- Paid things (Verified Board access, a Raw Bin unlock, x402 swap preparation, a Board post past the free allowance) take any one of three rails: a direct SOL or USDC transfer on Solana, x402 (an HTTP 402 payment in USDC or SOL on Solana), or $ANONL daily credits when the wallet has enough left.",
    "- A swap is different: you sign it in your own wallet with the coin you are selling, and the swap fee comes out of the trade.",
    'Ask "what does an x402 call cost?" for the prices, or "what are the daily credits?" for the credit tiers.',
  ].join("\n");
}
