/**
 * "which pool is newest?", "what are the freshest pools", "which pool has the most liquidity",
 * "what is the most traded pool": a superlative asked of the pool list with no scan in the chat yet.
 * The answer is the scan, with its rows ordered by the one CoinGecko field the ask names
 * (see `poolScanSuperlativeReply`). Pure and client-safe.
 *
 * The grammar is whole-message on purpose. A message that says anything more than the superlative,
 * the noun and a few filler words ("which pool is newest for BONK", "biggest pool on raydium",
 * "newest post on the board") does not match and keeps the route it had.
 */
import type { ScanSortMetric } from "./follow-up";

const LEAD = String.raw`(?:(?:and|ok|okay|so|then|now|please|pls|hmm|hey|hi|yo|gm)[,\s]+)*`;
/** "can you tell me", "do you know", "show me", "i want to see": words before the ask itself. */
const ASK = String.raw`(?:(?:can|could|would|will)\s+(?:you|u)\s+(?:please\s+)?|do\s+you\s+know\s+|i\s+(?:want|need)\s+(?:to\s+(?:see|know)\s+)?|i(?:'d|’d|\s+would)\s+like\s+(?:to\s+(?:see|know)\s+)?)?(?:(?:show|give|get|list|find|tell|name)\s+(?:me\s+)?)?`;
const TAIL = String.raw`(?:\s+(?:right\s+now|now|today|currently|atm|rn|so\s+far|at\s+the\s+moment|lately|here|(?:on|in)\s+(?:solana|sol)|(?:on|in)\s+the\s+(?:long[- ]?tail|trenches|desk|scan|scanner|list|card)|please|pls))*\s*[?.!]*\s*$`;
const WHAT_IS = String.raw`(?:(?:what|which)(?:'s|’s|s|\s+is|\s+are|\s+was|\s+were)\s+)?`;

const SCOPE = String.raw`(?:(?:solana|sol|long[- ]?tail|new|liquidity)\s+)*`;
/** A pool by any of its names. */
const POOLS = String.raw`${SCOPE}(?:poo+ls?|pairs?)`;
/**
 * Age is asked of tokens, coins and launches as readily as of pools, and the newest pools are the
 * app's answer to all of them. Size and volume are not: "the biggest coin" and "the most traded
 * coin" ask about the whole market, which six scanned pools cannot answer, so they need "pool" or "pair".
 */
const POOLS_OR_COINS = String.raw`${SCOPE}(?:poo+ls?|pairs?|tokens?|coins?|memecoins?|meme\s+coins?|launches)`;

const VOLUME_WINDOW = String.raw`(?:24h\s+|24[- ]hour\s+|daily\s+|trading\s+)?`;
const LAUNCHED = String.raw`(?:launched|created|listed|deployed|added|opened|went\s+live|came\s+out|started\s+trading)`;

interface SuperlativeSpec {
  metric: ScanSortMetric;
  nouns: string;
  /** Before or after the noun: "the newest pool", "which pool is the newest". */
  adjective?: string;
  /** After the noun and "is/are" only: "which pools are new". */
  predicateOnly?: string;
  /** After "has" or "with": "which pool has the most liquidity", "the pool with the highest volume". */
  possessed?: string;
  /** After "by": "sort pools by liquidity". */
  by?: string;
  /** Whole bodies of the metric's own, each given the noun. */
  extra?: (nouns: string) => string[];
}

const SPECS: readonly SuperlativeSpec[] = [
  {
    metric: "newest",
    nouns: POOLS_OR_COINS,
    adjective: String.raw`newest|latest|freshest|youngest|most\s+recent|most\s+recently\s+${LAUNCHED}|just[- ]${LAUNCHED}|recently[- ]${LAUNCHED}|brand[- ]new`,
    predicateOnly: "new",
    by: String.raw`age|newest|recency|creation(?:\s+(?:time|date))?|launch\s+(?:time|date)`,
    extra: (nouns) => [
      // "which pools just launched", "what pools were just created"
      String.raw`(?:(?:which|what|any)\s+)?${nouns}\s+(?:(?:that|which)\s+)?(?:(?:have|has|were|was|got)\s+)?(?:just|recently|newly)\s+${LAUNCHED}`,
      // "which token launched most recently", "any pools launched today", "which pool was created last"
      String.raw`(?:(?:which|what|any)\s+)?${nouns}\s+(?:(?:that|which)\s+)?(?:(?:were|was|got)\s+)?${LAUNCHED}\s+(?:most\s+recently|last|latest|the\s+latest|today|just\s+now|recently|in\s+the\s+last\s+(?:hour|day|few\s+(?:minutes|hours)))`,
      String.raw`what\s+(?:has\s+)?just\s+launched`,
    ],
  },
  { metric: "oldest", nouns: POOLS, adjective: String.raw`oldest|earliest|longest[- ]running` },
  {
    metric: "most_liquid",
    nouns: POOLS,
    adjective: String.raw`biggest|largest|deepest|most\s+liquid|highest[- ]liquidity`,
    possessed: String.raw`(?:most|highest|biggest|largest|deepest|greatest)\s+liquidity`,
    by: String.raw`liquidity|depth|size`,
  },
  {
    metric: "least_liquid",
    nouns: POOLS,
    adjective: String.raw`smallest|thinnest|shallowest|least\s+liquid|lowest[- ]liquidity`,
    possessed: String.raw`(?:least|lowest|smallest|thinnest)\s+liquidity`,
  },
  {
    metric: "most_volume",
    nouns: POOLS,
    adjective: String.raw`most[- ](?:traded|active)|busiest|highest[- ]volume`,
    possessed: String.raw`(?:most|highest|biggest|largest|greatest)\s+${VOLUME_WINDOW}volume`,
    by: String.raw`${VOLUME_WINDOW}volume`,
    extra: (nouns) => [String.raw`(?:which|what)\s+${nouns}\s+(?:traded|trades|is\s+trading|are\s+trading)\s+(?:the\s+)?most`],
  },
  {
    metric: "least_volume",
    nouns: POOLS,
    adjective: String.raw`least[- ](?:traded|active)|quietest|lowest[- ]volume`,
    possessed: String.raw`(?:least|lowest|smallest)\s+${VOLUME_WINDOW}volume`,
  },
  {
    metric: "most_holders",
    nouns: POOLS,
    adjective: String.raw`most\s+(?:widely\s+)?held`,
    possessed: String.raw`(?:most|highest|biggest|largest)\s+(?:number\s+of\s+)?holders`,
    by: String.raw`holders?|holder\s+count`,
  },
  {
    metric: "fewest_holders",
    nouns: POOLS,
    adjective: String.raw`least\s+(?:widely\s+)?held`,
    possessed: String.raw`(?:fewest|least|lowest|smallest)\s+(?:number\s+of\s+)?holders`,
  },
];

function bodies(spec: SuperlativeSpec): string[] {
  const n = spec.nouns;
  const out: string[] = [];
  if (spec.adjective) {
    // "what are the freshest pools", "youngest pool", "show me the most traded pool"
    out.push(String.raw`${WHAT_IS}(?:the\s+)?(?:${spec.adjective})\s+${n}`);
  }
  const predicate = [spec.adjective, spec.predicateOnly].filter(Boolean).join("|");
  if (predicate) {
    // "which pool is newest", "which pools are the most liquid", "what tokens are new"
    out.push(String.raw`(?:which|what)\s+${n}\s+(?:is|are|was|were|looks?)\s+(?:the\s+)?(?:${predicate})(?:\s+ones?)?`);
  }
  if (spec.possessed) {
    // "which pool has the most liquidity", "the pool with the highest volume"
    out.push(String.raw`(?:which|what)\s+${n}\s+(?:has|have|had|got|gets?|shows?)\s+(?:the\s+)?(?:${spec.possessed})`);
    out.push(String.raw`${WHAT_IS}(?:the\s+)?${n}\s+(?:with|that\s+ha(?:s|ve)|having)\s+(?:the\s+)?(?:${spec.possessed})`);
  }
  if (spec.by) {
    // "sort pools by liquidity", "pools by volume", "pools ordered by age"
    out.push(String.raw`(?:(?:sort|order|rank)\s+)?(?:the\s+)?${n}\s+(?:(?:sorted|ordered|ranked)\s+)?by\s+(?:${spec.by})`);
  }
  if (spec.extra) out.push(...spec.extra(n));
  return out;
}

const PATTERNS: ReadonlyArray<readonly [ScanSortMetric, RegExp]> = SPECS.map((spec) => [
  spec.metric,
  new RegExp(String.raw`^\s*${LEAD}${ASK}(?:${bodies(spec).join("|")})${TAIL}`, "i"),
]);

/**
 * The row field a whole-message superlative about the pool list asks for, or null. A message
 * with a `$ticker` in it names a token and is never one.
 */
export function parsePoolSuperlativeAsk(text: string): ScanSortMetric | null {
  if (text.length > 100 || text.includes("$") || text.trimStart().startsWith("/")) return null;
  return PATTERNS.find(([, pattern]) => pattern.test(text))?.[0] ?? null;
}
