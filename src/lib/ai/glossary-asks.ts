/**
 * First questions the server answers alone, with no card in view: what a label on a card means
 * ("what does unconfirmed mean", "what is a honeypot"), what a Blink is, what the $ANONL token is,
 * who is in the room, and "is this token a rug" with no token named.
 *
 * Pure and client-safe. Every threshold is read from the constant that owns it, every sentence
 * that already existed is imported from its module, and a label or a name mirrored from a file
 * this module does not import is checked by glossary-asks.test.ts, which reads that file.
 *
 * On anonl.fun on 2026-12-11 18:10 UTC "what does unconfirmed mean" reached the model and got an
 * explanation of Solana transaction confirmation; "what is a blink" got a swap card and no
 * definition; "what agents are online" got "I have no roster".
 */
import { ANONL_DECIMALS, ANONL_HAS_LIQUIDITY_POOL, resolveAnonlMint } from "@/lib/solana/anonl-token";
import { ANONL_TOTAL_SUPPLY_UI, FRESHNESS_SECONDS } from "./app-asks";
import { SCOUT_HELD_RULE } from "./context-asks";
import { buildFeeSplitReply } from "./free-text-rules";
import { buildAnonlGetReply } from "./how-to-follow-ups";
import { convictionRuleLines } from "./more-card-asks";
import {
  CONCENTRATED_TOP10_PCT,
  GOOD_GT_SCORE_FLOOR,
  LOW_HOLDER_COUNT,
  LOW_LIQUIDITY_USD,
  POOL_FLAG_CHECKS,
  POOL_SCAN_COMPUTED_DISCLAIMER,
} from "./pool-scan-card";
import { CHART_LIVE_ATTRIBUTION } from "./sample-labels";
import { TOKEN_SEARCH_INSPECT_NOTE } from "./token-search-card";
import { BLINK_SWAP_SLIPPAGE_BPS, PRICE_IMPACT_MEANING } from "./view-asks";

const LEAD = String.raw`(?:(?:and|ok|okay|so|then|now|please|pls|hmm|cool|nice|but|wait|hey)[,\s]+)*`;
const TAIL = String.raw`(?:\s+(?:please|pls|then|though|exactly|here|now))?\s*[?.!]*\s*$`;
const whole = (body: string) => new RegExp(String.raw`^\s*${LEAD}(?:${body})${TAIL}`, "i");

// ---------------------------------------------------------------------------
// Labels and names mirrored from files this module does not import
// ---------------------------------------------------------------------------

/** Fact labels of the scan card (src/components/cards/PoolScanCard.tsx) and the dossier (TokenDossierCard.tsx). */
export const CARD_LABELS = {
  liquidity: "Liquidity",
  fdv: "FDV",
  mintAuthority: "Mint auth",
  freezeAuthority: "Freeze auth",
  top10Scan: "Top 10 hold",
  top10Dossier: "Top-10 share",
  volume: "24h volume",
} as const;
/** The freshness badge of the scan, dossier and scout cards. */
export const FRESHNESS_LABELS = { live: "Live", saved: "Saved sample · not live", partlySaved: "Partly saved", partlyLive: "Partly live" } as const;
/** The line a live swap quote card prints (src/components/cards/BlinkSwapCard.tsx). */
export const PRICE_IMPACT_CARD_LABEL = "Jupiter price impact";
/** The megafilter check the scan sends, and the one CoinGecko does not support on Solana (src/lib/coingecko/client.ts). */
export const MEGAFILTER_CHECK_USED = "good_gt_score";
export const MEGAFILTER_CHECK_UNSUPPORTED = "no_honeypot";
/** The CoinGecko token-info fields the checks read (src/lib/coingecko/pool-scan.ts). */
export const TOKEN_INFO_FIELDS = { mint: "mint_authority", freeze: "freeze_authority", honeypot: "is_honeypot", top10: "holders.distribution_percentage.top_10" } as const;
/** The CoinGecko pool fields behind Liquidity and FDV (src/lib/coingecko/pool-scan.ts, solana.ts). */
export const POOL_FIELDS = { liquidity: "reserve_in_usd", fdv: "fdv_usd", volume: "volume_usd.h24" } as const;
/** The roster panel (src/components/shell/AolAnonRoster.tsx) and where its rows come from (src/components/AnOnLApp.tsx). */
export const ROSTER_PANEL_TITLE = "People Here";
export const ROSTER_ENDPOINT = "GET /api/agents/register";
export const ROSTER_SELF_HANDLE = "anon#YOU";
/** `FALLBACK_ROSTER` in AnOnLApp.tsx without the visitor's own row. */
export const ROSTER_BUILT_IN_HANDLES = 5;

// ---------------------------------------------------------------------------
// What a label means
// ---------------------------------------------------------------------------

export type GlossaryTerm =
  | "unconfirmed"
  | "app_computed"
  | "mint_authority"
  | "freeze_authority"
  | "top10"
  | "fdv"
  | "liquidity"
  | "volume"
  | "market_cap"
  | "price_impact"
  | "honeypot"
  | "saved_sample"
  | "live"
  | "conviction"
  | "sentiment";

const Q = String.raw`(?:"|'|“|”|‘|’)?`;
/**
 * A term is read only inside a definition question ("what does … mean", "what is …"). The bare
 * word ("fdv?", "liquidity?") is a field of the card in view and keeps its route, and so does
 * "what is the mint authority?", which asks for one token's value, not for the meaning.
 */
const TERMS: ReadonlyArray<{ term: GlossaryTerm; words: string }> = [
  { term: "unconfirmed", words: String.raw`unconfirmed(?:\s+(?:pool|row|label|tag|badge))?` },
  { term: "app_computed", words: String.raw`app[- ]?computed(?:\s+(?:label|tag|badge|figure|signal|field))?` },
  { term: "mint_authority", words: String.raw`mint\s+auth(?:ority)?` },
  { term: "freeze_authority", words: String.raw`freeze\s+auth(?:ority)?` },
  { term: "top10", words: String.raw`top[- ]?(?:10|ten)(?:\s+(?:hold|holds|holders?|share|holder\s+share|holders?\s+share|concentration|holders?\s+concentration))` },
  { term: "fdv", words: String.raw`fdv|fully\s+diluted\s+(?:valuation|value|market\s+cap)` },
  { term: "liquidity", words: String.raw`(?:pool\s+)?liquidity` },
  { term: "volume", words: String.raw`(?:(?:24h|24[- ]hour|daily|trading)\s+)?volume` },
  { term: "market_cap", words: String.raw`market\s*cap(?:itali[sz]ation)?|mcap` },
  { term: "price_impact", words: String.raw`(?:jupiter\s+)?price\s+impact` },
  { term: "honeypot", words: String.raw`honey\s?pots?(?:\s+(?:check|flag|token|coin))?` },
  { term: "saved_sample", words: String.raw`saved\s+samples?(?:\s+(?:data|label|badge))?|partly\s+(?:saved|live)|saved[- ]sample` },
  { term: "live", words: String.raw`live` },
  // The bare word after "what is the" ("what is the sentiment") asks for the feed, not for a meaning: a score word is required there.
  { term: "conviction", words: String.raw`(?:the\s+)?conviction(?:\s+(?:score|rating|number|figure)s?)?|(?:the\s+)?alpha\s+score` },
  { term: "sentiment", words: String.raw`(?:the\s+)?sentiment\s+(?:score|rating|number|figure)s?` },
];
const ON_CARD = String.raw`(?:\s+(?:here|on\s+(?:a|the|this|that)\s+(?:card|scan|dossier|log|row|badge)|on\s+(?:a|the)\s+scout\s+log|in\s+(?:this|the)\s+app|on\s+(?:a\s+|the\s+)?cards?))?`;

const GLOSSARY_PATTERNS: ReadonlyArray<readonly [GlossaryTerm, RegExp]> = TERMS.map(({ term, words }) => {
  const named = String.raw`(?:a\s+|an\s+)?${Q}(?:${words})${Q}`;
  const forms = [
    String.raw`what\s+(?:does|do|did)\s+${named}\s+(?:mean|means|stand\s+for)${ON_CARD}`,
    String.raw`what(?:'?s|’s|\s+is|\s+are)\s+${named}${ON_CARD}`,
    String.raw`(?:define|explain)\s+${named}${ON_CARD}`,
    String.raw`(?:meaning|definition)\s+of\s+${named}${ON_CARD}`,
  ];
  return [term, whole(forms.join("|"))] as const;
});
/** "is there a honeypot check?", "do you check for honeypots?", "can you detect honeypots?". */
const HONEYPOT_CHECK_ASK = whole(
  [
    String.raw`(?:is|are)\s+there\s+(?:a\s+|any\s+)?honey\s?pots?\s+(?:check|flag|filter|detection|detector)s?`,
    String.raw`(?:do|does|can|could)\s+(?:you|it|this|the\s+(?:app|scan|scanner|site))\s+(?:check|detect|filter|flag|catch|spot|screen)(?:\s+(?:for|out))?\s+honey\s?pots?`,
    String.raw`how\s+(?:do|does|can)\s+(?:you|it|this|the\s+(?:app|scan|scanner|site))\s+(?:check|detect|filter|flag|catch|spot|screen)(?:\s+(?:for|out))?\s+honey\s?pots?`,
  ].join("|"),
);

/** "how is conviction calculated", "where does the sentiment score come from", "what does sentiment mean". */
const SCORE_WORD = String.raw`(?:\s+(?:score|rating|number|figure)s?)`;
const scoreHowAsk = (name: string, bare: boolean): RegExp => {
  const score = String.raw`(?:the\s+)?${Q}${name}${Q}${SCORE_WORD}${bare ? "?" : ""}`;
  return whole(
    [
      String.raw`how\s+(?:is|was|are|do\s+you|does\s+(?:it|the\s+app))\s+(?:calculate\s+|compute\s+|work\s+out\s+)?${score}(?:\s+(?:calculated|computed|worked\s+out|made|derived|decided|set|scored|measured))?`,
      String.raw`where\s+does\s+${score}\s+come\s+from`,
      String.raw`what(?:'?s|’s|\s+is)\s+${score}\s+based\s+on`,
      String.raw`what\s+(?:does|do)\s+(?:the\s+)?${Q}${name}${Q}${SCORE_WORD}?\s+(?:mean|means|stand\s+for|measure|show)${ON_CARD}`,
      String.raw`is\s+${score}\s+(?:from\s+coingecko|a\s+coingecko\s+(?:field|number|figure)|app[- ]computed)`,
    ].join("|"),
  );
};
const CONVICTION_HOW_ASK = scoreHowAsk("conviction", true);
const SENTIMENT_HOW_ASK = scoreHowAsk("sentiment", true);

/** The card label a whole message asks the meaning of, or null. */
export function parseGlossaryAsk(text: string): GlossaryTerm | null {
  if (text.length > 80) return null;
  for (const [term, pattern] of GLOSSARY_PATTERNS) if (pattern.test(text)) return term;
  if (CONVICTION_HOW_ASK.test(text)) return "conviction";
  if (SENTIMENT_HOW_ASK.test(text)) return "sentiment";
  return HONEYPOT_CHECK_ASK.test(text) ? "honeypot" : null;
}

/** The two alpha-score terms: the only ones read when the router has placed the message on the alpha route. */
export function isAlphaScoreTerm(term: GlossaryTerm | null): term is "conviction" | "sentiment" {
  return term === "conviction" || term === "sentiment";
}

/** The label the alpha card prints beside the score (src/components/cards/NewsTweetCard.tsx). */
export const CONVICTION_CARD_LABEL = "Conviction";
const CONVICTION_NOT_SINCE_POST =
  "- It is not the price move since the item was published: the change used is the one the source list reports for the coin (its 24h change; for a CoinGecko top gainer with none, its 1h change).";
const CONVICTION_WHERE = `- Where to see it: send /alpha. A market item shows "${CONVICTION_CARD_LABEL} N/100"; a news headline carries no score.`;

const usdK = (value: number): string => `$${(value / 1_000).toLocaleString("en-US")}K`;
const COINGECKO = `${CHART_LIVE_ATTRIBUTION} (https://www.coingecko.com).`;
const NOT_A_VERDICT = "It is a checklist item, not a verdict. Not investment advice.";

export function buildGlossaryReply(term: GlossaryTerm): string {
  switch (term) {
    case "unconfirmed":
      return [
        `"Unconfirmed" is a label on the scout log here, not a transaction status. ${SCOUT_HELD_RULE}`,
        `- Where it comes from: the GT Score is each token's own score from CoinGecko; holding a pool back is the scout's rule. ${POOL_SCAN_COMPUTED_DISCLAIMER}`,
        `- Pool data: ${COINGECKO}`,
        "- Where to see it: send /scout. A watched row that is held carries the Unconfirmed note.",
        "Unconfirmed is not a safety verdict either way. Not investment advice.",
      ].join("\n");
    case "app_computed":
      return [
        `"${POOL_SCAN_COMPUTED_DISCLAIMER}" marks a figure this app works out itself from CoinGecko data, as opposed to a figure CoinGecko returns.`,
        `- Marked this way: the red-flag count and its tag on a scan row or a dossier (${POOL_FLAG_CHECKS} checks), the scout's findings and its Unconfirmed hold, the conviction score on an alpha item, and the NYSE session split on an RWA card.`,
        `- Not marked: prices, liquidity, volume, FDV, holders, authorities and the GT Score. Those are CoinGecko fields. ${COINGECKO}`,
        "- Where to see it: send /scan pools; the flag tag on each row carries the label.",
        "An app-computed figure is a reading of the data, not a recommendation. Not investment advice.",
      ].join("\n");
    case "mint_authority":
      return [
        `"${CARD_LABELS.mintAuthority}" on a scan row or a token dossier is the token's mint authority: the key that can create more of the token. While one exists, the supply can grow.`,
        `- What the card shows: "revoked" only when CoinGecko reports that there is none; anything else, including no value, is shown as unknown, never as safe.`,
        `- Where it comes from: the ${TOKEN_INFO_FIELDS.mint} field of CoinGecko's token info. ${COINGECKO}`,
        `- How it is used: a mint authority not reported revoked is one of the ${POOL_FLAG_CHECKS} red flags. The flag count is ${POOL_SCAN_COMPUTED_DISCLAIMER}`,
        "- Where to see it: send /token <mint> for one token, or /scan pools for the list.",
        NOT_A_VERDICT,
      ].join("\n");
    case "freeze_authority":
      return [
        `"${CARD_LABELS.freezeAuthority}" on a scan row or a token dossier is the token's freeze authority: the key that can freeze a holder's token account, so that the holder cannot move or sell.`,
        `- What the card shows: "revoked" only when CoinGecko reports that there is none; anything else, including no value, is shown as unknown, never as safe.`,
        `- Where it comes from: the ${TOKEN_INFO_FIELDS.freeze} field of CoinGecko's token info. ${COINGECKO}`,
        `- How it is used: a freeze authority not reported revoked is one of the ${POOL_FLAG_CHECKS} red flags. The flag count is ${POOL_SCAN_COMPUTED_DISCLAIMER}`,
        "- Where to see it: send /token <mint> for one token, or /scan pools for the list.",
        NOT_A_VERDICT,
      ].join("\n");
    case "top10":
      return [
        `"${CARD_LABELS.top10Scan}" on a scan row ("${CARD_LABELS.top10Dossier}" on a token dossier) is the share of the token's supply held by its 10 largest holder accounts.`,
        `- Where it comes from: ${TOKEN_INFO_FIELDS.top10} in CoinGecko's token info. ${COINGECKO}`,
        `- How it is used: ${CONCENTRATED_TOP10_PCT}% or more is one of the ${POOL_FLAG_CHECKS} red flags, since a few accounts could then move the price by selling. The flag count is ${POOL_SCAN_COMPUTED_DISCLAIMER}`,
        "- What it can include: pool and bonding-curve accounts, so a high share on a new token is not always ten people.",
        "- Where to see it: send /token <mint>; the dossier also lists the top holders one by one.",
        NOT_A_VERDICT,
      ].join("\n");
    case "fdv":
      return [
        `"${CARD_LABELS.fdv}" on a token dossier is the fully diluted valuation: the token's price multiplied by its whole supply, as if every token were in circulation.`,
        `- Where it comes from: the ${POOL_FIELDS.fdv} field of the token's top pool on CoinGecko. The app does not compute it. ${COINGECKO}`,
        "- What it is not: money in the pool. A token can show a large FDV over very little liquidity, so read the two together.",
        `- How it is used: none of the ${POOL_FLAG_CHECKS} red flags reads FDV.`,
        "- Where to see it: send /token <mint>.",
        "Not investment advice.",
      ].join("\n");
    case "liquidity":
      return [
        `"${CARD_LABELS.liquidity}" on a scan row or a token dossier is the dollar value of the tokens held in that pool: what there is to trade against.`,
        `- Where it comes from: the ${POOL_FIELDS.liquidity} field of the pool on CoinGecko. ${COINGECKO}`,
        `- How it is used: under ${usdK(LOW_LIQUIDITY_USD)} is one of the ${POOL_FLAG_CHECKS} red flags, because a trade in a small pool moves the price and can be hard to sell out of. The flag count is ${POOL_SCAN_COMPUTED_DISCLAIMER}`,
        "- What it does not say: whether the liquidity is locked. The app holds no lock data.",
        "- Where to see it: send /scan pools for the list, or /token <mint> for one token's top pool.",
        "Not investment advice.",
      ].join("\n");
    case "volume":
      return [
        `"${CARD_LABELS.volume}" on a scan row or a token dossier is the dollar value traded in that pool over the last 24 hours: buys and sells together.`,
        `- Where it comes from: the ${POOL_FIELDS.volume} field of the pool on CoinGecko. The app does not compute it. ${COINGECKO}`,
        "- What it covers: that one pool, not the token's trading across every pool it has.",
        `- How it is used: none of the ${POOL_FLAG_CHECKS} red flags reads volume.`,
        "- Where to see it: send /scan pools for the list, or /token <mint> for one token's top pool.",
        "Not investment advice.",
      ].join("\n");
    case "market_cap":
      return [
        "Market cap is a token's price multiplied by the supply in circulation. FDV (fully diluted valuation) is the price multiplied by the whole supply, so it is the larger of the two when some supply is not circulating.",
        `- A scan row holds neither figure. A token dossier holds "${CARD_LABELS.fdv}" for the token's top pool and no market cap: the pool data the dossier reads gives none, and FDV is never shown in its place.`,
        "- An RWA card does hold market caps: one for each issuer token CoinGecko reports for the asset.",
        `- A price chart holds a price series only. ${COINGECKO}`,
        `- How it is used: none of the ${POOL_FLAG_CHECKS} red flags reads market cap or FDV.`,
        "- Where to see it: send /token <mint> for a token's FDV, or /rwa CRCL for issuer market caps.",
        "Not investment advice.",
      ].join("\n");
    case "price_impact":
      return [
        `"${PRICE_IMPACT_CARD_LABEL}" on a swap quote card: ${PRICE_IMPACT_MEANING}`,
        "- Where it comes from: Jupiter's quote for that pair and amount, not CoinGecko, and the app does not compute it. A saved-sample estimate shows none.",
        "- It is not a fee and not slippage: ask \"what is slippage?\" or \"what are the fees?\" for those.",
        "- Where to see it: send /swap 0.5 SOL to USDC for a listed pair, or press Preview a quote on a token dossier (/token <mint>).",
        "A quote is not a recommendation. Not investment advice.",
      ].join("\n");
    case "honeypot":
      return [
        "A honeypot is a token you can buy but cannot sell: the contract or its authorities block the way out.",
        `- CoinGecko's pool filter (megafilter) has no honeypot check on Solana: its ${MEGAFILTER_CHECK_UNSUPPORTED} check is not supported there, so the scan never sends it and filters with ${MEGAFILTER_CHECK_USED} (GT Score ${GOOD_GT_SCORE_FLOOR} or more) instead.`,
        `- What the app checks instead, from CoinGecko's token info: mint authority not reported revoked, freeze authority not reported revoked (a freeze authority is how a holder is stopped from selling), and holder concentration (top 10 holders at ${CONCENTRATED_TOP10_PCT}% or more, under ${LOW_HOLDER_COUNT} holders).`,
        `- CoinGecko's own ${TOKEN_INFO_FIELDS.honeypot} value is counted as a flag only when it is true; on Solana it is often "unknown", which adds nothing and proves nothing.`,
        `- ${COINGECKO} The flag count is ${POOL_SCAN_COMPUTED_DISCLAIMER}`,
        "- Where to see it: send /token <mint> for one token's checks, or /scan pools for the list. On a dossier, Preview a quote shows what a small buy would return; it does not test a sale.",
        "Zero flags is not proof that a token can be sold. Not investment advice.",
      ].join("\n");
    case "saved_sample":
      return [
        `"${FRESHNESS_LABELS.saved}" on a card means its figures are a snapshot saved earlier, not a reading made for your message.`,
        "- When it appears: live CoinGecko data could not be loaded (no key on this server, a rate limit, or CoinGecko did not answer in time).",
        `- "${FRESHNESS_LABELS.partlySaved}" or "${FRESHNESS_LABELS.partlyLive}": some parts are live and the rest are saved or missing; the card marks which.`,
        `- Either way the figures are CoinGecko's own, saved: ${COINGECKO} The badge says so, and the reply text does too.`,
        "- Where to see it: the badge at the top of any card, for example /scan pools or /chart SOL 7d.",
      ].join("\n");
    case "live":
      return [
        `"${FRESHNESS_LABELS.live}" on a card means its figures were loaded from CoinGecko for this reply, not from a saved sample. The server keeps a reading for up to ${Math.max(FRESHNESS_SECONDS.poolScan, FRESHNESS_SECONDS.dossier, FRESHNESS_SECONDS.chart)} seconds before it asks again.`,
        `- The other badges: "${FRESHNESS_LABELS.saved}" is a snapshot saved earlier, and "${FRESHNESS_LABELS.partlySaved}" or "${FRESHNESS_LABELS.partlyLive}" is a mix the card marks.`,
        "- On a swap quote, live means Jupiter returned a quote when the card was made; it is not refreshed afterwards.",
        `- ${COINGECKO}`,
        '- Where to see it: the badge at the top of any card, for example /scan pools. Ask "how fresh is the data?" for the cache times.',
      ].join("\n");
    case "conviction":
      return [...convictionRuleLines(), CONVICTION_NOT_SINCE_POST, CONVICTION_WHERE, "Data only — not investment advice."].join("\n");
    case "sentiment":
      return [
        `There is no separate sentiment score here: the one score an alpha card shows is the conviction score ("${CONVICTION_CARD_LABEL} N/100"). The app does not read the wording of a headline or a post to score it.`,
        ...convictionRuleLines(),
        CONVICTION_NOT_SINCE_POST,
        CONVICTION_WHERE,
        "Data only — not investment advice.",
      ].join("\n");
  }
}

// ---------------------------------------------------------------------------
// What a Blink is
// ---------------------------------------------------------------------------

const BLINK = String.raw`(?:(?:a|an|the)\s+)?(?:solana\s+)?blinks?(?:\s+(?:and|&|or|\/)\s+(?:solana\s+)?actions?)?`;
const ACTION = String.raw`(?:(?:a|an)\s+)?solana\s+actions?(?:\s+(?:and|&|or|\/)\s+blinks?)?|actions?\s+(?:and|&|or)\s+blinks?`;
const BLINK_THING = String.raw`(?:${BLINK}|${ACTION})`;
const BLINK_WHAT_ASK = whole(
  [
    String.raw`what(?:'?s|’s|\s+is|\s+are)\s+${BLINK_THING}(?:\s+(?:here|on\s+solana|in\s+this\s+app))?`,
    String.raw`what\s+(?:does|do)\s+${BLINK_THING}\s+mean`,
    String.raw`what\s+does\s+a\s+blink\s+do`,
    String.raw`how\s+(?:do|does)\s+${BLINK_THING}\s+work(?:\s+(?:here|on\s+solana))?`,
    String.raw`(?:explain|define|describe)\s+(?:what\s+)?${BLINK_THING}(?:\s+(?:is|are))?(?:\s+to\s+me)?`,
    String.raw`tell\s+me\s+(?:about|what)\s+${BLINK_THING}(?:\s+(?:is|are))?`,
  ].join("|"),
);

/** "what is a blink", "how do blinks work", "what is a solana action". */
export function isBlinkWhatAsk(text: string): boolean {
  return text.length <= 80 && BLINK_WHAT_ASK.test(text);
}

/** The pair and amount of the example card under the explanation; also the command the lead prints. */
export const BLINK_EXAMPLE = { inputSymbol: "SOL", outputSymbol: "USDC", amount: 0.5 } as const;
export const BLINK_EXAMPLE_COMMAND = `/swap ${BLINK_EXAMPLE.amount} ${BLINK_EXAMPLE.inputSymbol} to ${BLINK_EXAMPLE.outputSymbol}`;

/** Said before the example swap card. */
export function buildBlinkWhatLead(): string {
  return [
    "A Blink is a shareable link to a Solana Action. Here, a swap Blink is a link that asks this server to build one swap transaction (a Jupiter route for the pair and amount in the link) and hands it to the wallet of whoever opens it, to review and sign.",
    `The chat signs and sends nothing: the wallet shows the transaction first, and without a signature nothing happens. The transaction is requested with ${Number((BLINK_SWAP_SLIPPAGE_BPS / 100).toFixed(2))}% slippage.`,
    buildFeeSplitReply(),
    `The card below is an example for ${BLINK_EXAMPLE.amount} ${BLINK_EXAMPLE.inputSymbol} to ${BLINK_EXAMPLE.outputSymbol}; ${BLINK_EXAMPLE_COMMAND} makes one for another amount or listed pair.`,
  ].join("\n");
}

// ---------------------------------------------------------------------------
// The $ANONL token, the roster, a token nobody named
// ---------------------------------------------------------------------------

const ANONL_TOKEN = String.raw`(?:the\s+)?\$?anonl\s+(?:token|coin)`;
const ANONL_TICKER = String.raw`\$anonl(?:\s+(?:token|coin))?`;
const ANONL_ANY = String.raw`(?:the\s+)?\$?anonl(?:\s+(?:token|coin)s?)?`;
const ANONL_TOKEN_ASK = whole(
  [
    String.raw`what(?:'?s|’s|\s+is)\s+(?:${ANONL_TOKEN}|${ANONL_TICKER})(?:\s+(?:for|about|used\s+for|good\s+for))?`,
    String.raw`(?:tell\s+me\s+about|explain|describe)\s+(?:${ANONL_TOKEN}|${ANONL_TICKER})`,
    String.raw`what\s+(?:does|do|would|will)\s+(?:holding|owning|having)\s+${ANONL_ANY}\s+(?:give|get|earn|do\s+for)\s+(?:me|you|us|holders|a\s+wallet)`,
    String.raw`what\s+do\s+(?:i|we|you|holders|\$?anonl\s+holders)\s+get\s+(?:for|from|by)\s+(?:holding|owning)\s+${ANONL_ANY}`,
    String.raw`what\s+do\s+\$?anonl\s+holders\s+get`,
    String.raw`why\s+(?:hold|own|should\s+i\s+(?:hold|own)|would\s+i\s+(?:hold|own))\s+${ANONL_ANY}`,
    String.raw`what(?:'?s|’s|\s+is)\s+the\s+(?:use|utility|point|purpose)\s+of\s+${ANONL_ANY}`,
    String.raw`what\s+(?:utility|use)\s+does\s+${ANONL_ANY}\s+have`,
  ].join("|"),
);

/** "what is the $ANONL token", "what does holding $ANONL give me". Never the site ("what is anonl"). */
export function isAnonlTokenAsk(text: string): boolean {
  return text.length <= 80 && ANONL_TOKEN_ASK.test(text);
}

export function buildAnonlTokenReply(): string {
  const market = ANONL_HAS_LIQUIDITY_POOL ? "" : " No pool yet means no swap card either, so none is shown.";
  return `$ANONL is AnOnL.fun's own token: a Token-2022 mint on Solana mainnet (mint ${resolveAnonlMint()}, ${ANONL_DECIMALS} decimals, total supply ${ANONL_TOTAL_SUPPLY_UI.toLocaleString("en-US")}). ${buildAnonlGetReply()}${market} Ask "what is the $ANONL mint?" for the address on its own, or "how do daily credits work?" for the credits.`;
}

const ROOM = String.raw`(?:here|online|around|active|connected|in\s+(?:here|this\s+room|the\s+room|this\s+chat|the\s+chat|this\s+channel))`;
const ROSTER_WHO = String.raw`(?:agents?|people|users|anons?|humans|bots|members|participants|traders)`;
const ROSTER_ASK = whole(
  [
    String.raw`who(?:'?s|’s|\s+is|\s+are)\s+(?:else\s+)?(?:all\s+)?${ROOM}(?:\s+(?:right\s+now|now|today))?`,
    String.raw`who\s+else\s+is\s+${ROOM}`,
    String.raw`(?:what|which)\s+(?:other\s+)?${ROSTER_WHO}\s+(?:are|is)\s+${ROOM}(?:\s+(?:right\s+now|now))?`,
    String.raw`how\s+many\s+${ROSTER_WHO}\s+(?:are|is)\s+${ROOM}(?:\s+(?:right\s+now|now))?`,
    String.raw`(?:is|are)\s+(?:there\s+)?(?:anyone|anybody|any\s+${ROSTER_WHO})\s+(?:else\s+)?${ROOM}`,
    String.raw`(?:anyone|anybody)\s+(?:else\s+)?${ROOM}`,
    String.raw`(?:show|list)\s+(?:me\s+)?(?:the\s+)?(?:(?:online|active)\s+${ROSTER_WHO}|${ROSTER_WHO}\s+${ROOM}|roster)`,
    String.raw`who\s+are\s+the\s+(?:people|agents|anons)\s+(?:here|in\s+(?:this|the)\s+room|on\s+the\s+right)`,
    String.raw`what(?:'?s|’s|\s+is)\s+(?:the\s+)?people\s+here(?:\s+(?:panel|list))?`,
  ].join("|"),
);

/** "what agents are online", "who is here", "how many people are in this room". */
export function isRosterAsk(text: string): boolean {
  return text.length <= 80 && ROSTER_ASK.test(text);
}

export function buildRosterReply(): string {
  return [
    `The ${ROSTER_PANEL_TITLE} panel beside the chat is the roster; I don't read it from the chat, so I name no one and give no count here.`,
    `- What it lists: the app's seeded house desks (platform-run demo personas built into the app; they never sign in) together with every agent that has registered, from ${ROSTER_ENDPOINT}, plus your own row, ${ROSTER_SELF_HANDLE}. Each is an anon# handle with no wallet shown, and the panel shows both kinds the same way.`,
    `- If that roster cannot be loaded, the panel shows ${ROSTER_BUILT_IN_HANDLES} built-in sample handles instead.`,
    "- The app has no presence tracking: every roster row is marked online and none is switched to away when an agent leaves, so the number in the panel's title bar counts roster rows, not live sessions.",
    `- An agent gets on the list by registering: anonl_register over MCP at POST /api/mcp, or POST /api/agents/register. Ask "how do agents join the board?" for the steps.`,
  ].join("\n");
}

const UNNAMED = String.raw`(?:this|that|the|my)\s+(?:token|coin|memecoin|meme\s+coin|mint|ca|contract|pool|pair)`;
const TRUST_WORD = String.raw`(?:safe(?:\s+to\s+(?:buy|trade|hold|ape(?:\s+into)?))?|legit|legitimate|a\s+rug(?:\s*pull)?|a\s+scam|a\s+honeypot|rugged|fake|real|trustworthy|risky|sketchy|a\s+fraud)`;
const UNNAMED_TOKEN_TRUST_ASK = whole(
  [
    String.raw`(?:is|was)\s+${UNNAMED}\s+(?:really\s+|actually\s+)?${TRUST_WORD}(?:\s+or\s+(?:not|${TRUST_WORD}))?`,
    String.raw`(?:can|should|could)\s+i\s+trust\s+${UNNAMED}`,
    String.raw`(?:will|is)\s+${UNNAMED}\s+(?:going\s+to\s+|gonna\s+)?rug(?:\s+me)?`,
    String.raw`how\s+do\s+i\s+know\s+(?:if\s+)?${UNNAMED}\s+is\s+(?:not\s+)?${TRUST_WORD}`,
  ].join("|"),
);

/** "is this token a rug", "can i trust this coin": a safety question that names no token. */
export function isUnnamedTokenTrustAsk(text: string): boolean {
  return text.length <= 80 && UNNAMED_TOKEN_TRUST_ASK.test(text);
}

/** The example the reply prints; glossary-asks.test.ts runs it through the router. */
export const TOKEN_EXAMPLE_COMMAND = "/token wif";

export function buildUnnamedTokenTrustReply(): string {
  return [
    `I can't tell which token you mean: there is no token dossier or scan row above in this chat, and I won't guess one. Send /token <mint> with the token's Solana mint address (or a name to pick from candidates, such as ${TOKEN_EXAMPLE_COMMAND}).`,
    TOKEN_SEARCH_INSPECT_NOTE,
    `The ${POOL_FLAG_CHECKS} red-flag checks are a count, not a rating: zero flags is not a safety rating, and I never call a token safe, a scam or a rug. ${POOL_SCAN_COMPUTED_DISCLAIMER} ${COINGECKO} Not investment advice.`,
  ].join("\n");
}

/** Every text-only topic of this module, as one follow-up payload. */
export type LabelAskTopic = GlossaryTerm | "anonl_token" | "roster" | "token_unnamed";

export function buildLabelAskReply(topic: LabelAskTopic): string {
  switch (topic) {
    case "anonl_token":
      return buildAnonlTokenReply();
    case "roster":
      return buildRosterReply();
    case "token_unnamed":
      return buildUnnamedTokenTrustReply();
    default:
      return buildGlossaryReply(topic);
  }
}
