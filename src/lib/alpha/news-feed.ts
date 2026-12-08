import "server-only";

import { UnifiedAlphaFeedItemSchema, WRAPPED_SOL_MINT, type UnifiedAlphaFeedItem } from "@/contracts";
import { getCoinGeckoCache } from "@/lib/coingecko/cache";
import { resolveCoinGeckoApiKey, resolveCoinGeckoProBaseUrl } from "@/lib/coingecko/client";
import { cleanLine, sanitizeUpstreamText } from "@/lib/http/text";
import { formatCoinIdLabel, safeHttpsSourceUrl } from "./coin-names";

export const COMPUTED_DISCLAIMER = "App-computed — not a CoinGecko field.";

const COINGECKO_HOME = "https://www.coingecko.com";
const SAMPLE_STAMP = "2026-12-04T15:00:00.000Z";

type FeedSource = UnifiedAlphaFeedItem["source"];
type AttributionKind = "coingecko" | "fomo" | "pump" | "stonkfun" | "x";

export interface UnifiedAlphaFeed {
  items: UnifiedAlphaFeedItem[];
  dataFreshness: "live" | "partly_saved" | "saved_sample";
  generatedAt: string;
  attribution: {
    provider: "CoinGecko";
    url: string;
    sourceLabel: string;
    computedDisclaimer: string;
  };
}

const FEED_ATTRIBUTION: UnifiedAlphaFeed["attribution"] = {
  provider: "CoinGecko",
  url: COINGECKO_HOME,
  sourceLabel: "Powered by CoinGecko API",
  computedDisclaimer: COMPUTED_DISCLAIMER,
};

function labelFor(kind: AttributionKind, hasScore: boolean): string {
  const head =
    kind === "coingecko" || kind === "x"
      ? `Data by CoinGecko API (${COINGECKO_HOME})`
      : kind === "fomo"
        ? "x4o2 FOMO pulse (https://fomo.x4o2.com)"
        : kind === "pump"
          ? "x4o2 Pump pulse (https://pump.x4o2.com)"
          : "x4o2 StonkFun pulse (https://stonkfun.x4o2.com)";
  return hasScore ? `${head}. Conviction score: ${COMPUTED_DISCLAIMER}` : head;
}

function clampScore(score: number): number {
  if (!Number.isFinite(score)) return 40;
  return Math.max(0, Math.min(100, Math.round(score)));
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function asString(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function asNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function formatSigned(value: number): string {
  return `${value > 0 ? "+" : ""}${value.toFixed(2)}%`;
}

function convictionFromChange(changePct: number | null, rank: number | null): number {
  const fromChange = changePct == null ? 45 : 50 + changePct * 1.5;
  const fromRank = rank == null ? 0 : Math.max(0, 8 - Math.min(rank, 8));
  return clampScore(fromChange + fromRank);
}

function publishedFrom(value: unknown, fallback: string): string {
  if (typeof value === "number" && Number.isFinite(value)) {
    const ms = value < 1e12 ? value * 1000 : value;
    const date = new Date(ms);
    if (!Number.isNaN(date.getTime())) return date.toISOString();
  }
  if (typeof value === "string") {
    const date = new Date(value);
    if (!Number.isNaN(date.getTime())) return date.toISOString();
  }
  return fallback;
}

function collectBatchCoinNames(trendingPayload: unknown, gainersPayload: unknown): Map<string, string> {
  const names = new Map<string, string>();
  const coins = asRecord(trendingPayload)?.coins;
  if (Array.isArray(coins)) {
    for (const row of coins) {
      const wrapper = asRecord(row);
      const entry = asRecord(wrapper?.item) ?? wrapper;
      const id = asString(entry?.id);
      const name = asString(entry?.name);
      if (id && name) names.set(id.toLowerCase(), name);
    }
  }
  const gainersRecord = asRecord(gainersPayload);
  for (const key of ["top_gainers", "top_losers"] as const) {
    const rows = gainersRecord?.[key];
    if (!Array.isArray(rows)) continue;
    for (const row of rows) {
      const entry = asRecord(row);
      const id = asString(entry?.id);
      const name = asString(entry?.name);
      if (id && name) names.set(id.toLowerCase(), name);
    }
  }
  return names;
}

function finishItem(input: {
  id: string;
  source: FeedSource;
  title: string;
  summary: string;
  publishedAt: string;
  attributionKind: AttributionKind;
  handle?: string;
  relatedCoinIds?: string[];
  solanaMint?: string;
  symbol?: string;
  priceDeltaSincePostPct?: number | null;
  convictionScore?: number;
  url?: string;
}): UnifiedAlphaFeedItem | null {
  const title = sanitizeUpstreamText(input.title, 180) || cleanLine(input.title, 180);
  const summary = sanitizeUpstreamText(input.summary, 400) || cleanLine(input.summary, 400);
  const handle = input.handle ? sanitizeUpstreamText(input.handle, 64) || undefined : undefined;
  const symbol = input.symbol ? sanitizeUpstreamText(input.symbol, 24) || undefined : undefined;
  const convictionScore = input.convictionScore === undefined ? undefined : clampScore(input.convictionScore);
  const parsed = UnifiedAlphaFeedItemSchema.safeParse({
    id: cleanLine(input.id, 120),
    source: input.source,
    title,
    summary,
    handle,
    relatedCoinIds: input.relatedCoinIds ?? [],
    solanaMint: input.solanaMint,
    symbol,
    priceDeltaSincePostPct: input.priceDeltaSincePostPct ?? null,
    convictionScore,
    url: safeHttpsSourceUrl(input.url) ?? undefined,
    publishedAt: input.publishedAt,
    attributionLabel: labelFor(input.attributionKind, convictionScore !== undefined),
  });
  return parsed.success ? parsed.data : null;
}

function savedItems(): UnifiedAlphaFeedItem[] {
  const built = [
    finishItem({
      id: "sample:cg-news:circle",
      source: "coingecko_news",
      title: "Saved sample: Circle RWA coverage",
      summary:
        "Saved sample while CoinGecko news is unreachable. Desk default remains Circle (CRCL), with the NYSE off-hours split computed locally.",
      publishedAt: SAMPLE_STAMP,
      attributionKind: "coingecko",
      relatedCoinIds: ["circle-internet-group"],
      symbol: "CRCL",
    }),
    finishItem({
      id: "sample:cg-trending:solana",
      source: "coingecko_trending",
      title: "Saved sample: Solana trending",
      summary: "Saved sample of the Solana trending board. Live rank and 24h change replace this row when CoinGecko answers.",
      publishedAt: SAMPLE_STAMP,
      attributionKind: "coingecko",
      relatedCoinIds: ["solana"],
      symbol: "SOL",
      solanaMint: WRAPPED_SOL_MINT,
      priceDeltaSincePostPct: null,
      convictionScore: 58,
      url: `${COINGECKO_HOME}/en/coins/solana`,
    }),
    finishItem({
      id: "sample:fomo:tape",
      source: "fomo",
      title: "Saved sample: FOMO whale tape",
      summary: "Saved sample of the fomo.x4o2.com leader tape. Wallet PnL still has to come from CoinGecko onchain before a blink.",
      publishedAt: SAMPLE_STAMP,
      attributionKind: "fomo",
      symbol: "FOMO",
      relatedCoinIds: ["solana"],
      convictionScore: 54,
      url: "https://fomo.x4o2.com",
    }),
    finishItem({
      id: "sample:pump:migration",
      source: "pump",
      title: "Saved sample: Pump migration",
      summary: "Saved sample of a pump.x4o2.com migration. Treat mint and freeze authority as unknown until a live pool info call.",
      publishedAt: SAMPLE_STAMP,
      attributionKind: "pump",
      symbol: "PUMP",
      relatedCoinIds: ["solana"],
      convictionScore: 47,
      url: "https://pump.x4o2.com",
    }),
    finishItem({
      id: "sample:stonkfun:launch",
      source: "stonkfun",
      title: "Saved sample: StonkFun launch",
      summary: "Saved sample of a stonkfun.x4o2.com launch. Pairing against SOL waits for a sandbox pass on the source alpha.",
      publishedAt: SAMPLE_STAMP,
      attributionKind: "stonkfun",
      symbol: "STNK",
      relatedCoinIds: ["solana"],
      convictionScore: 44,
      url: "https://stonkfun.x4o2.com",
    }),
    finishItem({
      id: "sample:x-alpha:narrative",
      source: "x_alpha",
      title: "Saved sample: CoinGecko alpha digest",
      summary:
        "Saved sample digest across Solana, Circle (CRCL), and the whale tape. The score is computed locally and is not a CoinGecko field.",
      publishedAt: SAMPLE_STAMP,
      attributionKind: "coingecko",
      handle: "anon#3133",
      relatedCoinIds: ["solana", "circle-internet-group"],
      convictionScore: 51,
    }),
  ];
  return built.filter((item): item is UnifiedAlphaFeedItem => item !== null);
}

const SAVED_ITEMS = savedItems();

export function savedUnifiedAlphaFeed(generatedAt = SAMPLE_STAMP): UnifiedAlphaFeed {
  return {
    items: SAVED_ITEMS,
    dataFreshness: "saved_sample",
    generatedAt,
    attribution: FEED_ATTRIBUTION,
  };
}

function coinGeckoRequest(): { base: string; headers: Record<string, string> } | null {
  const key = resolveCoinGeckoApiKey();
  if (!key || key.toLowerCase().includes("your-coingecko")) return null;
  return {
    base: resolveCoinGeckoProBaseUrl(),
    headers: { accept: "application/json", "x-cg-pro-api-key": key },
  };
}

async function getJson(url: string, headers: Record<string, string>): Promise<unknown | null> {
  try {
    const response = await fetch(url, {
      headers: { ...headers, "user-agent": "AnOnL.fun/0.1" },
      redirect: "error",
      signal: AbortSignal.timeout(2500),
      cache: "no-store",
    });
    if (!response.ok) return null;
    return await response.json();
  } catch {
    return null;
  }
}

function buildNewsSummary(input: {
  title: string;
  rawBody: string | null;
  sourceName: string | null;
  author: string | null;
  articleType: string | null;
  relatedCoinIds: string[];
  url: string | null;
  coinNames?: ReadonlyMap<string, string>;
}): string {
  if (input.rawBody && input.rawBody.toLowerCase() !== input.title.toLowerCase()) {
    return input.rawBody;
  }

  let outlet: string;
  if (input.sourceName) {
    const typeLabel =
      input.articleType && input.articleType.toLowerCase() !== "news"
        ? ` (${input.articleType.replace(/_/g, " ")})`
        : "";
    const byline =
      input.author && input.author.toLowerCase() !== input.sourceName.toLowerCase()
        ? ` · by ${input.author}`
        : "";
    outlet = `${input.sourceName}${typeLabel}${byline}`;
  } else if (input.author) {
    outlet = `By ${input.author}`;
  } else {
    outlet = "CoinGecko news";
  }

  const relatedLabels = input.relatedCoinIds
    .slice(0, 3)
    .map((coinId) => formatCoinIdLabel(coinId, input.coinNames));
  const relatedPart = relatedLabels.length > 0 ? ` · Related: ${relatedLabels.join(", ")}` : "";
  const tail = input.url ? " · Headline and link only from CoinGecko." : " · Headline only from CoinGecko.";
  return `${outlet}${relatedPart}${tail}`;
}

function parseNews(
  payload: unknown,
  nowIso: string,
  coinNames?: ReadonlyMap<string, string>,
): UnifiedAlphaFeedItem[] {
  const record = asRecord(payload);
  const rows = Array.isArray(payload) ? payload : record ? record.data : null;
  if (!Array.isArray(rows)) return [];
  const items: UnifiedAlphaFeedItem[] = [];
  for (const row of rows.slice(0, 5)) {
    const entry = asRecord(row);
    if (!entry) continue;
    const title = asString(entry.title);
    if (!title) continue;
    const id = String(entry.id ?? title);
    const relatedCoinIds = Array.isArray(entry.related_coin_ids)
      ? entry.related_coin_ids
          .map(asString)
          .filter((coinId): coinId is string => coinId !== null && /^[a-z0-9-]{1,100}$/i.test(coinId))
          .slice(0, 8)
      : [];
    const sourceName = asString(entry.source_name);
    const rawAuthor = asString(entry.author);
    const effectiveAuthor =
      rawAuthor &&
      (!sourceName ||
        (rawAuthor.toLowerCase() !== sourceName.toLowerCase() &&
          rawAuthor.toLowerCase() !== "news"))
        ? rawAuthor
        : null;
    const articleType = asString(entry.type);
    const url = safeHttpsSourceUrl(asString(entry.url) ?? undefined);
    const handle = effectiveAuthor ?? sourceName ?? undefined;
    const summary = buildNewsSummary({
      title,
      rawBody: asString(entry.description) ?? asString(entry.content),
      sourceName,
      author: effectiveAuthor,
      articleType,
      relatedCoinIds,
      url,
      coinNames,
    });
    const built = finishItem({
      id: `cg-news:${id}`.slice(0, 120),
      source: "coingecko_news",
      title,
      summary,
      handle,
      publishedAt: publishedFrom(
        entry.posted_at ?? entry.updated_at ?? entry.created_at ?? entry.published_at,
        nowIso,
      ),
      attributionKind: "coingecko",
      url: url ?? undefined,
      relatedCoinIds,
    });
    if (built) items.push(built);
  }
  return items;
}

function parseTrending(payload: unknown, nowIso: string): UnifiedAlphaFeedItem[] {
  const coins = asRecord(payload)?.coins;
  if (!Array.isArray(coins)) return [];
  const items: UnifiedAlphaFeedItem[] = [];
  for (const [index, row] of coins.slice(0, 5).entries()) {
    const wrapper = asRecord(row);
    const entry = asRecord(wrapper?.item) ?? wrapper;
    if (!entry) continue;
    const id = asString(entry.id);
    const name = asString(entry.name) ?? id;
    if (!id || !name) continue;
    const data = asRecord(entry.data);
    const changeBox = asRecord(data?.price_change_percentage_24h);
    const change =
      asNumber(changeBox?.usd) ??
      asNumber(data?.price_change_percentage_24h_usd) ??
      null;
    const roundedChange = change == null ? null : Number(change.toFixed(2));
    const score = asNumber(entry.score);
    const trendingPos = (score ?? index) + 1;
    const marketCapRank = asNumber(entry.market_cap_rank);
    const symbol = asString(entry.symbol)?.toUpperCase();
    const summaryParts = [`${name} (${symbol ?? id}) is #${trendingPos} on CoinGecko trending`];
    if (marketCapRank != null) summaryParts.push(`market cap rank #${marketCapRank}`);
    if (roundedChange != null) summaryParts.push(`${formatSigned(roundedChange)} (24h)`);
    const built = finishItem({
      id: `cg-trending:${id}`,
      source: "coingecko_trending",
      title: `${name} is trending`,
      summary: `${summaryParts.join(", ")}.`,
      publishedAt: nowIso,
      attributionKind: "coingecko",
      relatedCoinIds: [id],
      symbol: symbol ?? undefined,
      solanaMint: id === "solana" ? WRAPPED_SOL_MINT : undefined,
      priceDeltaSincePostPct: roundedChange,
      convictionScore:
        change == null && score == null
          ? undefined
          : convictionFromChange(change, score ?? index),
      url: `${COINGECKO_HOME}/en/coins/${encodeURIComponent(asString(entry.slug) ?? id)}`,
    });
    if (built) items.push(built);
  }
  return items;
}

function parseGainers(payload: unknown, nowIso: string): UnifiedAlphaFeedItem[] {
  const rows = asRecord(payload)?.top_gainers;
  if (!Array.isArray(rows)) return [];
  const items: UnifiedAlphaFeedItem[] = [];
  for (const [index, row] of rows.slice(0, 5).entries()) {
    const entry = asRecord(row);
    if (!entry) continue;
    const id = asString(entry.id);
    const name = asString(entry.name) ?? id;
    if (!id || !name) continue;
    const change = asNumber(entry.usd_24h_change) ?? asNumber(entry.usd_1h_change);
    const roundedChange = change == null ? null : Number(change.toFixed(2));
    const marketCapRank = asNumber(entry.market_cap_rank);
    const symbol = asString(entry.symbol)?.toUpperCase();
    const rank = index + 1;
    const changePart = roundedChange == null ? "" : ` (${formatSigned(roundedChange)} in 24h)`;
    const rankPart = marketCapRank == null ? "" : `, market cap rank #${marketCapRank}`;
    const built = finishItem({
      id: `cg-gainer:${id}`,
      source: "coingecko_trending",
      title: `${name} is #${rank} among 24h top gainers`,
      summary: `${name}${symbol ? ` (${symbol})` : ""} is #${rank} on CoinGecko 24h top gainers${changePart}${rankPart}.`,
      publishedAt: nowIso,
      attributionKind: "coingecko",
      relatedCoinIds: [id],
      symbol: symbol ?? undefined,
      priceDeltaSincePostPct: roundedChange,
      convictionScore: change == null ? undefined : convictionFromChange(change, index),
      url: `${COINGECKO_HOME}/en/coins/${encodeURIComponent(id)}`,
    });
    if (built) items.push(built);
  }
  return items;
}

function extractRows(payload: unknown): Record<string, unknown>[] {
  if (Array.isArray(payload)) {
    return payload.map(asRecord).filter((row): row is Record<string, unknown> => row !== null);
  }
  const record = asRecord(payload);
  if (!record) return [];
  for (const key of ["data", "tokens", "items", "pulses", "coins", "launches"]) {
    const value = record[key];
    if (Array.isArray(value)) {
      return value.map(asRecord).filter((row): row is Record<string, unknown> => row !== null);
    }
  }
  return [];
}

function parseX4o2(
  source: "fomo" | "pump" | "stonkfun",
  payload: unknown,
  nowIso: string,
): UnifiedAlphaFeedItem[] {
  const site =
    source === "fomo" ? "https://fomo.x4o2.com" : source === "pump" ? "https://pump.x4o2.com" : "https://stonkfun.x4o2.com";
  const items: UnifiedAlphaFeedItem[] = [];
  for (const [index, row] of extractRows(payload).slice(0, 4).entries()) {
    const symbol = asString(row.symbol) ?? asString(row.ticker) ?? asString(row.token_symbol);
    const name = asString(row.name) ?? asString(row.title);
    const title = name ?? (symbol ? `${symbol} on ${source}` : null);
    if (!title) continue;
    const change = asNumber(row.price_change_24h) ?? asNumber(row.change24hPct) ?? asNumber(row.change_24h);
    const roundedChange = change == null ? null : Number(change.toFixed(2));
    const mint = asString(row.mint) ?? asString(row.solanaMint) ?? asString(row.address) ?? undefined;
    const built = finishItem({
      id: `${source}:${asString(row.id) ?? symbol ?? index}`,
      source,
      title,
      summary: asString(row.summary) ?? asString(row.description) ?? `${title} on the ${source} pulse at ${site}.`,
      publishedAt: publishedFrom(row.publishedAt ?? row.timestamp ?? row.created_at, nowIso),
      attributionKind: source,
      symbol: symbol?.toUpperCase(),
      solanaMint: mint,
      relatedCoinIds: ["solana"],
      priceDeltaSincePostPct: roundedChange,
      convictionScore: change == null ? undefined : convictionFromChange(change, index),
      url: asString(row.url) ?? site,
      handle: asString(row.handle) ?? (source === "fomo" ? "anon#9910" : undefined),
    });
    if (built) items.push(built);
  }
  return items;
}

function synthesizeNarrative(items: UnifiedAlphaFeedItem[], nowIso: string): UnifiedAlphaFeedItem | null {
  const headlines = items
    .filter((item) => item.source === "coingecko_news" || item.source === "coingecko_trending")
    .slice(0, 3)
    .map((item) => {
      const compact = item.title.replace(/\s+/g, " ").trim();
      return compact.length > 68 ? `${compact.slice(0, 65).trimEnd()}…` : compact;
    });
  if (headlines.length === 0) return null;
  const scored = items.filter((item): item is UnifiedAlphaFeedItem & { convictionScore: number } =>
    typeof item.convictionScore === "number",
  );
  const avgScore =
    scored.length > 0
      ? clampScore(scored.reduce((sum, item) => sum + item.convictionScore, 0) / scored.length)
      : undefined;
  const summary =
    avgScore !== undefined
      ? `anon#3133 digest of live CoinGecko items: ${headlines.join(" · ")}. Score averages AnOnL's app-computed scores across ${scored.length} market items — not headline sentiment, not a CoinGecko field.`
      : `anon#3133 digest of live CoinGecko items: ${headlines.join(" · ")}. No market-change score available.`;
  return finishItem({
    id: `x-alpha:${nowIso}`,
    source: "x_alpha",
    title: "CoinGecko feed digest",
    summary,
    publishedAt: nowIso,
    attributionKind: "coingecko",
    handle: "anon#3133",
    relatedCoinIds: [...new Set(items.flatMap((item) => item.relatedCoinIds))].slice(0, 6),
    convictionScore: avgScore,
  });
}

function dedupe(items: UnifiedAlphaFeedItem[]): UnifiedAlphaFeedItem[] {
  const seen = new Set<string>();
  const kept: UnifiedAlphaFeedItem[] = [];
  for (const item of items) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    kept.push(item);
  }
  return kept;
}

/** Shared TTL for the unified alpha feed so repeated GET /api/alpha/feed or MCP calls share one upstream round. */
export const ALPHA_FEED_CACHE_TTL_MS = 45_000;
const ALPHA_FEED_CACHE_KEY = "alpha:unified-feed";

export async function loadUnifiedAlphaFeed(
  now = Date.now(),
  opts?: { bypassCache?: boolean },
): Promise<UnifiedAlphaFeed> {
  const { value } = await getCoinGeckoCache().getOrLoad(
    ALPHA_FEED_CACHE_KEY,
    ALPHA_FEED_CACHE_TTL_MS,
    () => loadUnifiedAlphaFeedUncached(now),
    { bypassCache: opts?.bypassCache },
  );
  return value;
}

async function loadUnifiedAlphaFeedUncached(now: number): Promise<UnifiedAlphaFeed> {
  const request = coinGeckoRequest();
  if (!request) {
    return savedUnifiedAlphaFeed(SAMPLE_STAMP);
  }
  const generatedAt = new Date(now).toISOString();
  try {
    const { base, headers } = request;
    const [news, trending, gainers, fomo, pump, stonkfun] = await Promise.all([
      getJson(`${base}/news`, headers),
      getJson(`${base}/search/trending`, headers),
      getJson(`${base}/coins/top_gainers_losers?vs_currency=usd&duration=24h`, headers),
      getJson("https://fomo.x4o2.com/api/pulse", { accept: "application/json" }),
      getJson("https://pump.x4o2.com/api/pulse", { accept: "application/json" }),
      getJson("https://stonkfun.x4o2.com/api/pulse", { accept: "application/json" }),
    ]);

    const coinNames = collectBatchCoinNames(trending, gainers);
    const cgItems = [
      ...parseNews(news, generatedAt, coinNames),
      ...parseTrending(trending, generatedAt),
      ...parseGainers(gainers, generatedAt),
    ];
    const fomoItems = parseX4o2("fomo", fomo, generatedAt);
    const pumpItems = parseX4o2("pump", pump, generatedAt);
    const stonkItems = parseX4o2("stonkfun", stonkfun, generatedAt);
    const live = [...cgItems, ...fomoItems, ...pumpItems, ...stonkItems];
    const narrative = synthesizeNarrative(live, generatedAt);

    const covered = new Set<FeedSource>(live.map((item) => item.source));
    if (narrative) covered.add("x_alpha");
    const fillers = SAVED_ITEMS.filter((item) => !covered.has(item.source));
    const items = dedupe([...(narrative ? [narrative] : []), ...live, ...fillers])
      .sort((a, b) => (a.publishedAt < b.publishedAt ? 1 : a.publishedAt > b.publishedAt ? -1 : 0))
      .slice(0, 24);

    const flags = {
      cg: cgItems.length > 0,
      fomo: fomoItems.length > 0,
      pump: pumpItems.length > 0,
      stonk: stonkItems.length > 0,
    };
    const hits = [flags.cg, flags.fomo, flags.pump, flags.stonk].filter(Boolean).length;
    const dataFreshness = hits === 4 ? "live" : hits === 0 ? "saved_sample" : "partly_saved";

    if (items.length === 0 || live.length === 0) return savedUnifiedAlphaFeed(SAMPLE_STAMP);
    return { items, dataFreshness, generatedAt, attribution: FEED_ATTRIBUTION };
  } catch {
    return savedUnifiedAlphaFeed(SAMPLE_STAMP);
  }
}
