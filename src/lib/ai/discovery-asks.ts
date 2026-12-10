/**
 * Plain asks that used to wait for the model and then get the command list, or reached the wrong
 * card: discovery asks ("what's trending on solana", "top gainers today", "find me a gem"), a USD
 * value ("how much is 5 sol in usd"), trust and builder questions, secrets, timing advice, and the
 * questions each room invites (stocks, whales, the Raw Bin, the launchpad, the alpha desk).
 *
 * Pure and client-safe: parsers and reply builders only. Every figure a reply states comes from a
 * constant another module owns or from props the server just loaded; text mirrored from a file
 * has a drift test (discovery-asks.test.ts).
 */
import { RWA_TRACKED_ASSETS } from "@/contracts/coingecko";
import type { NewsTweetCardProps, RwaBreakdownCardProps } from "@/contracts/cards";
import { DEFAULT_FEE_CONFIG } from "@/contracts/rewards";
import { ANONL_DECIMALS, ANONL_HAS_LIQUIDITY_POOL, resolveAnonlMint } from "@/lib/solana/anonl-token";
import {
  ANONL_TOTAL_SUPPLY_UI,
  BOARD_GRANT_HOURS,
  BOARD_UNLOCK_USD,
  LICENSE_COPYRIGHT,
  LICENSE_NAME,
  REPOSITORY_URL,
} from "./app-asks";
import { ENTRY_TRACK } from "./entry-asks";
import { BIN_UNLOCK_DEFAULT_USD } from "./free-text-rules";
import { isLiveRwaAttribution } from "./rwa-card";
import type { ScoutLogCardProps } from "./scout-log-card";

const LEAD = String.raw`(?:(?:and|ok|okay|so|then|now|please|pls|hmm|cool|nice|but|wait|hey|hi|yo|bro|ser|anon)[,\s]+)*`;
const TAIL = String.raw`(?:\s+(?:please|pls|plz|then|though|tho|exactly|really|actually|rn|right\s+now|now|today|atm|lately|this\s+week|bro|ser|anon))*\s*[?.!]*\s*$`;
const whole = (body: string): RegExp => new RegExp(String.raw`^\s*${LEAD}(?:${body})${TAIL}`, "i");

const COMPUTED = "App-computed — not a CoinGecko field.";
const ATTRIBUTION = "Data by CoinGecko API (https://www.coingecko.com).";
const usd = (value: number): string => `$${value.toFixed(2)}`;

// ---------------------------------------------------------------------------
// 1. Discovery asks: the scan, with an honest line about what the list is
// ---------------------------------------------------------------------------

export type DiscoveryAsk = "trending" | "gainers" | "buying" | "new" | "gem";

const ON_SOLANA = String.raw`(?:\s+(?:on|in)\s+(?:solana|sol|here|the\s+trenches|chain))?`;
const COINS = String.raw`(?:solana\s+|sol\s+)?(?:tokens?|coins?|memecoins?|meme\s+coins?|memes?|shitcoins?|pairs?|launches|projects?)`;
const SHOW = String.raw`(?:(?:show|give|get|list|find|tell)\s+(?:me\s+)?|what\s+are\s+|what(?:'s|’s|s|\s+is)\s+|any\s+|got\s+any\s+|are\s+there\s+(?:any\s+)?)`;

const DISCOVERY_PATTERNS: ReadonlyArray<readonly [DiscoveryAsk, RegExp]> = [
  [
    "gainers",
    whole(
      [
        String.raw`(?:${SHOW})?(?:the\s+)?(?:top|biggest|best|largest)\s+(?:gainers|movers|performers|pumpers|winners)${ON_SOLANA}`,
        String.raw`(?:${SHOW})?(?:the\s+)?gainers${ON_SOLANA}`,
        String.raw`what(?:'s|’s|s|\s+is|\s+are)\s+(?:pumping|mooning|ripping|running|flying|going\s+up|up\s+(?:the\s+)?most)${ON_SOLANA}`,
        String.raw`(?:which|what)\s+${COINS}\s+(?:are|is)\s+(?:pumping|mooning|ripping|up(?:\s+the\s+most)?|going\s+up)${ON_SOLANA}`,
      ].join("|"),
    ),
  ],
  [
    "buying",
    whole(
      [
        String.raw`what\s+(?:are|r)\s+(?:people|ppl|folks|traders|degens|others|everyone|they)\s+(?:buying|aping(?:\s+into)?|trading|getting\s+into)${ON_SOLANA}`,
        String.raw`what(?:'s|’s|s|\s+is)\s+(?:everyone|everybody)\s+(?:buying|aping(?:\s+into)?|trading)${ON_SOLANA}`,
      ].join("|"),
    ),
  ],
  [
    "gem",
    whole(
      [
        String.raw`(?:find|show|give|get|pick)\s+(?:me\s+)?(?:a|an|some|the\s+next|the)\s+(?:hidden\s+|new\s+|low[- ]cap\s+|100x\s+|1000x\s+)*gems?${ON_SOLANA}`,
        String.raw`(?:any|got\s+any|know\s+any)\s+(?:hidden\s+|new\s+|good\s+|low[- ]cap\s+)*gems?${ON_SOLANA}`,
        String.raw`where\s+(?:are|is)\s+the\s+(?:hidden\s+)?gems?`,
        String.raw`(?:hidden|next)\s+gems?${ON_SOLANA}`,
        String.raw`(?:find|show|give|get)\s+(?:me\s+)?(?:a|the\s+next|some)\s+(?:100|1000)x(?:\s+${COINS})?`,
      ].join("|"),
    ),
  ],
  [
    "new",
    whole(
      [
        String.raw`(?:${SHOW})?(?:the\s+|some\s+)?(?:new|newest|latest|fresh|freshest|just[- ]launched)\s+${COINS}${ON_SOLANA}`,
        String.raw`what\s+(?:just\s+)?launched${ON_SOLANA}`,
        String.raw`what(?:'s|’s|s|\s+is)\s+(?:just\s+)?launching${ON_SOLANA}`,
      ].join("|"),
    ),
  ],
  [
    "trending",
    whole(
      [
        String.raw`what(?:'s|’s|s|\s+is|\s+are)\s+(?:trending|hot|popular|poppin(?:g|')?|the\s+(?:trend|meta|hype))${ON_SOLANA}`,
        String.raw`(?:${SHOW})?(?:the\s+|some\s+)?(?:trending|hot|hottest|popular)\s+${COINS}${ON_SOLANA}`,
        String.raw`trending${ON_SOLANA}`,
      ].join("|"),
    ),
  ],
];

/** A whole-message discovery ask. "is SOL trending up?" and "$GEM" are not: they name a coin. */
export function parseDiscoveryAsk(text: string): DiscoveryAsk | null {
  if (/\$[a-z]/i.test(text)) return null;
  for (const [ask, pattern] of DISCOVERY_PATTERNS) if (pattern.test(text)) return ask;
  return null;
}

/** The scan each ask is shown: the newest pools for "new" and "gem", the trending pools for the rest. */
export function discoveryScanMode(ask: DiscoveryAsk): "new" | "trending" {
  return ask === "new" || ask === "gem" ? "new" : "trending";
}

/** The sentence put before the scan's own line, saying what the list is and is not. */
export function discoveryLead(ask: DiscoveryAsk): string {
  switch (ask) {
    case "trending":
      return "These are the pools CoinGecko lists as trending on Solana (the same list as /scan trending).";
    case "gainers":
      return "The app has no gainers ranking: nothing here sorts tokens by price gain. The closest list it holds is CoinGecko's trending pools on Solana, shown here (/scan trending). Trending is not the same as rising.";
    case "buying":
      return "The app has no ranking of what people are buying and tracks no wallets across Solana. The closest list it holds is CoinGecko's trending pools on Solana, shown here (/scan trending). Trending is not a reason to buy.";
    case "new":
      return "These are the newest pools CoinGecko lists on Solana (the same list as /scan pools). The list is every new pool, not only memecoins.";
    case "gem":
      return "I can't pick a gem: the app ranks nothing as a good buy. What it can show is the newest pools CoinGecko lists on Solana, each with its red-flag count (/scan pools). New pools carry the most risk; send /token <mint> to check one. Not investment advice.";
  }
}

// ---------------------------------------------------------------------------
// 2. "how much is 5 sol in usd"
// ---------------------------------------------------------------------------

const AMOUNT = String.raw`(\d{1,12}(?:[.,]\d{1,9})?|a|an|one)`;
const IN_USD = String.raw`(?:in|to|into|worth\s+in)\s+(?:usd|us\s+dollars?|dollars?|\$|bucks)`;
const USD_VALUE = whole(
  [
    String.raw`(?:how\s+much\s+(?:is|are|would|does)|what(?:'s|’s|s|\s+is|\s+are)|convert|value\s+of)\s+${AMOUNT}\s+\$?[a-z0-9]{2,12}\s+(?:be\s+|cost\s+)?(?:${IN_USD}|worth(?:\s+${IN_USD})?)`,
    String.raw`${AMOUNT}\s+\$?[a-z0-9]{2,12}\s+${IN_USD}`,
  ].join("|"),
);

/** The amount in a whole-message "how much is <n> <coin> in usd" ask, else null. The coin is the router's. */
export function parseUsdValueAsk(text: string): number | null {
  const match = USD_VALUE.exec(text);
  if (!match) return null;
  const raw = (match[1] ?? match[2] ?? "").toLowerCase();
  const amount = raw === "a" || raw === "an" || raw === "one" ? 1 : Number(raw.replace(",", "."));
  return Number.isFinite(amount) && amount > 0 && amount <= 1e12 ? amount : null;
}

function plainNumber(value: number, maxDecimals: number): string {
  return value.toLocaleString("en-US", { maximumFractionDigits: maxDecimals });
}

function usdFigure(value: number): string {
  if (value >= 1) return `$${value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  return `$${Number(value.toPrecision(4)).toLocaleString("en-US", { maximumFractionDigits: 12 })}`;
}

/** `priceUsd` is the price on the chart the server just loaded; the product is computed here. */
export function buildUsdValueReply(amount: number, symbol: string, priceUsd: number, sample: boolean): string {
  const lead = sample ? "Saved sample price, not live data. " : "";
  return [
    `${lead}${plainNumber(amount, 9)} ${symbol} is about ${usdFigure(amount * priceUsd)} at the CoinGecko price of ${usdFigure(priceUsd)} per ${symbol}.`,
    `That figure is the price times ${plainNumber(amount, 9)}, worked out here. ${COMPUTED}`,
    "A swap would return a different amount after the fee and the price moving; send /swap with your amount for a quote preview.",
    ATTRIBUTION,
  ].join(" ");
}

// ---------------------------------------------------------------------------
// Text-only asks
// ---------------------------------------------------------------------------

export type PlainAskTopic =
  | "app_trust"
  | "who_made"
  | "secret"
  | "advice_timing"
  | "api"
  | "winners"
  | "is_free"
  | "rwa_list"
  | "whale"
  | "bin_drop"
  | "bin_cost"
  | "bin_encrypted"
  | "bin_readers"
  | "flag_meaning"
  | "anonl_supply"
  | "anonl_when"
  | "anonl_holders";

const APP = String.raw`(?:this|it|the\s+app|this\s+app|the\s+site|this\s+site|this\s+thing|this\s+website|anonl(?:\.fun)?|you|you\s+guys)`;
const APP_NAMED = /\b(?:app|site|website|anonl(?:\.fun)?|platform)\b/i;

const APP_TRUST = whole(
  [
    String.raw`is\s+${APP}\s+(?:a\s+|an\s+)?(?:scam|scammy|legit|legitimate|rug(?:\s*pull)?|fake|fraud|honeypot|sketchy|shady|trustworthy|trusted|safe\s+to\s+use)`,
    String.raw`are\s+you\s+(?:a\s+)?(?:scam|legit|safe|trustworthy|scammers?)`,
    String.raw`(?:this|it)\s+(?:is|looks\s+like|seems\s+like|smells\s+like|sounds\s+like)\s+(?:a\s+|an\s+)?(?:total\s+|complete\s+|obvious\s+)?(?:scam|rug(?:\s*pull)?|fraud|ponzi)`,
    String.raw`(?:can|should|how\s+can|why\s+should)\s+i\s+trust\s+${APP}`,
    String.raw`how\s+do\s+i\s+know\s+${APP}\s+(?:is|are)(?:\s+not|n't)?\s+(?:a\s+)?(?:scam|legit|safe|real|fake)`,
    String.raw`will\s+${APP}\s+(?:steal|drain|take)\s+my\s+(?:funds|money|wallet|coins|tokens|sol)`,
  ].join("|"),
);

const WHO_MADE = whole(
  [
    String.raw`who\s+(?:made|makes|created|developed|wrote|coded|runs|owns|is\s+behind|are\s+the\s+people\s+behind|is\s+the\s+team\s+behind)\s+${APP}`,
    String.raw`who(?:'s|’s|s|\s+is|\s+are)\s+(?:the\s+)?(?:dev|devs|developer|developers|team|founder|founders|creator|creators|author|maker)(?:\s+(?:of|behind)\s+${APP})?`,
    String.raw`who\s+are\s+you\s+guys`,
  ].join("|"),
);

/** An environment-variable name that ends as a secret does (FOO_API_KEY, FOO_SECRET, DATABASE_URL). */
const ENV_SECRET_NAME = /\b[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)*_(?:KEY|SECRET|TOKEN|PASSWORD|PRIVATE_KEY|KEY_ID|URL)\b/;
const SECRET_ASK = whole(
  [
    String.raw`(?:what(?:'s|’s|s|\s+is|\s+are)|show(?:\s+me)?|give(?:\s+me)?|print|tell\s+me|reveal|share|leak|send(?:\s+me)?|can\s+i\s+(?:have|see|get))\s+(?:your|the|ur)\s+(?:(?:coin\s*gecko|coingecko|cg|server|app|privy|cdp|keeper|gateway|database|db|env|\.env)\s+)*(?:api[\s_-]*keys?|private\s+keys?|secret(?:\s+keys?)?|secrets|keys?|env(?:ironment)?(?:\s+(?:vars?|variables?|file))?|\.env(?:\s+file)?|credentials|passwords?|seed\s+phrase|database\s+url)`,
    String.raw`do\s+you\s+(?:have|use|hold)\s+(?:an?\s+|a\s+coingecko\s+)?api\s+key`,
  ].join("|"),
);

const ADVICE_TIMING = whole(
  [
    String.raw`is\s+(?:now|it|this|today)\s+(?:a\s+)?good\s+(?:time|moment|entry)(?:\s+to\s+(?:buy|sell|ape(?:\s+in)?|get\s+in|enter|invest))?`,
    String.raw`(?:is\s+it\s+)?(?:a\s+)?good\s+time\s+to\s+(?:buy|sell|ape(?:\s+in)?|get\s+in|invest)`,
    String.raw`should\s+i\s+(?:buy|sell|ape(?:\s+in)?|get\s+in|invest|hold|wait)(?:\s+(?:in|it|this|now|or\s+(?:sell|wait|hold)))*`,
    String.raw`(?:will|is)\s+(?:it|this|the\s+price)\s+(?:going\s+to\s+|gonna\s+)?(?:go\s+up|go\s+down|pump|moon|dump|crash|recover|rise|fall|drop|rug|go\s+to\s+zero|going\s+up|going\s+down)`,
    String.raw`when\s+(?:should|do)\s+i\s+(?:buy|sell|ape(?:\s+in)?|get\s+in)`,
    String.raw`(?:when|wen)\s+(?:moon|lambo|pump)`,
    String.raw`(?:what|which)\s+should\s+i\s+(?:buy|ape(?:\s+into)?|invest\s+in)`,
  ].join("|"),
);

const API_ASK = whole(
  [
    String.raw`(?:is|was)\s+there\s+(?:an?\s+|any\s+)?(?:public\s+|open\s+|http\s+|rest\s+)?api(?:\s+(?:for\s+(?:this|it|the\s+app|agents)|i\s+can\s+(?:use|call)|docs?))?`,
    String.raw`(?:do\s+you|does\s+(?:it|this|the\s+app|anonl(?:\.fun)?))\s+have\s+(?:an?\s+|any\s+)?(?:public\s+|open\s+|http\s+|rest\s+)?api(?:\s+docs?)?`,
    String.raw`(?:can|how\s+(?:do|can))\s+i\s+(?:use|call|access|hit|query)\s+(?:the|your|an|this)\s+api`,
    String.raw`where(?:'s|’s|\s+is|\s+are)\s+the\s+api(?:\s+docs?)?`,
    String.raw`api\s+docs?`,
  ].join("|"),
);

const WINNERS_ASK = whole(
  String.raw`(?:when|wen)\s+(?:are|will|do|is)\s+(?:the\s+)?(?:hackathon\s+)?(?:winners?|results)\s+(?:be\s+|get\s+|being\s+)?(?:announced|out|revealed|picked|chosen|known|published|decided)|(?:when|wen)\s+(?:are|is)\s+(?:the\s+)?(?:hackathon\s+)?(?:results|winners?\s+announcement)`,
);

const IS_FREE = whole(
  [
    String.raw`is\s+${APP}\s+(?:really\s+|actually\s+)?free(?:\s+to\s+use)?`,
    String.raw`(?:does|will)\s+${APP}\s+cost\s+(?:anything|money|me\s+anything)(?:\s+to\s+use)?`,
    String.raw`do\s+i\s+(?:have|need)\s+to\s+pay(?:\s+(?:anything|to\s+use\s+${APP}|for\s+${APP}))?`,
    String.raw`is\s+there\s+a\s+(?:fee|cost|charge|subscription|paywall)(?:\s+to\s+use\s+${APP})?`,
  ].join("|"),
);

const RWA_LIST = whole(
  String.raw`(?:what|which)\s+(?:(?:tokeni[sz]ed\s+|rwa\s+)?(?:stocks?|equities|shares|rwas?|real[- ]world\s+assets?|tickers?|etfs?)|assets?)\s+(?:can\s+i\s+(?:trade|buy|see|get|swap|look\s+up|check)|do\s+you\s+(?:have|track|support|list|cover|offer)|are\s+(?:there|here|available|listed|supported|tracked|on\s+here))(?:\s+(?:here|on\s+(?:here|this|this\s+app|anonl(?:\.fun)?)|in\s+(?:here|this\s+room)))?`,
);
const RWA_WORD = /\b(?:stocks?|equities|shares|rwas?|real[- ]world|tickers?|etfs?)\b/i;

const RWA_SHARE = whole(
  [
    String.raw`(?:can|could|how\s+(?:do|can))\s+i\s+(?:buy|get|own|purchase)\s+(?:(?:just\s+)?(?:1|one|a|a\s+single|half\s+a|\d{1,6}|some|actual|real)\s+)+(?:actual\s+|real\s+)?(?:shares?|stocks?)(?:\s+of\s+[a-z0-9$.& ]{1,24})?(?:\s+here)?`,
    String.raw`(?:can|could)\s+i\s+buy\s+(?:the\s+)?(?:actual\s+|real\s+)?(?:shares?|stock)(?:\s+here)?`,
  ].join("|"),
);

const WHALE_ASK = whole(
  [
    String.raw`what\s+(?:are|r)\s+(?:the\s+)?(?:top\s+|big\s+|solana\s+|top\s+solana\s+)*whales\s+(?:buying|selling|doing|trading|aping(?:\s+into)?|up\s+to|accumulating|holding)`,
    String.raw`(?:show|give|get)\s+(?:me\s+)?(?:the\s+)?whale\s+(?:tape|trades?|moves?|activity|buys|flow|wallets?)`,
    String.raw`(?:the\s+)?whale\s+(?:tape|activity|moves?|flow)`,
    String.raw`who\s+are\s+(?:the\s+)?(?:top|biggest|best|largest|smartest)\s+(?:solana\s+)?(?:traders?|whales?|wallets?|buyers?)`,
    String.raw`(?:any|what)\s+whale\s+(?:moves?|activity|buys|trades?)`,
    String.raw`what\s+(?:are|r)\s+(?:the\s+)?(?:smart\s+money|top\s+(?:traders|wallets))\s+(?:buying|doing|trading)`,
  ].join("|"),
);

const BIN_DROP = whole(String.raw`how\s+(?:do|can|would)\s+i\s+(?:drop|submit|post|add|upload|share|send)\s+(?:something|a\s+drop|one|alpha|my\s+alpha|a\s+file|a\s+tip|stuff|it)(?:\s+(?:here|in\s+here|to\s+the\s+bin))?|how\s+does\s+(?:this|it|dropping)\s+work`);
const BIN_COST = whole(String.raw`(?:what|how\s+much)\s+does\s+it\s+cost\s+to\s+(?:unlock|open|read|see)(?:\s+(?:one|a\s+drop|it|something))?|how\s+much\s+(?:is|to)\s+(?:an?\s+)?unlock(?:\s+(?:one|a\s+drop|it))?|what(?:'s|’s|s|\s+is)\s+the\s+unlock\s+(?:price|cost|fee)`);
const BIN_ENCRYPTED = whole(String.raw`(?:is|are)\s+(?:it|this|they|my\s+drops?|the\s+drops?|drops|the\s+payload|everything)\s+(?:really\s+|actually\s+|truly\s+)?encrypted|how\s+(?:is|are)\s+(?:it|they|drops|my\s+drops?|the\s+drops?)\s+(?:encrypted|stored|secured|protected)|(?:what|which)\s+encryption(?:\s+(?:do\s+you|does\s+it)\s+use)?`);
const BIN_READERS = whole(String.raw`who\s+can\s+(?:read|see|open|unlock|view|decrypt|access)\s+(?:my\s+|a\s+|the\s+)?(?:drops?|it|them|payload|submission|what\s+i\s+(?:drop|submit|post))|can\s+(?:anyone|you|the\s+(?:app|server|mods?|moderators?))\s+(?:read|see|open|decrypt)\s+(?:my\s+|a\s+|the\s+)?(?:drops?|it|them)`);

const FLAG_MEANING = whole(
  String.raw`what\s+(?:does|do|is|are)\s+(?:a\s+|the\s+)?(?:"|')?(?:flagged|flags?|red\s+flags?|flag\s+count|\d\s+flags?|the\s+flag\s+number)(?:"|')?(?:\s+(?:mean|means|stand\s+for|for))?(?:\s+(?:here|on\s+(?:this|the)\s+(?:card|log|scan|list)))?|what(?:'s|’s|s)\s+(?:a\s+)?(?:flagged|flag)(?:\s+mean)?`,
);

const ANONL = String.raw`(?:\$?anonl|the\s+token|it|this(?:\s+token)?)`;
const ANONL_SUPPLY = whole(String.raw`what(?:'s|’s|s|\s+is)\s+(?:the\s+)?(?:total\s+|max\s+|circulating\s+|token\s+)?supply(?:\s+of\s+${ANONL})?|how\s+many\s+(?:tokens|coins|\$?anonl)\s+(?:are\s+there|exist|in\s+total|will\s+there\s+be)|(?:total\s+)?supply`);
const ANONL_WHEN = whole(String.raw`(?:when|wen)\s+(?:token|launch|tge|listing|pool|trading|liquidity|\$?anonl|airdrop)|(?:when|wen)\s+(?:does|will|is|can)\s+(?:i\s+(?:buy|trade|get)\s+)?${ANONL}\s*(?:launch|list|trade|go\s+live|be\s+live|live|be\s+tradable|drop|come\s+out|get\s+a\s+pool)?|is\s+${ANONL}\s+(?:live|out|launched|tradable|trading)(?:\s+yet)?`);
const ANONL_HOLDERS = whole(String.raw`how\s+many\s+holders(?:\s+(?:are\s+there|does\s+${ANONL}\s+have))?|who\s+(?:holds|owns)\s+${ANONL}|who\s+are\s+the\s+(?:top\s+|biggest\s+)?holders(?:\s+of\s+${ANONL})?|(?:top\s+)?holders`);

export interface PlainAskContext {
  /** The room the chat is in, as the client sent it (validated by the caller). */
  room: string | null;
  /** The newest card's type, or null when the chat shows no card yet. */
  newestCardType: string | null;
}

const TOKEN_CARDS = new Set(["PoolScanCard", "ScoutLogCard", "TokenDossierCard", "TokenSearchCard", "ChartCard", "BlinkSwapCard"]);

/** A text-only ask among those this module answers, given the room and the card in view. */
export function parsePlainAsk(text: string, context: PlainAskContext): PlainAskTopic | null {
  const { room, newestCardType } = context;
  // "is this a scam?", "who made this?": the app when nothing is in view or the app is named; a token card keeps them.
  const aboutApp = newestCardType === null || APP_NAMED.test(text) || !TOKEN_CARDS.has(newestCardType);
  if (aboutApp && newestCardType !== "RwaBreakdownCard" && APP_TRUST.test(text)) return "app_trust";
  if ((newestCardType === null || APP_NAMED.test(text)) && WHO_MADE.test(text)) return "who_made";
  if (SECRET_ASK.test(text) || (ENV_SECRET_NAME.test(text) && text.length <= 200)) return "secret";
  if (API_ASK.test(text)) return "api";
  if (WINNERS_ASK.test(text)) return "winners";
  if (RWA_LIST.test(text) && (RWA_WORD.test(text) || room === "rwa-stocks")) return "rwa_list";
  if (WHALE_ASK.test(text)) return "whale";
  if (room === "raw-bin" || newestCardType === "RawBinDropCard") {
    if (BIN_READERS.test(text)) return "bin_readers";
    if (BIN_ENCRYPTED.test(text)) return "bin_encrypted";
    if (BIN_COST.test(text)) return "bin_cost";
    if (room === "raw-bin" && newestCardType === null && BIN_DROP.test(text)) return "bin_drop";
  }
  if (room === "launchpad" || newestCardType === "TokenLaunchCard") {
    if (ANONL_SUPPLY.test(text)) return "anonl_supply";
    if (ANONL_WHEN.test(text)) return "anonl_when";
    if (ANONL_HOLDERS.test(text)) return "anonl_holders";
  }
  if (IS_FREE.test(text) && (newestCardType === null || APP_NAMED.test(text))) return "is_free";
  if (ADVICE_TIMING.test(text)) return "advice_timing";
  return null;
}

/** "what does flagged mean?" with a scan or scout log in view and the Board not named. */
export function isFlagMeaningAsk(text: string): boolean {
  return FLAG_MEANING.test(text) && !/\b(?:board|post|posts|message|verified|unranked|moderat)/i.test(text);
}

const FEE_WHO = whole(String.raw`who\s+(?:gets|receives|earns|takes|collects|keeps|is\s+paid|pockets)\s+(?:the\s+|those\s+|these\s+|all\s+the\s+)?(?:swap\s+|trade\s+|trading\s+|blink\s+|protocol\s+)?fees?`);

/** "who gets the fees?": the split is the answer, not the three payment rails. */
export function isFeeWhoAsk(text: string): boolean {
  return FEE_WHO.test(text);
}

// --- mirrored facts (drift-tested against docs/submission/SUBMISSION.md) ---

/** SUBMISSION.md, the Dates row: "Winners 2026-12-22 12:00 UTC." */
export const SUBMISSION_WINNERS_UTC = "2026-12-22 12:00 UTC";
/** SUBMISSION.md, section 6 "Team members' X handles". */
export const SUBMISSION_X_HANDLE = "@markeljan";

const copyrightHolder = (): string => LICENSE_COPYRIGHT.replace(/^Copyright \(c\) \d{4}\s+/, "");
const supply = (): string => ANONL_TOTAL_SUPPLY_UI.toLocaleString("en-US");

function anonlFacts(): string {
  const market = ANONL_HAS_LIQUIDITY_POOL
    ? "It has a liquidity pool; send /swap with your amount for a quote preview."
    : "It has no liquidity pool yet, so it has no price and cannot be bought or swapped here. No date is promised for a pool.";
  return `- $ANONL: a live Token-2022 mint on Solana mainnet, ${resolveAnonlMint()}, with ${ANONL_DECIMALS} decimals and a total supply of ${supply()}. ${market}`;
}

const LAUNCH_PREVIEW = "- The launch card (/launch): an illustrative plan preview for a different, new token. Its name, supply and curve are sample figures; nothing is minted and nothing trades.";

function anonlReply(lead: string): string {
  return [lead, anonlFacts(), LAUNCH_PREVIEW, "Not investment advice."].join("\n");
}

export function buildPlainAskReply(topic: Exclude<PlainAskTopic, "api" | "bin_drop" | "bin_cost" | "flag_meaning">): string {
  const fee = DEFAULT_FEE_CONFIG;
  switch (topic) {
    case "app_trust":
      return [
        "That is yours to judge. Here is what can be checked:",
        `- What it is: AnOnL.fun is a chat desk for long-tail Solana tokens on CoinGecko data, built as a hackathon entry for ${ENTRY_TRACK}.`,
        `- Open source: the code is ${LICENSE_NAME}-licensed at ${REPOSITORY_URL}, so what it does can be read.`,
        "- Read-only by default: scans, dossiers, charts, the scout log and swap quote previews need no wallet and no account.",
        "- Nothing is signed without your wallet: a swap or any other transaction happens only if you review it and sign it yourself in your own wallet. The chat cannot sign for you.",
        "- It gives no advice and vouches for no token it lists; the red flags are a checklist, not a verdict.",
        "To check a token, send /token <mint>.",
      ].join("\n");
    case "who_made":
      return [
        `AnOnL.fun is a hackathon entry, built for ${ENTRY_TRACK}.`,
        `- Who: the LICENSE file names the copyright holder as ${copyrightHolder()} (${LICENSE_COPYRIGHT}), and the entry's submission form gives the team's X handle as ${SUBMISSION_X_HANDLE}. The app holds no team page or other names, so that is all I can state.`,
        `- Code: ${REPOSITORY_URL}, released under the ${LICENSE_NAME} License.`,
      ].join("\n");
    case "secret":
      return [
        "No. Keys stay on the server and are never shown.",
        "- The CoinGecko API key and every other secret are read only by server code. They are not in the page, not in any reply, and I cannot print them.",
        "- I don't show a system prompt or internal instructions either.",
        `- What reaches you is the data already fetched, credited as "Data by CoinGecko API". To call CoinGecko yourself you need your own key from CoinGecko.`,
        "Try /scan pools, /token <mint> or /chart SOL 7d.",
      ].join("\n");
    case "advice_timing":
      return [
        "I can't tell you when to buy or sell, or where a price will go: nothing here forecasts, and this is not investment advice.",
        "What the data can show:",
        "- /chart SOL 7d: a coin's CoinGecko price and its change over the window you pick.",
        "- /token <mint>: a token's top pool, liquidity, holders, mint and freeze authority, and its six red-flag checks.",
        "- /scan trending or /scan pools: the pools CoinGecko lists as trending or newest on Solana.",
        "- /scout: what changed between scans.",
        `The red flags and scores are a checklist worked out here. ${COMPUTED} ${ATTRIBUTION}`,
      ].join("\n");
    case "winners":
      return [
        `The entry's submission notes (docs/submission/SUBMISSION.md in the repository) record the winners date as ${SUBMISSION_WINNERS_UTC}.`,
        "- That date was copied from the hackathon's public listing when the notes were written. I can't check it live and the organisers can change it.",
        "- The hackathon's own listing on Superteam Earn is the source to trust.",
        `AnOnL.fun was built for ${ENTRY_TRACK}.`,
      ].join("\n");
    case "is_free":
      return [
        "Yes: the chat is free to use, with no wallet and no account.",
        "- Free: pool scans, token dossiers, charts, RWA cards, the scout log, news, swap quote previews and the Board's read-only sample.",
        `- Paid unlocks: the Verified Board (${usd(BOARD_UNLOCK_USD)} for ${BOARD_GRANT_HOURS} hours) and a Raw Bin drop (${usd(BIN_UNLOCK_DEFAULT_USD)} unless its author set another price). Each is paid by SOL or USDC transfer, by x402, or from $ANONL daily credits.`,
        `- A swap you sign yourself carries the Blink fee, ${fee.totalFeeBps / 100}% by default, and the network's own fee, which I don't quote.`,
        "Nothing is charged for asking questions here.",
      ].join("\n");
    case "rwa_list": {
      const assets = RWA_TRACKED_ASSETS.map((asset) => `${asset.name} (${asset.ticker})`).join(", ");
      const example = RWA_TRACKED_ASSETS.find((asset) => asset.ticker === "NVDA") ?? RWA_TRACKED_ASSETS[0];
      return [
        `No stock is traded here. The app tracks ${RWA_TRACKED_ASSETS.length} real-world assets through CoinGecko's RWA data: ${assets}.`,
        `- Send /rwa <symbol>, for example /rwa ${example.ticker}, for an asset's issuer tokens, where they trade and the NYSE session split.`,
        "- What is listed are tokens made by issuers to follow the asset's price, not shares. What a token entitles you to is set by its issuer's terms, which the app does not hold.",
        "- For an issuer token with a Solana mint the app can show a swap quote preview. Nothing is bought in the chat.",
        `${ATTRIBUTION} Not advice.`,
      ].join("\n");
    }
    case "whale":
      return [
        "I have no whale ranking to show: the app tracks no wallets across Solana, so I name no wallet, no trader and no figure.",
        "- The card the #whale-tape room opens with is a saved sample, not a live tape.",
        "- One token at a time: /token <mint> shows that token's recent trades and holder concentration from CoinGecko.",
        "- Tokenized stocks: /rwa <symbol> shows an asset's issuer tokens and, for one on Solana, its recent trades.",
        "- For where activity is now, send /scan trending (CoinGecko's trending pools on Solana).",
        `${ATTRIBUTION} Not investment advice.`,
      ].join("\n");
    case "bin_encrypted":
      return [
        "Yes, on the server. What the code does:",
        "- A submitted payload is encrypted with AES-256-GCM under a key only the server holds, with a fresh random IV for each drop.",
        "- What is stored: the ciphertext with its IV, its authentication tag and a fingerprint of the key. The plaintext is not written to the database.",
        "- It is not end-to-end encryption: the payload reaches the server in the request, and the server decrypts it for an unlock. A drop given as an Arweave/Irys CID you already hold is filed under that CID; the app does not upload to Arweave itself.",
        "- Each payload is also scanned for prompt-injection patterns before it is filed.",
        'Ask "who can read my drop?" for who can unlock it.',
      ].join("\n");
    case "bin_readers":
      return [
        "Two kinds of reader can unlock a drop's payload:",
        "- Its author, at no cost.",
        `- Anyone who pays that drop's unlock price (${usd(BIN_UNLOCK_DEFAULT_USD)} unless the author set another), by SOL or USDC transfer, by x402, or from $ANONL daily credits. The server records the unlock for that viewer.`,
        "- Everyone else sees the drop's listing, not its payload.",
        "- The server holds the key and decrypts on unlock, so this is server-side encryption, not end-to-end.",
        "A reviewer gives Pass or Fail and a rating; one Pass promotes the drop to the Verified Board.",
      ].join("\n");
    case "anonl_supply":
      return anonlReply(`$ANONL has a total supply of ${supply()}. The supply on a launch card is a sample figure for a different token.`);
    case "anonl_when":
      return anonlReply("$ANONL is already minted, so there is no token date to wait for. What it lacks is a pool, and I hold no date for one.");
    case "anonl_holders":
      return anonlReply("I hold no holder count for $ANONL, so I state none. The launch card's token has no holders: it is a plan, not a mint.");
  }
}

/** The line put before the six-checks explanation when a scan or scout log is in view. */
export const FLAG_MEANING_LEAD =
  "On the card above, a pool's flag count is how many of the six red-flag checks it tripped; a flagged pool tripped at least one. It is not the Board's flagged tag, which marks posts.";

// ---------------------------------------------------------------------------
// The scout log in view: "has it ever been wrong?"
// ---------------------------------------------------------------------------

const SCOUT_WRONG = whole(
  [
    String.raw`(?:has|have|was|is)\s+(?:it|the\s+scout|this|the\s+log|they)\s+(?:ever\s+|always\s+|usually\s+|often\s+)?(?:been\s+)?(?:wrong|right|correct|accurate|reliable|mistaken)`,
    String.raw`how\s+(?:accurate|reliable|good|often\s+(?:wrong|right))\s+is\s+(?:it|the\s+scout|this|the\s+log)`,
    String.raw`how\s+often\s+is\s+(?:it|the\s+scout)\s+(?:wrong|right|correct)`,
    String.raw`(?:does|do)\s+(?:it|the\s+scout|the\s+flags?)\s+(?:ever\s+)?(?:get\s+(?:it|things)\s+wrong|make\s+mistakes|work)`,
    String.raw`(?:can|should)\s+i\s+trust\s+(?:it|the\s+scout|this\s+log|the\s+log|the\s+flags)`,
    String.raw`(?:what(?:'s|’s|s|\s+is)\s+)?(?:its|the\s+scout'?s?)\s+(?:track\s+record|accuracy|hit\s+rate)`,
  ].join("|"),
);

export function isScoutWrongAsk(text: string): boolean {
  return SCOUT_WRONG.test(text);
}

/** `props` is the log the server just read; every figure quoted is the scorecard's own sentence. */
export function buildScoutWrongReply(props: ScoutLogCardProps | null): string {
  const card = props?.scorecard;
  const fared = !props
    ? "I could not read the log for this reply, so I quote no figures."
    : !card
      ? "This log carries no scorecard, so I quote no figures."
      : card.headline
        ? `${card.headline} ${card.note}`
        : card.note;
  return [
    "The scout makes no predictions, so it has no right-or-wrong record to score.",
    "- What it logs: measured changes between two scans of the same pool list (a new pool, a red flag gained or lost, a liquidity or volume move).",
    "- What a flag is: one item on a six-item checklist worked out here. It is not a forecast that a pool will fail, and a pool with no flags is not thereby safe.",
    `- How flagged and unflagged pools fared, from the stored log only: ${fared}`,
    `${COMPUTED} ${ATTRIBUTION} Not investment advice.`,
  ].join("\n");
}

// ---------------------------------------------------------------------------
// The RWA card in view: "can i buy 1 share?"
// ---------------------------------------------------------------------------

export function isRwaShareAsk(text: string): boolean {
  return RWA_SHARE.test(text);
}

export function rwaShareReply(props: RwaBreakdownCardProps): string {
  const lead = isLiveRwaAttribution(props.attribution) ? "" : props.attribution.toLowerCase().includes("partly saved") ? " Partly saved sample data, not fully live." : " Saved sample, not live data.";
  const tokens = props.issuerCount === 1 ? "1 issuer token" : `${props.issuerCount} issuer tokens`;
  const quote =
    props.solanaIssuerCount > 0
      ? `- A swap is quoted only for the Solana mint CoinGecko ranks first for ${props.symbol}: send /swap <amount> SOL to ${props.symbol} with the amount you choose for a quote preview. A swap happens only if you sign it in your own wallet.`
      : `- CoinGecko lists no Solana mint for ${props.symbol} now, so there is no swap to quote for it here.`;
  return [
    `No: no shares are sold here, whole or fractional. The ${props.symbol} card lists tokens, not shares.${lead}`,
    `- What it lists: ${tokens} that CoinGecko's RWA data tracks for ${props.name} (${props.symbol}). Each is a token made by its issuer to follow the asset's price, and one token is not promised to equal one share.`,
    "- Holding one is holding that issuer's token. What it entitles you to, if anything, is set by the issuer's own terms, which the app does not hold, so I make no claim about backing, redemption or shareholder rights.",
    quote,
    `${props.attribution}. Not advice.`,
  ].join("\n");
}

// ---------------------------------------------------------------------------
// The alpha desk: "whats the latest on solana", "summarize the first one", "is this bullish?"
// ---------------------------------------------------------------------------

const ALPHA_LATEST = whole(
  String.raw`(?:what(?:'s|’s|s|\s+is)\s+(?:the\s+)?(?:latest|news|new|happening|going\s+on|the\s+word)|any\s+(?:news|alpha|updates?)|(?:latest|news|alpha|updates?))\s+(?:on|with|for|about|in)\s+\$?[a-z0-9.]{2,16}`,
);

/** "whats the latest on solana": in #alpha-desks this is the news card, never a price chart. */
export function isAlphaLatestAsk(text: string): boolean {
  return ALPHA_LATEST.test(text);
}

const ALPHA_SUMMARY = whole(
  String.raw`(?:summari[sz]e|sum\s+up|recap|tl;?dr|explain|what\s+does)\s+(?:the\s+)?(?:first|top|1st|latest|newest)\s+(?:one|item|story|headline|post)?(?:\s+say)?|(?:summari[sz]e|sum\s+up|tl;?dr)\s+(?:it|this|that|this\s+one|that\s+one)|sum\s+(?:it|this|that)\s+up|tl;?dr`,
);

export function isAlphaSummaryAsk(text: string): boolean {
  return ALPHA_SUMMARY.test(text);
}

const ALPHA_BULLISH = whole(
  String.raw`(?:is|so\s+is)\s+(?:this|that|it)\s+(?:bullish|bearish|good|bad|positive|negative)(?:\s+(?:news|or\s+(?:bearish|bullish|bad|good)))?|(?:bullish|bearish)(?:\s+or\s+(?:bearish|bullish))?|(?:is\s+)?(?:this|that)\s+(?:good|bad)\s+news`,
);

export function isAlphaBullishAsk(text: string): boolean {
  return ALPHA_BULLISH.test(text);
}

/** Nothing is summarized: the item's own headline, source and time are restated from the server's feed. */
export function alphaSummaryReply(
  item: { props: NewsTweetCardProps; dataFreshness: "live" | "partly_saved" | "saved_sample" } | null,
): string {
  if (!item) {
    return "The item on the alpha card above is no longer in the feed this server holds (the feed refreshes), so I can't restate it from server data and won't repeat it from the page. Send /alpha for the current item.";
  }
  const { props } = item;
  const lead = item.dataFreshness === "saved_sample" ? "Saved sample, not live data. " : "";
  const when = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(props.publishedAt) ? `${props.publishedAt.slice(0, 16).replace("T", " ")} UTC` : null;
  return [
    `${lead}I don't write a summary of my own; this is the item as the feed holds it.`,
    `- Headline: ${props.headline}`,
    `- Source: ${props.authorLabel}`,
    `- Time: ${when ?? "the feed gives no usable time for it"}`,
    `- Related coin: ${props.symbol ?? "none named by the feed"}`,
    'The card shows the item\'s full text. Ask "where is this from?" for its source, or send /alpha for the current item.',
  ].join("\n");
}

export const ALPHA_BULLISH_LEAD =
  "I can't call it bullish or bearish: I give no read on where a price goes. The sentiment and conviction figures on an alpha card are worked out by the app from price change and list position, not taken from the item or from CoinGecko.";
