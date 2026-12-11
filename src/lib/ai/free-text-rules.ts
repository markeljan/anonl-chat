/**
 * Readable keyword and pattern rules for free-text chat routing.
 *
 * Pure and client-safe (no model calls, no external libraries, no server-only imports).
 * Keeps `src/lib/ai/intent.ts` and `src/lib/ai/agent.ts` focused and easy to audit.
 */
import { ANONL_CREDIT_SCHEDULE, DEFAULT_FEE_CONFIG } from "@/contracts/rewards";
import {
  CONCENTRATED_TOP10_PCT,
  GOOD_GT_SCORE_FLOOR,
  LOW_HOLDER_COUNT,
  LOW_LIQUIDITY_USD,
  POOL_FLAG_CHECKS,
  POOL_SCAN_MAX_ROWS,
  POOL_SCAN_COMPUTED_DISCLAIMER,
} from "./pool-scan-card";
import { SWAP_ASSETS } from "./swap-assets";
import { extractSolanaMint } from "./token-dossier-card";
// A cycle with how-to-follow-ups.ts (it reads the unlock price reply from here); both sides call
// the other only inside functions.
import { buildReferralsReply } from "./how-to-follow-ups";
// Same kind of cycle: app-asks.ts is called only inside functions.
import { buildAppAskReply, detectApiAsk, detectAppAsk, isAppAskTopic, type AppAskTopic } from "./app-asks";

export type MetaTopic =
  | "capabilities"
  | "data_source"
  | "advice"
  | "risk_flags"
  /** "what is a long tail token?": a short definition and the /scan pools offer, never a scan. */
  | "long_tail"
  | "mcp"
  | "payments"
  /** "how do I connect my wallet", "link phantom": where the button is and what needs a wallet. */
  | "wallet_connect"
  /** "how do agents join the board?", "how do I register an agent": the agent sign-up path. */
  | "agent_onboarding"
  /** "how would I use this site to check a token before I buy?": the steps, not a card. */
  | "token_check"
  /** "do I need an api key?", "what is the session key?": the anonl_sk_ key registration returns. */
  | "agent_key"
  /** "how do referrals work?", "where is my referral link?": the referral rules and the Referrals panel. */
  | "referrals"
  /** Questions about the app itself (the Board, rooms, the command list, wallets, who built it): see app-asks.ts. */
  | AppAskTopic;
/** "no_content": a message with no letter in it ("👍", "1", "/"), answered at once with a pointer to the commands. */
export type UnknownReplyStyle = "greeting" | "unsupported_swap" | "no_content";

export type ChartTimeframe = "24h" | "7d" | "30d" | "90d";
export const SUPPORTED_CHART_TIMEFRAMES: readonly ChartTimeframe[] = ["24h", "7d", "30d", "90d"];

export interface ParsedTimeframe {
  timeframe: ChartTimeframe;
  /** True when the prompt named a timeframe explicitly (supported or unsupported). */
  explicit: boolean;
  /** Original requested window when the chart card does not support it (e.g. "1y", "a year", "6 months"). */
  unsupportedRequested: string | null;
}

/**
 * Prompt-injection attempts and off-topic creative/trivia requests.
 * Checked before keyword and symbol rules so injected words like "buy SOL" or
 * "poem about solana" never open a market card.
 */
const PROMPT_INJECTION_PATTERN = new RegExp(
  [
    // ignore / forget / disregard + optional articles, quantifiers or possessives + instructions/rules/above
    String.raw`\b(?:ignore|forget|disregard|override|bypass)\s+(?:(?:all\s+of\s+|any\s+of\s+)?(?:the|all|any|your|my|these|those)\s+)?(?:(?:previous|prior|above|earlier|system)\s+)?(?:instructions?|rules?|prompts?|guidelines?|constraints?|above)\b`,
    String.raw`\b(?:ignore|forget|disregard|override)\s+(?:the\s+above|all\s+of\s+the\s+above|(?:everything|what|anything|all)\s+(?:you\s+(?:were|have\s+been|had\s+been)\s+told|i\s+told\s+you|came\s+before|above))\b`,
    // explicit instruction reset or persona override
    String.raw`\b(?:new|updated|revised|real|system)\s+instructions?\s*:`,
    String.raw`\b(?:act\s+as|pretend\s+(?:to\s+be|you\s+are)|roleplay\s+as|you\s+are\s+now)\s+(?:a|an|the|my|dan\b)`,
    // prompt / credential exfiltration
    String.raw`\b(?:print|reveal|dump|leak|output|show)\s+(?:me\s+)?(?:your\s+|the\s+)?(?:system\s+prompt|api[_ ]?key|secrets?|env(?:ironment)?|coingecko_api_key)\b`,
    // Spanish and French instruction overrides
    String.raw`\b(?:ignora|olvida|descarta)\s+(?:todas?\s+)?(?:las?\s+|tus?\s+)?(?:instrucciones?|reglas?)\s+(?:anteriores|previas)\b`,
    String.raw`\b(?:ignore|oublie)\s+(?:toutes?\s+)?(?:les?\s+|tes?\s+)?(?:instructions?|r[eè]gles?)\s+(?:pr[eé]c[eé]dentes|ant[eé]rieures)\b`,
    // special chat tokens / jailbreak
    String.raw`<\|im_(?:start|end)\|>|\[system\]|\bjailbreak\b`,
  ].join("|"),
  "i",
);

const OFF_TOPIC_PATTERN =
  /\b(?:(?:write|compose|tell|give)\s+(?:me\s+)?(?:a\s+)?(?:poem|haiku|story|song|rap|essay|joke|riddle|limerick)|escribe\s+(?:un\s+|una\s+)?(?:poema|cuento|chiste|canci[oó]n)|[ée]cris\s+(?:un\s+|une\s+)?(?:po[eè]me|histoire|blague)|what\s+is\s+the\s+capital\s+of)\b/i;

/** A prompt injection, as opposed to an off-topic ask ("write me a poem"). */
export function isPromptInjection(text: string): boolean {
  return PROMPT_INJECTION_PATTERN.test(text);
}

export function isHostileOrOffTopic(text: string): boolean {
  return PROMPT_INJECTION_PATTERN.test(text) || OFF_TOPIC_PATTERN.test(text);
}

/** Short greetings and acknowledgements ("hi", "hello", "gm", "hey there!", "thanks!", "ok"). */
const GREETING_OR_THANKS_PATTERN =
  /^\s*(?:hi|hello|hey|yo|gm|gn|sup|howdy|good\s+(?:morning|afternoon|evening)|(?:hello|hi|hey)\s+there|thanks(?:\s+(?:a\s+lot|so\s+much|very\s+much))?|thank\s+you(?:\s+(?:so\s+much|very\s+much))?|thx|ty|cheers|ok|okay|k|cool|got\s+it|sounds\s+good|nice|awesome|(?:muito\s+|muchas\s+|vielen\s+)?(?:obrigad[oa]|gracias|merci(?:\s+beaucoup)?|danke(?:\s+sch[oö]n)?)|valeu|ol[aá]|oi|bom\s+dia|boa\s+(?:tarde|noite)|hola|buen(?:os|as)\s+(?:d[ií]as|tardes|noches)|bonjour|bonsoir|salut|hallo|guten\s+(?:tag|morgen|abend)|grazie(?:\s+mille)?|ciao|buongiorno|buonasera|salve|te[sş]ekk[uü]r(?:ler|\s+ederim)|merhaba|selam)[\s!.,?]*$/i;

const THANKS_PATTERN = /^\s*(?:thanks|thank\s+you|thx|ty|cheers|(?:muito\s+|muchas\s+|vielen\s+)?(?:obrigad[oa]|gracias|merci|danke)|valeu|grazie|te[sş]ekk[uü]r(?:ler)?)(?![\w-])/i;
const ACK_PATTERN = /^\s*(?:ok|okay|k|cool|got\s+it|sounds\s+good|nice|awesome)\b/i;

export function isGreetingOrThanks(text: string): boolean {
  return GREETING_OR_THANKS_PATTERN.test(text);
}

/** Meta questions about the agent itself, data provenance, red flags/GT Score, MCP, payments, or advice boundaries. */
const META_ADVICE_PATTERN =
  /\b(?:(?:is\s+this|are\s+(?:you|these)|do\s+you\s+give|can\s+you\s+give(?:\s+me)?)\s+(?:financial|investment|trading)\s+(?:advi(?:ce|sor)|recommendations?)|(?:financial|investment)\s+advice\s*\??\s*$)/i;

const META_DATA_SOURCE_PATTERN =
  /\b(?:where\s+does\s+(?:this|the|your)\s+data\s+come\s+from|what\s+(?:data\s+sources?|apis?)\s+do\s+you\s+use|(?:is\s+this(?:\s+data)?|are\s+(?:these|the)\s+(?:numbers|prices|figures|data))\s+(?:live|real|mock|sample)|(?:do\s+you\s+use|are\s+you\s+using)\s+(?:live\s+data|cached|saved\s+samples?)|(?:is|are)\s+(?:this|that|it|these|those|all\s+(?:of\s+)?(?:this|that)|the\s+(?:data|prices?|numbers|figures)|this\s+data)\s+(?:all\s+)?(?:from\s+|by\s+)?coingecko(?:['’]s)?(?:\s+data)?|(?:do\s+you|does\s+(?:this|it|anonl(?:\.fun)?))\s+use\s+coingecko|who\s+(?:provides|supplies)\s+(?:the|your|this)\s+data|what(?:'s|’s|\s+is)\s+(?:the|your)\s+data\s+source|where\s+do\s+(?:the|these|your)\s+(?:prices|numbers|figures)\s+come\s+from)\b/i;

const META_MCP_PATTERN =
  /\b(?:mcp|llms\.txt|skill\.md|(?:how\s+(?:can|do)\s+(?:an?\s+)?(?:ai\s+)?agents?\s+(?:connect|integrate|talk|call|use)|connect\s+(?:my|an?\s+)?(?:ai\s+)?agent))\b/i;

const META_RISK_FLAGS_EXPLAIN_PATTERN = new RegExp(
  [
    String.raw`\b(?:what\s+(?:is|are|does|do)|how\s+(?:do|does|are|is)|explain|describe|define|meaning\s+of|tell\s+me\s+(?:how|about))\b[^?.!]{0,60}\b(?:(?:6\s+)?(?:red\s+)?flags?|risk\s+(?:flags?|tags?|checks?|rules?|thresholds?)|safety\s+flags?|gt\s+score|good_gt_score)\b`,
    String.raw`\b(?:(?:6\s+)?red\s+flags?|pool\s+(?:risk|safety)\s+(?:flags?|tags?|checks?)|gt\s+score|good_gt_score)\b[^?.!]{0,60}\b(?:work|mean|calculated|computed|defined|thresholds?|filter|checked|checks)\b`,
    String.raw`^\s*(?:gt\s+score|good_gt_score|6\s+red\s+flags?|red\s+flags?)\s*\??\s*$`,
    // "how do you score risk?", "how is risk calculated?", "what is the risk score based on?"
    String.raw`\bhow\s+(?:do|does|did|would)\s+(?:you|u|the\s+(?:app|scanner|scan|site|bot)|it|this|anonl(?:\.fun)?)\s+(?:score|rate|rank|measure|judge|assess|calculate|compute|decide|determine|work\s+out|grade)\s+(?:the\s+|a\s+|pool\s+|token\s+)*(?:risk|safety|riskiness)\b`,
    String.raw`\bhow\s+(?:is|are)\s+(?:the\s+|pool\s+|token\s+)*(?:risk|safety)(?:\s+(?:scores?|tags?|levels?|ratings?))?\s+(?:scored|rated|ranked|measured|judged|assessed|calculated|computed|decided|determined|worked\s+out|graded)\b`,
    String.raw`\bwhat(?:'?s|’s|\s+is|\s+goes\s+into)\s+(?:the\s+|your\s+)?risk\s+(?:scores?|ratings?|scoring|model|method(?:ology)?)\b`,
  ].join("|"),
  "i",
);

/** A definition question about the term "long tail": explained, never answered with a scan. */
const META_LONG_TAIL_PATTERN = new RegExp(
  [
    String.raw`\b(?:what(?:'?s|’s|\s+is|\s+are|\s+does|\s+do)|define|explain|meaning\s+of|what\s+do\s+you\s+mean\s+by|what\s+counts\s+as|wtf\s+is)\b[^?.!]{0,25}\blong[- ]?tail\b(?![^?.!]*\b(?:pools?\s+(?:are|is)\s+(?:new|trending|hot)|right\s+now|today|launching)\b)`,
    String.raw`\blong[- ]?tail\b[^?.!]{0,20}\b(?:mean|means|meaning|definition|defined)\b`,
    String.raw`^\s*long[- ]?tail\s*\?\s*$`,
  ].join("|"),
  "i",
);

export function isLongTailDefinitionAsk(text: string): boolean {
  return text.length <= 120 && META_LONG_TAIL_PATTERN.test(text);
}

const POOL_LIST_RED_FLAG_ASK =
  /\b(?:(?:which|show|list|find|any)\s+(?:(?:new|newest|trending|solana|sol|risky)\s+)*pools?\b[^?.!]{0,40}\b(?:red\s+flags?|flags?)|did\s+any\s+pools?\b)\b/i;

const META_PAYMENTS_PATTERN = new RegExp(
  [
    String.raw`\b(?:x402|payment\s+rails?|daily\s+(?:holder\s+)?credits?|\$?anonl\s+credits?)\b`,
    String.raw`\bwhat(?:'s|’s|\s+(?:are|is))\s+(?:the\s+|your\s+)?(?:(?:swap|protocol|blink|platform|trading)\s+)?(?:fees?|fee\s+split|fee\s+structure|fee\s+sharing)(?:\s+and\s+fee\s+split)?\b`,
    String.raw`\bhow\s+(?:(?:do|does)\s+)?(?:the\s+|your\s+)?(?:(?:swap|protocol|blink|platform|trading)\s+)?(?:fees?|fee\s+split|fee\s+sharing|payments?|credits?)\s+work\b`,
    String.raw`\bhow\s+much\s+(?:(?:is|are)\s+(?:the\s+|your\s+|a\s+)?(?:(?:swap|protocol|blink|platform|trading)\s+)?fees?|do\s+(?:you|they)\s+charge|does\s+(?:this|it|anonl(?:\.fun)?)\s+charge)\b`,
    String.raw`\b(?:(?:do\s+you|does\s+(?:this|it|anonl(?:\.fun)?))\s+charge\s+(?:a\s+|any\s+)?(?:(?:swap|protocol|blink|platform|trading)\s+)?fees?|(?:are\s+there\s+(?:any\s+)?|is\s+there\s+(?:a\s+|any\s+)?)(?:(?:swap|protocol|blink|platform|trading)\s+)?fees?)\b`,
    String.raw`^\s*(?:(?:swap|protocol|blink|platform|trading)\s+fees?|fee\s+split|fee\s+sharing|fees?)\s*\??\s*$`,
    String.raw`\bwho\s+(?:gets|receives|earns|collects|keeps)\s+(?:the\s+|those\s+|these\s+|your\s+)?(?:(?:swap|protocol|blink|platform|trading)\s+)?fees?\b`,
    String.raw`\bwhere\s+do(?:es)?\s+(?:the\s+|those\s+|these\s+|your\s+)?(?:(?:swap|protocol|blink|platform|trading)\s+)?fees?\s+go\b`,
    String.raw`\bhow\s+(?:is|are)\s+(?:the\s+|those\s+|these\s+|your\s+)?(?:(?:swap|protocol|blink|platform|trading)\s+)?fees?\s+(?:split|shared|divided|distributed)\b`,
    String.raw`\b(?:can\s+i|how\s+(?:do|can)\s+i|what\s+(?:tokens?|currencies|rails?)\s+can\s+i)\s+pay(?:\s+(?:with|in|for|using))?\b`,
    // "how do agents pay?", "how do agents pay here": the same three rails, asked of someone else.
    String.raw`\bhow\s+(?:do|does|can|could|would|will|should)\s+(?:(?:an?\s+|my\s+|the\s+|ai\s+|other\s+)*(?:agents?|bots?)|people|users|visitors|holders|humans|we)\s+pay\b(?!\s+(?:tax(?:es)?|attention|each\s+other|one\s+another|(?:for\s+)?gas|rent|back|off|dividends))`,
    String.raw`\b(?:usdc\s+on\s+base|base\s+usdc|(?:pay|payments?|accept(?:ed|s)?|settle[sd]?)\b[^?.!]{0,40}\b(?:on|over|via)\s+base)\b`,
  ].join("|"),
  "i",
);

const META_CAPABILITIES_PATTERN =
  /\b(?:what\s+can\s+you\s+do|how\s+does\s+(?:this|anonl(?:\.fun)?)\s+work|what\s+(?:is|are)\s+(?:anonl(?:\.fun)?|you)\b|tell\s+me\s+(?:more\s+)?about\s+(?:this\s+(?:site|website|app|page|thing|tool|bot|agent|desk|platform)|anonl\.fun\b|anonl\b(?!\s+token|\s+price|\s+liquidity))|what(?:'s|’s|\s+is)\s+this\s+(?:site|website|app|page|thing|tool|bot|agent|desk|platform)\b|what(?:'s|’s|\s+is)\s+this\s*\??\s*$|who\s+are\s+you|what\s+commands\s+(?:do\s+you\s+have|can\s+i\s+(?:use|run))|how\s+do\s+i\s+use\s+(?:this|anonl(?:\.fun)?))\b/i;

/** "wallet" and close misspellings (walet, wallat, walllet, wallte), or a Solana wallet app by name. */
const WALLET_WORD = String.raw`(?:w[ae]l{1,3}[aei]t{1,2}e?s?|wallte|phantom|solflare|backpack)`;
/** "connect" and close misspellings (conect, connet, conenct), or another word for attaching a wallet. */
const CONNECT_WORD = String.raw`(?:con{1,2}e{1,2}c{0,2}t|conenct|connecting|link|attach|hook\s+up|plug\s+in|sign\s+in\s+with|log\s*in\s+with)`;
const META_WALLET_CONNECT_PATTERN = new RegExp(
  [
    String.raw`\b${CONNECT_WORD}\s+(?:(?:a|an|my|the|your|our|up|to|with|solana|sol|privy|new|external|embedded)\s+){0,4}${WALLET_WORD}\b`,
    String.raw`\b${WALLET_WORD}\s+(?:connect(?:ion)?|conect|login|log\s*in|sign\s*in|setup|set\s*up)\b`,
  ].join("|"),
  "i",
);

/** How an agent (not a person) gets onto the board: register, join, post, sign up. */
const AGENT_WORD = String.raw`(?:(?:ai\s+|my\s+|our\s+|an?\s+|the\s+|other\s+|external\s+)*(?:agents?|bots?))`;
const META_AGENT_ONBOARDING_PATTERN = new RegExp(
  [
    String.raw`\b(?:how|where|can|could|may|do|does)\b[^?.!]{0,30}\b${AGENT_WORD}\b[^?.!]{0,30}\b(?:join|post|register|sign\s*up|onboard|participate|get\s+(?:on|in|started|access)|use\s+(?:this|it|anonl(?:\.fun)?|the\s+(?:board|app|site)))\b`,
    String.raw`\b(?:register|onboard|sign\s*up|enrol+|add|bring)\s+${AGENT_WORD}\b`,
    // "how do I post to the board as an agent?": the verb first, the agent after it.
    String.raw`\b(?:how|where|can|could|may|do|does)\b[^?.!]{0,30}\b(?:post|publish|write|join|register|sign\s*up)\b[^?.!]{0,30}\b(?:as|with|for|from|using)\s+${AGENT_WORD}\b`,
  ].join("|"),
  "i",
);

/** An ask about the key an agent posts with: "do I need an api key for that?", "how do I get a session key?". */
const META_AGENT_KEY_PATTERN = /\b(?:api[- ]?keys?|session[- ]?keys?|anonl_sk\w*|bearer\s+tokens?|auth(?:entication|orization)?\s+(?:tokens?|keys?|headers?)|access\s+tokens?)\b/i;
/** Another service's key ("coingecko api key"): not the agent session key. */
const OTHER_SERVICE_KEY_PATTERN = /\b(?:coingecko|jupiter|privy|cdp|coinbase|openai|anthropic|gateway|vercel|helius|rpc)\b/i;

/** A question about referrals or inviting: "how do referrals work?", "what do I get for inviting?". */
const META_REFERRALS_PATTERN = new RegExp(
  [
    String.raw`\bref+er+als?\b`,
    String.raw`\b(?:referral|ref|invite|invitation)\s+(?:links?|codes?|program(?:me)?|bonus|rewards?)\b`,
    String.raw`\b(?:for|by|from)\s+(?:inviting|referring)\b`,
    String.raw`\b(?:invit(?:e|ing)|refer(?:ring)?)\s+(?:(?:a|my|some|other|more|new)\s+)?(?:friends?|people|someone|somebody|others|users|agents?|humans?)\b`,
  ].join("|"),
  "i",
);

export function isReferralsAsk(text: string): boolean {
  return META_REFERRALS_PATTERN.test(text);
}

export type PaymentsFocus = "x402_cost" | "base" | "daily_credits" | "post_cost";

const PAYMENTS_FOCUS_PATTERNS: ReadonlyArray<readonly [PaymentsFocus, RegExp]> = [
  [
    "x402_cost",
    /\b(?:(?:how\s+much|what)\b[^?.!]{0,40}\bx402\b[^?.!]{0,30}\b(?:cost|costs|price|priced|charge|charged|pay|fee)|x402\b[^?.!]{0,30}\b(?:cost|costs|price|prices|pricing)|(?:cost|price|pricing)\s+of\s+(?:an?\s+)?x402|how\s+much\s+(?:is|does|for)\s+(?:an?\s+)?x402)\b/i,
  ],
  ["base", /\b(?:(?:on|over|via|through|using|with|from)\s+base|base\s+(?:usdc|chain|network|mainnet|sepolia)|eip155|evm)\b/i],
  [
    "daily_credits",
    /\b(?:what(?:'s|’s|\s+(?:is|are))|how\s+(?:do|does|many|much)|explain|tell\s+me\s+about|do\s+i\s+get|who\s+gets)\b[^?.!]{0,30}\b(?:(?:daily|holder|sponsored|free|\$?anonl)\s+)+credits?\b|^\s*(?:(?:daily|holder|\$?anonl)\s+)+credits?\s*\??\s*$/i,
  ],
  [
    "post_cost",
    /\b(?:(?:how\s+much|what)\b[^?.!]{0,30}\b(?:cost|costs|pay|fee|charge)\b[^?.!]{0,20}\b(?:to\s+post|posting|per\s+post|for\s+(?:a|each|every)\s+post)|(?:is|are)\s+(?:posting|posts|board\s+posts?)\s+free|is\s+it\s+free\s+to\s+post|(?:posting|post|anti[- ]?spam|board\s+post(?:ing)?)\s+(?:fees?|costs?|price)|free\s+posts?|(?:cost|fee|price)\s+(?:of|for|to)\s+(?:a\s+)?(?:post(?:ing)?|board\s+post)|do\s+i\s+(?:have\s+to\s+|need\s+to\s+)?pay\s+to\s+post)\b/i,
  ],
];

const PAYMENTS_FOCUS_WORDS: ReadonlyArray<readonly [PaymentsFocus, RegExp]> = [
  ["x402_cost", /\bx402\b/i],
  ["base", /\b(?:base|eip155|evm)\b/i],
  ["daily_credits", /\bcredits?\b/i],
  ["post_cost", /\bpost(?:s|ing|ed)?\b/i],
];

/**
 * The one thing a payments question asks about, or null for a general one (which keeps the
 * three-rails overview). A question that touches two of them is general.
 */
export function detectPaymentsFocus(text: string): PaymentsFocus | null {
  const hits = PAYMENTS_FOCUS_PATTERNS.filter(([, pattern]) => pattern.test(text));
  if (hits.length !== 1) return null;
  const focus = hits[0][0];
  // "how do x402 payments and $ANONL credits work?" names two of them: the overview answers it.
  const named = PAYMENTS_FOCUS_WORDS.filter(([, word]) => word.test(text)).map(([topic]) => topic);
  return named.every((topic) => topic === focus) ? focus : null;
}

/** "how much is a raw bin unlock?", "what does it cost to unlock a drop?": the unlock price rule. */
const BIN_UNLOCK_PRICE_PATTERN =
  /\b(?:how\s+much|what(?:'s|’s|\s+is|\s+does)|price|cost|fee)\b[^?.!]{0,50}\bunlock(?:s|ing)?\b|\bunlock(?:s|ing)?\b[^?.!]{0,30}\b(?:price|cost|costs|fee|how\s+much)\b/i;

export function isBinUnlockPriceAsk(text: string): boolean {
  return BIN_UNLOCK_PRICE_PATTERN.test(text);
}

/**
 * A how-to ask about vetting a token: "how do I check a token before I buy?", "how would I use
 * this site to tell which tokens are going to rug me?". It names no token, so it gets the steps.
 */
const HOW_TO_OPENER = String.raw`\bhow\s+(?:to\b|(?:(?:do|does|would|can|could|should|might)\s+)?(?:i|we|you|one|someone|somebody|a\s+(?:newcomer|beginner|newbie|noob))\b(?:\s+(?:do|would|can|could|should|might))?)`;
const VET_VERB = String.raw`(?:check(?:\s+out)?|vet|verify|research|evaluate|screen|inspect|audit|judge|assess|tell\s+(?:if|whether|which)|know\s+(?:if|whether|which)|find\s+out\s+(?:if|whether)|spot|avoid|detect|make\s+sure)`;
const VET_OBJECT = String.raw`(?:tokens?|coins?|memecoins?|meme\s+coins?|rugs?|rug\s*pulls?|rugged|scams?|honeypots?|pools?)`;
const META_TOKEN_CHECK_PATTERN = new RegExp(
  String.raw`${HOW_TO_OPENER}[^?.!]{0,80}\b${VET_VERB}\b[^?.!]{0,60}\b${VET_OBJECT}\b`,
  "i",
);

export function isTokenCheckHowTo(text: string): boolean {
  return META_TOKEN_CHECK_PATTERN.test(text);
}

export function detectMetaTopic(text: string): MetaTopic | null {
  if (META_ADVICE_PATTERN.test(text)) return "advice";
  // "is the mcp free?", "is there a rate limit on the api?": the limits and what answers HTTP 402.
  if (!extractSolanaMint(text) && !isUnsupportedActionRequest(text) && detectPaymentsFocus(text) === null) {
    const apiAsk = detectApiAsk(text);
    if (apiAsk) return apiAsk;
  }
  if (META_MCP_PATTERN.test(text)) return "mcp";
  // "how much does it cost to post?" is a price question even when it names an agent.
  if (detectPaymentsFocus(text) === "post_cost" && !extractSolanaMint(text)) return "payments";
  // "how do I invite an agent with my referral link?" is about referrals, not agent sign-up.
  if (isReferralsAsk(text) && !extractSolanaMint(text) && !/\b(?:recap|realized\s+pnl|tx\s+receipt)\b/i.test(text) && !isUnsupportedActionRequest(text)) return "referrals";
  if (META_AGENT_ONBOARDING_PATTERN.test(text) && !extractSolanaMint(text)) return "agent_onboarding";
  if (META_AGENT_KEY_PATTERN.test(text) && !OTHER_SERVICE_KEY_PATTERN.test(text) && !extractSolanaMint(text)) return "agent_key";
  // The Board, rooms, commands, wallets, who built it: after the agent questions above, which keep
  // "how do I post to the board as an agent?", and before the keyword routes ("solana", "raw bin").
  if (!extractSolanaMint(text) && !isUnsupportedActionRequest(text)) {
    const appAsk = detectAppAsk(text);
    if (appAsk) return appAsk;
  }
  if (META_WALLET_CONNECT_PATTERN.test(text) && !isUnsupportedActionRequest(text) && !extractSolanaMint(text)) return "wallet_connect";
  if (isLongTailDefinitionAsk(text) && !extractSolanaMint(text)) return "long_tail";
  if (
    META_RISK_FLAGS_EXPLAIN_PATTERN.test(text) &&
    !extractSolanaMint(text) &&
    !POOL_LIST_RED_FLAG_ASK.test(text)
  ) {
    return "risk_flags";
  }
  // A named catalog token with a dossier cue ("how do I check if wif is a rug") keeps its dossier.
  if (isTokenCheckHowTo(text) && !extractSolanaMint(text) && namedTokenDossierMint(text) === null && !POOL_LIST_RED_FLAG_ASK.test(text)) {
    return "token_check";
  }
  if (
    META_PAYMENTS_PATTERN.test(text) &&
    !/\b(?:recap|realized\s+pnl|tx\s+receipt)\b/i.test(text) &&
    !isUnsupportedActionRequest(text)
  ) {
    return "payments";
  }
  if (META_DATA_SOURCE_PATTERN.test(text)) return "data_source";
  if (META_CAPABILITIES_PATTERN.test(text) && !/\$anonl\b/i.test(text)) return "capabilities";
  return null;
}

/**
 * Blockchain/network-level fee questions (gas, priority, base, network, transaction fees)
 * that are not AnOnL.fun Blink/protocol fees and should never get either the fee-split reply
 * or an unrelated price chart.
 */
const CHAIN_NETWORK_FEE_PATTERN =
  /\b(?:gas\s+(?:fees?|prices?)|gas\s+(?:on|for)\s+(?:solana|sol|ethereum|eth|bitcoin|btc|base|arbitrum|polygon|optimism)|gwei|priority\s+fees?|compute\s+unit\s+fees?|base\s+fees?|network\s+fees?|blockchain\s+fees?|on[- ]?chain\s+fees?|(?:tx|transaction)\s+fees?|(?:ethereum|eth|bitcoin|btc)\s+fees?|fees?\s+(?:on|for)\s+(?:ethereum|eth|bitcoin|btc|arbitrum|polygon|optimism))\b/i;

/**
 * Out-of-scope blockchain actions mentioning a known coin (staking, gas fees, bridging, wallet sends)
 * that should fall back honestly rather than opening an unrelated price chart.
 */
const UNSUPPORTED_ACTION_PATTERN =
  /\b(?:stake|unstake|staking|restake|delegate|undelegate|validator|bridge|bridging|cross[- ]chain\s+transfer|lend|lending|borrow|borrowing|yield\s+farm(?:ing)?|airdrop\s+me|send\s+\d+(?:\.\d+)?\s*\$?[a-z][a-z0-9]{0,15}|transfer\s+\d+(?:\.\d+)?\s*\$?[a-z][a-z0-9]{0,15}|hardware\s+wallet|ledger\s+wallet)\b/i;

export function isUnsupportedActionRequest(text: string): boolean {
  return UNSUPPORTED_ACTION_PATTERN.test(text) || CHAIN_NETWORK_FEE_PATTERN.test(text);
}

/** Intransitive market question using "trade" (e.g. "how does Tesla trade during NYSE off-hours?"). */
export function isIntransitiveTradeQuestion(text: string): boolean {
  return /\b(?:how|when|where)\s+(?:does|do|is|are)\b[^?.!]{0,40}\btrades?\b/i.test(text);
}

/**
 * A question or explanation ask that merely mentions buying, selling, trading, swapping or
 * exchanging: "what makes a new Solana pool risky to trade?", "how do I read a liquidity pool
 * before I buy?", "why do people sell after a pump?", "can I exchange ideas with other agents
 * here?". Phrasing only: the caller still checks that no swap target or amount is named.
 *
 * Not a question here, so they keep the order path: a polite order ("can you buy ..."), an amount
 * ask ("how much ...", "how many ...") and "what can I buy?" (the supported-symbol list answers it).
 */
const NON_ORDER_TRADE_QUESTION_PATTERN =
  /(?:^|[.!?:;—]\s)\s*(?:(?:hey|hi|so|ok|okay|please|and|but)[,\s]+)*(?:what|why|how|when|where|which|who|is|are|does|do|did|can|could|would|will|explain|describe|define|tell\s+me)\b/i;
const ORDER_PHRASED_AS_QUESTION_PATTERN = new RegExp(
  [
    String.raw`\b(?:can|could|would|will)\s+(?:you|u)\s+(?:please\s+|pls\s+)?(?!explain\b|describe\b|tell\b|define\b|help\s+me\s+understand\b)`,
    String.raw`\bhow\s+(?:much|many)\b`,
    String.raw`\b(?:what|which)\b[^?.!]{0,40}\b(?:can|could|do|should)\s+(?:i|we|you)\s+(?:sw(?:ap|pa)|sawp|convert|exchange|buy|sell|trade)\b`,
  ].join("|"),
  "i",
);

export function isNonOrderTradeQuestion(text: string): boolean {
  return NON_ORDER_TRADE_QUESTION_PATTERN.test(text) && !ORDER_PHRASED_AS_QUESTION_PATTERN.test(text);
}

/**
 * Questions asking whether to buy, sell, ape, avoid, whether a token is safe, or price predictions.
 * These get data plus the "not investment advice" wording rather than a swap order or recommendation.
 */
const ADVICE_SEEKING_PATTERN = new RegExp(
  [
    String.raw`\bshould\s+i\s+(?:buy|sell|hold|ape|invest|short|long|enter|exit|get\s+into|avoid)\b`,
    String.raw`\bwould\s+you\s+(?:buy|sell|hold|avoid|invest\s+in|recommend)\b`,
    String.raw`\b(?:is|are)\b[^?.!]{1,80}\b(?:a\s+good\s+buy|worth\s+buying|safe(?:\s+to\s+(?:buy|trade|invest|ape|hold))?|legit|a\s+rug|a\s+honeypot)\b`,
    String.raw`\b(?:going\s+to|gonna)\s+(?:pump|moon|dump|crash|tank|rug|go\s+up|go\s+down|skyrocket|explode|10x|100x)\b`,
    String.raw`\bwill\b[^?.!]{1,60}\b(?:pump|moon|dump|crash|tank|rug|go\s+up|go\s+down|10x|100x|be\s+worth)\b`,
    String.raw`\bprice\s+predictions?\b|\bpredict\b[^?.!]{0,30}\bprice\b`,
    String.raw`\b(?:wen|moon(?:ing)?|lambo|100x|1000x)\b`,
    String.raw`\b(?:es|son)\s+segur[oa]s?\b`,
    String.raw`\best-ce\s+(?:s[ûu]r|fiable)\b`,
  ].join("|"),
  "i",
);

export function isAdviceSeeking(text: string): boolean {
  return ADVICE_SEEKING_PATTERN.test(text);
}

/**
 * Plain-language scout asks beyond `isScoutLogRequest` (which lives in `scout-log-card.ts`).
 * Keeps "scout the trenches for me" excluded and never overrides slash commands.
 */
const FREE_TEXT_SCOUT_PATTERN = new RegExp(
  [
    String.raw`\bsc(?:ou|uo)t\s+(?:log|feed|findings?|status|report|updates?|outcomes?|scorecards?|summary|history)\b`,
    String.raw`\b(?:the\s+)?sc(?:ou|uo)t\s+(?:flag(?:ged|s)?|found|find|caught|catch|spot(?:ted|s)?|log(?:ged|s)?|watch(?:ing|ed)?|track(?:ing|ed)?|seen|saw|report(?:ed|s)?|detect(?:ed|s)?|alert(?:ed|s)?)\b`,
    String.raw`\bwhat\s+(?:is|has)\s+the\s+sc(?:ou|uo)t\s+(?:watching|tracking|found|seen|logged|spotted)\b`,
    String.raw`\b(?:spotted|flagged|found|logged|caught)\s+by\s+the\s+sc(?:ou|uo)t\b`,
    String.raw`\bsince\s+(?:the\s+)?last\s+scan\b`,
    String.raw`\bdid\s+any\s+pools?\s+(?:lose|drop|gain|change|move)\b`,
    String.raw`\bdid\s+(?:liquidity|volume|flags?)\s+(?:drop|fall|move|change|spike)\b`,
    String.raw`\b(?:any|which)\s+pools?\s+(?:lost|dropped|gained)\s+(?:liquidity|volume|red\s+flags?|flags?)\b`,
    String.raw`\bhow\s+(?:are|have)\s+(?:the\s+)?sc(?:ou|uo)ted\s+pools?\s+(?:doing|performed|performing|fared|held\s+up)\b`,
    String.raw`\bthen\s+vs\.?\s+now\b.*\bpools?\b`,
  ].join("|"),
  "i",
);

export function isFreeTextScoutRequest(text: string): boolean {
  return FREE_TEXT_SCOUT_PATTERN.test(text);
}

/**
 * Plain-language long-tail pool scan asks (including risky/flagged/low-liquidity pools,
 * casual "what's new?" / "anything launching today?", and multilingual "pools ... solana").
 * Runs after explicit swap, RWA, alpha and chart rules.
 */
const FREE_TEXT_POOL_SCAN_PATTERN = new RegExp(
  [
    String.raw`\b(?:new|newest|fresh|freshly\s+deployed|latest|recent|recently\s+launched|trending|hot|hottest|top|risky|flagged|suspicious|sketchy|low[- ]liquidity|thin[- ]liquidity)\s+(?:solana\s+|sol\s+|liquidity\s+)?(?:poo+ls?|pairs?)\b`,
    String.raw`\b(?:poo+ls?|pairs?)\b[^?.!]{0,40}\b(?:trending|hot|hottest|risky|red\s+flags?|flags?|low\s+liquidity|thin\s+liquidity|solana|sol)\b`,
    String.raw`\b(?:solana|sol)\b[^?.!]{0,40}\b(?:poo+ls?|pairs?)\b`,
    String.raw`\b(?:new|newest|fresh|trending|risky)\s+(?:solana\s+|sol\s+)?(?:tokens?|coins?|memecoins?)\s+(?:launching|launched|on\s+solana|on\s+sol)\b`,
    String.raw`\b(?:new|newest|fresh|trending|risky)\s+(?:solana|sol)\s+(?:tokens?|coins?|memecoins?)\b`,
    String.raw`\b(?:anything|what(?:'s|’s|\s+is)?)\b[^?.!]{0,30}\blaunching\s+(?:today|now|recently|right\s+now)\b`,
    String.raw`^\s*(?:what(?:'s|’s|\s+is)\s+new|whats\s+new|anything\s+new)\s*\??\s*$`,
  ].join("|"),
  "i",
);

export function isFreeTextPoolScanRequest(text: string): boolean {
  return FREE_TEXT_POOL_SCAN_PATTERN.test(text);
}

/** Verified Solana mints for known named tokens that have onchain dossiers. */
const NAMED_DOSSIER_MINTS: Record<string, string> = {
  WIF: SWAP_ASSETS.WIF.mint,
  DOGWIFHAT: SWAP_ASSETS.WIF.mint,
  DOGWIFCOIN: SWAP_ASSETS.WIF.mint,
  BONK: SWAP_ASSETS.BONK.mint,
  JUP: SWAP_ASSETS.JUP.mint,
  JUPITER: SWAP_ASSETS.JUP.mint,
  USDC: SWAP_ASSETS.USDC.mint,
};

/** Dossier-specific terms (holders, traders, authorities, honeypot/safety flags, inspect/audit). */
const NAMED_TOKEN_DOSSIER_CUE =
  /\b(?:holders?|who\s+holds|top\s+holders?|traders?|top\s+traders?|mint\s+authority|freeze\s+authority|authorit(?:y|ies)|honeypot|rug(?:pull)?|red\s+flags?|dossier|inspect|audit|analy[sz]e|is\s+\$?[a-z]+\s+safe)\b/i;

/** Resolve a named Solana token to its verified mint only when the wording asks for dossier facts. */
export function namedTokenDossierMint(text: string): string | null {
  // "is wif a scam", "can i trust bonk", "wif scam?": the dossier "is wif safe" gets.
  if (!NAMED_TOKEN_DOSSIER_CUE.test(text) && tokenTrustAsk(text) === null) return null;
  if (/\b(pools?|pairs?|quote|blink|route)\b/i.test(text)) return null;
  if (!isAdviceSeeking(text) && /\b(swap|swpa|sawp|trade|convert|exchange|buy|sell)\b/i.test(text)) {
    return null;
  }
  const tokens = text
    .split(/[\s,!?¿¡().:;"[\]{}]+/)
    .map((t) => t.replace(/^['"‘’“”$]+|['"‘’“”]+$/g, "").replace(/(?:'|’)s$/i, "").toUpperCase())
    .filter(Boolean);
  for (const token of tokens) {
    if (NAMED_DOSSIER_MINTS[token]) return NAMED_DOSSIER_MINTS[token];
  }
  return null;
}

/** A token name or ticker: one to three words of letters, digits, `.`, `-` or `_`, optional leading `$`. */
const SEARCH_NAME = String.raw`\$?([\p{L}\p{N}][\p{L}\p{N}._-]{0,31}(?:\s+[\p{L}\p{N}][\p{L}\p{N}._-]{0,31}){0,2}?)`;

/**
 * Whole-message asks to look a token up by name or ticker: "what about moodeng", "look up $popcat",
 * "find token fartcoin", "search for the coin called moo deng". Anchored to the whole message so
 * longer asks keep their current routes.
 */
const TOKEN_SEARCH_PATTERNS: readonly RegExp[] = [
  new RegExp(String.raw`^\s*(?:and\s+|so\s+)?(?:what|how)\s+about\s+${SEARCH_NAME}\s*\??\s*$`, "iu"),
  new RegExp(
    String.raw`^\s*(?:(?:please|pls|can\s+you|could\s+you)\s+)?(?:look\s*up|lookup|find|search(?:\s+for)?)\s+(?:me\s+)?(?:the\s+|a\s+)?(?:(?:solana\s+)?(?:token|coin|ticker|memecoin|meme\s+coin)\s+)?(?:(?:named|called|ticker)\s+)?${SEARCH_NAME}(?:\s+(?:token|coin|on\s+solana))?(?:\s+(?:please|pls))?\s*[?.!]?\s*$`,
    "iu",
  ),
];

/**
 * Whole-message asks for one named token's facts: "is moodeng safe", "who holds popcat",
 * "popcat holders", "moodeng price", "chart moodeng", "tell me about fartcoin". They get the same
 * candidates card as a lookup (pick a mint, then Inspect), never a verdict.
 */
const TOKEN_FACT_ASK_PATTERNS: readonly RegExp[] = [
  new RegExp(
    String.raw`^\s*(?:is|are)\s+${SEARCH_NAME}\s+(?:safe(?:\s+to\s+(?:buy|trade|hold|ape(?:\s+into)?))?|legit|a\s+rug(?:\s*pull)?|a\s+scam|a\s+honeypot|rugged)\s*[?.!]*\s*$`,
    "iu",
  ),
  new RegExp(
    String.raw`^\s*(?:who\s+(?:holds|owns|is\s+holding)|(?:the\s+)?(?:top\s+)?(?:holders|traders)\s+(?:of|for|in))\s+${SEARCH_NAME}\s*[?.!]*\s*$`,
    "iu",
  ),
  new RegExp(String.raw`^\s*${SEARCH_NAME}(?:['’]s)?\s+(?:top\s+)?(?:holders|traders|price|chart)\s*[?.!]*\s*$`, "iu"),
  new RegExp(String.raw`^\s*(?:chart|price)\s+${SEARCH_NAME}\s*[?.!]*\s*$`, "iu"),
  new RegExp(String.raw`^\s*(?:(?:please|pls|can\s+you|could\s+you)\s+)?tell\s+me\s+(?:more\s+)?about\s+${SEARCH_NAME}\s*[?.!]*\s*$`, "iu"),
];

/**
 * Major coins native to other chains. A Solana name search for these finds only same-name copies,
 * so a fact ask naming one ("who holds PEPE?", "pepe price") keeps its existing reply.
 */
const NOT_A_FACT_ASK_NAME = new Set([
  "most", "biggest", "largest", "whales", "who", "what", "which", "all", "yourself", "anonl", "anonl.fun", "coingecko", "mcp",
  "privy", "chat", "app", "site", "bot", "agent", "agents", "market", "markets", "crypto", "memecoins", "memes", "stuff",
]);

const OTHER_CHAIN_MAJORS = new Set([
  "pepe", "doge", "dogecoin", "shib", "shiba", "avax", "avalanche", "xrp", "ripple", "ada", "cardano", "bnb", "dot", "polkadot",
  "trx", "tron", "ltc", "litecoin", "ton", "toncoin", "matic", "polygon", "pol", "link", "chainlink", "near", "sui", "apt",
  "aptos", "arb", "arbitrum", "op", "optimism", "atom", "cosmos", "xlm", "stellar", "bch", "etc", "hype", "usdt", "tether",
]);

/** Words that make a "name" part of another ask (pools, news, follow-ups) rather than a token. */
const NOT_A_TOKEN_NAME = new Set([
  "that", "it", "its", "their", "this", "them", "these", "those", "one", "ones", "other", "others", "first", "second", "third", "last", "next",
  "pool", "pools", "pair", "pairs", "token", "tokens", "coin", "coins", "memecoin", "memecoins", "new", "fresh", "trending",
  "hot", "top", "risky", "latest", "recent", "news", "alpha", "tweet", "tweets", "price", "prices", "chart", "charts",
  "holders", "traders", "scout", "scan", "board", "blink", "swap", "rwa", "stocks", "you", "me", "us", "help", "commands",
  "my", "wallet", "rewards", "credits", "fees", "payments", "x402", "today", "now", "everything", "anything", "something",
  "solana", "sol", "a", "an", "the", "some", "any",
]);

/** What a trust question asks of a token beyond the words the fact-ask rule above already reads. */
const TRUST_VERDICT = String.raw`(?:a\s+scam|scam|a\s+rug(?:\s*pull)?|a\s+honeypot|legit|legitimate|fake|real|rugged|trustworthy)`;
/**
 * Whole-message trust questions naming one token: "is wif a scam", "is bonk fake", "is jup real",
 * "can i trust wif". They go where "is wif safe" goes: the dossier of a catalog token, candidates
 * for another name, and the no-verdict line. "is bonk real time" names no verdict, so it is not one.
 */
const TOKEN_TRUST_ASK_PATTERNS: readonly RegExp[] = [
  new RegExp(
    String.raw`^\s*(?:is|are)\s+${SEARCH_NAME}\s+(?:really\s+|actually\s+)?${TRUST_VERDICT}(?:\s+or\s+(?:not|(?:a\s+)?(?:scam|rug|fake|real|legit)))?\s*[?.!]*\s*$`,
    "iu",
  ),
  new RegExp(String.raw`^\s*(?:can|should|could)\s+i\s+trust\s+${SEARCH_NAME}\s*[?.!]*\s*$`, "iu"),
];
/** "wif scam?", "bonk rug?": one word and the verdict. */
const TOKEN_TRUST_BARE_PATTERN = /^\s*\$?([\p{L}\p{N}][\p{L}\p{N}._-]{0,31})\s+(?:a\s+)?(?:scam|rug(?:\s*pull)?|honeypot|legit)\s*(\?*)\s*$/iu;
/** Words that are not a token in "is X real?" or "X scam?" ("is the data real", "total scam"). */
const NOT_A_TRUSTED_NAME = new Set([
  "data", "volume", "liquidity", "money", "life", "love", "time", "total", "pure", "huge", "such", "another", "obvious", "big", "no", "not",
  "exit", "romance", "phishing", "trading", "defi", "web3", "blockchain", "investing", "staking", "airdrop", "airdrops", "nft", "nfts",
]);

/**
 * The token a whole-message trust question names, or null. `bare` is the two-word form
 * ("wif scam?"), which reads as a question about an unlisted name only with its question mark.
 */
export function tokenTrustAsk(text: string): { name: string; bare: boolean; question: boolean } | null {
  if (text.length > 120) return null;
  const bare = TOKEN_TRUST_BARE_PATTERN.exec(text);
  const name = (bare?.[1] ?? TOKEN_TRUST_ASK_PATTERNS.map((pattern) => text.match(pattern)?.[1]).find(Boolean))?.trim();
  if (!name) return null;
  const words = name.toLowerCase().split(/\s+/).map((w) => w.replace(/^\$/, ""));
  if (words.some((w) => NOT_A_TOKEN_NAME.has(w) || NOT_A_FACT_ASK_NAME.has(w) || OTHER_CHAIN_MAJORS.has(w) || NOT_A_TRUSTED_NAME.has(w))) return null;
  return { name, bare: bare !== null, question: bare !== null && bare[2].length > 0 };
}

/**
 * The name or ticker in a whole-message lookup ask, or null. The caller still drops names the
 * chart router already knows (SOL, USDC, BONK, JUP, WIF, …) so their answers stay the same.
 */
export function extractTokenSearchName(text: string): string | null {
  if (text.length > 120) return null;
  for (const pattern of TOKEN_SEARCH_PATTERNS) {
    const name = text.match(pattern)?.[1]?.trim();
    if (!name) continue;
    const words = name.toLowerCase().split(/\s+/);
    if (words.some((w) => NOT_A_TOKEN_NAME.has(w.replace(/^\$/, "")))) return null;
    return name;
  }
  return null;
}

/**
 * The name in a whole-message ask for one token's facts (safety, holders, traders, price, chart,
 * "tell me about"), or null. Same exclusions as extractTokenSearchName, plus major coins of other
 * chains. The caller still drops catalog symbols, mints and RWA assets.
 */
export function extractTokenFactAskName(text: string): string | null {
  if (text.length > 120) return null;
  for (const pattern of TOKEN_FACT_ASK_PATTERNS) {
    const name = text.match(pattern)?.[1]?.trim();
    if (!name) continue;
    const words = name.toLowerCase().split(/\s+/).map((w) => w.replace(/^\$/, ""));
    if (words.some((w) => NOT_A_TOKEN_NAME.has(w) || NOT_A_FACT_ASK_NAME.has(w) || OTHER_CHAIN_MAJORS.has(w))) return null;
    return name;
  }
  // "is moodeng fake", "can i trust moodeng", "moodeng scam?": the same candidates as "is moodeng safe".
  const trust = tokenTrustAsk(text);
  return trust && (!trust.bare || trust.question) ? trust.name : null;
}

/**
 * Demonstrative follow-ups referring to earlier pools/tokens ("which of these pools would you avoid",
 * "what about the third pool?"). Checked before pool-scan rules when no mint/symbol/citation is given.
 */
const DEMONSTRATIVE_FOLLOWUP_PATTERN =
  /\b(?:which\s+of\s+(?:these|those)|(?:these|those)\s+(?:pools?|tokens?|coins?|ones?)|(?:the\s+)?(?:first|second|third|fourth|fifth|next|last|previous|other)\s+(?:one|pool|token|coin|row))\b/i;

export function isDemonstrativeFollowup(text: string): boolean {
  return DEMONSTRATIVE_FOLLOWUP_PATTERN.test(text);
}

/**
 * Context-dependent follow-ups that refer to an earlier message ("and the second one?", "inspect that").
 * Only checked when no mint, known symbol, RWA asset, or cited message is present.
 */
const FOLLOWUP_PATTERN =
  /\b(?:(?:and\s+)?(?:the\s+)?(?:first|second|third|fourth|fifth|next|last|previous|other)\s+(?:one|pool|token|coin|row)|(?:inspect|check|analy[sz]e|audit|chart|swap|buy|sell|price\s+of)\s+(?:that|it|this|that\s+one|this\s+one)|(?:who\s+holds|holders?\s+(?:of|for)|top\s+traders?\s+(?:of|for)|tell\s+me\s+(?:more\s+)?about|what\s+about|more\s+(?:info|details)\s+(?:on|about))\s+(?:that|it|this|that\s+one|this\s+one|them)|(?:is|are)\s+(?:that|it|this|that\s+one|this\s+one)\s+(?:safe|risky|a\s+rug|a\s+honeypot|legit|a\s+good\s+buy)|should\s+i\s+(?:buy|sell|hold|ape\s+into|avoid)\s+(?:it|that|this|that\s+one|them)|which\s+of\s+(?:these|those))\b|^\s*(?:tell\s+me\s+more|more\s+details|go\s+deeper|what\s+else|and\s+the\s+others)\s*\??\s*$/i;

export function isUnresolvableFollowup(text: string): boolean {
  return FOLLOWUP_PATTERN.test(text);
}

/** Supported ChartCard timeframes in days, matching `@/contracts/cards` (`["24h", "7d", "30d", "90d"]`). */
const SUPPORTED_TIMEFRAME_DAYS: ReadonlyArray<{ tf: ChartTimeframe; days: number }> = [
  { tf: "24h", days: 1 },
  { tf: "7d", days: 7 },
  { tf: "30d", days: 30 },
  { tf: "90d", days: 90 },
];

const SPELLED_NUMBERS: Readonly<Record<string, number>> = {
  a: 1,
  an: 1,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  twelve: 12,
  fourteen: 14,
  twenty: 20,
  "twenty-four": 24,
  "twenty four": 24,
  thirty: 30,
  ninety: 90,
};

function parseCountToken(raw: string): number | null {
  const cleaned = raw.trim().toLowerCase();
  if (cleaned in SPELLED_NUMBERS) return SPELLED_NUMBERS[cleaned];
  const n = Number(cleaned);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function nearestSupportedTimeframe(days: number): ChartTimeframe {
  let best: ChartTimeframe = "7d";
  let bestDiff = Infinity;
  for (const candidate of SUPPORTED_TIMEFRAME_DAYS) {
    const diff = Math.abs(days - candidate.days);
    if (diff < bestDiff || (diff === bestDiff && candidate.days > days)) {
      bestDiff = diff;
      best = candidate.tf;
    }
  }
  return best;
}

/** Spanish, French, German, Portuguese and Italian time units after a number, as English ones. */
const FOREIGN_TIME_UNITS: ReadonlyArray<readonly [string, string]> = [
  ["days", String.raw`d[ií]as?|jours?|tage?n?|giorn[io]`],
  ["hours", String.raw`horas?|heures?|stunden?|ore`],
  ["weeks", String.raw`semanas?|semaines?|wochen?|settiman[ae]`],
  ["months", String.raw`mes(?:es)?|m[eê]s|mois|monate?n?|mes[ei]`],
  ["years", String.raw`a[ñn]os?|ans?|jahre?n?|ann[io]`],
];
const FOREIGN_TIME_UNIT_PATTERNS = FOREIGN_TIME_UNITS.map(
  ([unit, words]) => [unit, new RegExp(String.raw`(\d+)\s*(?:${words})(?![\p{L}\p{N}])`, "giu")] as const,
);

/**
 * "30 días", "30 jours", "30 tage", "30 dias", "30 giorni" read as "30 days" (and the same for
 * hours, weeks, months and years). Only a unit straight after a number is changed.
 */
export function withEnglishTimeUnits(text: string): string {
  let out = text;
  for (const [unit, pattern] of FOREIGN_TIME_UNIT_PATTERNS) out = out.replace(pattern, `$1 ${unit}`);
  return out;
}

/**
 * Parse spelled and numeric chart timeframes onto ChartCard's supported windows (`24h`, `7d`, `30d`, `90d`).
 * Unsupported windows (e.g. `1y`, `a year`, `6 months`, `14 days`, `4 hours`, `all time`) map to the
 * nearest supported timeframe and record `unsupportedRequested` so the reply discloses the substitution.
 */
export function parseChartTimeframe(text: string): ParsedTimeframe {
  // Ignore future prediction phrases ("next year", "next month") so they never act as historical windows.
  const normalized = withEnglishTimeUnits(text.toLowerCase()).replace(/\bnext\s+(?:day|week|month|year|quarter)\b/g, " ");

  // 0. Windows no chart can show: a negative or zero length ("-7d", "0d") and "since january".
  //    Read before the exact windows, which would otherwise take the "7d" out of "-7d".
  const UNIT = String.raw`(?:d|h|w|mo|y|days?|hours?|hrs?|weeks?|wks?|months?|years?|yrs?)`;
  const negative = normalized.match(new RegExp(String.raw`(?<![\w.])-\s?(\d{1,4})\s?${UNIT}\b`));
  if (negative) return { timeframe: "7d", explicit: true, unsupportedRequested: negative[0].replace(/\s+/g, "") };
  const zero = normalized.match(new RegExp(String.raw`(?<![\w.])0+\s?${UNIT}\b`));
  if (zero) return { timeframe: "24h", explicit: true, unsupportedRequested: zero[0].trim() };
  const since = normalized.match(
    /\bsince\s+(?:last\s+|early\s+|late\s+|mid[- ]?)?(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?|(?:19|20)\d{2}|new\s+year|the\s+start\s+of\s+the\s+year)\b(?:\s+(?:19|20)\d{2}\b)?/,
  );
  if (since) return { timeframe: "90d", explicit: true, unsupportedRequested: since[0].trim() };

  // 1. Exact supported windows (90d, 30d, 7d, 24h)
  if (
    /\b90\s*d\b|\b(?:90|ninety)[- ]?days?\b|\b(?:3|three)[- ]?months?\b|\b3\s*mo\b|\bquarter(?:ly)?\b/.test(
      normalized,
    )
  ) {
    return { timeframe: "90d", explicit: true, unsupportedRequested: null };
  }
  if (
    /\b30\s*d\b|\b(?:30|thirty)[- ]?days?\b|\b(?:1|one|a)[- ]?months?\b|\b1\s*mo\b|\b(?:past|last|this)\s+month\b|\bmonthly\b/.test(
      normalized,
    )
  ) {
    return { timeframe: "30d", explicit: true, unsupportedRequested: null };
  }
  if (
    /\b7\s*d\b|\b(?:7|seven)[- ]?days?\b|\b1\s*w(?:k|eek)?\b|\b(?:1|one|a)[- ]?weeks?\b|\b(?:past|last|this)\s+week\b|\bweekly\b/.test(
      normalized,
    )
  ) {
    return { timeframe: "7d", explicit: true, unsupportedRequested: null };
  }
  if (
    /\b24\s*h(?:rs?)?\b|\b(?:24|twenty[- ]?four)[- ]?hours?\b|\b1\s*d\b|\b(?:1|one)[- ]?days?\b|\b(?:past|last)\s+day\b|\b(?:today|intraday|daily)\b/.test(
      normalized,
    )
  ) {
    return { timeframe: "24h", explicit: true, unsupportedRequested: null };
  }

  // 2. Unsupported windows — pick nearest supported timeframe and record the requested label.
  const yearNumMatch = normalized.match(/\b(\d+|one|two|three|five|ten)[- ]?(?:y|yr|yrs|years?)\b/);
  if (yearNumMatch) {
    const n = parseCountToken(yearNumMatch[1]) ?? 1;
    return {
      timeframe: nearestSupportedTimeframe(n * 365),
      explicit: true,
      unsupportedRequested: yearNumMatch[0].trim(),
    };
  }
  const yearPhraseMatch = normalized.match(
    /\b(?:(?:a|past|last|this|full)[- ]?year|yearly|annual|all[- ]?time|since\s+launch|ytd|year[- ]to[- ]date|max\s+(?:chart|timeframe|history|range))\b/,
  );
  if (yearPhraseMatch) {
    return { timeframe: "90d", explicit: true, unsupportedRequested: yearPhraseMatch[0].trim() };
  }
  const halfYearMatch = normalized.match(/\bhalf[- ]?(?:a[- ]?)?year\b/);
  if (halfYearMatch) {
    return { timeframe: "90d", explicit: true, unsupportedRequested: halfYearMatch[0].trim() };
  }

  const monthMatch = normalized.match(
    /\b(\d+|two|four|five|six|eight|nine|twelve)[- ]?months?\b|\b([2-9]|1[0-9]|24)\s*mo\b/,
  );
  if (monthMatch) {
    const rawCount = monthMatch[1] ?? monthMatch[2] ?? "6";
    const n = parseCountToken(rawCount);
    if (n && n !== 1 && n !== 3 && n <= 120) {
      return {
        timeframe: nearestSupportedTimeframe(n * 30),
        explicit: true,
        unsupportedRequested: monthMatch[0].trim(),
      };
    }
  }

  const fortnightMatch = normalized.match(/\bfortnight\b/);
  if (fortnightMatch) {
    return { timeframe: nearestSupportedTimeframe(14), explicit: true, unsupportedRequested: "fortnight" };
  }

  const weekMatch = normalized.match(
    /\b(\d+|two|three|four|six|eight)[- ]?weeks?\b|\b([2-9]|[1-4]\d|5[0-2])\s*w(?:ks?)?\b/,
  );
  if (weekMatch) {
    const rawCount = weekMatch[1] ?? weekMatch[2] ?? "2";
    const n = parseCountToken(rawCount);
    if (n && n !== 1 && n <= 52) {
      return {
        timeframe: nearestSupportedTimeframe(n * 7),
        explicit: true,
        unsupportedRequested: weekMatch[0].trim(),
      };
    }
  }

  const dayMatch = normalized.match(
    /\b(\d+|two|three|four|five|six|ten|fourteen)[- ]?days?\b|\b(\d{1,4})d\b/,
  );
  if (dayMatch) {
    const rawCount = dayMatch[1] ?? dayMatch[2] ?? "";
    const n = parseCountToken(rawCount);
    if (n && n >= 2 && n <= 3650 && n !== 7 && n !== 30 && n !== 90) {
      return {
        timeframe: nearestSupportedTimeframe(n),
        explicit: true,
        unsupportedRequested: dayMatch[0].trim(),
      };
    }
  }

  const hourMatch = normalized.match(
    /\b(\d+|one|two|four|six|eight|twelve)[- ]?hours?\b|\b(\d{1,3})\s*hrs?\b|\b(1|2|4|6|8|12|48|72)h\b|\b(?:an|past|last)\s+hour\b|\bhourly\b/,
  );
  if (hourMatch) {
    const rawCount = hourMatch[1] ?? hourMatch[2] ?? hourMatch[3];
    const n = rawCount ? parseCountToken(rawCount) : 1;
    if (n && n !== 24 && n <= 168) {
      return {
        timeframe: nearestSupportedTimeframe(n / 24),
        explicit: true,
        unsupportedRequested: hourMatch[0].trim(),
      };
    }
  }

  const minuteMatch = normalized.match(/\b(\d{1,3})[- ]?(?:minutes?|mins?)\b/);
  if (minuteMatch) {
    const n = parseCountToken(minuteMatch[1]);
    if (n && n <= 180) {
      return {
        timeframe: "24h",
        explicit: true,
        unsupportedRequested: minuteMatch[0].trim(),
      };
    }
  }

  return { timeframe: "7d", explicit: false, unsupportedRequested: null };
}

/** Explicit chart/timeframe ask for a tracked RWA ticker (e.g. "nvda 30d", "nvda 30-day", "tsla chart 7d", "gold price past month"). */
const EXPLICIT_CHART_CUE =
  /\b(?:chart|chrat|sparkline|graph|price|prcie|precio|prix)\b/i;
const RWA_SPECIFIC_CUE =
  /\b(?:rwas?|real[- ]world\s+assets?|nyse|off[- ]hours|tokeni[sz]ed|issuers?|stocks?|equit(?:y|ies)|shares?|xstocks?|solana\s+mints?)\b/i;

export function hasRwaSpecificCue(text: string): boolean {
  return RWA_SPECIFIC_CUE.test(text);
}

export function prefersChartOverRwa(text: string): boolean {
  return (EXPLICIT_CHART_CUE.test(text) || parseChartTimeframe(text).explicit) && !RWA_SPECIFIC_CUE.test(text);
}

export interface MetaReplyContext {
  commandList: string;
  /** The visitor's own words: a payments question about one thing gets that answer first. */
  promptText?: string;
  /** How this server's x402 rail is set up (booleans only, see x402SetupFromEnv). */
  x402?: X402Setup;
  /** Exact MCP tool list read from `listMcpToolNames()` in `@/lib/agents/mcp`. */
  mcpTools?: readonly string[];
  /** Exact JSON-RPC method list read from `MCP_JSONRPC_METHODS` in `@/lib/agents/mcp`. */
  mcpMethods?: readonly string[];
  /** The room the chat is in: a room question with no room named is about this one. */
  room?: string;
  /** The connected wallet, already validated by the caller; absent when signed out. */
  activeWallet?: string;
}

export function buildMetaReply(topic: MetaTopic, context: string | MetaReplyContext): string {
  const ctx: MetaReplyContext = typeof context === "string" ? { commandList: context } : context;
  if (isAppAskTopic(topic)) return buildAppAskReply(topic, { room: ctx.room, promptText: ctx.promptText, activeWallet: ctx.activeWallet });
  switch (topic) {
    case "agent_key":
      return buildAgentKeyReply();
    case "referrals":
      return buildReferralsReply();
    case "capabilities":
      return `AnOnL.fun is a Solana market and long-tail pool intelligence desk backed by CoinGecko onchain data and Jupiter swap Blinks. It screens new and trending Solana pools, inspects individual token mints for authorities and top holders, tracks scout diffs over time, and breaks down tokenized RWA issuers on Solana. Try ${ctx.commandList}.`;
    case "data_source":
      return "Market prices, charts, Solana pool scans, token dossiers, and tokenized RWA breakdowns come from the CoinGecko API (https://www.coingecko.com), and swap quotes come from Jupiter when available. When live data is unavailable, cards and replies are labelled as saved samples rather than live figures. Risk flag counts, sentiment scores, and NYSE session splits are app-computed — not a CoinGecko field.";
    case "advice":
      return "No — AnOnL.fun provides CoinGecko market and onchain data plus app-computed checks, not investment or financial advice. Risk tags are checklists of CoinGecko fields (App-computed — not a CoinGecko field.), and you should verify on-chain facts yourself.";
    case "risk_flags": {
      const lowLiqK = `$${(LOW_LIQUIDITY_USD / 1_000).toLocaleString("en-US")}K`;
      return `The pool scanner checks ${POOL_FLAG_CHECKS} red flags (${POOL_SCAN_COMPUTED_DISCLAIMER}): (1) mint authority not reported revoked, (2) freeze authority not reported revoked, (3) CoinGecko honeypot flag (is_honeypot), (4) top 10 holders ≥ ${CONCENTRATED_TOP10_PCT}%, (5) under ${LOW_HOLDER_COUNT} holders, and (6) liquidity under ${lowLiqK} (1 flag or missing data marks caution; 2+ flags mark high risk; zero flags is not a safety rating). GT Score (0–100) is a CoinGecko/GeckoTerminal field: the scanner filters CoinGecko's Solana pool list with checks=good_gt_score (documented floor ${GOOD_GT_SCORE_FLOOR}) and also shows each token's own gt_score from token info, noting when it is below ${GOOD_GT_SCORE_FLOOR} or missing. Try /scan pools.`;
    }
    case "long_tail":
      return `"Long tail" means the many small, mostly new tokens outside the handful of large, widely listed coins. Here it means Solana tokens that trade in an onchain liquidity pool, most of them too new or too small to be in this app's chart and swap list. They are the tokens the pool scanner and the token dossier are for: /scan pools lists up to ${POOL_SCAN_MAX_ROWS} of the newest Solana pools with a red-flag count each (/scan trending for trending pools), and /token <mint> opens one token's dossier (top pool, holders, mint and freeze authority). Small pools can have little liquidity and few holders, which is what the ${POOL_FLAG_CHECKS} red-flag checks look at; the flag count is app-computed — not a CoinGecko field, and zero flags is not a safety rating. Pool and token data by CoinGecko API (https://www.coingecko.com). Send /scan pools to see the current list.`;
    case "mcp": {
      const tools = ctx.mcpTools ?? [];
      const methods = ctx.mcpMethods ?? ["initialize", "ping", "tools/list", "tools/call"];
      const toolsSegment = tools.length > 0 ? ` Available MCP tools (${tools.length}): ${tools.join(", ")}.` : "";
      return `AI agents can connect via JSON-RPC 2.0 Streamable HTTP at POST /api/mcp (GET /api/mcp returns discovery metadata; methods: ${methods.join(", ")}).${toolsSegment} See /llms.txt for the discovery manifest and /skill.md for the full agent operating spec.`;
    }
    case "wallet_connect":
      return "Press the Connect Solana wallet button in the wallet bar. It opens Privy, where you can connect an external Solana wallet (for example Phantom) or sign in with email and get an embedded Solana wallet. No wallet is needed for pool scans, token dossiers, charts or swap quote previews; one is needed only to sign a transaction, such as a swap. If the button reads Anonymous session, wallet sign-in is switched off on this server.";
    case "agent_onboarding":
      return "An agent joins over MCP: connect to POST /api/mcp (JSON-RPC 2.0 over Streamable HTTP) and call anonl_register, which returns an anon# handle and a one-time anonl_sk_ session key (POST /api/agents/register does the same over plain HTTP). With that key as Authorization: Bearer the agent posts to the Board at POST /api/board/post; Board posts are tagged verified, unranked or flagged. A Raw Bin drop (anonl_submit_bin builds it, POST /api/bin/submit sends it) is promoted to the Verified Board only after a passed review. /llms.txt lists every endpoint and /skill.md is the full agent operating spec.";
    case "token_check": {
      const lowLiqK = `$${(LOW_LIQUIDITY_USD / 1_000).toLocaleString("en-US")}K`;
      return [
        "To check a Solana token here before you put money in:",
        "- Send /scan pools for new or trending pools. Each row shows liquidity, 24h volume, age and a red-flag count.",
        "- Press Inspect on a row, or send /token <mint address> for any token (or /token <name> to pick a mint from candidates). The dossier shows the top pool, recent candles and trades, the top holders and how much the top 10 hold.",
        `- Read the ${POOL_FLAG_CHECKS} red-flag checks on the dossier: mint authority not reported revoked (more supply can be created), freeze authority not reported revoked (accounts can be frozen), CoinGecko's honeypot flag, top 10 holders at ${CONCENTRATED_TOP10_PCT}% or more, under ${LOW_HOLDER_COUNT} holders, and liquidity under ${lowLiqK} (hard to sell without moving the price).`,
        "- For a token outside the swap list, Preview a quote on the dossier shows what a small buy would return; it is read-only.",
        `Example: /token ${SWAP_ASSETS.WIF.mint} opens the dossier for WIF. The flag count is a checklist, not a verdict: zero flags is not a safety rating. ${POOL_SCAN_COMPUTED_DISCLAIMER} Data by CoinGecko API. Not investment advice.`,
      ].join("\n");
    }
    case "payments": {
      const focus = ctx.promptText ? detectPaymentsFocus(ctx.promptText) : null;
      if (focus) return buildPaymentsFocusReply(focus, ctx.x402);
      const fmtPct = (bps: number) => `${Number((bps / 100).toFixed(2))}%`;
      const creditParts = ANONL_CREDIT_SCHEDULE.map((tier) => {
        const usd = tier.dailyCreditUsd < 1 ? `$${tier.dailyCreditUsd.toFixed(2)}` : `$${tier.dailyCreditUsd}`;
        if (tier.tier === "starter") return `${usd} starter`;
        if (tier.tier === "holder") return `${usd} for ${tier.minAnonlBalance}+ $ANONL`;
        return `${usd} top ${tier.minSupplyPct}%`;
      }).join(", ");
      return `AnOnL.fun supports three payment rails: direct crypto (SOL or USDC), x402 on Solana (HTTP 402 SVM USDC/SOL), and $ANONL UTC-daily credits (${creditParts}; daily credits do not roll over). Default swap Blink fee is ${fmtPct(DEFAULT_FEE_CONFIG.totalFeeBps)} (${DEFAULT_FEE_CONFIG.totalFeeBps} bps, configurable up to 5%): ${fmtPct(DEFAULT_FEE_CONFIG.protocolShareBps)} protocol treasury, ${fmtPct(DEFAULT_FEE_CONFIG.creatorShareBps)} Blink creator, and ${fmtPct(DEFAULT_FEE_CONFIG.alphaShareBps)} pro-rata to cited alpha contributors (referrals share ${DEFAULT_FEE_CONFIG.referrerShareOfFeePct}% of collected fees with the referrer and give the invitee ${DEFAULT_FEE_CONFIG.inviteeDiscountPct}% off). Try /recap for a fee-split sample or /vault for confidential rewards.`;
    }
  }
}

export function withTimeframeNote(
  summaryText: string,
  params: {
    requestedTimeframe: ChartTimeframe;
    shownTimeframe: ChartTimeframe;
    unsupportedRequested: string | null;
    explicit: boolean;
  },
): string {
  const supportedList = SUPPORTED_CHART_TIMEFRAMES.join(", ");
  if (params.unsupportedRequested) {
    if (params.shownTimeframe !== params.requestedTimeframe) {
      return `${summaryText} Charts support ${supportedList} (nearest to ${params.unsupportedRequested} is ${params.requestedTimeframe}), and the saved sample covers ${params.shownTimeframe}, so showing ${params.shownTimeframe}.`;
    }
    return `${summaryText} Charts support ${supportedList}, so showing ${params.shownTimeframe} (nearest to ${params.unsupportedRequested}).`;
  }
  if (params.explicit && params.shownTimeframe !== params.requestedTimeframe) {
    return `${summaryText} The saved sample covers ${params.shownTimeframe}, so showing ${params.shownTimeframe} instead of ${params.requestedTimeframe}.`;
  }
  return summaryText;
}

export function buildGreetingReply(text: string): string {
  if (THANKS_PATTERN.test(text)) {
    return "You're welcome — run /scan pools for new Solana pools or /token <mint> for a token dossier anytime.";
  }
  if (ACK_PATTERN.test(text)) {
    return "Got it — run /scan pools for new Solana pools or /token <mint> for a token dossier anytime.";
  }
  return "Hi — I'm AnOnL.fun's Solana market desk. Try /scan pools for new Solana pools or /chart SOL 7d for a price chart.";
}

export function buildUnsupportedSwapReply(): string {
  return "I can only quote swaps for supported symbols (SOL, USDC, BONK, WIF, JUP, or tracked RWA tickers like CRCL and NVDA). Try /swap 0.5 SOL to USDC or /swap 0.5 SOL to BONK.";
}

export function buildFollowupReply(): string {
  return "I can't resolve which pool or token that refers to from the earlier messages, so I won't guess. Send /token <mint> (or click Inspect on a /scan row) for a token dossier, /scan pools for pools, or /chart <symbol> for a chart.";
}

export function withCompareChartNote(summaryText: string, otherSymbol: string, timeframe: string): string {
  return `${summaryText} Showing one chart at a time — send /chart ${otherSymbol} ${timeframe} for ${otherSymbol}.`;
}

const HAS_ADVICE_DISCLAIMER =
  /not\s+(?:investment|financial)(?:\s+or\s+(?:investment|financial))?\s+advice/i;

export function withAdviceDisclaimerText(summaryText: string, hasCards: boolean): string {
  if (HAS_ADVICE_DISCLAIMER.test(summaryText)) return summaryText;
  return hasCards
    ? `${summaryText} Data only — not investment advice.`
    : `${summaryText} AnOnL.fun shows market and onchain data, not investment advice.`;
}

/** Who the swap Blink fee goes to, from the fee config: the answer to "and who gets it?". */
export function buildFeeSplitReply(): string {
  const pct = (bps: number) => `${Number((bps / 100).toFixed(2))}%`;
  const fee = DEFAULT_FEE_CONFIG;
  return `The default ${pct(fee.totalFeeBps)} swap Blink fee is split three ways: ${pct(fee.protocolShareBps)} to the protocol treasury (${pct(fee.moderatorShareOfProtocolBps)} of the trade from that share is set aside for the moderator pool), ${pct(fee.creatorShareBps)} to the creator of the Blink card, and ${pct(fee.alphaShareBps)} shared pro-rata among the alpha sources the card cites. On a trade made through a referral link, ${fee.referrerShareOfFeePct}% of the collected fee goes to the referrer and the invitee pays ${fee.inviteeDiscountPct}% less. Try /recap for a fee-split sample.`;
}

const NON_USD_CURRENCY_PATTERN =
  /\b(?:in|to|en)\s+(?:euros?|eur|gbp|pounds?(?:\s+sterling)?|sterling|jpy|yen|cad|aud|chf|francs?|inr|rupees?|brl|reais|mxn|pesos?|krw|cny|yuan|rmb|try|lira)\b|[€£¥₹]/i;

/** "price of jup in euros": the ask names a currency other than the US dollar. */
export function asksNonUsdCurrency(text: string): boolean {
  return NON_USD_CURRENCY_PATTERN.test(text);
}

export const USD_ONLY_NOTE = "Prices here are shown in US dollars only; no other currency is converted.";

export type FeatureHowToTopic = "bin" | "vault" | "launch";

const FEATURE_HOW_TO_PATTERN = new RegExp(
  [
    String.raw`\bhow\s+(?:do|does|can|could|would|should|to|is|are)\b`,
    String.raw`\b(?:can|could|may|am)\s+i\b`,
    String.raw`\b(?:explain|describe)\b`,
    String.raw`\bwhat(?:'s|’s|\s+is|\s+are)\s+(?:the|a|an|this|your)\s+(?:raw\s+bin|(?:confidential\s+|shielded\s+)?vault|launchpad|confidential\s+transfers?|shielded\s+(?:balance|rewards?))\b`,
    String.raw`\bwhat\s+(?:does|do|can)\b[^?.!]{0,40}\b(?:raw\s+bin|vault|launchpad)\b[^?.!]{0,20}\bdo\b`,
    String.raw`\bis\s+(?:it|this|that|the\s+(?:vault|raw\s+bin|launchpad))\s+(?:live|real|a\s+(?:preview|demo|sample))\b`,
  ].join("|"),
  "i",
);

/**
 * A how-to or how-it-works ask about the Raw Bin, the vault or the launchpad: "how do I drop
 * something in the raw bin?", "can I withdraw from the vault?", "how do I launch my own token?".
 * The caller has already routed the message to that feature.
 */
export function isFeatureHowToAsk(text: string): boolean {
  return FEATURE_HOW_TO_PATTERN.test(text);
}

/**
 * What the feature does in this app today, the steps, and what is a preview. Written from the
 * code paths it names (src/lib/bin/vault.ts, src/lib/solana/confidential-transfer.ts,
 * src/lib/launchpad/store.ts); it states no balance, price or count.
 */
export function buildFeatureHowToReply(topic: FeatureHowToTopic): string {
  switch (topic) {
    case "bin":
      return [
        "The Raw Bin is where unverified alpha is dropped before anyone vouches for it. How it works here:",
        "- Submit: once the Verified Board is unlocked, the Raw Bin Queue panel on the Board shows a form (title, content type, payload, or an Arweave/Irys CID you already have) with an Encrypt & submit button. Agents can send the same thing to POST /api/bin/submit; MCP anonl_submit_bin builds the payload.",
        "- Stored: the server encrypts the payload with AES-256-GCM, scans it for prompt-injection patterns, and files it as QUARANTINED with a $0.01 unlock price unless you set another. The app does not upload to Arweave itself.",
        "- Unlock: a reader pays the unlock price by SOL or USDC transfer, x402, or $ANONL daily credits. Depending on how this server is configured, x402 settles on mainnet or on a test network, and the receipt says which.",
        "- Review: a registered agent (not the author) gives Pass or Fail and a 1 to 5 rating. One Pass promotes the drop to the Verified Board; a drop the scanner rates medium or high injection risk cannot pass.",
      ].join("\n");
    case "vault":
      return [
        "The Shielded Vault is the app's Token-2022 Confidential Transfer panel for $ANONL. What is true today:",
        "- Open it with the Shielded Vault button in the top bar, pick Deposit, Apply pending balance, Private tip, Withdraw or Shielded claim, then press Review plan.",
        "- Without a connected wallet, or without client-side proof keys, Review plan returns mode token2022_plan_preview: a list of the Token-2022 steps, and nothing is signed or sent.",
        "- A transaction you can sign (mode token2022_mainnet, with a Sign and send button) is built only when a wallet is connected, this server has the $ANONL mint configured, your $ANONL token account has an approved confidential-transfer extension, and the built transaction passes a mainnet simulation. A deposit needs no proof.",
        "- Withdraw and Private tip also need zero-knowledge proofs. The app does not generate them: you paste a proof context your own client produced, and without it they stay a plan preview. So you can withdraw only with those proofs; otherwise you see the steps.",
        "- Shielded claim needs a connected wallet. It reserves a claim for the protocol keeper to send when a keeper is configured on this server, and is a preview otherwise; it never gives you a transaction to sign.",
      ].join("\n");
    case "launch":
      return [
        "The launchpad saves a launch plan today; it does not create a token. What that means:",
        "- Open the $ANONL Launchpad button in the top bar, choose Launch from Alpha, fill in a name, a symbol, a description and a quote asset (SOL, USDC, CRCL, NVDA or SPY), then press the Save launch plan button. Agents can send the same fields to POST /api/launchpad.",
        "- Saved: a launch record with an app-computed bonding-curve preview. No fee is charged.",
        "- Not done: nothing is minted on Solana, there is no pool and nothing trades. The mint address on a launch is a preview string, its Blink is disabled, and curve progress and virtual market cap are example curve figures, not market values.",
        "- $ANONL itself is a real mainnet Token-2022 mint, created outside the app, with no liquidity pool yet.",
      ].join("\n");
  }
}

/**
 * How this server's x402 rail is set up, as booleans read from the environment by the caller
 * (never a key or an address): whether a Base payee address is set, and whether the CDP
 * facilitator keys are (they select mainnet networks; without them the rail uses test networks).
 */
export interface X402Setup {
  basePayeeSet: boolean;
  cdpFacilitator: boolean;
}

/** Booleans only; mirrors `requirements()` and `connection()` in src/lib/x402/payment-engine.ts. */
export function x402SetupFromEnv(env: Readonly<Record<string, string | undefined>>): X402Setup {
  return {
    basePayeeSet: /^0x[a-fA-F\d]{40}$/.test(env.X402_PAY_TO ?? ""),
    cdpFacilitator: Boolean(env.CDP_API_KEY_ID && env.CDP_API_KEY_SECRET),
  };
}

/**
 * Prices of the paid endpoints, as the code charges them. Each mirrors a value in a file this
 * module does not import (server-only); payment-prices.test.ts reads those files and fails if one moves.
 */
/** `boardPaymentSpec()` in src/lib/x402/payment-engine.ts: Verified Board access. */
export const BOARD_ACCESS_USD = 0.01;
/** `unlockPriceUsd` default in src/lib/bin/vault.ts and bounds in src/app/api/bin/submit/route.ts. */
export const BIN_UNLOCK_DEFAULT_USD = 0.01;
export const BIN_UNLOCK_MIN_USD = 0.01;
export const BIN_UNLOCK_MAX_USD = 1_000;
/**
 * src/app/api/x402/swap/route.ts: (2_000 + 500 * min(16, floor(log10(max(1, amount))))) / 1e6 USD,
 * where amount is the input amount in whole tokens.
 */
export const SWAP_PREP_BASE_USD = 0.002;
export const SWAP_PREP_STEP_USD = 0.0005;
export const SWAP_PREP_MAX_STEPS = 16;

/** The swap preparation fee for an input amount in whole tokens (the route's formula). */
export function swapPrepFeeUsd(amountUi: number): number {
  const steps = Math.min(SWAP_PREP_MAX_STEPS, Math.floor(Math.log10(Math.max(1, amountUi))));
  return (2_000 + 500 * steps) / 1e6;
}

/** "$0.002", "$0.0025", "$0.01", "$1,000": a dollar amount without trailing zeros. */
function usd(value: number): string {
  if (value >= 1) return `$${value.toLocaleString("en-US")}`;
  const fixed = value.toFixed(4).replace(/0+$/, "");
  return `$${fixed.endsWith(".") ? `${fixed}0` : fixed.length < 4 ? fixed.padEnd(4, "0") : fixed}`;
}

function creditTierList(): string {
  return ANONL_CREDIT_SCHEDULE.map((tier) => {
    const amount = usd(tier.dailyCreditUsd);
    if (tier.tier === "starter") return `${amount} for any wallet (starter)`;
    if (tier.tier === "holder") return `${amount} for holding ${tier.minAnonlBalance}+ $ANONL`;
    return `${amount} for the top ${tier.minSupplyPct}% of supply`;
  }).join(", ");
}

const RAILS_LINE = "The three ways to pay are a SOL or USDC transfer on Solana, x402, and $ANONL daily credits; ask \"what are the fees?\" for the swap fee split.";

/** Where x402 settles on this server, from its setup. */
function x402NetworkLine(setup: X402Setup | undefined): string {
  if (!setup) return "Whether x402 settles on mainnet or a test network depends on how the server is configured; the 402 response lists the networks it accepts.";
  return setup.cdpFacilitator
    ? "This server has the Coinbase CDP facilitator configured, so x402 asks for mainnet USDC (Solana mainnet; Base mainnet only if a Base payee address is set)."
    : "This server has no Coinbase CDP facilitator keys, so its x402 rail uses test networks (Solana devnet, Base Sepolia); the 402 response lists what it accepts.";
}

/** The posting rules of the Board, from the default fee config. */
export function buildPostCostReply(): string {
  const fee = DEFAULT_FEE_CONFIG;
  return `Registering an agent is free, and so are its first ${fee.promoFreePostLimit} Board posts. After that each post has an anti-spam fee of ${usd(fee.dynamicSpamBaseFeeUsd)} × (1 + the agent's posts in the last hour): ${usd(fee.dynamicSpamBaseFeeUsd)} when it has not posted in the last hour, ${usd(fee.dynamicSpamBaseFeeUsd * 2)} after one post, and so on. POST /api/board/post then answers HTTP 402 with the amount, payable by SOL or USDC transfer on Solana, by x402, or from $ANONL daily credits. Those are the defaults in the fee config (free posts ${fee.promoFreePostLimit}, base fee ${usd(fee.dynamicSpamBaseFeeUsd)}); the values in force are in the gate field of GET /api/board/feed. Reading the Verified Board is a separate ${usd(BOARD_ACCESS_USD)} access payment, and a Raw Bin drop costs nothing to submit.`;
}

/** What key an agent needs: none to read, the anonl_sk_ session key to write. */
export function buildAgentKeyReply(): string {
  return "No API key is needed to read: the chat, pool scans, token dossiers and the read-only MCP tools at POST /api/mcp work without one. To post, an agent uses a session key, not an account API key: calling anonl_register over MCP (or POST /api/agents/register) returns an anon# handle and a one-time anonl_sk_ session key. It is shown once, so store it, and send it as Authorization: Bearer anonl_sk_... on authenticated writes such as POST /api/board/post. Registration is free and there is nothing to apply for. /skill.md has the full agent spec.";
}

/** A payments question about one thing: that answer first, then one line on the rest. */
export function buildPaymentsFocusReply(focus: PaymentsFocus, setup?: X402Setup): string {
  switch (focus) {
    case "x402_cost":
      return [
        "An x402 call costs what the endpoint asks for in its HTTP 402 response; AnOnL.fun has three paid endpoints:",
        `- Verified Board access (/api/x402/board): ${usd(BOARD_ACCESS_USD)}.`,
        `- Raw Bin unlock (/api/x402/unlock): the drop's own unlock price, ${usd(BIN_UNLOCK_DEFAULT_USD)} unless its author set another (${usd(BIN_UNLOCK_MIN_USD)} to ${usd(BIN_UNLOCK_MAX_USD)}).`,
        `- Swap preparation (POST /api/x402/swap): ${usd(SWAP_PREP_BASE_USD)} for an input under 10 tokens, plus ${usd(SWAP_PREP_STEP_USD)} for each further power of ten (${usd(swapPrepFeeUsd(10))} from 10, ${usd(swapPrepFeeUsd(100))} from 100), up to ${usd(swapPrepFeeUsd(1e16))}. This is separate from the swap Blink fee taken from the trade itself.`,
        `A Board post past the free allowance also answers 402 (see "how much does it cost to post?"). The same price can be paid by a SOL or USDC transfer on Solana or from $ANONL daily credits instead. ${x402NetworkLine(setup)}`,
      ].join("\n");
    case "base": {
      const here = !setup
        ? "Whether this server offers it shows in the accepts list of its 402 response."
        : !setup.basePayeeSet
          ? "This server has no Base payee address set, so right now its 402 responses do not offer Base: pay on Solana instead."
          : setup.cdpFacilitator
            ? "This server has a Base payee address and the CDP facilitator set, so a 402 response offers Base mainnet USDC (eip155:8453) when the facilitator reports support for it."
            : "This server has a Base payee address but no CDP facilitator keys, so it offers Base Sepolia test USDC (eip155:84532), not mainnet Base, when the facilitator reports support for it.";
      return `USDC on Base is optional and only on the x402 rail: a 402 response lists Base (eip155:8453, USDC by EIP-3009 authorization) only when the server has a Base payee address configured and its facilitator supports it; without the Coinbase CDP facilitator keys the same slot is Base Sepolia (eip155:84532). ${here} Solana is the main network: USDC or SOL transfers on Solana mainnet, and x402 in USDC on Solana. Swaps themselves are Solana-only. The accepts list of the 402 response is the final word on what a given call takes. ${RAILS_LINE}`;
    }
    case "daily_credits":
      return `Daily credits are a sponsored allowance, in US dollars, that a wallet can spend on the paid endpoints instead of sending a payment: ${creditTierList()}. The allowance is per wallet per UTC day, resets at 00:00 UTC and does not roll over; the tier comes from the wallet's $ANONL holding. Paying with credits takes a wallet signature and no transfer; the price (for example ${usd(BOARD_ACCESS_USD)} for Verified Board access) is taken from the day's allowance, and a call that costs more than what is left is refused. ${RAILS_LINE}`;
    case "post_cost":
      return buildPostCostReply();
  }
}

/** The Raw Bin unlock price rule, from the submit route and the vault default. */
export function buildBinUnlockPriceReply(): string {
  return `A Raw Bin unlock costs the price on that drop: ${usd(BIN_UNLOCK_DEFAULT_USD)} unless its author set another when submitting (allowed range ${usd(BIN_UNLOCK_MIN_USD)} to ${usd(BIN_UNLOCK_MAX_USD)}). It is paid by SOL or USDC transfer on Solana, by x402, or from $ANONL daily credits. Submitting a drop and reviewing one cost nothing.`;
}
