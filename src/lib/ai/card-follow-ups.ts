/**
 * Follow-ups about the card in view that the server answers alone: a filter or a two-row
 * comparison of the pool scan, the other scan mode, one market figure of a token dossier, the NYSE
 * session split of the RWA card, and a comparison of the two charts in view.
 *
 * Pure and client-safe. The asks are parsed from the visitor's own words; every figure in a reply
 * comes from props the caller loaded server-side (the same cached scan, dossier, RWA snapshot and
 * charts the slash commands read). Nothing is read from the conversation here.
 *
 * On anonl.fun on 2026-12-09 22:15 UTC each of these waited about 6 s for the model and then got
 * the unknown reply (the NYSE ask loaded the CRCL card instead of staying on the one in view).
 */
import type { ChartCardProps, RwaBreakdownCardProps } from "@/contracts/cards";
import { formatCompactUsd } from "@/lib/agents/scout-text";
import { formatReadUsd } from "./chart-read";
import { formatGtScore, formatPoolAge, formatPoolRiskTag, POOL_SCAN_COMPUTED_DISCLAIMER, type PoolScanCardProps, type PoolScanMode, type PoolScanRow } from "./pool-scan-card";
import { isLiveRwaAttribution } from "./rwa-card";
import { isSampleChart } from "./sample-labels";
import type { TokenDossierCardProps } from "./token-dossier-card";

const LEAD = String.raw`(?:(?:and|ok|okay|so|then|now|please|pls|hmm|cool|nice|but|wait)[,\s]+)*`;
const TAIL = String.raw`(?:\s+(?:please|pls|then|instead|too|here|now))?\s*[?.!]*\s*$`;
const whole = (body: string) => new RegExp(String.raw`^\s*${LEAD}(?:${body})${TAIL}`, "i");

// ---------------------------------------------------------------------------
// Pool scan: filters
// ---------------------------------------------------------------------------

export type ScanFilter =
  /** "which ones have mint authority?": rows whose mint authority is not reported revoked. */
  | { kind: "mint_authority" }
  /** "any with freeze authority?". */
  | { kind: "freeze_authority" }
  /** "only the ones above 50k liquidity". */
  | { kind: "liquidity"; side: "above" | "below"; usd: number };

const ROWS = String.raw`(?:ones?|pools?|tokens?|coins?|rows?|pairs?|of\s+(?:them|these|those))`;
const WHICH = String.raw`(?:(?:which|what)(?:\s+${ROWS})*|(?:are\s+there\s+|is\s+there\s+)?any(?:\s+${ROWS})*|(?:do|does|did)\s+any(?:\s+${ROWS})*|(?:show|list|give)(?:\s+me)?\s+(?:only\s+)?(?:the\s+)?${ROWS}|only\s+(?:the\s+)?${ROWS}|just\s+(?:the\s+)?${ROWS}|how\s+many(?:\s+${ROWS})*)`;
const HAVE = String.raw`(?:(?:that\s+|which\s+)?(?:still\s+)?(?:have|has|had|got|with|keep|kept|retain)(?:\s+(?:a|an|the|its|their|an?\s+active|active|live|unrevoked))?)`;
const authorityAsk = (kind: "mint" | "freeze") =>
  whole(
    [
      String.raw`${WHICH}\s+${HAVE}\s+(?:${kind}(?:ing)?)\s+authorit(?:y|ies)(?:\s+(?:still\s+)?(?:on|active|enabled|set|left|not\s+revoked|unrevoked))?`,
      String.raw`${WHICH}\s+(?:can|could)\s+(?:still\s+)?${kind === "mint" ? String.raw`mint(?:\s+more)?(?:\s+(?:tokens?|supply))?` : String.raw`(?:freeze|be\s+frozen)(?:\s+(?:my\s+|your\s+)?(?:tokens?|wallets?|accounts?))?`}`,
      String.raw`${WHICH}\s+(?:have|has|had)(?:n['’]?t|\s+not)\s+revoked\s+(?:the\s+|their\s+|its\s+)?${kind}(?:\s+authorit(?:y|ies))?`,
      String.raw`(?:${kind}\s+authorit(?:y|ies))\s+(?:on|for|of)\s+(?:any|which)(?:\s+${ROWS})*`,
    ].join("|"),
  );
const MINT_AUTHORITY_ASK = authorityAsk("mint");
const FREEZE_AUTHORITY_ASK = authorityAsk("freeze");

const AMOUNT = String.raw`\$?\s*(?:\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)\s*(?:k|m|mm|mil|million|thousand|grand)?(?:\s*(?:usd|dollars?|bucks))?`;
const AMOUNT_PARTS = /\$?\s*(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)\s*(k|m|mm|mil|million|thousand|grand)?\b/i;
const ABOVE = String.raw`(?:above|over|more\s+than|greater\s+than|at\s+least|north\s+of|>=?|with\s+more\s+than|higher\s+than|bigger\s+than|exceeding)`;
const BELOW = String.raw`(?:below|under|less\s+than|lower\s+than|at\s+most|south\s+of|<=?|with\s+less\s+than|smaller\s+than)`;
const LIQ = String.raw`(?:(?:in\s+|of\s+)?(?:liquidity|liq|tvl))`;
const LIQUIDITY_FILTER_ASK = whole(
  [
    String.raw`${WHICH}\s+(?:(?:that\s+|which\s+)?(?:have|has|had|got|with|are|is)\s+)?(?:${ABOVE}|${BELOW})\s+${AMOUNT}\s*${LIQ}`,
    String.raw`${WHICH}\s+(?:(?:that\s+|which\s+)?(?:have|has|had|got|with|where)\s+)?${LIQ}\s+(?:is\s+|are\s+)?(?:${ABOVE}|${BELOW})\s+${AMOUNT}`,
    String.raw`(?:filter|narrow|limit|cut)(?:\s+(?:it|them|that|these|those|the\s+(?:list|scan|pools?|rows?)))?(?:\s+(?:down|out))?\s+(?:to|by|for)\s+(?:${ROWS}\s+)?(?:(?:with|having)\s+)?(?:${LIQ}\s+)?(?:${ABOVE}|${BELOW})\s+${AMOUNT}(?:\s*${LIQ})?`,
    String.raw`(?:${ABOVE}|${BELOW})\s+${AMOUNT}\s*${LIQ}(?:\s+only)?`,
    String.raw`${LIQ}\s+(?:${ABOVE}|${BELOW})\s+${AMOUNT}(?:\s+only)?`,
  ].join("|"),
);

/** The largest threshold a filter ask can name: above it the number is not a liquidity figure. */
const MAX_FILTER_USD = 1_000_000_000_000;

/** "which ones have mint authority?", "only the ones above 50k liquidity": the filter asked for, or null. */
export function parseScanFilterAsk(text: string): ScanFilter | null {
  if (text.length > 100) return null;
  if (MINT_AUTHORITY_ASK.test(text)) return { kind: "mint_authority" };
  if (FREEZE_AUTHORITY_ASK.test(text)) return { kind: "freeze_authority" };
  if (!LIQUIDITY_FILTER_ASK.test(text)) return null;
  const amount = AMOUNT_PARTS.exec(text);
  if (!amount) return null;
  const unit = (amount[2] ?? "").toLowerCase();
  const scale = unit === "k" || unit === "thousand" || unit === "grand" ? 1_000 : unit ? 1_000_000 : 1;
  const usd = Number(amount[1].replace(/,/g, "")) * scale;
  if (!Number.isFinite(usd) || usd <= 0 || usd > MAX_FILTER_USD) return null;
  return { kind: "liquidity", side: new RegExp(BELOW, "i").test(text) ? "below" : "above", usd };
}

/** Which scan a reply read, in the visitor's terms (the same words the ranking replies use). */
export function scanLabel(props: PoolScanCardProps, sameList: boolean): string {
  const sample = props.dataFreshness === "saved_sample";
  if (sameList) return sample ? "the scan above (a saved sample, not live)" : "the scan above";
  return sample
    ? "the saved sample scan on the card below (not live; the list may differ from the one above)"
    : "a fresh scan, on the card below (the list may differ from the one above)";
}

const rowName = (row: PoolScanRow, index: number): string => `row ${index + 1} ${row.pair}`;
const listOr = (items: string[], none: string): string => (items.length > 0 ? items.join("; ") : none);
const NOT_ADVICE = "Data only — not investment advice.";

/**
 * A filter of the scan's rows, in words: how many of how many pass, which, and which could not be
 * judged. `sameList` is true when the scan lists the same mints in the same order as the one in the chat.
 */
export function poolScanFilterReply(props: PoolScanCardProps, filter: ScanFilter, sameList: boolean): string {
  const label = scanLabel(props, sameList);
  const total = props.rows.length;
  if (total === 0) return `There are no rows in ${label}, so there is nothing to filter. ${props.attribution}. ${NOT_ADVICE}`;
  const rows = props.rows.map((row, index) => ({ row, index }));

  if (filter.kind === "liquidity") {
    const threshold = formatCompactUsd(filter.usd);
    const known = rows.filter(({ row }) => row.liquidityUsd !== null);
    const pass = known.filter(({ row }) => (filter.side === "above" ? (row.liquidityUsd as number) > filter.usd : (row.liquidityUsd as number) < filter.usd));
    const fail = known.filter((entry) => !pass.includes(entry));
    const unknown = rows.filter(({ row }) => row.liquidityUsd === null);
    const line = ({ row, index }: { row: PoolScanRow; index: number }) => `${rowName(row, index)}, ${formatCompactUsd(row.liquidityUsd)}`;
    const other = filter.side === "above" ? "At or below it" : "At or above it";
    const parts = [
      `${pass.length} of the ${total} ${total === 1 ? "row" : "rows"} in ${label} ${pass.length === 1 ? "has" : "have"} liquidity ${filter.side} ${threshold}${pass.length > 0 ? `: ${pass.map(line).join("; ")}` : ""}.`,
      fail.length > 0 ? `${other}: ${fail.map(line).join("; ")}.` : "",
      unknown.length > 0 ? `No liquidity figure from CoinGecko, so not counted either way: ${unknown.map(({ row, index }) => rowName(row, index)).join("; ")}.` : "",
      `Liquidity is a CoinGecko field; the filter is applied here to the rows of that scan and is not a rating. ${props.attribution}. ${NOT_ADVICE}`,
    ];
    return parts.filter(Boolean).join(" ");
  }

  const field = filter.kind === "mint_authority" ? "mintAuthority" : "freezeAuthority";
  const name = filter.kind === "mint_authority" ? "mint authority" : "freeze authority";
  // "unchecked": the token info call failed, so the authority was not looked up at all.
  const checked = rows.filter(({ row }) => row.riskTag !== "unchecked");
  const unchecked = rows.filter(({ row }) => row.riskTag === "unchecked");
  const open = checked.filter(({ row }) => row[field] !== "revoked");
  const revoked = checked.filter(({ row }) => row[field] === "revoked");
  const names = (entries: typeof rows) => entries.map(({ row, index }) => rowName(row, index));
  const parts = [
    `${open.length} of the ${total} ${total === 1 ? "row" : "rows"} in ${label} ${open.length === 1 ? "has" : "have"} a ${name} that CoinGecko does not report as revoked${open.length > 0 ? `: ${names(open).join("; ")}` : ""}.`,
    `Reported revoked: ${listOr(names(revoked), "none")}.`,
    unchecked.length > 0 ? `Not looked up (token info was unavailable), so not counted either way: ${names(unchecked).join("; ")}.` : "",
    `The scan holds two states for a ${name}: reported revoked, or not reported revoked. The second is counted as a red flag; it does not prove the authority is still in use.`,
    `The authority comes from CoinGecko token info; the red-flag count is app-side. ${POOL_SCAN_COMPUTED_DISCLAIMER} ${props.attribution}. ${NOT_ADVICE}`,
  ];
  return parts.filter(Boolean).join(" ");
}

// ---------------------------------------------------------------------------
// Pool scan: compare two rows
// ---------------------------------------------------------------------------

const ORDINALS: Readonly<Record<string, number>> = {
  first: 1, "1st": 1, top: 1, second: 2, "2nd": 2, third: 3, "3rd": 3, fourth: 4, "4th": 4, fifth: 5, "5th": 5, sixth: 6, "6th": 6,
};
const ORD = String.raw`first|1st|second|2nd|third|3rd|fourth|4th|fifth|5th|sixth|6th`;
const ROW_REF = (name: string) => String.raw`(?:(?:the\s+)?(?<${name}w>${ORD})(?:\s+(?:one|pool|token|row|pair))?|(?:#\s*|row\s+|pool\s+|number\s+|no\.?\s*)?(?<${name}n>[1-9]))`;
const VERSUS = String.raw`(?:and|vs\.?|versus|with|to|against|or|&)`;
const COMPARE_ROWS_ASK = whole(
  [
    String.raw`(?:compare|diff|contrast)\s+(?:the\s+)?(?<pair>first|top)\s+(?:two|2)(?:\s+(?:ones|pools?|tokens?|rows?|pairs?))?`,
    String.raw`(?:compare|diff|contrast)\s+(?:rows?\s+|pools?\s+)?${ROW_REF("a")}\s+${VERSUS}\s+${ROW_REF("b")}`,
    String.raw`${ROW_REF("c")}\s+(?:vs\.?|versus)\s+${ROW_REF("d")}`,
    String.raw`(?:how\s+do(?:es)?|what(?:'s|’s|\s+is)\s+the\s+difference\s+between)\s+(?:the\s+)?(?<pair2>first|top)\s+(?:two|2)(?:\s+(?:ones|pools?|tokens?|rows?|pairs?))?(?:\s+compare)?`,
  ].join("|"),
);

/** "compare the first two", "compare #1 and #3", "first vs second": the two row numbers, or null. */
export function parseScanCompareAsk(text: string): [number, number] | null {
  if (text.length > 80) return null;
  const groups = COMPARE_ROWS_ASK.exec(text)?.groups;
  if (!groups) return null;
  if (groups.pair || groups.pair2) return [1, 2];
  const ref = (word?: string, num?: string) => (word ? ORDINALS[word.toLowerCase()] : num ? Number(num) : null);
  const a = ref(groups.aw ?? groups.cw, groups.an ?? groups.cn);
  const b = ref(groups.bw ?? groups.dw, groups.bn ?? groups.dn);
  return a && b && a !== b ? [a, b] : null;
}

const authorityWord = (row: PoolScanRow, field: "mintAuthority" | "freezeAuthority"): string =>
  row.riskTag === "unchecked" ? "not looked up" : row[field] === "revoked" ? "reported revoked" : "not reported revoked";

function compareLine(row: PoolScanRow, index: number, asOf: string | null): string {
  const unchecked = row.riskTag === "unchecked";
  const age = formatPoolAge(row.poolCreatedAt, asOf);
  const holders = row.holdersCount === null ? (unchecked ? "not looked up" : "no figure") : row.holdersCount.toLocaleString("en-US");
  const top10 = row.top10HoldersPct === null ? (unchecked ? "not looked up" : "no figure") : `${row.top10HoldersPct.toFixed(1)}%`;
  return [
    `Row ${index + 1} ${row.pair}: liquidity ${row.liquidityUsd === null ? "no figure" : formatCompactUsd(row.liquidityUsd)}`,
    `24h volume ${row.volume24hUsd === null ? "no figure" : formatCompactUsd(row.volume24hUsd)}`,
    `pool age ${age === "—" ? "no creation time" : age}`,
    `holders ${holders}`,
    `top 10 holders ${top10}`,
    `mint authority ${authorityWord(row, "mintAuthority")}`,
    `freeze authority ${authorityWord(row, "freezeAuthority")}`,
    `${formatPoolRiskTag(row)}${row.flags.length > 0 ? ` (${row.flags.join("; ")})` : ""}`,
    `GT Score ${unchecked ? "not looked up" : formatGtScore(row.gtScore)}`,
  ].join(", ");
}

/** Two rows of the scan side by side, each field as the card holds it. No verdict. */
export function poolScanCompareReply(props: PoolScanCardProps, rows: readonly [number, number], sameList: boolean): string {
  const label = scanLabel(props, sameList);
  const tail = `Liquidity, volume, pool age, holders, authorities and GT Score are CoinGecko fields; the red-flag count is app-side. ${POOL_SCAN_COMPUTED_DISCLAIMER} Zero flags is not a safety rating. ${props.attribution}. ${NOT_ADVICE}`;
  const missing = rows.filter((n) => n > props.rows.length);
  if (missing.length > 0) {
    const count = props.rows.length;
    return `I can't compare ${rows.map((n) => `row ${n}`).join(" and ")}: ${label} has ${count} ${count === 1 ? "row" : "rows"}, so there is no row ${missing.join(" or ")}. Name two rows it has, for example "compare the first two".`;
  }
  const [a, b] = rows;
  return `Rows ${a} and ${b} of ${label}, as the scan holds them.\n${compareLine(props.rows[a - 1], a - 1, props.asOf)}.\n${compareLine(props.rows[b - 1], b - 1, props.asOf)}.\nI list the fields and give no verdict on which is better. For one token in full, ask "inspect the first one". ${tail}`;
}

// ---------------------------------------------------------------------------
// Pool scan: the other mode
// ---------------------------------------------------------------------------

const NEW_WORDS = String.raw`new|newest|latest|fresh|freshest|recent|just\s+launched|newly\s+launched`;
const TRENDING_WORDS = String.raw`trending|hot|hottest|popular`;
const MODE_ROWS = String.raw`(?:ones?|pools?|pairs?|tokens?|coins?|launches)`;
const modeAsk = (words: string) =>
  whole(
    [
      String.raw`(?:what|how)\s+about\s+(?:the\s+)?(?:${words})(?:\s+${MODE_ROWS})?`,
      String.raw`(?:the\s+)?(?:${words})(?:\s+${MODE_ROWS})?`,
      String.raw`(?:show|list|give|see|get|scan|try|do)(?:\s+me)?\s+(?:the\s+)?(?:${words})(?:\s+${MODE_ROWS})?`,
      String.raw`(?:switch|change)\s+to\s+(?:the\s+)?(?:${words})(?:\s+${MODE_ROWS})?`,
      String.raw`(?:any|are\s+there(?:\s+any)?)\s+(?:${words})\s+${MODE_ROWS}`,
    ].join("|"),
  );
const NEW_MODE_ASK = modeAsk(NEW_WORDS);
const TRENDING_MODE_ASK = modeAsk(TRENDING_WORDS);

/** "what about new ones?", "and the trending ones?" straight after a scan: the scan mode asked for, or null. */
export function parseScanModeAsk(text: string): PoolScanMode | null {
  if (text.length > 60) return null;
  if (NEW_MODE_ASK.test(text)) return "new";
  return TRENDING_MODE_ASK.test(text) ? "trending" : null;
}

/** One sentence before the scan card when the mode was read from a follow-up. */
export function scanModeNote(mode: PoolScanMode, previous: PoolScanMode): string {
  const name = mode === "new" ? "newest" : "trending";
  return mode === previous
    ? `The scan above already lists the ${name} Solana pools; here it is again.`
    : `Switched from the ${previous === "new" ? "newest" : "trending"} pools to the ${name} Solana pools.`;
}

// ---------------------------------------------------------------------------
// Token dossier: one market figure
// ---------------------------------------------------------------------------

export type DossierField = "market_cap" | "fdv" | "liquidity" | "volume" | "price";

const PRON = String.raw`(?:it|this|that|(?:this|that)\s+one|(?:this|that|the)\s+(?:token|coin|mint|pool))`;
const OF_IT = String.raw`(?:\s+(?:of|for|on|in)\s+${PRON})?`;
const WHAT = String.raw`(?:(?:what(?:'?s|’s|\s+is|\s+was)|how\s+(?:much|big|large|high|deep)\s+is|tell\s+me|show(?:\s+me)?|give\s+me|and|what\s+about|how\s+about)\s+)?(?:(?:its|the|their|current)\s+)*`;
const FIELD_WORDS: ReadonlyArray<readonly [DossierField, string]> = [
  ["market_cap", String.raw`(?:market\s*cap(?:itali[sz]ation)?|mcap|mkt\s*cap|m\.?c\.?)`],
  ["fdv", String.raw`(?:fdv|fully[- ]diluted(?:\s+(?:valuation|value|market\s*cap))?)`],
  ["liquidity", String.raw`(?:(?:pool\s+)?liquidity|liq|tvl)`],
  ["volume", String.raw`(?:(?:24\s*h(?:r|our)?s?\s+|daily\s+|trading\s+|24[- ]hour\s+)?(?:volume|vol)(?:\s+(?:today|24\s*h(?:r|our)?s?))?)`],
  ["price", String.raw`(?:(?:current\s+|usd\s+|token\s+|spot\s+)?price(?:\s+(?:now|today|right\s+now|in\s+usd))?)`],
];
const FIELD_ASKS: ReadonlyArray<readonly [DossierField, RegExp]> = FIELD_WORDS.map(([field, words]) => [
  field,
  whole(
    [
      String.raw`${WHAT}${words}${OF_IT}`,
      String.raw`how\s+much\s+${words}\s+(?:does|did|has)\s+${PRON}\s+(?:have|got|do|trade)`,
      String.raw`how\s+much\s+${words}(?:\s+is\s+(?:there|in\s+(?:it|the\s+pool)))?`,
      String.raw`(?:does|do)\s+${PRON}\s+have\s+(?:a\s+|an\s+|any\s+|much\s+)?${words}`,
    ].join("|"),
  ),
]);
const PRICE_EXTRA_ASK = whole(
  [String.raw`how\s+much\s+(?:is|does)\s+${PRON}(?:\s+(?:cost|worth|trade\s+(?:at|for)|go\s+for))?`, String.raw`what(?:'?s|’s|\s+is)\s+${PRON}\s+(?:worth|trading\s+at|priced\s+at)`].join("|"),
);
const VOLUME_EXTRA_ASK = whole(String.raw`how\s+much\s+(?:is\s+)?${PRON}\s+(?:trading|traded|trades)(?:\s+(?:today|daily|a\s+day|per\s+day))?`);
const LIQUIDITY_EXTRA_ASK = whole(String.raw`how\s+liquid\s+is\s+${PRON}`);

/** "what is the market cap?", "fdv?", "liquidity?", "24h volume?", "price?" after a dossier: the figure asked for, or null. */
export function parseDossierFieldAsk(text: string): DossierField | null {
  if (text.length > 70) return null;
  const hit = FIELD_ASKS.find(([, pattern]) => pattern.test(text))?.[0];
  if (hit) return hit;
  if (PRICE_EXTRA_ASK.test(text)) return "price";
  if (VOLUME_EXTRA_ASK.test(text)) return "volume";
  return LIQUIDITY_EXTRA_ASK.test(text) ? "liquidity" : null;
}

const shortMint = (address: string): string => `${address.slice(0, 4)}…${address.slice(-4)}`;
const signedPct = (value: number): string => `${value > 0 ? "+" : value < 0 ? "−" : ""}${Math.abs(value).toFixed(2)}%`;

/** One market figure of the dossier's top pool, or a plain statement that the dossier does not hold it. */
export function dossierFieldReply(props: TokenDossierCardProps, field: DossierField): string {
  const lead = props.dataFreshness === "saved_sample" ? "Saved sample, not live data. " : "";
  const who = `${props.symbol} (mint ${shortMint(props.mint)})`;
  const tail = `These are CoinGecko figures for the token's top pool, as the dossier holds them (${props.attribution}). ${NOT_ADVICE}`;
  const pool = props.pool;
  if (field === "market_cap") {
    const fdv = pool?.fdvUsd ?? null;
    const instead = fdv === null ? "" : ` What it does hold is the top pool's FDV (fully diluted valuation), ${formatCompactUsd(fdv)}; that is a different figure and I won't present it as the market cap.`;
    return `${lead}The dossier for ${who} does not hold a market cap: CoinGecko's pool data, which the dossier reads, gives none here.${instead} ${tail}`;
  }
  if (!pool) {
    return `${lead}The dossier for ${who} has no top pool this time, so it holds no price, liquidity, volume or FDV. Send /token ${props.mint} to load it again. ${props.attribution}. ${NOT_ADVICE}`;
  }
  const none = (name: string) => `${lead}The dossier for ${who} does not hold ${name} this time: CoinGecko returned none for its top pool. ${tail}`;
  switch (field) {
    case "fdv":
      return pool.fdvUsd === null ? none("an FDV") : `${lead}FDV (fully diluted valuation) of ${who}: ${formatCompactUsd(pool.fdvUsd)}, from its top pool. The dossier holds no separate market cap. ${tail}`;
    case "liquidity":
      return pool.liquidityUsd === null ? none("a liquidity figure") : `${lead}Liquidity of ${who}'s top pool: ${formatCompactUsd(pool.liquidityUsd)}. It is that one pool's liquidity, not the token's total across pools. ${tail}`;
    case "volume":
      return pool.volume24hUsd === null ? none("a 24h volume") : `${lead}24h volume of ${who}'s top pool: ${formatCompactUsd(pool.volume24hUsd)}. It is that one pool's volume, not the token's total across pools. ${tail}`;
    case "price": {
      if (pool.priceUsd === null) return none("a price");
      const change = pool.priceChange24hPct === null ? "" : ` (${signedPct(pool.priceChange24hPct)} over 24h)`;
      return `${lead}Price of ${who}: ${formatReadUsd(pool.priceUsd)}${change}, from its top pool. ${tail}`;
    }
  }
}

// ---------------------------------------------------------------------------
// RWA card: the NYSE session split
// ---------------------------------------------------------------------------

/** The split's window in days: `splitNyseSessions(hourlySeries, 30)` in src/lib/coingecko/rwa.ts. */
export const NYSE_SPLIT_WINDOW_DAYS = 30;
/** The regular session as the RWA card labels it (src/components/cards/RwaBreakdownCard.tsx). */
export const NYSE_REGULAR_SESSION_LABEL = "09:30–16:00 ET";

/**
 * The split itself must be named: "nyse" with session, split or hours, "session split",
 * "off-hours" or "regular session". A bare "session" or "market hours" is not it ("does my login
 * session work on mobile?", "what does market hours mean for crypto?").
 */
const NYSE_SPLIT_SUBJECT =
  /\bnyse\s+(?:(?:regular\s+)?session|(?:session\s+)?(?:return\s+)?(?:split|breakdown)|(?:regular\s+|trading\s+|market\s+)?hours?)\b|\bsession\s+(?:return\s+)?(?:split|breakdown)\b|\b(?:split|breakdown)\s+(?:by|between|across|of)\s+(?:the\s+)?(?:nyse|sessions?)\b|\boff[- ]hours?\b|\bregular[- ](?:session|hours?)\b|\bafter[- ]hours?\s+returns?\b/i;
/** "is the session split good?": a judgement, which the explainer alone would not answer. */
const NYSE_SPLIT_OPINION =
  /\b(?:good|bad|great|terrible|bullish|bearish|worth|should|buy|sell|better|worse|best|worst|healthy|strong|weak|safe|risky|signal|matter|matters|important|predict|predicts|tell\s+(?:me|us)\s+(?:anything|something))\b/i;
/** Something else in the message owns the words: a login, a browser or a trading plan. */
const NYSE_SPLIT_OTHER_SUBJECT = /\b(?:log\s?in|login|sign\s?in|wallet|browser|mobile|cookie|account|password|chat|crypto\s+market)\b/i;

export type NyseSplitAsk = "explain" | "opinion";

/** "what is the nyse session split?" (explain), "is the session split good?" (opinion), or null. */
export function parseNyseSplitAsk(text: string): NyseSplitAsk | null {
  if (text.length > 100 || !NYSE_SPLIT_SUBJECT.test(text) || NYSE_SPLIT_OTHER_SUBJECT.test(text)) return null;
  return NYSE_SPLIT_OPINION.test(text) ? "opinion" : "explain";
}

/** "what is the nyse session split?", "how is the off-hours return computed?". */
export function isNyseSplitAsk(text: string): boolean {
  return parseNyseSplitAsk(text) === "explain";
}

/** Said first when the ask was for a judgement: the split is a description, not a verdict. */
export const NYSE_SPLIT_NO_VERDICT =
  "I can't call a session split good or bad: it describes which hours past price moves fell in, and says nothing about what comes next. Here is what it is and what the card shows.";

/** What the split is, and the two figures on the card in view. */
export function rwaNyseSplitReply(props: RwaBreakdownCardProps, ask: NyseSplitAsk = "explain"): string {
  const verdict = ask === "opinion" ? `${NYSE_SPLIT_NO_VERDICT} ` : "";
  const lead = isLiveRwaAttribution(props.attribution)
    ? ""
    : props.attribution.toLowerCase().includes("partly saved")
      ? "Partly saved sample data, not fully live. "
      : "Saved sample, not live data. ";
  const what = `The NYSE session split on the ${props.symbol} card sorts the last ${NYSE_SPLIT_WINDOW_DAYS} days of hourly price moves into two groups: hours inside the NYSE regular session (${NYSE_REGULAR_SESSION_LABEL} on trading days) and every other hour (nights, weekends and market holidays), when the tokenized asset still trades on Solana. Each figure is the cumulative return of its group.`;
  const figures =
    props.nyseRegularPct === null || props.nyseOffHoursPct === null
      ? `The ${props.symbol} card has no split this time: there was not enough hourly price history to compute one.`
      : `For ${props.name} (${props.symbol}): regular session ${signedPct(props.nyseRegularPct)}, off-hours ${signedPct(props.nyseOffHoursPct)}.`;
  return `${verdict}${lead}${what} ${figures} ${POOL_SCAN_COMPUTED_DISCLAIMER} It is computed here from CoinGecko's hourly market chart. ${props.attribution}. ${NOT_ADVICE}`;
}

// ---------------------------------------------------------------------------
// Two charts in view: compare them
// ---------------------------------------------------------------------------

const BOTH = String.raw`(?:them|those|these|the\s+two|both|those\s+two|these\s+two|the\s+two\s+(?:charts?|coins?|tokens?)|both\s+(?:charts?|coins?|tokens?)|the\s+(?:charts?|coins?))`;
const CHART_COMPARE_ASK = whole(
  [
    String.raw`(?:can\s+you\s+|could\s+you\s+)?(?:compare|contrast)\s+${BOTH}`,
    String.raw`how\s+do\s+(?:they|${BOTH})\s+compare`,
    String.raw`which(?:\s+(?:one|coin|token|of\s+(?:them|those|these|the\s+two)))?\s+(?:did|has\s+done|is\s+doing|performed|moved|gained|rose|went\s+up|dropped|fell|lost|is\s+up|is\s+down)\s*(?:better|best|worse|worst|more|most|less|least)?`,
    String.raw`which(?:\s+(?:one|coin|token))?\s+(?:is|was)\s+(?:the\s+)?(?:better|stronger|weaker|more\s+volatile|less\s+volatile)(?:\s+performer)?`,
    String.raw`(?:what(?:'?s|’s|\s+is)\s+the\s+difference(?:\s+between\s+${BOTH})?|side\s+by\s+side)`,
  ].join("|"),
);

/** A window at the end of the ask: "over 30 days", "7d", "this month", "in the last week". */
const TRAILING_WINDOW =
  /[\s,]+(?:(?:over|for|in|during|across|on)\s+)?(?:the\s+)?(?:(?:last|past)\s+)?(?:\d{1,4}\s*(?:h|hr|hrs|hours?|d|days?|w|wk|weeks?|mo|months?|m|y|yr|yrs|years?)|(?:a|one|this|the)\s+(?:day|week|month|quarter|year)|today|24\s*hours?)(?:\s+(?:chart|window|timeframe))?\s*[?.!]*\s*$/i;

/** "compare them", "which did better?" with two charts in view; a trailing window is allowed. */
export function isChartCompareAsk(text: string): boolean {
  if (text.length > 80) return false;
  return CHART_COMPARE_ASK.test(text) || CHART_COMPARE_ASK.test(text.replace(TRAILING_WINDOW, ""));
}

/** True when the compare ask names its own window ("compare them over 30 days"). */
export function chartCompareNamesWindow(text: string): boolean {
  return !CHART_COMPARE_ASK.test(text) && TRAILING_WINDOW.test(text);
}

interface ChartWindow {
  symbol: string;
  changePct: number;
  low: number | null;
  high: number | null;
  rangePct: number | null;
  price: number;
}

function chartWindow(chart: ChartCardProps): ChartWindow {
  const prices = chart.points.map((point) => point.price).filter((price) => Number.isFinite(price) && price > 0);
  const low = prices.length > 0 ? Math.min(...prices) : null;
  const high = prices.length > 0 ? Math.max(...prices) : null;
  return {
    symbol: chart.symbol,
    changePct: Number(chart.changePct.toFixed(2)),
    low,
    high,
    rangePct: low !== null && high !== null && low > 0 ? Number((((high - low) / low) * 100).toFixed(2)) : null,
    price: chart.currentPriceUsd,
  };
}

const WINDOW_WORDS: Readonly<Record<ChartCardProps["timeframe"], string>> = { "24h": "24-hour", "7d": "7-day", "30d": "30-day", "90d": "90-day" };

/**
 * The two charts' windows side by side: each one's change and low-to-high range, then which
 * changed more and which ranged wider. Both charts must be for the same window (the caller loads
 * them that way).
 */
export function chartCompareReply(first: ChartCardProps, second: ChartCardProps): string {
  const sample = isSampleChart(first) || isSampleChart(second);
  const a = chartWindow(first);
  const b = chartWindow(second);
  const window = WINDOW_WORDS[first.timeframe];
  const line = (w: ChartWindow) =>
    `${w.symbol}: ${signedPct(w.changePct)}, ${sample ? "ends at" : "now"} ${formatReadUsd(w.price)}${w.low !== null && w.high !== null && w.rangePct !== null ? `, range ${formatReadUsd(w.low)} to ${formatReadUsd(w.high)} (high ${w.rangePct.toFixed(2)}% above low)` : ", no range (no price points)"}`;
  const change =
    a.changePct === b.changePct
      ? `Both changed by the same amount (${signedPct(a.changePct)}).`
      : (() => {
          const [top, bottom] = a.changePct > b.changePct ? [a, b] : [b, a];
          return `${top.symbol} had the higher change over the window, by ${(top.changePct - bottom.changePct).toFixed(2)} percentage points (${signedPct(top.changePct)} against ${signedPct(bottom.changePct)}).`;
        })();
  const range =
    a.rangePct === null || b.rangePct === null || a.rangePct === b.rangePct
      ? ""
      : ` ${a.rangePct > b.rangePct ? a.symbol : b.symbol} had the wider range (${Math.max(a.rangePct, b.rangePct).toFixed(2)}% against ${Math.min(a.rangePct, b.rangePct).toFixed(2)}%).`;
  const lead = sample ? "Saved sample data, not live prices. " : "";
  return `${lead}${a.symbol} and ${b.symbol} over the ${sample ? "recorded " : ""}${window} window of their charts.\n${line(a)}.\n${line(b)}.\n${change}${range} The comparison is computed here from the two charts' own points. ${POOL_SCAN_COMPUTED_DISCLAIMER} Prices: ${first.attribution}. A past window says nothing about the next one. ${NOT_ADVICE}`;
}
