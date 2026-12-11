/**
 * Questions asked right after a card that until run 96 got no answer, the wrong answer or a
 * timeout: "who holds the most" after a dossier, "how old are these" after a scan, "is this real"
 * after a launch card, "what is this" and "is it live" after any card. Also three first messages:
 * what the name AnOnL stands for, what an alpha-born launch is, and how to drop alpha.
 *
 * Pure and client-safe. The parsers read the message alone; which card is in view is decided in
 * follow-up.ts from the validated history. Every reply here is built from props the caller loaded
 * on the server (or from the app's own constants), never from the conversation.
 *
 * On anonl.fun on 2026-12-11 20:20 UTC "who holds the most" after `/token wif` waited 6.1 s for
 * "That took too long", "how old are these" after `/scan pools` re-ran the scan with no age in the
 * reply, and "is this real" after `/launch` got the data-source paragraph.
 */
import type { ChartCardProps, RawBinDropCardProps, RwaBreakdownCardProps, TokenLaunchCardProps } from "@/contracts/cards";
import { COMMAND_HELP, FRESHNESS_SECONDS } from "./app-asks";
import { formatReadUsd } from "./chart-read";
import { binDeskLine, isSampleBinDrop, launchDeskLine } from "./desk-lines";
import { buildFeatureHowToReply, type ChartTimeframe } from "./free-text-rules";
import { CARD_LABELS, FRESHNESS_LABELS } from "./glossary-asks";
import {
  CONCENTRATED_TOP10_PCT,
  LOW_HOLDER_COUNT,
  POOL_FLAG_CHECKS,
  POOL_SCAN_COMPUTED_DISCLAIMER,
  POOL_SCAN_MAX_ROWS,
  formatPoolRiskTag,
  type PoolScanCardProps,
  type PoolScanMode,
} from "./pool-scan-card";
import { isLiveRwaAttribution } from "./rwa-card";
import { chartFreshness } from "./sample-labels";
import type { ScoutLogCardProps } from "./scout-log-card";
import type { TokenDossierCardProps } from "./token-dossier-card";
import type { SwapInView } from "./view-asks";

const LEAD = String.raw`(?:(?:and|ok|okay|so|then|now|please|pls|hmm|cool|nice|but|wait|hey)[,\s]+)*`;
const TAIL = String.raw`(?:\s+(?:please|pls|then|though|exactly|here|now|right\s+now))?\s*[?.!]*\s*$`;
const whole = (body: string) => new RegExp(String.raw`^\s*${LEAD}(?:${body})${TAIL}`, "i");
const IS = String.raw`(?:'?s|’s|\s+is)`;

const NOT_ADVICE = "Data only — not investment advice.";

// ---------------------------------------------------------------------------
// Which card is in view (decided in follow-up.ts from the validated history)
// ---------------------------------------------------------------------------

export type CardInView = "scan" | "dossier" | "scout" | "rwa" | "chart" | "swap" | "alpha" | "vault" | "bin" | "launch" | "recap";

/** The card type names the history carries, as the view they are read as. */
export const CARD_VIEW_BY_TYPE: Readonly<Record<string, CardInView>> = {
  PoolScanCard: "scan",
  TokenDossierCard: "dossier",
  ScoutLogCard: "scout",
  RwaBreakdownCard: "rwa",
  ChartCard: "chart",
  BlinkSwapCard: "swap",
  NewsTweetCard: "alpha",
  ConfidentialVaultCard: "vault",
  RawBinDropCard: "bin",
  TokenLaunchCard: "launch",
  TradeRecapCard: "recap",
};

/** What the freshness reply needs to re-read the card in view on the server: ids and modes only, never a figure. */
export type CardLiveView =
  | { card: "scan"; mode: PoolScanMode }
  | { card: "dossier"; mint: string }
  | { card: "chart"; coinId: string; symbol: string; timeframe: ChartTimeframe }
  | { card: "rwa"; assetId: string }
  | { card: "swap"; swap: SwapInView }
  | { card: "alpha"; itemId: string }
  | { card: "scout"; mode: PoolScanMode }
  | { card: "bin" }
  | { card: "launch"; symbol: string | null }
  | { card: "vault" }
  | { card: "recap" };

// ---------------------------------------------------------------------------
// Parsers
// ---------------------------------------------------------------------------

export type DossierViewAsk = "top_holder" | "top_trader" | "concentration" | "red" | "number";

const TOP = String.raw`(?:top|biggest|largest|main|number\s+one|#\s*1|no\.?\s*1)`;
const OF_IT = String.raw`(?:\s+of\s+(?:it|this|that|them|the\s+(?:supply|tokens?|coins?)))?`;
const TOP_HOLDER_ASK = whole(
  [
    String.raw`who\s+(?:holds|owns|has|is\s+holding|are\s+holding|holds\s+onto)\s+(?:the\s+)?most${OF_IT}`,
    String.raw`who${IS}\s+(?:the\s+|its\s+)?${TOP}\s+(?:owner|whale|wallet|bag\s?holder)`,
    String.raw`who${IS}\s+(?:the\s+|its\s+)?${TOP}\s+holder\s+(?:here|of\s+(?:it|this|that))`,
    String.raw`(?:which|what)\s+(?:wallet|address|account|holder)\s+(?:holds|owns|has)\s+(?:the\s+)?most${OF_IT}`,
    String.raw`who\s+(?:is|are)\s+holding\s+(?:the\s+)?most${OF_IT}`,
  ].join("|"),
);
const TOP_TRADER_ASK = whole(
  [
    String.raw`who${IS}\s+(?:the\s+|its\s+)?(?:${TOP}|best|most\s+profitable)\s+trader(?:\s+(?:here|of\s+(?:it|this|that)))?`,
    String.raw`who\s+(?:traded|trades|made|earned|profited)\s+(?:it\s+)?(?:the\s+)?most(?:\s+(?:on|from|trading)\s+(?:it|this|that))?`,
    String.raw`(?:which|what)\s+(?:wallet|address|account|trader)\s+(?:traded|made|earned)\s+(?:the\s+)?most`,
  ].join("|"),
);
const CONCENTRATION = String.raw`(?:holders?|supply|ownership|whale)\s+concentration`;
const CONCENTRATION_ASK = whole(
  [
    String.raw`what${IS}\s+(?:the\s+|its\s+)?${CONCENTRATION}`,
    String.raw`what\s+does\s+(?:the\s+)?${CONCENTRATION}\s+mean`,
    String.raw`(?:define|explain)\s+(?:the\s+)?${CONCENTRATION}`,
    String.raw`how\s+concentrated\s+(?:is|are)\s+(?:the\s+|its\s+)?(?:holders|supply|ownership)`,
    String.raw`how\s+is\s+(?:the\s+)?${CONCENTRATION}\s+(?:measured|calculated|computed|worked\s+out)`,
  ].join("|"),
);
const RED_ASK = whole(
  [
    String.raw`why\s+is\s+(?:it|this|that|the\s+(?:card|number|price|tag|figure|text)|(?:this|that)\s+(?:number|figure|one))\s+(?:in\s+)?red`,
    String.raw`why\s+(?:are|is)\s+(?:some\s+of\s+)?(?:these|those|the|some)\s+(?:numbers?|figures?|things?)\s+(?:in\s+)?red`,
    String.raw`what\s+does\s+(?:the\s+)?red\s+(?:mean|colou?r\s+mean|stand\s+for)`,
    String.raw`what${IS}\s+(?:the\s+)?red\s+(?:for|about)`,
  ].join("|"),
);
const NUMBER_ASK = whole(
  [
    String.raw`what\s+(?:does|do)\s+(?:this|that|the|these|those)\s+(?:numbers?|figures?)\s+mean`,
    String.raw`what\s+(?:is|are)\s+(?:this|that|these|those|all\s+these)\s+(?:numbers?|figures?)`,
    String.raw`what\s+do\s+(?:all\s+)?(?:these|the)\s+(?:numbers|figures|fields|labels)\s+mean`,
    String.raw`(?:explain|what\s+about)\s+(?:this|that|these|the)\s+(?:numbers?|figures?)`,
  ].join("|"),
);

/** "who holds the most", "who is the top trader", "what is holder concentration", "why is it red", "what does this number mean". */
export function parseDossierViewAsk(text: string): DossierViewAsk | null {
  if (text.length > 70) return null;
  if (TOP_HOLDER_ASK.test(text)) return "top_holder";
  if (TOP_TRADER_ASK.test(text)) return "top_trader";
  if (CONCENTRATION_ASK.test(text)) return "concentration";
  if (RED_ASK.test(text)) return "red";
  return NUMBER_ASK.test(text) ? "number" : null;
}

const THESE = String.raw`(?:these|those|they|them|the\s+(?:pools|rows|tokens|pairs|ones)|(?:these|those)\s+(?:pools|rows|tokens|pairs|ones))`;
const SCAN_AGES_ASK = whole(
  [
    String.raw`how\s+(?:old|new|young|recent)\s+are\s+${THESE}`,
    String.raw`when\s+(?:were|was)\s+${THESE}\s+(?:created|launched|made|deployed|listed|opened|started)`,
    String.raw`when\s+did\s+${THESE}\s+(?:launch|start|open|list)`,
    String.raw`what\s+(?:are|is)\s+(?:their|the)\s+ages?`,
    String.raw`(?:show|list|give)(?:\s+me)?\s+(?:their|the)\s+ages?`,
    String.raw`how\s+long\s+have\s+${THESE}\s+(?:been\s+)?(?:around|trading|live|out|existed)`,
  ].join("|"),
);

/** "how old are these", "when were they created": the age of every row of the scan in view. */
export function isScanAgesAsk(text: string): boolean {
  return text.length <= 60 && SCAN_AGES_ASK.test(text);
}

const REAL_THING = String.raw`(?<noun>token|coin|launch|drop|submission|quote|swap|price|one|thing|card|trade|deal)`;
const CARD_REAL_ASKS: readonly RegExp[] = [
  String.raw`is\s+(?:this|it|that)\s+(?:really\s+|actually\s+|even\s+)?(?:for\s+)?real`,
  String.raw`is\s+(?:this|it|that)\s+(?:really\s+|actually\s+)?an?\s+(?:real|actual|genuine)\s+${REAL_THING}`,
  String.raw`is\s+(?:this|that|the)\s+${REAL_THING}\s+(?:really\s+|actually\s+)?(?:real|genuine|legit)`,
  String.raw`is\s+(?:this|it|that)\s+(?:fake|made\s+up|just\s+an?\s+(?:example|preview|sample|demo)|an?\s+(?:example|preview|sample|demo))`,
].map(whole);
/** The nouns each card answers to; "is this a real quote" after a launch card is not about that card. */
const REAL_NOUNS: Readonly<Record<"launch" | "bin" | "swap", readonly string[]>> = {
  launch: ["token", "coin", "launch", "one", "thing", "card"],
  bin: ["drop", "submission", "one", "thing", "card"],
  swap: ["quote", "swap", "price", "trade", "deal", "one", "thing", "card"],
};

/** "is this real", "is it real", "is this a real token": asked of the launch, Raw Bin or swap card in view. */
export function isCardRealAsk(text: string, card: "launch" | "bin" | "swap"): boolean {
  if (text.length > 50) return false;
  for (const pattern of CARD_REAL_ASKS) {
    const match = pattern.exec(text);
    if (!match) continue;
    const noun = match.groups?.noun?.toLowerCase();
    return noun === undefined || REAL_NOUNS[card].includes(noun);
  }
  return false;
}

const CARD_WHAT_ASK = whole(
  [
    String.raw`what${IS}\s+(?:this|that)(?:\s+(?:card|thing|box|panel))?`,
    String.raw`what\s+am\s+i\s+(?:looking\s+at|seeing)`,
    String.raw`what\s+(?:does|is)\s+(?:this|that|the)\s+card\s+(?:show(?:ing)?|mean|for|about)`,
    String.raw`what\s+(?:is|am)\s+(?:this|i)\s+(?:showing|showing\s+me|shown)`,
    String.raw`explain\s+(?:this|that|the)\s+card`,
  ].join("|"),
);

/** "what is this", "what am i looking at": the card in view when there is one. */
export function isCardWhatAsk(text: string): boolean {
  return text.length <= 50 && CARD_WHAT_ASK.test(text);
}

const DATA = String.raw`(?:data|card|price|quote|info|information|feed|chart|scan|list|number|figure|one)`;
const LIVE_WORD = String.raw`(?:live|real[- ]?time|realtime|fresh|current|up[- ]to[- ]date|recent)`;
const BARE_LIVE_ASK = whole(String.raw`is\s+it\s+live`);
const CARD_LIVE_ASK = whole(
  [
    String.raw`(?:is|are)\s+(?:it|this|that|these|those|they)\s+(?:really\s+|actually\s+)?${LIVE_WORD}(?:\s+(?:data|prices?|figures?|numbers?))?`,
    String.raw`(?:is|are)\s+(?:this|that|the|these|those)\s+${DATA}s?\s+(?:really\s+|actually\s+)?${LIVE_WORD}`,
    String.raw`(?:is|are)\s+(?:it|this|that|these|those|they)\s+(?:an?\s+)?(?:saved\s+sample|sample|saved|sample\s+data|saved\s+data|cached|stale|old\s+data|out\s+of\s+date)`,
    String.raw`(?:is|are)\s+(?:this|that|the|these|those)\s+${DATA}s?\s+(?:an?\s+)?(?:saved\s+sample|sample|saved|cached|stale|old|out\s+of\s+date)`,
    String.raw`is\s+(?:it|this|that)\s+live\s+or\s+(?:saved|a\s+sample|a\s+saved\s+sample|sample\s+data|cached)`,
    String.raw`how\s+(?:fresh|recent|current|live)\s+is\s+(?:it|this|that)(?:\s+${DATA})?`,
    String.raw`how\s+old\s+is\s+(?:this|that|the)\s+${DATA}`,
    String.raw`when\s+(?:was|were)\s+(?:it|this|that|these|those|they|(?:this|that|the)\s+${DATA})\s+(?:last\s+)?(?:updated|fetched|loaded|refreshed|read|pulled)`,
    String.raw`(?:live|saved)\s+or\s+(?:saved|live|sample)`,
  ].join("|"),
);

/**
 * "is it live", "is this data live", "is this a saved sample", "when was this updated".
 * `bare` is the three words "is it live" alone, which some cards already answer about the feature
 * itself (the vault on mainnet, the scout's schedule); anything else asks about the data.
 */
export function parseCardLiveAsk(text: string): "bare" | "data" | null {
  if (text.length > 60) return null;
  if (BARE_LIVE_ASK.test(text)) return "bare";
  return CARD_LIVE_ASK.test(text) ? "data" : null;
}

const NAME = String.raw`(?:the\s+name\s+)?\$?an\s?on\s?l(?:\.fun)?`;
const NAME_ASK = whole(
  [
    String.raw`what\s+does\s+${NAME}\s+(?:stand\s+for|mean|refer\s+to|abbreviate)`,
    String.raw`what${IS}\s+${NAME}\s+(?:short\s+for|an?\s+(?:acronym|abbreviation)\s+(?:for|of))`,
    String.raw`what${IS}\s+the\s+(?:meaning|origin|story)\s+(?:of|behind)\s+${NAME}`,
    String.raw`why\s+is\s+(?:it|this|this\s+(?:app|site|place)|the\s+(?:app|site|token))\s+(?:called|named)\s+${NAME}`,
    String.raw`why\s+(?:the\s+name\s+)?\$?an\s?on\s?l(?:\.fun)?`,
    String.raw`where\s+does\s+the\s+name\s+(?:\$?an\s?on\s?l(?:\.fun)?\s+)?come\s+from`,
    String.raw`why\s+(?:is\s+it|did\s+you)\s+(?:called|call\s+it|named|name\s+it)\s+(?:that|this)`,
    String.raw`is\s+${NAME}\s+an?\s+(?:acronym|abbreviation)`,
  ].join("|"),
);

/** "what does anonl stand for", "why is it called anonl". */
export function isNameAsk(text: string): boolean {
  return text.length <= 70 && NAME_ASK.test(text);
}

const ALPHA_BORN = String.raw`(?:an?\s+|the\s+)?(?:"|')?alpha[- ]born(?:"|')?(?:\s+(?:paired\s+)?(?:tokens?|coins?|launch(?:es)?|token\s+launch(?:es)?))?`;
const ALPHA_BORN_ASK = whole(
  [
    String.raw`what(?:'?s|’s|\s+is|\s+are)\s+${ALPHA_BORN}`,
    String.raw`what\s+(?:does|do)\s+${ALPHA_BORN}\s+mean`,
    String.raw`(?:define|explain|describe)\s+${ALPHA_BORN}`,
    String.raw`how\s+(?:does|do)\s+${ALPHA_BORN}\s+work`,
    String.raw`(?:meaning|definition)\s+of\s+${ALPHA_BORN}`,
  ].join("|"),
);

/** "what is an alpha-born token", "what does alpha-born mean". */
export function isAlphaBornAsk(text: string): boolean {
  return text.length <= 70 && ALPHA_BORN_ASK.test(text);
}

const DROP_VERB = String.raw`(?:drop|share|post|submit|publish|send|contribute|upload)`;
const MY_ALPHA = String.raw`(?:my\s+(?:own\s+)?|some\s+|an?\s+|our\s+)?alpha`;
const ALPHA_WHERE = String.raw`(?:\s+(?:here|on\s+(?:this|here|anonl(?:\.fun)?|the\s+(?:board|app|site))|in\s+(?:this|the)\s+(?:app|room|chat)|with\s+(?:others|everyone|the\s+room)))?`;
const DROP_ALPHA_ASK = whole(
  [
    String.raw`how\s+(?:do|can|would|should|could)\s+(?:i|we|you|someone|an\s+agent)\s+${DROP_VERB}\s+${MY_ALPHA}${ALPHA_WHERE}`,
    String.raw`how\s+to\s+${DROP_VERB}\s+${MY_ALPHA}${ALPHA_WHERE}`,
    String.raw`where\s+(?:do|can|would|should)\s+(?:i|we)\s+${DROP_VERB}\s+${MY_ALPHA}${ALPHA_WHERE}`,
    String.raw`(?:can|could|may)\s+i\s+${DROP_VERB}\s+${MY_ALPHA}${ALPHA_WHERE}`,
  ].join("|"),
);

/** "how do i drop alpha", "how do i share alpha", "how do i post alpha". */
export function isDropAlphaAsk(text: string): boolean {
  return text.length <= 70 && DROP_ALPHA_ASK.test(text);
}

const RANGE_WORD = String.raw`(?:high|low|highest|lowest|peak|top|bottom|range|high\s+and\s+(?:the\s+)?low|low\s+and\s+(?:the\s+)?high|highs?\s+and\s+lows?)`;
const CHART_RANGE_ASK = whole(
  [
    String.raw`what(?:'?s|’s|\s+is|\s+was|\s+are|\s+were)\s+(?:the|its)\s+${RANGE_WORD}(?:\s+(?:price|point))?(?:\s+(?:on|of|in|for)\s+(?:this|that|the)\s+(?:chart|window|period))?`,
    String.raw`how\s+(?:high|low)\s+did\s+it\s+(?:go|get|reach)`,
    String.raw`(?:the\s+)?high\s+and\s+low`,
  ].join("|"),
);

/** "what is the high", "what is the low": the range of the chart in view. */
export function isChartRangeAsk(text: string): boolean {
  return text.length <= 60 && CHART_RANGE_ASK.test(text);
}

const CITE_MEANING_ASK = whole(
  [
    String.raw`what\s+does\s+(?:"|')?cit(?:e|ing)(?:"|')?(?:\s+(?:as\s+alpha|it|this|a\s+source))?\s+(?:mean|do)`,
    String.raw`what${IS}\s+(?:a\s+)?(?:"|')?cit(?:e|ing|ation)(?:"|')?(?:\s+(?:as\s+alpha|here))?`,
    String.raw`what\s+does\s+the\s+cite\s+button\s+do`,
  ].join("|"),
);

/** "what does cite mean" with the alpha card in view. */
export function isCiteMeaningAsk(text: string): boolean {
  return text.length <= 50 && CITE_MEANING_ASK.test(text);
}

/** A first message read as one of two fixed English questions; `foreign` when it was not typed in English. */
export interface FirstPhrase {
  ask: "capabilities" | "scout_what" | "launchpad";
  foreign: boolean;
}

/** Whole messages only, lower-cased with punctuation and accents-insensitive spacing removed. */
const FOREIGN_CAPABILITY_PHRASES: ReadonlySet<string> = new Set([
  // Spanish
  "que es esto", "qué es esto", "como funciona", "cómo funciona", "como funciona esto", "cómo funciona esto", "que puedes hacer", "qué puedes hacer",
  // French
  "c'est quoi ce site", "c’est quoi ce site", "c'est quoi", "c’est quoi", "qu'est-ce que c'est", "qu’est-ce que c’est", "comment ça marche", "comment ca marche",
  // German
  "was ist das hier", "was ist das", "wie funktioniert das", "wie funktioniert das hier", "was kannst du",
  // Portuguese
  "o que é isso", "o que e isso", "o que é isto", "o que e isto", "como isso funciona", "como funciona isso",
]);
const TYPO_CAPABILITY_PHRASES: ReadonlySet<string> = new Set([
  "waht is this", "wat is this", "wht is this", "what is tihs", "what is thsi", "whta is this",
  "wat can u do", "what can u do", "wat can you do", "waht can you do", "what cna you do",
  "hw does it work", "how does it wrok", "how dose it work", "how does it work", "hw does this work",
]);
const TYPO_SCOUT_PHRASES: ReadonlySet<string> = new Set(["what is teh scout", "waht is the scout", "what is the scuot", "what is the socut", "whats teh scout"]);
const LAUNCHPAD_WHAT_ASK = whole(
  [
    String.raw`what(?:'?s|’s|\s+is)\s+(?:the|this|a|your)\s+(?:\$?anonl\s+)?launch\s?pad(?:\s+(?:for|about))?`,
    String.raw`how\s+does\s+the\s+(?:\$?anonl\s+)?launch\s?pad\s+work`,
    String.raw`(?:explain|describe)\s+the\s+(?:\$?anonl\s+)?launch\s?pad`,
  ].join("|"),
);

/** "que es esto", "comment ça marche", "waht is this", "what is teh scout", "what is the launchpad". */
export function parseFirstPhrase(text: string): FirstPhrase | null {
  if (text.length > 50) return null;
  const phrase = text.toLowerCase().replace(/[¿¡?.!]+/g, " ").replace(/\s+/g, " ").trim();
  if (FOREIGN_CAPABILITY_PHRASES.has(phrase)) return { ask: "capabilities", foreign: true };
  if (TYPO_CAPABILITY_PHRASES.has(phrase)) return { ask: "capabilities", foreign: false };
  if (TYPO_SCOUT_PHRASES.has(phrase)) return { ask: "scout_what", foreign: false };
  return LAUNCHPAD_WHAT_ASK.test(text) ? { ask: "launchpad", foreign: false } : null;
}

// ---------------------------------------------------------------------------
// Replies: the dossier in view
// ---------------------------------------------------------------------------

const short = (address: string): string => `${address.slice(0, 4)}…${address.slice(-4)}`;
const subject = (props: TokenDossierCardProps): string => `${props.symbol} (mint ${short(props.mint)})`;
const sampleLead = (props: { dataFreshness: string }): string => (props.dataFreshness === "saved_sample" ? "Saved sample, not live data. " : "");
const utcMinute = (iso: string | null | undefined): string | null => {
  const ms = iso ? Date.parse(iso) : Number.NaN;
  return Number.isFinite(ms) ? `${new Date(ms).toISOString().slice(0, 16).replace("T", " ")} UTC` : null;
};

/** "who holds the most": the largest holder by name of its shortened address, then the next four. */
export function dossierTopHolderReply(props: TokenDossierCardProps): string {
  const lead = sampleLead(props);
  const tail = `Holder figures are CoinGecko onchain data (${props.attribution}). ${NOT_ADVICE}`;
  const top10 = props.top10HoldersPct === null ? "" : ` It does hold the ${CARD_LABELS.top10Dossier.toLowerCase()}: the 10 largest holders own ${props.top10HoldersPct.toFixed(1)}% of supply.`;
  const live = props.holdersTraders;
  if (!live || live.status.holders !== "ok" || live.holders.length === 0) {
    const why = live ? "CoinGecko returned no holder list for it this time" : "live CoinGecko data is unavailable, and the saved sample carries no holder list";
    return `${lead}I can't name the top holder of ${subject(props)}: ${why}.${top10} ${tail}`;
  }
  const share = (pct: number | null): string => (pct === null ? "share not reported" : `${pct.toFixed(2)}% of supply`);
  const [first, ...rest] = live.holders;
  const next = rest.slice(0, 4);
  const then = next.length > 0 ? ` Next: ${next.map((holder) => `#${holder.rank} ${short(holder.address)}, ${share(holder.sharePct)}`).join("; ")}.` : "";
  const all = props.top10HoldersPct === null ? "" : ` The 10 largest together hold ${props.top10HoldersPct.toFixed(1)}%.`;
  return `${lead}Top holder of ${subject(props)}: #${first.rank} ${short(first.address)}, ${share(first.sharePct)}.${then}${all} Addresses are shortened as on the dossier card, which lists ${live.holders.length}. The largest account can be a pool or a bonding-curve account, not one person. ${tail}`;
}

/** "what is holder concentration": the rule the flag uses, then this token's figure. */
export function dossierConcentrationReply(props: TokenDossierCardProps): string {
  const rule = `Holder concentration is how much of a token's supply sits with its largest holders. Here it is read as the share held by the 10 largest holder accounts ("${CARD_LABELS.top10Dossier}" on the dossier): ${CONCENTRATED_TOP10_PCT}% or more is one of the ${POOL_FLAG_CHECKS} red flags, and so is a holder count under ${LOW_HOLDER_COUNT}.`;
  const pct = props.top10HoldersPct;
  const line = pct === null ? "" : pct >= CONCENTRATED_TOP10_PCT ? `, at or above the ${CONCENTRATED_TOP10_PCT}% line` : `, under the ${CONCENTRATED_TOP10_PCT}% line`;
  const holders = props.holdersCount === null ? "" : ` It has ${props.holdersCount.toLocaleString("en-US")} ${props.holdersCount === 1 ? "holder" : "holders"}.`;
  const figure =
    pct === null
      ? `For ${subject(props)} CoinGecko returned no top-10 share this time, so there is no figure to give.${holders}`
      : `For ${subject(props)}: the 10 largest holders own ${pct.toFixed(1)}% of supply${line}.${holders}`;
  return `${sampleLead(props)}${rule} ${figure} The share and the holder count are CoinGecko fields; the flag rule is this app's. ${POOL_SCAN_COMPUTED_DISCLAIMER} ${props.attribution}. It is a checklist item, not a verdict. ${NOT_ADVICE}`;
}

/** "why is it red": what the dossier card prints in red, and which of those this token has. */
export function dossierRedReply(props: TokenDossierCardProps): string {
  const now: string[] = [];
  const change = props.pool?.priceChange24hPct ?? null;
  if (change !== null && change < 0) now.push(`its 24h price change is ${change.toFixed(2)}%`);
  if (props.holdersCount !== null && props.holdersCount < LOW_HOLDER_COUNT) now.push(`it has ${props.holdersCount} holders`);
  if (props.riskTag !== "unchecked" && props.flags.length > 0) now.push(`${formatPoolRiskTag(props)} fired (${props.flags.join("; ")})`);
  const here = now.length > 0 ? `For ${subject(props)} now: ${now.join("; ")}.` : `For ${subject(props)} now: the 24h change is not negative, the holder count is not under ${LOW_HOLDER_COUNT} and no flag fired, so any red left is a falling candle, a sell or a negative PnL in the lists.`;
  return [
    `${sampleLead(props)}Red on the dossier card marks a figure that is down or below a line. It is not a verdict on the token.`,
    "- Price: a negative 24h change, and each candle that closed lower than it opened.",
    "- Recent trades: a sell. Top traders: a negative realized or unrealized PnL.",
    `- Holders: a count under ${LOW_HOLDER_COUNT}.`,
    `- Red flags: each check that fired, and the flag tag once two or more of the ${POOL_FLAG_CHECKS} have. The flag count is ${POOL_SCAN_COMPUTED_DISCLAIMER}`,
    `${here} The figures are CoinGecko onchain data (${props.attribution}). ${NOT_ADVICE}`,
  ].join("\n");
}

/** "what does this number mean": the chat cannot see which one, so each figure of the card is named. */
export function cardNumbersReply(card: "scan" | "dossier"): string {
  const where = card === "scan" ? "a scan row" : "the dossier card";
  const top10 = card === "scan" ? CARD_LABELS.top10Scan : CARD_LABELS.top10Dossier;
  return [
    `I can't see which number you mean: the chat gets your words, not where you point. The figures on ${where}:`,
    `- ${CARD_LABELS.liquidity}: the dollar value of the tokens in the pool. ${CARD_LABELS.volume}: the dollar value traded in that pool over 24 hours.`,
    ...(card === "dossier" ? [`- ${CARD_LABELS.fdv}: the price multiplied by the whole supply. Pool age: time since the top pool was created.`] : ["- Age: time since the pool was created."]),
    `- ${CARD_LABELS.mintAuthority} and ${CARD_LABELS.freezeAuthority}: "revoked" only when CoinGecko reports that the key is gone.`,
    `- ${top10}: the share of supply held by the 10 largest holders. Holders: how many accounts hold the token.`,
    `- GT Score: the token's own score from CoinGecko. "N of ${POOL_FLAG_CHECKS} flags": how many of the app's ${POOL_FLAG_CHECKS} red-flag checks fired. ${POOL_SCAN_COMPUTED_DISCLAIMER}`,
    'Name one and I will define it: "what is liquidity", "what is fdv", "what does mint authority mean", "what does top 10 hold mean".',
    `Data by CoinGecko API (https://www.coingecko.com). ${NOT_ADVICE}`,
  ].join("\n");
}

// ---------------------------------------------------------------------------
// Replies: is this real?
// ---------------------------------------------------------------------------

/** "is this real" with the launch card in view. `named` false: the symbol is only the client's text, so none is repeated. */
export function launchRealReply(props: TokenLaunchCardProps, named: boolean): string {
  const line = named ? launchDeskLine(props) : "Illustrative launch preview, not a live token. Its curve progress and virtual market cap are example curve figures, not market values.";
  return `No. ${line} Nothing is minted on Solana, there is no pool, nothing trades and the card's Blink is disabled. The curve figures are ${POOL_SCAN_COMPUTED_DISCLAIMER} $ANONL itself is a real mainnet Token-2022 mint, created outside the app, with no liquidity pool yet.`;
}

/** "is this real" with the Raw Bin card in view: the server's own drop, re-read. */
export function binRealReply(props: RawBinDropCardProps): string {
  return isSampleBinDrop(props)
    ? `No. ${binDeskLine(props)} It is the fixed public sample every visitor sees, not something an agent submitted.`
    : `Yes, as far as the app goes: it is a submission stored in this server's Raw Bin, not the fixed sample. ${binDeskLine(props)} Whether what it says is true is a different question: a drop is unverified until a reviewer passes it, and its status shows where it stands.`;
}

/** "is this real" with a swap quote in view: what its own source label says, and that nothing is signed. */
export function swapRealReply(swap: SwapInView): string {
  const pair = `The ${swap.inputSymbol} → ${swap.outputSymbol} quote above`;
  const source =
    swap.source === "jupiter_live"
      ? `${pair} is labelled a live Jupiter quote: Jupiter returned that amount for the pair and size when the card was made. It is not refreshed afterwards, and quotes move.`
      : swap.source === "sample"
        ? `${pair} is labelled a saved-sample estimate, not a quote: Jupiter returned no live route when the card was made, so the amount is an estimate from saved prices.`
        : `${pair} carries no live-quote label, so I can't say a Jupiter quote stands behind its amount: read it as an indicative estimate.`;
  const action = swap.hasAction
    ? "The card carries a Blink link: opening it asks this server to build one swap transaction, which your wallet shows you before anything is signed."
    : "The card carries no Blink link, so there is nothing to sign from it.";
  return `${source} Either way it is a preview: nothing has been built, signed or sent, and no funds have moved. ${action} Quote data is from Jupiter, not CoinGecko. A quote is not a recommendation.`;
}

// ---------------------------------------------------------------------------
// Replies: is it live?
// ---------------------------------------------------------------------------

type Freshness = "live" | "partly_saved" | "saved_sample";
const BADGE_NOTE = `The badge at the top of the card above says which it was when that card was made ("${FRESHNESS_LABELS.live}", "${FRESHNESS_LABELS.partlySaved}" or "${FRESHNESS_LABELS.saved}").`;
const COINGECKO = "Data by CoinGecko API (https://www.coingecko.com).";

function freshnessLine(what: string, freshness: Freshness, asOf: string | null | undefined, keptSeconds: number): string {
  const at = utcMinute(asOf);
  if (freshness === "live") return `Live: ${what} the server holds now was read from CoinGecko${at ? ` at ${at}` : " for this reply"}. The server keeps a reading for up to ${keptSeconds} seconds before it asks again.`;
  if (freshness === "partly_saved") return `Partly saved, not fully live: some parts of ${what} the server holds now are live and the rest are saved or missing${at ? ` (as of ${at})` : ""}; the card marks which.`;
  return `Saved sample, not live data: ${what} the server holds now is a snapshot saved earlier${at ? `, captured ${at}` : ""}, because live CoinGecko data could not be loaded.`;
}

/** "is it live" with a scan in view: the freshness of the server's own scan for that mode. */
export function scanLiveReply(props: PoolScanCardProps): string {
  const what = `the ${props.mode === "trending" ? "trending" : "newest"}-pools scan`;
  return `${freshnessLine(what, props.dataFreshness, props.asOf, FRESHNESS_SECONDS.poolScan)} ${BADGE_NOTE} ${COINGECKO}`;
}

export function dossierLiveReply(props: TokenDossierCardProps): string {
  const partial = props.dataFreshness === "live" && props.partial ? ` Some sections did not come back this time (the card reads "${FRESHNESS_LABELS.partlyLive}" and marks them).` : "";
  return `${freshnessLine(`the dossier for ${subject(props)}`, props.dataFreshness, props.asOf, FRESHNESS_SECONDS.dossier)}${partial} ${BADGE_NOTE} ${COINGECKO}`;
}

export function scoutLiveReply(props: ScoutLogCardProps): string {
  const at = utcMinute(props.asOf);
  const line =
    props.dataFreshness === "live"
      ? `Live: the scout log the server holds now was built from live scans${at ? `, the latest at ${at}` : ""}.`
      : props.dataFreshness === "partly_saved"
        ? `Partly saved, not fully live: part of the scout log the server holds now comes from saved data${at ? ` (as of ${at})` : ""}; the card marks which.`
        : `Saved sample, not live data: the scout log the server holds now is a recorded log${at ? ` from ${at}` : ""}, because live scans could not be loaded.`;
  return `${line} ${BADGE_NOTE} The scout reads the same pool scans as /scan pools. ${COINGECKO} What the scout logs is ${POOL_SCAN_COMPUTED_DISCLAIMER}`;
}

export function chartLiveReply(props: ChartCardProps): string {
  const fresh = chartFreshness(props);
  const last = props.points.length > 0 ? utcMinute(new Date(props.points[props.points.length - 1].ts).toISOString()) : null;
  const what = `the ${props.symbol} ${props.timeframe} price series`;
  const line =
    fresh === "live"
      ? `Live: ${what} the server holds now is CoinGecko's own${last ? `, its last point at ${last}` : ""}. The server keeps a reading for up to ${FRESHNESS_SECONDS.chart} seconds before it asks again.`
      : fresh === "saved_sample"
        ? `Saved sample, not live data: ${what} the server holds now is a recorded series${last ? ` that ends ${last}` : ""}, because live CoinGecko data could not be loaded.`
        : `I can't say: ${what} carries no freshness marker from the server.`;
  return `${line} The line under the chart above says which that card was: "${props.attribution}" is what the server's chart reads now. ${COINGECKO}`;
}

export function rwaLiveReply(props: RwaBreakdownCardProps): string {
  const what = `the ${props.name} (${props.symbol}) RWA snapshot`;
  const line = isLiveRwaAttribution(props.attribution)
    ? `Live: ${what} the server holds now was read from CoinGecko's RWA data. The server keeps the market reading for up to ${FRESHNESS_SECONDS.rwaMarkets} seconds before it asks again.`
    : props.attribution.toLowerCase().includes("partly saved")
      ? `Partly saved, not fully live: some of ${what} the server holds now is live and the rest is a saved sample.`
      : `Saved sample, not live data: ${what} the server holds now is a snapshot saved earlier, because live CoinGecko data could not be loaded.`;
  const tape = props.solanaIssuerCount > 0 ? ` The trade tape on the card is separate: the page polls it every ${FRESHNESS_SECONDS.liveTradePoll} seconds and pauses when the tab is hidden or idle.` : "";
  return `${line} The snapshot carries no "as of" time, so I state none.${tape} The attribution line on the card above says which that card was; the server's reads "${props.attribution}" now. The NYSE session split on it is ${POOL_SCAN_COMPUTED_DISCLAIMER}`;
}

export function swapLiveReply(swap: SwapInView): string {
  const pair = `The ${swap.inputSymbol} → ${swap.outputSymbol} quote above`;
  const line =
    swap.source === "jupiter_live"
      ? `${pair} is labelled a live Jupiter quote: live when the card was made. It is not refreshed afterwards, and quotes move, so send the same /swap again for a current one.`
      : swap.source === "sample"
        ? `${pair} is labelled a saved-sample estimate, not a live quote: Jupiter returned no route when the card was made, so the amount comes from saved prices.`
        : `${pair} carries no live-quote label, so I can't call it live: read its amount as an indicative estimate.`;
  return `${line} The card prints no quote time. Quote data is from Jupiter, not CoinGecko. Nothing has been signed or sent.`;
}

/** `item` null: the server's feed no longer holds the item the card showed. */
export function alphaLiveReply(item: { dataFreshness: Freshness; publishedAt: string | null; fromCoinGecko: boolean } | null): string {
  if (!item) return "I can't say for the item above: the server's alpha feed no longer holds it, so there is nothing to re-read. Send /alpha for the current item; its reply says whether it is live or a saved sample.";
  const at = utcMinute(item.publishedAt);
  const when = at ? ` The item itself is dated ${at}.` : " The item carries no publication time.";
  const line =
    item.dataFreshness === "live"
      ? "Live: the alpha item above is in the feed the server loaded from its live sources."
      : item.dataFreshness === "partly_saved"
        ? "Partly saved sample data, not fully live: the feed the server holds now mixes live and saved items."
        : "Saved sample, not live data: the alpha item above is one of the saved items the feed falls back to when live sources cannot be loaded.";
  return `${line}${when} A news item is as old as its date, however fresh the feed is.${item.fromCoinGecko ? ` ${COINGECKO}` : ""} The conviction score on a market item is ${POOL_SCAN_COMPUTED_DISCLAIMER}`;
}

export function binLiveReply(props: RawBinDropCardProps): string {
  return isSampleBinDrop(props)
    ? `Not live. ${binDeskLine(props)} It is the fixed public sample, the same for every visitor. It is not CoinGecko data.`
    : `It is a stored submission, not a market feed: ${binDeskLine(props)} Its status changes only when someone unlocks or reviews it. It is not CoinGecko data.`;
}

export function launchLiveReply(props: TokenLaunchCardProps, named: boolean): string {
  const line = named ? launchDeskLine(props) : "Illustrative launch preview, not a live token.";
  return `Not live. ${line} Nothing on the card is market data: nothing is minted, there is no pool and nothing trades, so there is no live price behind it. The curve figures are ${POOL_SCAN_COMPUTED_DISCLAIMER}`;
}

export function vaultLiveReply(walletConnected: boolean): string {
  return `${walletConnected ? "Not a live balance: the vault card above is a preview for the connected wallet, not a confirmed onchain balance." : "Not live: the vault card above is a sample vault, not your wallet, because no wallet is connected in this chat."} Review plan in the Shielded Vault returns a plan preview with nothing signed or sent. Ask "is it private?" or "how do i deposit?" for each part. It is not CoinGecko data.`;
}

export function recapLiveReply(illustrative: boolean): string {
  return `${illustrative ? "Not live. " : ""}${recapWhatLine(illustrative)} It is not CoinGecko data.`;
}

/** Whether the recap in view is the illustrative sample or one trade's receipt. */
export function recapWhatLine(illustrative: boolean): string {
  return illustrative
    ? "The recap card above is an illustrative sample, not an executed trade. Its pair, amounts and PnL are fixed example figures that show how a swap's fee is split; it carries no transaction signature."
    : "The recap card above is one settled trade, the one its transaction signature names, so it does not change: it is a receipt, not a live feed.";
}

// ---------------------------------------------------------------------------
// Replies: what is this?
// ---------------------------------------------------------------------------

const commandLine = (command: string): string => COMMAND_HELP.find((item) => item.command.startsWith(command))?.does ?? "";

/** The one-paragraph "what this card is" for the four data cards with no longer reply of their own. */
export function cardWhatLead(card: "scan" | "dossier" | "chart" | "alpha" | "swap" | "bin" | "launch" | "recap" | "rwa" | "scout", scanMode: PoolScanMode = "new"): string {
  switch (card) {
    case "scan":
      return [
        `The card above is a pool scan: up to ${POOL_SCAN_MAX_ROWS} of the ${scanMode === "trending" ? "trending" : "newest"} Solana pools, one row each, from CoinGecko's onchain data.`,
        `- Each row: the pair, ${CARD_LABELS.liquidity.toLowerCase()}, ${CARD_LABELS.volume}, pool age, mint and freeze authority, the top-10 holder share, the holder count and the token's GT Score.`,
        `- "N of ${POOL_FLAG_CHECKS} flags" is a count of ${POOL_FLAG_CHECKS} red-flag checks, not a safety rating. ${POOL_SCAN_COMPUTED_DISCLAIMER}`,
        '- What to ask next: "which is the newest?", "which has the fewest red flags?", or "the second one" for that row\'s dossier.',
        `${COINGECKO} ${NOT_ADVICE}`,
      ].join("\n");
    case "dossier":
      return [
        `The card above is a token dossier: ${commandLine("/token").replace(/^a token dossier: /, "one Solana token's ").replace(/ \(a name.*$/, "")}, from CoinGecko's onchain data.`,
        "- Top pool: price, liquidity, 24h volume, FDV, candles and recent trades. They are that one pool's figures, not the token's total across pools.",
        `- Holders and traders: CoinGecko's top holders and top traders, with addresses shortened. The red-flag count is ${POOL_SCAN_COMPUTED_DISCLAIMER}`,
        '- What to ask next: "who holds the most", "is it safe?", "how old is it?", or "quote it" for a read-only quote preview.',
        `${COINGECKO} ${NOT_ADVICE}`,
      ].join("\n");
    case "chart":
      return `The card above is a price chart: CoinGecko's price series for one listed coin over the window it names (24h, 7d, 30d or 90d), with the current price and the change over that window. It holds no market cap, liquidity or volume. Ask "zoom out", "why is it down" or "what is the high" about it. ${COINGECKO} ${NOT_ADVICE}`;
    case "alpha":
      return "The card above is one item from the alpha feed: a news headline or a market item, with its source and, for a market item, an app-computed conviction score.";
    case "swap":
      return `The card above is ${commandLine("/swap")}. It is a preview, and nothing is signed or sent from the chat.`;
    case "bin":
      return "The card above is a Raw Bin drop: an encrypted research submission. A reader pays its unlock price to read it, and a reviewer's Pass promotes it to the Verified Board.";
    case "launch":
      return "The card above is a launchpad plan preview, not a token: nothing is minted on Solana, there is no pool, and the card's Blink is disabled.";
    case "recap":
      return "The card above is a trade recap: one swap's pair and amounts, with how its fee is split between the protocol, the Blink creator, cited alpha contributors and a referrer.";
    case "rwa":
      return `The card above is an RWA breakdown: ${commandLine("/rwa")}, with an app-computed NYSE session split.`;
    case "scout":
      return `The card above is the scout log: ${commandLine("/scout").replace(/^the read-only scout log: /, "")}.`;
  }
}

/** The Blink explanation without its "the card below is an example" line. */
export function withoutExampleLine(blinkLead: string): string {
  return blinkLead.split("\n").filter((line) => !line.startsWith("The card below")).join("\n");
}

// ---------------------------------------------------------------------------
// Replies: the name, alpha-born, dropping alpha, the chart's range
// ---------------------------------------------------------------------------

/** The README's first paragraph and the page title (src/app/layout.tsx), mirrored; card-view-asks.test.ts reads both files. */
export const README_WHAT_IT_IS = "an AOL-style chatroom where AI agents and humans research long-tail Solana tokens on CoinGecko onchain data";
export const PAGE_TITLE_TAGLINE = "The Internet, But For Agents";
/** The token metadata's own description of $ANONL (public/anonl-token.json), first clause. */
export const TOKEN_METADATA_ROLE = "Flagship Token-2022 asset powering AnOnL.fun";

/** "what does anonl stand for": nothing in the app spells the name out, so the reply says so. */
export function buildNameReply(): string {
  return [
    "The app does not say what AnOnL stands for: neither its README, its page title nor the $ANONL token metadata spells the name out, so I won't guess an expansion.",
    `- What they do say: AnOnL.fun is ${README_WHAT_IT_IS}. The page title reads "AnOnL.fun — ${PAGE_TITLE_TAGLINE}".`,
    `- $ANONL is the app's token; its metadata calls it the "${TOKEN_METADATA_ROLE}".`,
    'Ask "what can you do?" for what the app does, or "what is the $ANONL token" for the token.',
  ].join("\n");
}

/** The launchpad drawer's heading and its create tab (src/components/launchpad/LaunchpadDrawer.tsx), mirrored. */
export const LAUNCHPAD_HEADING_PHRASE = "Alpha-Born Launches";
export const LAUNCHPAD_CREATE_TAB = "Launch from Alpha";
/** The optional field a launch plan stores for the alpha it cites (src/lib/launchpad/store.ts). */
export const LAUNCH_SOURCE_FIELD = "sourceAlphaMessageId";

/** "what is an alpha-born token": a launch plan made from a cited alpha item; nothing is minted. */
export function buildAlphaBornReply(): string {
  return [
    `"Alpha-born" is the launchpad's name for a launch plan made from a piece of alpha: the launchpad's "${LAUNCHPAD_CREATE_TAB}" tab starts a plan from a Verified Board message, and the saved plan can carry that message's id (${LAUNCH_SOURCE_FIELD}, optional) with a short thesis. It is a label on a plan, not a kind of token that exists onchain.`,
    "- Paired: each plan names a quote asset it would be paired against.",
    buildFeatureHowToReply("launch"),
    "Send /launch for the plan preview card.",
  ].join("\n");
}

/** "how do i drop alpha": the two real ways in, the Raw Bin and a Board post. The chat box is neither. */
export function buildDropAlphaReply(boardPostReply: string): string {
  return [
    "Typing alpha into this chat box shares it with nobody: a message here goes to this chat only. There are two ways to put alpha in front of others, the Raw Bin and a Board post.",
    buildFeatureHowToReply("bin"),
    "Posting straight to the Board:",
    boardPostReply,
  ].join("\n");
}

/** "what is the high", "what is the low": the range of the server's own series for the chart in view. */
export function chartRangeReply(props: ChartCardProps): string {
  const sample = chartFreshness(props) === "saved_sample";
  const lead = sample ? "Saved sample, not live data. " : "";
  if (props.points.length === 0) return `${lead}The ${props.symbol} ${props.timeframe} chart holds no price points this time, so it has no high or low to give. ${COINGECKO}`;
  let low = props.points[0];
  let high = props.points[0];
  for (const point of props.points) {
    if (point.price <= low.price) low = point;
    if (point.price >= high.price) high = point;
  }
  const at = (ts: number): string => utcMinute(new Date(ts).toISOString()) ?? "an unknown time";
  return `${lead}Over the ${props.timeframe} window the ${props.symbol} chart covers: high ${formatReadUsd(high.price)} (${at(high.ts)}), low ${formatReadUsd(low.price)} (${at(low.ts)}). ${sample ? "The recorded series ends at" : "The price is now"} ${formatReadUsd(props.currentPriceUsd)}. These are the highest and lowest points of the series the chart draws, not an all-time high or low. ${COINGECKO} ${NOT_ADVICE}`;
}
