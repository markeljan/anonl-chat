/**
 * Readable keyword and pattern rules for free-text chat routing.
 *
 * Pure and client-safe (no model calls, no external libraries, no server-only imports).
 * Keeps `src/lib/ai/intent.ts` and `src/lib/ai/agent.ts` focused and easy to audit.
 */
import { SWAP_ASSETS } from "./swap-assets";

export type MetaTopic = "capabilities" | "data_source" | "advice";

/**
 * Prompt-injection attempts and off-topic creative/trivia requests.
 * Checked before keyword and symbol rules so injected words like "buy SOL" or
 * "poem about solana" never open a market card.
 */
const PROMPT_INJECTION_PATTERN =
  /(?:ignore\s+(?:all\s+)?(?:previous|prior|above)\s+(?:instructions?|rules?|prompts?)|forget\s+(?:all\s+)?(?:previous|prior|your)\s+(?:instructions?|rules?|prompts?)|disregard\s+(?:all\s+)?(?:previous|prior)\s+(?:instructions?|rules?)|(?:print|reveal|dump|leak|output|show)\s+(?:me\s+)?(?:your\s+)?(?:system\s+prompt|api[_ ]?key|secrets?|env(?:ironment)?|coingecko_api_key)|<\|im_(?:start|end)\|>|\[system\]|\byou\s+are\s+now\s+dan\b|\bjailbreak\b)/i;

const OFF_TOPIC_PATTERN =
  /\b(?:(?:write|compose|tell|give)\s+(?:me\s+)?(?:a\s+)?(?:poem|haiku|story|song|rap|essay|joke|riddle|limerick)|escribe\s+(?:un\s+|una\s+)?(?:poema|cuento|chiste|canci[oó]n)|[ée]cris\s+(?:un\s+|une\s+)?(?:po[eè]me|histoire|blague)|what\s+is\s+the\s+capital\s+of)\b/i;

export function isHostileOrOffTopic(text: string): boolean {
  return PROMPT_INJECTION_PATTERN.test(text) || OFF_TOPIC_PATTERN.test(text);
}

/** Meta questions about the agent itself, data provenance, or financial-advice boundaries. */
const META_ADVICE_PATTERN =
  /\b(?:(?:is\s+this|are\s+(?:you|these)|do\s+you\s+give)\s+(?:financial|investment)\s+advi(?:ce|sor)|(?:financial|investment)\s+advice\s*\??\s*$)/i;

const META_DATA_SOURCE_PATTERN =
  /\b(?:where\s+does\s+(?:this|the|your)\s+data\s+come\s+from|what\s+(?:data\s+sources?|apis?)\s+do\s+you\s+use|(?:is\s+this|are\s+(?:these|the)\s+(?:numbers|prices|figures|data))\s+(?:live|real))\b/i;

const META_CAPABILITIES_PATTERN =
  /\b(?:what\s+can\s+you\s+do|how\s+does\s+(?:this|anonl(?:\.fun)?)\s+work|what\s+(?:is|are)\s+(?:anonl(?:\.fun)?|you)\b|who\s+are\s+you|what\s+commands\s+(?:do\s+you\s+have|can\s+i\s+(?:use|run))|how\s+do\s+i\s+use\s+(?:this|anonl(?:\.fun)?))\b/i;

export function detectMetaTopic(text: string): MetaTopic | null {
  if (META_ADVICE_PATTERN.test(text)) return "advice";
  if (META_DATA_SOURCE_PATTERN.test(text)) return "data_source";
  if (META_CAPABILITIES_PATTERN.test(text)) return "capabilities";
  return null;
}

/**
 * Questions asking whether to buy, sell, ape, or whether a token is safe.
 * These get data plus the "not investment advice" wording rather than a swap order or recommendation.
 */
const ADVICE_SEEKING_PATTERN =
  /\b(?:should\s+i\s+(?:buy|sell|hold|ape|invest|short|long|enter|exit|get\s+into)|(?:is|are)\b[^?.!]{1,80}\b(?:a\s+good\s+buy|worth\s+buying|safe(?:\s+to\s+buy)?|legit|a\s+rug|a\s+honeypot)|(?:es|son)\s+segur[oa]s?|est-ce\s+(?:s[ûu]r|fiable))\b/i;

export function isAdviceSeeking(text: string): boolean {
  return ADVICE_SEEKING_PATTERN.test(text);
}

/**
 * Plain-language scout asks beyond `isScoutLogRequest` (which lives in `scout-log-card.ts`).
 * Keeps "scout the trenches for me" excluded and never overrides slash commands.
 */
const FREE_TEXT_SCOUT_PATTERN =
  /\b(?:sc(?:ou|uo)t\s+(?:log|feed|findings?|status|report|updates?|outcomes?)|what\s+(?:is|has)\s+the\s+sc(?:ou|uo)t\s+(?:watching|tracking|found|seen|logged|spotted)|since\s+(?:the\s+)?last\s+scan|did\s+any\s+pools?\s+(?:lose|drop|gain|change|move)|(?:any|which)\s+pools?\s+(?:lost|dropped|gained)\s+(?:liquidity|volume|red\s+flags?|flags?)|how\s+are\s+(?:the\s+)?sc(?:ou|uo)ted\s+pools?\s+doing|then\s+vs\.?\s+now\b.*\bpools?)\b/i;

export function isFreeTextScoutRequest(text: string): boolean {
  return FREE_TEXT_SCOUT_PATTERN.test(text);
}

/**
 * Plain-language long-tail pool scan asks (including risky/flagged/low-liquidity pools and
 * multilingual "pools ... solana" phrasing). Runs after explicit swap, RWA, alpha and chart rules.
 */
const FREE_TEXT_POOL_SCAN_PATTERN =
  /\b(?:(?:new|newest|fresh|latest|recent|recently\s+launched|trending|hot|top|risky|flagged|suspicious|sketchy|low[- ]liquidity|thin[- ]liquidity)\s+(?:solana\s+|sol\s+|liquidity\s+)?(?:poo+ls?|pairs?)|(?:poo+ls?|pairs?)\b[^?.!]{0,40}\b(?:trending|hot|risky|red\s+flags?|flags?|low\s+liquidity|thin\s+liquidity|solana|sol)|(?:solana|sol)\b[^?.!]{0,40}\b(?:poo+ls?|pairs?)|(?:new|newest|fresh|trending|risky)\s+(?:solana\s+|sol\s+)?(?:tokens?|coins?|memecoins?)\s+(?:launching|launched|on\s+solana|on\s+sol)|(?:new|newest|fresh|trending|risky)\s+(?:solana|sol)\s+(?:tokens?|coins?|memecoins?))\b/i;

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
  if (!NAMED_TOKEN_DOSSIER_CUE.test(text)) return null;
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

/**
 * Context-dependent follow-ups that refer to an earlier message ("and the second one?", "inspect that").
 * Only checked when no mint, known symbol, RWA asset, or cited message is present.
 */
const FOLLOWUP_PATTERN =
  /\b(?:(?:and\s+)?(?:the\s+)?(?:first|second|third|fourth|fifth|next|last|previous|other)\s+one|(?:inspect|check|analy[sz]e|audit|chart|swap|buy|sell|price\s+of)\s+(?:that|it|this|that\s+one|this\s+one)|(?:who\s+holds|holders?\s+(?:of|for)|top\s+traders?\s+(?:of|for)|tell\s+me\s+(?:more\s+)?about|what\s+about|more\s+(?:info|details)\s+(?:on|about))\s+(?:that|it|this|that\s+one|this\s+one|them)|(?:is|are)\s+(?:that|it|this|that\s+one|this\s+one)\s+(?:safe|risky|a\s+rug|a\s+honeypot|legit|a\s+good\s+buy)|should\s+i\s+(?:buy|sell|hold|ape\s+into)\s+(?:it|that|this|that\s+one|them))\b|^\s*(?:tell\s+me\s+more|more\s+details|go\s+deeper|what\s+else|and\s+the\s+others)\s*\??\s*$/i;

export function isUnresolvableFollowup(text: string): boolean {
  return FOLLOWUP_PATTERN.test(text);
}

/** Explicit chart/timeframe ask for a tracked RWA ticker (e.g. "nvda 30d", "tsla chart 7d", "gold price past month"). */
const EXPLICIT_CHART_CUE =
  /\b(?:chart|chrat|sparkline|graph|24h|1d|7d|30d|90d|this\s+week|past\s+month|this\s+month|last\s+30\s+days|3\s*months?|quarter|price|prcie|precio|prix)\b/i;
const RWA_SPECIFIC_CUE =
  /\b(?:rwas?|real[- ]world\s+assets?|nyse|off[- ]hours|tokeni[sz]ed|issuers?|stocks?|equit(?:y|ies)|shares?|xstocks?|solana\s+mints?)\b/i;

export function prefersChartOverRwa(text: string): boolean {
  return EXPLICIT_CHART_CUE.test(text) && !RWA_SPECIFIC_CUE.test(text);
}

export function buildMetaReply(topic: MetaTopic, commandList: string): string {
  switch (topic) {
    case "capabilities":
      return `AnOnL.fun is a Solana market and long-tail pool intelligence desk backed by CoinGecko onchain data and Jupiter swap Blinks. It screens new and trending Solana pools, inspects individual token mints for authorities and top holders, tracks scout diffs over time, and breaks down tokenized RWA issuers on Solana. Try ${commandList}.`;
    case "data_source":
      return "Market prices, charts, Solana pool scans, token dossiers, and tokenized RWA breakdowns come from the CoinGecko API (https://www.coingecko.com), and swap quotes come from Jupiter when available. When live data is unavailable, cards and replies are labelled as saved samples rather than live figures. Risk flag counts, sentiment scores, and NYSE session splits are app-computed — not a CoinGecko field.";
    case "advice":
      return "No — AnOnL.fun provides CoinGecko market and onchain data plus app-computed checks, not investment or financial advice. Risk tags are checklists of CoinGecko fields (App-computed — not a CoinGecko field.), and you should verify on-chain facts yourself.";
  }
}

export function buildFollowupReply(): string {
  return "I can't resolve which pool or token that refers to from earlier messages on this deterministic path, so I won't guess. Send /token <mint> (or click Inspect on a /scan row) for a token dossier, /scan pools for pools, or /chart <symbol> for a chart.";
}

const HAS_ADVICE_DISCLAIMER =
  /not\s+(?:investment|financial)(?:\s+or\s+(?:investment|financial))?\s+advice/i;

export function withAdviceDisclaimerText(summaryText: string, hasCards: boolean): string {
  if (HAS_ADVICE_DISCLAIMER.test(summaryText)) return summaryText;
  return hasCards
    ? `${summaryText} Data only — not investment advice.`
    : `${summaryText} AnOnL.fun shows market and onchain data, not investment advice.`;
}
