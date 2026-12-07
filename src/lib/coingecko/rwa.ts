import "server-only";

import type { Coingecko } from "@coingecko/coingecko-typescript";
import type { MarketGetResponse } from "@coingecko/coingecko-typescript/resources/coins/markets";
import type { IssuerGetListResponse } from "@coingecko/coingecko-typescript/resources/rwas/issuers";
import type { MarketChartGetResponse } from "@coingecko/coingecko-typescript/resources/rwas/market-chart";
import type { RwaGetIDResponse, RwaGetMarketsResponse } from "@coingecko/coingecko-typescript/resources/rwas/rwas";
import type { TickerGetResponse } from "@coingecko/coingecko-typescript/resources/rwas/tickers";

import {
  type Attribution,
  RWA_TRACKED_ASSETS,
  type RwaAnalyticsSnapshot,
  RwaAnalyticsSnapshotSchema,
  type RwaIssuerToken,
} from "@/contracts/coingecko";
import { type DataFreshness, runWithFallback } from "./client";
import { splitNyseSessions } from "./nyse-sessions";
import {
  COINGECKO_ATTRIBUTION,
  SAMPLE_QUOTE_COIN_LOGOS,
  SAMPLE_RWA_ISSUERS,
  buildSampleRwaGetIdResponse,
  buildSampleRwaMarketChart,
  buildSampleRwaMarketsOverview,
  buildSampleRwaTickers,
  buildSampleRwaTokenMarkets,
} from "./sample-fallback";
import { pickTopSolanaIssuerToken } from "./rwa-mint";
import { getSolanaTokenPools, getSolanaTokenTrades } from "./solana";

export const MAX_RWA_QUOTE_COIN_LOGOS = 40;
export const DEFAULT_RWA_ASSET_ID = "circle-internet-group";
/** Shared with `/api/cg-live/rwa/{id}/trades` so a tape poll hits one trades cache key. */
export const RWA_SOLANA_TRADES_PER_PAGE = 25;

export interface QuoteCoinLogoInfo {
  id: string;
  symbol: string;
  name: string;
  image: string;
  currentPriceUsd: number | null;
}

export interface RwaTickerSummary {
  base: string;
  target: string;
  coinId: string;
  targetCoinId: string | null;
  marketName: string;
  marketLogo: string | null;
  lastUsd: number | null;
  volumeUsd: number;
  spreadPct: number | null;
  tradeUrl: string | null;
  isStale: boolean;
}

export interface RwaAnalyticsDetail extends RwaAnalyticsSnapshot {
  /**
   * Freshness of the RWA token list (`/rwas/{id}?tokens=true`) alone.
   * Overall `dataFreshness` mixes charts/tickers and must not decide mint executability.
   * Runtime-only; not a frozen contract field.
   */
  tokenListFreshness: DataFreshness;
  /**
   * Freshness of `/coins/markets` used to rank issuer tokens by market cap.
   * A live token list can still carry saved-sample caps when this endpoint falls back.
   */
  marketCapFreshness: DataFreshness;
  tickers: RwaTickerSummary[];
  quoteCoinLogos: Record<string, QuoteCoinLogoInfo>;
  issuers: Array<{ id: string; name: string }>;
  trackedAssets: typeof RWA_TRACKED_ASSETS;
  computedDisclaimer: string;
}

export interface RwaOverviewItem {
  assetId: string;
  name: string;
  symbol: string;
  assetType: string;
  image: string;
  priceUsd: number | null;
  change24hPct: number | null;
  marketCapUsd: number;
  volume24hUsd: number;
  dataFreshness: DataFreshness;
}

export interface RwaQueryOptions {
  client?: Coingecko | null;
  apiKey?: string | null;
  bypassCache?: boolean;
}

/**
 * Normalizes RWA tokens from `/rwas/{id}?tokens=true` + `/coins/markets`,
 * sorts descending by marketCapUsd, and marks `dupSymbol = true` on all
 * tokens after the largest-cap token sharing an uppercase symbol.
 */
export function buildRwaTokensWithDeduplication(
  rawTokens: ReadonlyArray<RwaGetIDResponse.Token>,
  markets: ReadonlyArray<MarketGetResponse.MarketGetResponseItem>,
): { tokens: RwaIssuerToken[]; solTokens: RwaIssuerToken[] } {
  const marketById = new Map<string, MarketGetResponse.MarketGetResponseItem>();
  for (const m of markets) {
    if (m.id) marketById.set(m.id, m);
  }

  const enriched: RwaIssuerToken[] = rawTokens
    .filter((t): t is RwaGetIDResponse.Token & { id: string } => Boolean(t.id))
    .map((t) => {
      const market = marketById.get(t.id);
      const platforms = t.platforms ?? {};
      const chains = Object.keys(platforms).filter((c) => Boolean(platforms[c]));
      const rawSolMint = platforms.solana?.trim();
      const solanaMint = rawSolMint && rawSolMint.length > 0 ? rawSolMint : null;

      return {
        id: t.id,
        symbol: (t.symbol || market?.symbol || "").toUpperCase(),
        issuer: t.issuer_details?.name ?? "Unknown Issuer",
        issuerId: t.issuer_details?.id,
        chains,
        solanaMint,
        marketCapUsd: market?.market_cap ?? 0,
        priceUsd: market?.current_price ?? null,
        imageUrl: market?.image || undefined,
        dupSymbol: false,
      };
    });

  // Sort strictly descending by market cap (deterministic tie-breaker by id)
  enriched.sort((a, b) => {
    if (b.marketCapUsd !== a.marketCapUsd) {
      return b.marketCapUsd - a.marketCapUsd;
    }
    return a.id.localeCompare(b.id);
  });

  // Only the highest market-cap token keeps dupSymbol = false for each uppercase symbol
  const claimedSymbols = new Set<string>();
  const tokens: RwaIssuerToken[] = enriched.map((token) => {
    const upper = token.symbol.trim().toUpperCase();
    const isDuplicate = upper.length > 0 && claimedSymbols.has(upper);
    if (upper.length > 0) {
      claimedSymbols.add(upper);
    }
    return {
      ...token,
      symbol: upper,
      dupSymbol: isDuplicate,
    };
  });

  const solTokens = tokens.filter((t) => Boolean(t.solanaMint));
  return { tokens, solTokens };
}

/**
 * Extracts unique non-empty `target_coin_id` quote IDs from RWA tickers,
 * capped at 40 IDs to satisfy CoinGecko `/coins/markets` quote-logo batching bounds.
 */
export function extractCappedQuoteCoinIds(
  tickers: ReadonlyArray<TickerGetResponse.Ticker>,
  maxIds = MAX_RWA_QUOTE_COIN_LOGOS,
): string[] {
  const unique = new Set<string>();
  for (const ticker of tickers) {
    const quoteId = ticker.target_coin_id?.trim();
    if (!quoteId) continue;
    unique.add(quoteId);
    if (unique.size >= maxIds) break;
  }
  return Array.from(unique);
}

function combineFreshness(statuses: DataFreshness[]): DataFreshness {
  if (statuses.every((s) => s === "live")) return "live";
  if (statuses.every((s) => s === "saved_sample")) return "saved_sample";
  return "partly_saved";
}

function isRwaGetIdPayload(data: unknown): data is RwaGetIDResponse {
  if (!data || typeof data !== "object" || Array.isArray(data)) return false;
  const row = data as { id?: unknown; name?: unknown };
  return typeof row.id === "string" && row.id.length > 0 && typeof row.name === "string" && row.name.length > 0;
}

const TOKEN_LIST_FRESHNESS = new WeakMap<object, DataFreshness>();
const MARKET_CAP_FRESHNESS = new WeakMap<object, DataFreshness>();

function isDataFreshness(value: unknown): value is DataFreshness {
  return value === "live" || value === "partly_saved" || value === "saved_sample";
}

/** Stamp token-list freshness after Zod parse, which strips unknown keys. */
export function attachTokenListFreshness<T extends object>(
  snapshot: T,
  freshness: DataFreshness,
): T {
  TOKEN_LIST_FRESHNESS.set(snapshot, freshness);
  (snapshot as T & { tokenListFreshness: DataFreshness }).tokenListFreshness = freshness;
  return snapshot;
}

export function readTokenListFreshness(snapshot: object | null | undefined): DataFreshness | undefined {
  if (!snapshot || typeof snapshot !== "object") return undefined;
  const mapped = TOKEN_LIST_FRESHNESS.get(snapshot);
  if (isDataFreshness(mapped)) return mapped;
  const field = (snapshot as { tokenListFreshness?: unknown }).tokenListFreshness;
  return isDataFreshness(field) ? field : undefined;
}

export function attachMarketCapFreshness<T extends object>(
  snapshot: T,
  freshness: DataFreshness,
): T {
  MARKET_CAP_FRESHNESS.set(snapshot, freshness);
  (snapshot as T & { marketCapFreshness: DataFreshness }).marketCapFreshness = freshness;
  return snapshot;
}

export function readMarketCapFreshness(snapshot: object | null | undefined): DataFreshness | undefined {
  if (!snapshot || typeof snapshot !== "object") return undefined;
  const mapped = MARKET_CAP_FRESHNESS.get(snapshot);
  if (isDataFreshness(mapped)) return mapped;
  const field = (snapshot as { marketCapFreshness?: unknown }).marketCapFreshness;
  return isDataFreshness(field) ? field : undefined;
}

function stampRuntimeFreshness<T extends object>(
  snapshot: T,
  tokenList: DataFreshness,
  marketCap: DataFreshness,
): T {
  return attachMarketCapFreshness(attachTokenListFreshness(snapshot, tokenList), marketCap);
}

/** A mint is executable only when the token list itself came from live CoinGecko. */
export function tokenListIsLive(snapshot: object | null | undefined): boolean {
  return readTokenListFreshness(snapshot) === "live";
}

/** Top Solana mint from a live CoinGecko token list; otherwise none. */
export function liveRwaTapeMint(snapshot: RwaAnalyticsSnapshot): string | null {
  if (!tokenListIsLive(snapshot)) return null;
  return pickTopSolanaIssuerToken(snapshot.solTokens)?.solanaMint ?? null;
}

export async function getRwaIssuersList(opts?: RwaQueryOptions): Promise<{
  issuers: Array<{ id: string; name: string }>;
  dataFreshness: DataFreshness;
  attribution: Attribution;
}> {
  const res = await runWithFallback<IssuerGetListResponse>(
    "cg:rwa:issuers:list",
    300_000,
    (cg) => cg.rwas.issuers.getList(),
    () => SAMPLE_RWA_ISSUERS,
    opts,
  );

  const issuers = Array.isArray(res.data) ? res.data : [];
  return {
    issuers: issuers.map((item) => ({ id: item.id, name: item.name })),
    dataFreshness: res.dataFreshness,
    attribution: COINGECKO_ATTRIBUTION,
  };
}

export async function getRwaTrackedAssetsOverview(opts?: RwaQueryOptions): Promise<{
  assets: RwaOverviewItem[];
  dataFreshness: DataFreshness;
  attribution: Attribution;
}> {
  const trackedIds = RWA_TRACKED_ASSETS.map((a) => a.id).join(",");
  const res = await runWithFallback<RwaGetMarketsResponse>(
    `cg:rwa:markets:${trackedIds}`,
    45_000,
    async (cg) => {
      const data = await cg.rwas.getMarkets({
        ids: trackedIds,
        order: "market_cap_desc",
        per_page: 20,
      });
      // An empty or non-list payload is not live zeros; fall through to the labelled sample.
      if (!Array.isArray(data) || data.length === 0) {
        throw new Error("CoinGecko RWA markets list was empty");
      }
      return data;
    },
    () => buildSampleRwaMarketsOverview(),
    opts,
  );

  const rows = Array.isArray(res.data) ? res.data : [];
  const byId = new Map(rows.map((r) => [r.id, r]));
  const assets: RwaOverviewItem[] = RWA_TRACKED_ASSETS.map((tracked) => {
    const row = byId.get(tracked.id);
    return {
      assetId: tracked.id,
      name: row?.name ?? tracked.name,
      symbol: (row?.symbol ?? tracked.ticker).toUpperCase(),
      assetType: row?.asset_type ?? "stock",
      image: row?.image ?? "",
      priceUsd: row?.tokenized_market_data?.current_price ?? null,
      change24hPct: row?.tokenized_market_data?.price_change_percentage_24h ?? null,
      marketCapUsd: row?.tokenized_market_data?.market_cap ?? 0,
      volume24hUsd: row?.tokenized_market_data?.total_volume ?? 0,
      dataFreshness: res.dataFreshness,
    };
  });

  return {
    assets,
    dataFreshness: res.dataFreshness,
    attribution: COINGECKO_ATTRIBUTION,
  };
}

export async function getRwaAnalyticsDetail(
  rawAssetId = DEFAULT_RWA_ASSET_ID,
  opts?: RwaQueryOptions,
): Promise<RwaAnalyticsDetail> {
  const assetId = rawAssetId.trim() || DEFAULT_RWA_ASSET_ID;
  const statuses: DataFreshness[] = [];

  // 1. Primary RWA metadata + tokens + daily/hourly charts + tickers + issuers in parallel
  const [rwaRes, dailyChartRes, hourlyChartRes, tickersRes, issuersRes] = await Promise.all([
    runWithFallback<RwaGetIDResponse>(
      `cg:rwa:id:${assetId}`,
      45_000,
      async (cg) => {
        const data = await cg.rwas.getID(assetId, { tokens: true, tokenized_market_data: true });
        if (!isRwaGetIdPayload(data)) {
          throw new Error("CoinGecko RWA getID payload was empty");
        }
        return data;
      },
      () => buildSampleRwaGetIdResponse(assetId),
      opts,
    ),
    runWithFallback<MarketChartGetResponse>(
      `cg:rwa:chart:${assetId}:max:daily`,
      120_000,
      (cg) => cg.rwas.marketChart.get(assetId, { days: "max", interval: "daily" }),
      () => buildSampleRwaMarketChart(assetId, "daily"),
      opts,
    ),
    runWithFallback<MarketChartGetResponse>(
      `cg:rwa:chart:${assetId}:30:hourly`,
      60_000,
      (cg) => cg.rwas.marketChart.get(assetId, { days: "30", interval: "hourly" }),
      () => buildSampleRwaMarketChart(assetId, "hourly"),
      opts,
    ),
    runWithFallback<TickerGetResponse>(
      `cg:rwa:tickers:${assetId}`,
      30_000,
      (cg) => cg.rwas.tickers.get(assetId, { dex_pair_format: "symbol", order: "volume_desc" }),
      () => buildSampleRwaTickers(assetId),
      opts,
    ),
    getRwaIssuersList(opts),
  ]);

  const rwaPayload = isRwaGetIdPayload(rwaRes.data) ? rwaRes.data : buildSampleRwaGetIdResponse(assetId);
  const rwaFreshness: DataFreshness = isRwaGetIdPayload(rwaRes.data) ? rwaRes.dataFreshness : "saved_sample";
  const primaryLive = rwaFreshness === "live";

  statuses.push(
    rwaFreshness,
    dailyChartRes.dataFreshness,
    hourlyChartRes.dataFreshness,
    tickersRes.dataFreshness,
  );

  const rawTokens = Array.isArray(rwaPayload.tokens) ? rwaPayload.tokens : [];
  const tokenIds = rawTokens
    .map((t) => t.id)
    .filter((id): id is string => Boolean(id));

  // 2. Batch `/coins/markets` for RWA token market caps & images.
  // When the primary identity is already a labelled sample, skip further live fan-out so a hung
  // or 429 CoinGecko cannot stack SDK timeouts on token-markets, quote logos, and the Solana tape.
  let tokenMarkets: MarketGetResponse = [];
  let marketCapFreshness: DataFreshness = rwaFreshness;
  if (tokenIds.length > 0 && primaryLive) {
    const idsParam = tokenIds.slice(0, 100).join(",");
    const marketsRes = await runWithFallback<MarketGetResponse>(
      `cg:rwa:token-markets:${assetId}:${idsParam}`,
      45_000,
      (cg) =>
        cg.coins.markets.get({
          vs_currency: "usd",
          ids: idsParam,
          per_page: 250,
          order: "market_cap_desc",
        }),
      () => buildSampleRwaTokenMarkets(assetId),
      opts,
    );
    tokenMarkets = Array.isArray(marketsRes.data) ? marketsRes.data : [];
    marketCapFreshness = marketsRes.dataFreshness;
    statuses.push(marketsRes.dataFreshness);
  } else if (tokenIds.length > 0) {
    tokenMarkets = buildSampleRwaTokenMarkets(assetId);
    marketCapFreshness = "saved_sample";
    statuses.push("saved_sample");
  }

  // 3. Deduplicate symbols and filter Solana-backed RWA tokens
  const { tokens, solTokens } = buildRwaTokensWithDeduplication(rawTokens, tokenMarkets);

  // 4. Batch quote-coin logos capped at 40 unique quote IDs
  const rawTickers = Array.isArray(tickersRes.data?.tickers) ? tickersRes.data.tickers : [];
  const quoteIds = extractCappedQuoteCoinIds(rawTickers, MAX_RWA_QUOTE_COIN_LOGOS);
  const quoteCoinLogos: Record<string, QuoteCoinLogoInfo> = {};

  if (quoteIds.length > 0 && primaryLive) {
    const quoteIdsKey = quoteIds.join(",");
    const quoteMarketsRes = await runWithFallback<MarketGetResponse>(
      `cg:rwa:quote-logos:${quoteIdsKey}`,
      300_000,
      (cg) =>
        cg.coins.markets.get({
          vs_currency: "usd",
          ids: quoteIdsKey,
          per_page: MAX_RWA_QUOTE_COIN_LOGOS,
        }),
      () =>
        quoteIds.map((id) => {
          const sample = SAMPLE_QUOTE_COIN_LOGOS[id];
          return {
            id,
            symbol: sample?.symbol ?? id.slice(0, 4),
            name: sample?.name ?? id,
            image: sample?.image ?? "",
            current_price: sample?.currentPriceUsd ?? null,
            ath: null,
            ath_change_percentage: null,
            ath_date: null,
            atl: null,
            atl_change_percentage: null,
            atl_date: null,
            circulating_supply: null,
            fully_diluted_valuation: null,
            high_24h: null,
            last_updated: "",
            low_24h: null,
            market_cap: null,
            market_cap_change_24h: null,
            market_cap_change_percentage_24h: null,
            market_cap_rank: null,
            max_supply: null,
            price_change_24h: null,
            price_change_percentage_24h: null,
            roi: null,
            total_supply: null,
            total_volume: null,
          };
        }),
      opts,
    );
    statuses.push(quoteMarketsRes.dataFreshness);

    const quoteRows = Array.isArray(quoteMarketsRes.data) ? quoteMarketsRes.data : [];
    for (const qm of quoteRows) {
      if (!qm.id) continue;
      quoteCoinLogos[qm.id] = {
        id: qm.id,
        symbol: (qm.symbol ?? "").toUpperCase(),
        name: qm.name,
        image: qm.image,
        currentPriceUsd: qm.current_price ?? null,
      };
    }
  } else if (quoteIds.length > 0) {
    statuses.push("saved_sample");
    for (const id of quoteIds) {
      const sample = SAMPLE_QUOTE_COIN_LOGOS[id];
      quoteCoinLogos[id] = {
        id,
        symbol: (sample?.symbol ?? id.slice(0, 4)).toUpperCase(),
        name: sample?.name ?? id,
        image: sample?.image ?? "",
        currentPriceUsd: sample?.currentPriceUsd ?? null,
      };
    }
  }

  // 5. Conditionally query Solana pools & trades ONLY when solTokens is non-empty AND the
  // primary token list is live. A saved-sample identity must not start a live tape fan-out.
  let solPools: RwaAnalyticsSnapshot["solPools"] = [];
  let recentTrades: RwaAnalyticsSnapshot["recentTrades"] = [];

  const topSolToken = pickTopSolanaIssuerToken(solTokens);
  if (primaryLive && topSolToken?.solanaMint) {
    const primarySolMint = topSolToken.solanaMint;
    const [poolsRes, tradesRes] = await Promise.all([
      getSolanaTokenPools(primarySolMint, opts),
      getSolanaTokenTrades(primarySolMint, { ...opts, perPage: RWA_SOLANA_TRADES_PER_PAGE }),
    ]);
    statuses.push(poolsRes.dataFreshness, tradesRes.dataFreshness);

    solPools = poolsRes.pools.slice(0, 10).map((pool) => ({
      address: pool.address,
      name: pool.name,
      dexName: pool.dexName,
      reserveUsd: pool.reserveUsd,
      volume24hUsd: pool.volume24hUsd,
      priceUsd: pool.priceUsd,
    }));

    recentTrades = tradesRes.trades.slice(0, 20).map((t) => ({
      txHash: t.txHash,
      kind: t.kind,
      amountUsd: t.amountUsd,
      priceUsd: t.priceUsd,
      timestamp: t.timestamp,
    }));
  }

  // 6. Chart series + app-computed NYSE regular vs off-hours session split
  const dailyPrices = Array.isArray(dailyChartRes.data?.tokenized_prices) ? dailyChartRes.data.tokenized_prices : [];
  const chartSeries: Array<[number, number]> = dailyPrices
    .filter((pt): pt is [number, number] => Array.isArray(pt) && pt.length >= 2 && Number.isFinite(pt[0]) && Number.isFinite(pt[1]))
    .map(([ts, price]): [number, number] => [ts, price])
    .sort((a, b) => a[0] - b[0]);

  const hourlyPrices = Array.isArray(hourlyChartRes.data?.tokenized_prices) ? hourlyChartRes.data.tokenized_prices : [];
  const hourlySeries: Array<[number, number]> = hourlyPrices
    .filter((pt): pt is [number, number] => Array.isArray(pt) && pt.length >= 2 && Number.isFinite(pt[0]) && Number.isFinite(pt[1]))
    .map(([ts, price]) => [ts, price]);

  const nyseSplit = hourlySeries.length >= 2 ? splitNyseSessions(hourlySeries, 30) : null;

  // 7. Compute totals & validate canonical RwaAnalyticsSnapshot contract
  const sumTokenMcap = tokens.reduce((acc, t) => acc + (t.marketCapUsd || 0), 0);
  const aggregatedMcap = rwaPayload.tokenized_market_data?.market_cap ?? sumTokenMcap;
  const totalMarketCapUsd = aggregatedMcap > 0 ? aggregatedMcap : sumTokenMcap;

  const uniqueIssuers = new Set(tokens.map((t) => t.issuerId || t.issuer));
  const issuerCount = uniqueIssuers.size > 0 ? uniqueIssuers.size : tokens.length;

  const snapshot: RwaAnalyticsSnapshot = RwaAnalyticsSnapshotSchema.parse({
    assetId: rwaPayload.id || assetId,
    name: rwaPayload.name,
    symbol: (rwaPayload.symbol || "").toUpperCase(),
    assetClass: rwaPayload.asset_type || "stock",
    totalMarketCapUsd,
    priceUsd:
      rwaPayload.tokenized_market_data?.current_price ?? tokens[0]?.priceUsd ?? null,
    change24hPct: rwaPayload.tokenized_market_data?.price_change_percentage_24h ?? null,
    issuerCount,
    tokens,
    solTokens,
    chartSeries,
    solPools,
    recentTrades,
    nyseSplit,
    dataFreshness: combineFreshness(statuses),
    attribution: COINGECKO_ATTRIBUTION,
  });

  const tickers: RwaTickerSummary[] = rawTickers.slice(0, 30).map((tk) => ({
    base: tk.base,
    target: tk.target,
    coinId: tk.coin_id,
    targetCoinId: tk.target_coin_id ?? null,
    marketName: tk.market?.name ?? tk.market?.identifier ?? "Exchange",
    marketLogo: tk.market?.logo ?? null,
    lastUsd: tk.converted_last?.usd ?? null,
    volumeUsd: tk.converted_volume?.usd ?? tk.volume ?? 0,
    spreadPct: Number.isFinite(tk.bid_ask_spread_percentage)
      ? tk.bid_ask_spread_percentage
      : null,
    tradeUrl: tk.trade_url ?? null,
    isStale: Boolean(tk.is_stale),
  }));

  return stampRuntimeFreshness(
    {
      ...snapshot,
      tokenListFreshness: rwaFreshness,
      marketCapFreshness,
      tickers,
      quoteCoinLogos,
      issuers: issuersRes.issuers,
      trackedAssets: RWA_TRACKED_ASSETS,
      computedDisclaimer: "App-computed — not a CoinGecko field.",
    },
    rwaFreshness,
    marketCapFreshness,
  );
}

export async function getRwaAnalyticsSnapshot(
  assetId = DEFAULT_RWA_ASSET_ID,
  opts?: RwaQueryOptions,
): Promise<RwaAnalyticsSnapshot> {
  const detail = await getRwaAnalyticsDetail(assetId, opts);
  const parsed = RwaAnalyticsSnapshotSchema.parse(detail);
  return stampRuntimeFreshness(parsed, detail.tokenListFreshness, detail.marketCapFreshness);
}
