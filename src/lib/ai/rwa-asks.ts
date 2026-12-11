/**
 * First questions about tokenized real-world assets that the server answers in words: "is CRCL
 * the real stock", "is tokenized tesla backed 1:1", "who issues tokenized nvidia", "is gold on
 * solana", "what rwa tokens are on solana", "what is an rwa", "what is the nyse session split",
 * "is the stock market open". Also three questions no card answers: "how much does it cost",
 * "what is the scout" and "what does avoid mean".
 *
 * Pure and client-safe. Every figure comes from the snapshot the server loads for the card or
 * from a constant of the file that owns it; rwa-asks.test.ts pins the ones mirrored here.
 *
 * On anonl.fun on 2026-12-11 19:10 UTC each RWA question above got the card and the one line
 * "Loaded tokenized RWA telemetry for …", with nothing about what was asked, and "what is an rwa"
 * reached the model, which said the tokens are "typically backed by reserves held by a regulated
 * issuer": a claim the app holds no data for.
 */
import type { RwaBreakdownCardProps } from "@/contracts/cards";
import { RWA_TRACKED_ASSETS } from "@/contracts/coingecko";
import {
  getNyseSessionInfo,
  NYSE_CLOSE_MINUTES_ET,
  NYSE_EARLY_CLOSE_DATES,
  NYSE_EARLY_CLOSE_MINUTES_ET,
  NYSE_FULL_HOLIDAYS,
  NYSE_OPEN_MINUTES_ET,
} from "@/lib/coingecko/nyse-sessions";
import { NYSE_REGULAR_SESSION_LABEL, NYSE_SPLIT_WINDOW_DAYS, rwaNyseSplitReply } from "./card-follow-ups";
import { buildScoutAskReply, SCOUT_TICK_MINUTES } from "./context-asks";
import { buildPlainAskReply } from "./discovery-asks";
import { RWA_ALIAS_WORDS } from "./intent";
import { rwaIssuersReply } from "./more-card-asks";
import { rwaSolanaIssuersReply } from "./nav-asks";
import { POOL_FLAG_CHECKS, POOL_SCAN_COMPUTED_DISCLAIMER } from "./pool-scan-card";
import { isLiveRwaAttribution } from "./rwa-card";
import { CHART_LIVE_ATTRIBUTION } from "./sample-labels";

const LEAD = String.raw`(?:(?:and|ok|okay|so|then|now|please|pls|hmm|cool|nice|but|wait|hey)[,\s]+)*`;
const TAIL = String.raw`(?:\s+(?:please|pls|then|though|exactly|here|now))?\s*[?.!]*\s*$`;
const whole = (body: string) => new RegExp(String.raw`^\s*${LEAD}(?:${body})${TAIL}`, "i");
const MAX_LENGTH = 80;

// ---------------------------------------------------------------------------
// One tracked asset, named in the message
// ---------------------------------------------------------------------------

const escapeRegExp = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** Every word the router reads as a tracked asset ("crcl", "tesla", "s&p 500"), longest first. */
const ASSET = [...RWA_ALIAS_WORDS].sort((a, b) => b.length - a.length).map((word) => escapeRegExp(word).replace(/ /g, String.raw`\s+`)).join("|");
/** "CRCL", "tokenized tesla", "the nvidia stock", "$TSLA tokens". */
const NAMED = String.raw`(?:(?:a|an|the)\s+)?(?:tokeni[sz]ed\s+)?\$?(?:${ASSET})(?:\s+(?:stocks?|shares?|tokens?|etfs?|coins?))?`;
const STOCK = String.raw`(?:stocks?|shares?|equity|equities|securities|security|etfs?|gold|metal|thing|asset|company)`;
const ONE_TO_ONE = String.raw`(?:\s+(?:1\s*[:-]\s*1|one[- ]to[- ]one|1\s+to\s+1|fully|in\s+full))?`;
const BY_WHAT = String.raw`(?:\s+by\s+(?:(?:real|actual|physical|the)\s+)*(?:stocks?|shares?|gold|reserves?|anything|something|the\s+(?:underlying|asset|company)|assets?))?`;
const ON_SOLANA = String.raw`on\s+sol(?:ana)?`;

export type RwaFirstAsk = "real" | "backed" | "issuers" | "on_solana" | "nyse_split";

const RWA_NAMED_REAL_ASK = whole(
  [
    String.raw`(?:is|are)\s+${NAMED}\s+(?:really\s+|actually\s+)?(?:a\s+|an\s+|the\s+)?(?:real|actual|true|genuine)\s+${STOCK}(?:\s+or\s+(?:a\s+|just\s+a\s+)?tokens?)?`,
    String.raw`(?:is|are)\s+${NAMED}\s+(?:really\s+|actually\s+)?(?:a\s+|the\s+)?(?:stock|shares?|equity|security)\s+or\s+(?:a\s+|just\s+a\s+)?tokens?`,
    String.raw`(?:is|are)\s+${NAMED}\s+(?:a\s+|just\s+a\s+)?tokens?\s+or\s+(?:a\s+|the\s+)?(?:real\s+|actual\s+)?${STOCK}`,
    String.raw`(?:do|would|will)\s+i\s+(?:actually\s+|really\s+)?(?:own|get|hold)\s+(?:(?:the|a|real|actual)\s+)*${NAMED}(?:\s+(?:stock|shares?))?`,
  ].join("|"),
);
const RWA_NAMED_BACKED_ASK = whole(
  [
    String.raw`(?:is|are)\s+${NAMED}\s+(?:really\s+|actually\s+|fully\s+)?(?:backed|collaterali[sz]ed|redeemable|pegged)${ONE_TO_ONE}${BY_WHAT}${ONE_TO_ONE}`,
    String.raw`what\s+(?:backs|is\s+backing)\s+${NAMED}`,
    String.raw`what\s+(?:is|are)\s+${NAMED}\s+backed\s+by`,
    String.raw`(?:does|do)\s+${NAMED}\s+have\s+(?:real\s+|actual\s+|any\s+)?(?:backing|reserves|collateral)`,
    String.raw`can\s+i\s+redeem\s+${NAMED}(?:\s+for\s+(?:(?:real|actual|the)\s+)*(?:stocks?|shares?|gold))?`,
  ].join("|"),
);
const RWA_NAMED_ISSUERS_ASK = whole(
  [
    String.raw`who\s+(?:issues|issued|is\s+issuing|tokeni[sz]es|tokeni[sz]ed|mints|minted|makes|is\s+behind|offers|sells)\s+${NAMED}`,
    String.raw`who\s+(?:are|is)\s+(?:the\s+)?issuers?\s+(?:of|for|behind)\s+${NAMED}`,
    String.raw`(?:(?:list|show|see|give|name)(?:\s+me)?\s+)?(?:all\s+)?(?:the\s+)?issuers?\s+(?:of|for|behind)\s+${NAMED}`,
    String.raw`(?:list|show|see|give|name)(?:\s+me)?\s+(?:all\s+)?(?:the\s+)?${NAMED}\s+issuers?`,
    String.raw`(?:which|what)\s+(?:issuers?|companies|company)\s+(?:issues?|tokeni[sz]es?|offers?|mints?|(?:is|are)\s+behind)\s+${NAMED}`,
    String.raw`how\s+many\s+issuers\s+(?:does\s+${NAMED}\s+have|(?:issue|tokeni[sz]e|offer)\s+${NAMED}|(?:of|for)\s+${NAMED}(?:\s+are\s+there)?)`,
  ].join("|"),
);
const RWA_NAMED_ON_SOLANA_ASK = whole(
  [
    String.raw`(?:is|are)\s+${NAMED}\s+(?:(?:live|available|tradable|tradeable|listed|trading|issued)\s+)?${ON_SOLANA}`,
    String.raw`(?:is|are)\s+there\s+(?:a\s+|an\s+|any\s+)?${NAMED}\s+${ON_SOLANA}`,
    String.raw`(?:does|do)\s+${NAMED}\s+(?:trade|exist|live|run)\s+${ON_SOLANA}`,
    String.raw`can\s+i\s+(?:find|see|get)\s+${NAMED}\s+${ON_SOLANA}`,
  ].join("|"),
);
const SPLIT = String.raw`(?:(?:the|a|an)\s+)?(?:nyse\s+)?(?:(?:regular\s+)?session|off[- ]hours)\s+(?:return\s+)?(?:split|breakdown|attribution)`;
const FOR_ASSET = String.raw`(?:\s+(?:for|of|on)\s+${NAMED})?`;
const RWA_NYSE_SPLIT_WHAT_ASK = whole(
  [
    String.raw`what(?:'?s|’s|\s+is)\s+${SPLIT}${FOR_ASSET}`,
    String.raw`what\s+does\s+${SPLIT}\s+(?:mean|show|measure)${FOR_ASSET}`,
    String.raw`(?:explain|define|describe)\s+${SPLIT}${FOR_ASSET}`,
    String.raw`how\s+(?:is|was)\s+${SPLIT}\s+(?:calculated|computed|worked\s+out|made|derived)${FOR_ASSET}`,
  ].join("|"),
);

/** A question about one tracked asset the message names. The caller checks the asset with the router's own table. */
export function parseRwaNamedAsk(text: string): Exclude<RwaFirstAsk, "nyse_split"> | null {
  if (text.length > MAX_LENGTH) return null;
  if (RWA_NAMED_REAL_ASK.test(text)) return "real";
  if (RWA_NAMED_BACKED_ASK.test(text)) return "backed";
  if (RWA_NAMED_ISSUERS_ASK.test(text)) return "issuers";
  return RWA_NAMED_ON_SOLANA_ASK.test(text) ? "on_solana" : null;
}

/** "what is the nyse session split", "how is the session split calculated for tesla": the definition, never an opinion ask. */
export function isNyseSplitWhatAsk(text: string): boolean {
  return text.length <= MAX_LENGTH && RWA_NYSE_SPLIT_WHAT_ASK.test(text);
}

const sampleLead = (attribution: string): string =>
  isLiveRwaAttribution(attribution) ? "" : attribution.toLowerCase().includes("partly saved") ? "Partly saved sample data, not fully live. " : "Saved sample, not live data. ";
const issuerTokens = (count: number): string => (count === 1 ? "1 issuer token" : `${count} issuer tokens`);
/** What the asset itself is, so "not shares" is never said of gold. */
const underlying = (assetId: string): string => (assetId === "gold" ? "the metal" : "shares");
const CARD_BELOW = "The card below lists the issuers CoinGecko reports.";
const NOT_ADVICE = "Not investment advice.";

/** Said before the RWA card, from the same snapshot the card is built from. */
export function buildRwaFirstReply(ask: RwaFirstAsk, props: RwaBreakdownCardProps): string {
  const asset = `${props.name} (${props.symbol})`;
  const lead = sampleLead(props.attribution);
  const solana = props.solanaIssuerCount === 1 ? "1 has a Solana mint" : `${props.solanaIssuerCount} have a Solana mint`;
  switch (ask) {
    case "real":
      return [
        `No: ${asset} here is not ${underlying(props.assetId)}. ${lead}What the app shows is issuer tokens: each is a token made by its issuer to follow the asset's price.`,
        `- What CoinGecko's RWA data reports for it: ${issuerTokens(props.issuerCount)}; ${solana}. ${CARD_BELOW}`,
        "- The app does not verify backing, redemption or shareholder rights. What a token entitles its holder to, if anything, is set by its issuer's own terms, which the app does not hold.",
        "- The app sells no stock. For an issuer token on Solana it can show a swap quote preview, and nothing is bought in the chat.",
        `${props.attribution}. ${NOT_ADVICE}`,
      ].join("\n");
    case "backed":
      return [
        `I can't say either way: the app holds no backing or reserve data for ${asset}, so I make no claim that an issuer token is backed 1:1, and none that it is not. ${lead}`.trim(),
        `- What the app does hold: the ${issuerTokens(props.issuerCount)} CoinGecko's RWA data reports for it, with each one's market cap and whether it has a Solana mint (${solana}). ${CARD_BELOW}`,
        "- Backing, custody and redemption are set by each issuer's own terms, which the app does not hold or check. The issuer names on the card are where to start.",
        "- A market cap on the card is CoinGecko's figure for the token, not a statement of reserves.",
        `${props.attribution}. ${NOT_ADVICE}`,
      ].join("\n");
    case "issuers":
      return `${rwaIssuersReply(props)}\nThe app does not verify an issuer or what its token entitles a holder to. ${NOT_ADVICE}`;
    case "on_solana": {
      const answer =
        props.solanaIssuerCount > 0
          ? `Yes: ${asset} has issuer tokens on Solana.`
          : props.issuerCount > 0
            ? `No: none of the issuer tokens CoinGecko lists for ${asset} has a Solana mint.`
            : `No: CoinGecko lists no issuer token for ${asset} right now.`;
      return `${answer}\n${rwaSolanaIssuersReply(props)}\nThese are issuer tokens that follow the asset's price, not ${underlying(props.assetId)}. ${NOT_ADVICE}`;
    }
    case "nyse_split":
      return rwaNyseSplitReply(props);
  }
}

// ---------------------------------------------------------------------------
// Questions that name no asset: text only, nothing fetched
// ---------------------------------------------------------------------------

export type FirstAskTopic = "rwa_what" | "rwa_on_solana" | "market_open" | "app_cost" | "scout_what" | "tag_meaning";

const RWA_NOUN = String.raw`(?:rwas?|rwa\s+(?:tokens?|assets?|coins?|stocks?)|real[- ]world\s+assets?|tokeni[sz]ed\s+(?:stocks?|equit(?:y|ies)|shares?|assets?|etfs?|gold|rwas?|real[- ]world\s+assets?))`;
const RWA_WHAT_ASK = whole(
  [
    String.raw`what(?:'?s|’s|\s+is|\s+are)\s+(?:an?\s+|the\s+)?${RWA_NOUN}`,
    String.raw`what\s+(?:does|do)\s+(?:an?\s+)?${RWA_NOUN}\s+(?:mean|stand\s+for)`,
    String.raw`(?:explain|define|describe)\s+(?:what\s+)?(?:an?\s+)?${RWA_NOUN}(?:\s+(?:is|are))?(?:\s+to\s+me)?`,
    String.raw`(?:meaning|definition)\s+of\s+(?:an?\s+)?${RWA_NOUN}`,
    String.raw`how\s+(?:do|does)\s+(?:an?\s+)?${RWA_NOUN}\s+work`,
  ].join("|"),
);
const RWA_SOLANA_NOUN = String.raw`(?:rwas?|rwa\s+(?:tokens?|assets?|coins?|stocks?)|real[- ]world\s+assets?|tokeni[sz]ed\s+(?:stocks?|equit(?:y|ies)|shares?|assets?|etfs?|rwas?)|stocks?|equities|etfs?)`;
const RWA_ON_SOLANA_LIST_ASK = whole(
  [
    String.raw`(?:what|which)\s+${RWA_SOLANA_NOUN}\s+(?:are|is|trade|trades|live|exist)\s+(?:(?:live|available|tradable|tradeable|listed|trading)\s+)?${ON_SOLANA}`,
    String.raw`(?:are|is)\s+there\s+(?:any\s+)?${RWA_SOLANA_NOUN}\s+${ON_SOLANA}`,
    String.raw`(?:list|show|name)(?:\s+me)?\s+(?:all\s+)?(?:the\s+)?${RWA_SOLANA_NOUN}\s+${ON_SOLANA}`,
  ].join("|"),
);
const MARKET = String.raw`(?:the\s+)?(?:(?:us\s+|u\.s\.\s+|american\s+)?stock\s+markets?|(?:us\s+|u\.s\.\s+)?markets?|nyse|new\s+york\s+stock\s+exchange|stock\s+exchange|wall\s+street)`;
const WHEN_NOW = String.raw`(?:\s+(?:right\s+now|now|today|at\s+the\s+moment|currently|yet|still))?`;
const MARKET_OPEN_ASK = whole(
  [
    String.raw`(?:is|are)\s+${MARKET}\s+(?:open|closed|trading|shut)${WHEN_NOW}`,
    String.raw`(?:is|are)\s+(?:us\s+)?stocks\s+(?:open|trading|closed)${WHEN_NOW}`,
    String.raw`when\s+(?:does|do|is|are|will)\s+${MARKET}\s+(?:open|close|closed|opening|closing)${WHEN_NOW}`,
    String.raw`what\s+time\s+(?:does|do)\s+${MARKET}\s+(?:open|close)${WHEN_NOW}`,
  ].join("|"),
);
const APP = String.raw`(?:this|it|the\s+app|this\s+app|the\s+site|this\s+site|this\s+thing|this\s+website|anonl(?:\.fun)?)`;
const APP_COST_ASK = whole(
  [
    String.raw`how\s+much\s+(?:does|will|would|is)\s+${APP}(?:\s+(?:cost|going\s+to\s+cost))?(?:\s+me)?(?:\s+to\s+use)?`,
    String.raw`what\s+(?:does|will|would)\s+${APP}\s+cost(?:\s+me)?(?:\s+to\s+use)?`,
    String.raw`what(?:'?s|’s|\s+is)\s+the\s+(?:price|cost)\s+(?:of|for|to\s+use)\s+${APP}`,
    String.raw`how\s+much\s+(?:do|would|will)\s+i\s+(?:have\s+to\s+|need\s+to\s+)?pay(?:\s+(?:to\s+use|for)\s+${APP})?`,
  ].join("|"),
);
const SCOUT_WHAT_ASK = whole(
  [
    String.raw`what(?:'?s|’s|\s+is)\s+(?:the\s+|a\s+)?scout(?:\s+agent)?`,
    String.raw`what\s+does\s+the\s+scout\s+(?:do|mean)`,
    String.raw`(?:explain|describe)\s+the\s+scout(?:\s+to\s+me)?`,
    String.raw`how\s+does\s+the\s+scout\s+work`,
  ].join("|"),
);
const Q = String.raw`(?:"|'|“|”|‘|’)?`;
const TAG = String.raw`(?:buy\s*\/\s*watch\s*\/\s*avoid|buy,?\s+watch\s*(?:,|and|or|,\s*and|,\s*or)\s*avoid|avoid|watch)`;
const TAG_MEANING_ASK = whole(
  [
    String.raw`what\s+(?:does|do)\s+(?:an?\s+|the\s+)?${Q}${TAG}${Q}(?:\s+(?:tags?|labels?|badges?|ratings?))?\s+(?:mean|means|stand\s+for)(?:\s+on\s+(?:a|the)\s+(?:card|scan|row))?`,
    String.raw`what(?:'?s|’s|\s+is|\s+are)\s+(?:an?\s+|the\s+)?${Q}${TAG}${Q}\s+(?:tags?|labels?|badges?|ratings?)`,
  ].join("|"),
);

/** The topic a whole message asks about, or null. `cardInView` is false when the chat shows no card yet. */
export function parseFirstAsk(text: string, cardInView: boolean): FirstAskTopic | null {
  if (text.length > MAX_LENGTH) return null;
  if (RWA_ON_SOLANA_LIST_ASK.test(text)) return "rwa_on_solana";
  if (RWA_WHAT_ASK.test(text)) return "rwa_what";
  if (MARKET_OPEN_ASK.test(text)) return "market_open";
  if (SCOUT_WHAT_ASK.test(text)) return "scout_what";
  if (TAG_MEANING_ASK.test(text)) return "tag_meaning";
  // "how much does it cost" with a card in view is about that card, which has its own answers.
  return !cardInView && APP_COST_ASK.test(text) ? "app_cost" : null;
}

const COINGECKO = `${CHART_LIVE_ATTRIBUTION} (https://www.coingecko.com).`;
const TRACKED = RWA_TRACKED_ASSETS.map((asset) => `${asset.name} (${asset.ticker})`).join(", ");
const EXAMPLE = (RWA_TRACKED_ASSETS.find((asset) => asset.ticker === "NVDA") ?? RWA_TRACKED_ASSETS[0]).ticker;
const NO_RIGHTS = "The app does not verify backing, redemption or shareholder rights: those are set by each issuer's own terms, which the app does not hold, so I make no claim about them.";

const clock = (minutes: number): string => `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
/** The first and last year of the app's NYSE holiday table. */
export function nyseCalendarYears(): { first: number; last: number } {
  const years = [...NYSE_FULL_HOLIDAYS].map((date) => Number(date.slice(0, 4)));
  return { first: Math.min(...years), last: Math.max(...years) };
}

/** Whether the NYSE regular session is open at `nowMs`, by the same calendar the session split uses. */
export function buildMarketOpenReply(nowMs: number): string {
  const info = getNyseSessionInfo(nowMs);
  const years = nyseCalendarYears();
  const at = `${clock(info.minutesSinceMidnight)} ET on ${info.weekday} ${info.etDate}`;
  const open = clock(NYSE_OPEN_MINUTES_ET);
  const covered = Number(info.etDate.slice(0, 4)) >= years.first && Number(info.etDate.slice(0, 4)) <= years.last;
  const state = info.isRegularSession
    ? `Yes: by the app's NYSE calendar the regular session is open now (${at}); it closes at ${clock(info.closeMinutes)} ET${info.isEarlyClose ? ", an early close" : ""}.`
    : info.sessionKind === "off_hours_weekend"
      ? `No: by the app's NYSE calendar the regular session is closed now (${at}): it is the weekend.`
      : info.sessionKind === "off_hours_holiday"
        ? `No: by the app's NYSE calendar the regular session is closed now (${at}): the date is a full-day NYSE holiday on its list.`
        : info.sessionKind === "off_hours_premarket"
          ? `No: by the app's NYSE calendar the regular session is closed now (${at}): it opens at ${open} ET today${info.isEarlyClose ? ` and closes early, at ${clock(info.closeMinutes)} ET` : ""}.`
          : `No: by the app's NYSE calendar the regular session is closed now (${at}): today's session ended at ${clock(info.closeMinutes)} ET${info.isEarlyClose ? ", an early close" : ""}.`;
  const range = `${years.first} to ${years.last}`;
  return [
    covered ? state : `I can't say for ${info.etDate}: the app's NYSE holiday list covers ${range} only. Its regular session is ${NYSE_REGULAR_SESSION_LABEL}, Monday to Friday.`,
    `- The calendar: ${open} to ${clock(NYSE_CLOSE_MINUTES_ET)} ET, Monday to Friday, without the ${NYSE_FULL_HOLIDAYS.size} full-day holidays of ${range} and with the ${NYSE_EARLY_CLOSE_DATES.size} early closes (${clock(NYSE_EARLY_CLOSE_MINUTES_ET)} ET) the app lists. It is a table in the app, not an exchange feed: an unscheduled closure is not in it. ${POOL_SCAN_COMPUTED_DISCLAIMER}`,
    `- What it is for: the NYSE session split on an RWA card sorts a tokenized asset's hourly price moves into regular-session hours and every other hour. Send /rwa ${EXAMPLE} to see one.`,
    "- The app sells no stock and reads no stock exchange. The issuer tokens it tracks on Solana trade at any hour.",
  ].join("\n");
}

/** The opening line of the cost reply; the rest is the "is this free" reply. */
export const APP_COST_LEAD = "Nothing to use the chat: it is free, with no wallet and no account.";
/** The line of the "is this free" reply that APP_COST_LEAD stands in for. */
export const IS_FREE_LEAD = "Yes: the chat is free to use, with no wallet and no account.";

export function buildAppCostReply(): string {
  const [first, ...rest] = buildPlainAskReply("is_free").split("\n");
  return [first === IS_FREE_LEAD ? APP_COST_LEAD : first, ...rest].join("\n");
}

export function buildFirstAskReply(topic: FirstAskTopic, nowMs: number): string {
  switch (topic) {
    case "rwa_what":
      return [
        "RWA stands for real-world asset. Here it means a tokenized asset: a token made by an issuer to follow the price of something off-chain, such as a stock, an ETF or gold. A tokenized stock is one of these, not a share.",
        `- What the app tracks: ${RWA_TRACKED_ASSETS.length} assets through CoinGecko's RWA data: ${TRACKED}.`,
        "- What it holds for each: the issuer tokens CoinGecko reports, each with its issuer's name, its market cap and whether it has a Solana mint. One asset can have many issuer tokens.",
        `- NYSE session split: the last ${NYSE_SPLIT_WINDOW_DAYS} days of hourly price moves sorted into NYSE regular-session hours (${NYSE_REGULAR_SESSION_LABEL} on trading days) and every other hour. ${POOL_SCAN_COMPUTED_DISCLAIMER}`,
        `- ${NO_RIGHTS}`,
        `- Where to see it: send /rwa <symbol>, for example /rwa ${EXAMPLE}.`,
        `${COINGECKO} ${NOT_ADVICE}`,
      ].join("\n");
    case "rwa_on_solana":
      return [
        `The app tracks ${RWA_TRACKED_ASSETS.length} real-world assets through CoinGecko's RWA data: ${TRACKED}.`,
        `- Each is tokenized by its issuers, some of them on Solana. Send /rwa <symbol>, for example /rwa ${EXAMPLE}: the card says how many of that asset's issuer tokens have a Solana mint, and "which ones are on solana?" after it names them.`,
        "- I give no count per asset here: the counts come from CoinGecko when a card is loaded, and I don't load all of them for one question.",
        "- What is listed are issuer tokens that follow the asset's price, not shares. For one with a Solana mint the app can show a swap quote preview; nothing is bought in the chat.",
        `- ${NO_RIGHTS}`,
        `${COINGECKO} ${NOT_ADVICE}`,
      ].join("\n");
    case "market_open":
      return buildMarketOpenReply(nowMs);
    case "app_cost":
      return buildAppCostReply();
    case "scout_what":
      return [
        `The scout is the part of this app that compares the server's own Solana pool scans over time and logs what changed. It runs on a ${SCOUT_TICK_MINUTES}-minute schedule; it is not a person, and it makes no predictions.`,
        buildScoutAskReply("finding", null),
        'Send /scout for the log. Ask "how often does the scout run?" for its schedule.',
      ].join("\n");
    case "tag_meaning":
      return [
        "No card in this app shows a Buy, Watch or Avoid tag, so there is none to define: the app makes no buy, watch or avoid call on any token.",
        `- What a scan row and a token dossier show instead: a red-flag count, such as "2 of ${POOL_FLAG_CHECKS} flags", from ${POOL_FLAG_CHECKS} checks on CoinGecko data. ${POOL_SCAN_COMPUTED_DISCLAIMER}`,
        "- The count is a checklist, not a rating: zero flags is not a safety rating, and a flag is not a call to avoid.",
        '- Where to see it: send /scan pools, or /token <mint> for one token. Ask "explain how the six red flags work" for the checks.',
        `${COINGECKO} ${NOT_ADVICE}`,
      ].join("\n");
  }
}
