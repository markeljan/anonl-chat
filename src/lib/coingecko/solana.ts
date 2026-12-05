import "server-only";

import type { Coingecko } from "@coingecko/coingecko-typescript";
import type { NewPoolGetNetworkResponse } from "@coingecko/coingecko-typescript/resources/onchain/networks/new-pools";
import type { InfoGetResponse } from "@coingecko/coingecko-typescript/resources/onchain/networks/tokens/info";
import type { PoolGetResponse } from "@coingecko/coingecko-typescript/resources/onchain/networks/tokens/pools";
import type { TradeGetResponse as TokenTradeGetResponse } from "@coingecko/coingecko-typescript/resources/onchain/networks/tokens/trades";
import type { TrendingPoolGetNetworkResponse } from "@coingecko/coingecko-typescript/resources/onchain/networks/trending-pools";
import type { TradeGetResponse as WalletTradeGetResponse } from "@coingecko/coingecko-typescript/resources/onchain/networks/wallets/trades";
import type {
  MegafilterGetParams,
  MegafilterGetResponse,
} from "@coingecko/coingecko-typescript/resources/onchain/pools/megafilter";
import type { BalanceGetResponse } from "@coingecko/coingecko-typescript/resources/onchain/wallets/balances";
import type { PnlGetResponse } from "@coingecko/coingecko-typescript/resources/onchain/wallets/pnl";

import type { Attribution } from "@/contracts/coingecko";
import { NATIVE_SOL_WALLET_ADDRESS } from "@/contracts/solana";
import { isAuthorityRevoked } from "./authority";
import { type DataFreshness, runWithFallback, sanitizeMegafilterChecksForNetworks } from "./client";
import {
  COINGECKO_ATTRIBUTION,
  SAMPLE_SOLANA_MEGAFILTER_POOLS,
  SAMPLE_SOLANA_NEW_POOLS,
  SAMPLE_SOLANA_TRENDING_POOLS,
  buildSampleSolanaTokenInfo,
  buildSampleSolanaTokenPools,
  buildSampleSolanaTokenTrades,
  buildSampleWalletBalances,
  buildSampleWalletPnl,
  buildSampleWalletTrades,
} from "./sample-fallback";

export interface SolanaPoolSummary {
  id: string;
  address: string;
  name: string;
  dexId: string;
  dexName: string;
  baseTokenAddress: string | null;
  baseSymbol: string;
  quoteTokenAddress: string | null;
  quoteSymbol: string;
  priceUsd: number | null;
  fdvUsd: number | null;
  marketCapUsd: number | null;
  reserveUsd: number;
  volume24hUsd: number;
  volume1hUsd: number;
  priceChange24hPct: number | null;
  priceChange1hPct: number | null;
  txCount24h: number;
  poolCreatedAt: string;
}

export interface SolanaTokenSecurityInfo {
  address: string;
  name: string;
  symbol: string;
  decimals: number;
  coingeckoCoinId: string | null;
  imageUrl: string | null;
  mintAuthority: string | null;
  freezeAuthority: string | null;
  mintRevoked: boolean;
  freezeRevoked: boolean;
  gtScore: number;
  gtScoreDetails: {
    creation?: number;
    holders?: number;
    info?: number;
    pool?: number;
    transaction?: number;
  };
  gtVerified: boolean;
  isHoneypot: boolean | string;
  holdersCount: number;
  holderDistributionPct: Record<string, string>;
  top10HoldersPct: number | null;
  launchpadDetails?: {
    completed?: boolean;
    completedAt?: string | null;
    graduationPercentage?: number;
    migratedDestinationPoolAddress?: string | null;
  };
  dataFreshness: DataFreshness;
  attribution: Attribution;
}

export interface SolanaTradeItem {
  id: string;
  txHash: string;
  kind: "buy" | "sell";
  poolAddress: string;
  poolDex: string;
  fromTokenAddress: string;
  fromTokenAmount: number;
  toTokenAddress: string;
  toTokenAmount: number;
  amountUsd: number;
  priceUsd: number;
  traderAddress: string;
  timestamp: string;
}

export interface SolanaWalletBalanceItem {
  address: string;
  name: string;
  symbol: string;
  tokenType: string;
  isNativeSol: boolean;
  decimals: number;
  balance: number;
  balanceRaw: string;
  priceUsd: number | null;
  valueUsd: number | null;
  change24hPct: number | null;
  coingeckoCoinId: string | null;
  totalReserveUsd: number | null;
}

export interface SolanaWalletBalancesResult {
  walletAddress: string;
  totalHoldings: number;
  totalValueUsd: number;
  unpricedHoldingsCount: number;
  balances: SolanaWalletBalanceItem[];
  dataFreshness: DataFreshness;
  attribution: Attribution;
}

export interface SolanaWalletPnlResult {
  walletAddress: string;
  totalRealizedPnlUsd: number;
  totalUnrealizedPnlUsd: number;
  totalTokens: number;
  tokenStats: Array<{
    address: string;
    name: string;
    symbol: string;
    realizedPnlUsd: number;
    unrealizedPnlUsd: number | null;
    averageBuyPriceUsd: number;
    averageSellPriceUsd: number;
    totalBuyCount: number;
    totalSellCount: number;
    totalBuyUsd: number;
    totalSellUsd: number;
  }>;
  dataFreshness: DataFreshness;
  attribution: Attribution;
}

export interface SolanaQueryOptions {
  client?: Coingecko | null;
  apiKey?: string | null;
  bypassCache?: boolean;
}

function parseFiniteNum(val: string | number | null | undefined): number | null {
  if (val === null || val === undefined || val === "") return null;
  const num = typeof val === "number" ? val : Number(val);
  return Number.isFinite(num) ? num : null;
}

function parseNumOrZero(val: string | number | null | undefined): number {
  return parseFiniteNum(val) ?? 0;
}

function extractIncludedMap(
  included?: Array<{ id?: string; type?: string; attributes?: Record<string, unknown> }>,
): Map<string, { type?: string; attributes?: Record<string, unknown> }> {
  const map = new Map<string, { type?: string; attributes?: Record<string, unknown> }>();
  if (!included) return map;
  for (const item of included) {
    if (item.id) {
      map.set(item.id, { type: item.type, attributes: item.attributes });
    }
  }
  return map;
}

type RawPoolResponse = TrendingPoolGetNetworkResponse | NewPoolGetNetworkResponse | MegafilterGetResponse | PoolGetResponse;

export function normalizeSolanaPools(response: RawPoolResponse): SolanaPoolSummary[] {
  const includedMap = extractIncludedMap(
    response.included as Array<{ id?: string; type?: string; attributes?: Record<string, unknown> }> | undefined,
  );

  return (response.data ?? []).map((pool) => {
    const attr = pool.attributes;
    const rel = pool.relationships;

    const dexId = rel?.dex?.data?.id ?? "unknown";
    const dexAttr = includedMap.get(dexId)?.attributes;
    const dexName =
      typeof dexAttr?.name === "string" && dexAttr.name.trim()
        ? dexAttr.name
        : dexId.replace(/[-_]/g, " ");

    const baseRelId = rel?.base_token?.data?.id ?? "";
    const quoteRelId = rel?.quote_token?.data?.id ?? "";
    const baseInc = includedMap.get(baseRelId)?.attributes;
    const quoteInc = includedMap.get(quoteRelId)?.attributes;

    // Upstream payloads are not trusted to match the SDK types: a non-string name or date is dropped.
    const poolName = typeof attr.name === "string" ? attr.name : "";
    const [nameBase, nameQuote] = poolName.split("/").map((s) => s.trim());
    const baseSymbol =
      typeof baseInc?.symbol === "string" && baseInc.symbol ? baseInc.symbol : nameBase || "TOKEN";
    const quoteSymbol =
      typeof quoteInc?.symbol === "string" && quoteInc.symbol ? quoteInc.symbol : nameQuote || "SOL";

    const baseTokenAddress =
      typeof baseInc?.address === "string"
        ? baseInc.address
        : baseRelId.startsWith("solana_")
          ? baseRelId.slice("solana_".length)
          : null;
    const quoteTokenAddress =
      typeof quoteInc?.address === "string"
        ? quoteInc.address
        : quoteRelId.startsWith("solana_")
          ? quoteRelId.slice("solana_".length)
          : null;

    const h24Tx = attr.transactions?.h24;
    const txCount24h = (h24Tx?.buys ?? 0) + (h24Tx?.sells ?? 0);

    return {
      id: pool.id,
      address: attr.address,
      name: poolName,
      dexId,
      dexName,
      baseTokenAddress,
      baseSymbol,
      quoteTokenAddress,
      quoteSymbol,
      priceUsd: parseFiniteNum(attr.token_price_usd ?? attr.base_token_price_usd),
      fdvUsd: parseFiniteNum(attr.fdv_usd),
      marketCapUsd: parseFiniteNum(attr.market_cap_usd),
      reserveUsd: parseNumOrZero(attr.reserve_in_usd),
      volume24hUsd: parseNumOrZero(attr.volume_usd?.h24),
      volume1hUsd: parseNumOrZero(attr.volume_usd?.h1),
      priceChange24hPct: parseFiniteNum(attr.price_change_percentage?.h24),
      priceChange1hPct: parseFiniteNum(attr.price_change_percentage?.h1),
      txCount24h,
      poolCreatedAt: typeof attr.pool_created_at === "string" ? attr.pool_created_at : "",
    };
  });
}

function normalizeTrades(
  trades: Array<TokenTradeGetResponse.Data> | Array<WalletTradeGetResponse.Data>,
): SolanaTradeItem[] {
  return trades.map((t) => {
    const a = t.attributes;
    const kind = a.kind === "sell" ? "sell" : "buy";
    const priceUsd =
      kind === "buy"
        ? parseNumOrZero(a.price_to_in_usd || a.price_from_in_usd)
        : parseNumOrZero(a.price_from_in_usd || a.price_to_in_usd);
    return {
      id: t.id,
      txHash: a.tx_hash,
      kind,
      poolAddress: a.pool_address,
      poolDex: a.pool_dex,
      fromTokenAddress: a.from_token_address,
      fromTokenAmount: parseNumOrZero(a.from_token_amount),
      toTokenAddress: a.to_token_address,
      toTokenAmount: parseNumOrZero(a.to_token_amount),
      amountUsd: parseNumOrZero(a.volume_in_usd),
      priceUsd,
      traderAddress: a.tx_from_address,
      timestamp: a.block_timestamp,
    };
  });
}

export async function getSolanaTrendingPools(
  opts?: SolanaQueryOptions & { duration?: "5m" | "1h" | "6h" | "24h"; page?: number },
): Promise<{
  pools: SolanaPoolSummary[];
  dataFreshness: DataFreshness;
  attribution: Attribution;
}> {
  const duration = opts?.duration ?? "24h";
  const page = opts?.page ?? 1;
  const res = await runWithFallback<TrendingPoolGetNetworkResponse>(
    `cg:sol:trending:${duration}:${page}`,
    30_000,
    (cg) =>
      cg.onchain.networks.trendingPools.getNetwork("solana", {
        include: "base_token,quote_token,dex",
        duration,
        page,
      }),
    () => SAMPLE_SOLANA_TRENDING_POOLS,
    opts,
  );

  return {
    pools: normalizeSolanaPools(res.data),
    dataFreshness: res.dataFreshness,
    attribution: COINGECKO_ATTRIBUTION,
  };
}

export async function getSolanaNewPools(
  opts?: SolanaQueryOptions & { page?: number },
): Promise<{
  pools: SolanaPoolSummary[];
  dataFreshness: DataFreshness;
  attribution: Attribution;
}> {
  const page = opts?.page ?? 1;
  const res = await runWithFallback<NewPoolGetNetworkResponse>(
    `cg:sol:new-pools:${page}`,
    25_000,
    (cg) =>
      cg.onchain.networks.newPools.getNetwork("solana", {
        include: "base_token,quote_token,dex",
        page,
      }),
    () => SAMPLE_SOLANA_NEW_POOLS,
    opts,
  );

  return {
    pools: normalizeSolanaPools(res.data),
    dataFreshness: res.dataFreshness,
    attribution: COINGECKO_ATTRIBUTION,
  };
}

export async function getSolanaMegafilterPools(
  opts?: SolanaQueryOptions & {
    checks?: string;
    sort?: MegafilterGetParams["sort"];
    minReserveUsd?: number;
    minH24VolumeUsd?: number;
    page?: number;
  },
): Promise<{
  pools: SolanaPoolSummary[];
  checksUsed: string;
  dataFreshness: DataFreshness;
  attribution: Attribution;
}> {
  // CRITICAL Solana rule: NEVER pass `no_honeypot` on Solana.
  const checksUsed = sanitizeMegafilterChecksForNetworks("solana", opts?.checks ?? "good_gt_score");
  const sort = opts?.sort ?? "h24_volume_usd_desc";
  const page = opts?.page ?? 1;

  const queryParams: MegafilterGetParams = {
    networks: "solana",
    checks: checksUsed,
    include: "base_token,quote_token,dex",
    sort,
    page,
    ...(opts?.minReserveUsd !== undefined ? { reserve_in_usd_min: opts.minReserveUsd } : {}),
    ...(opts?.minH24VolumeUsd !== undefined ? { h24_volume_usd_min: opts.minH24VolumeUsd } : {}),
  };

  const res = await runWithFallback<MegafilterGetResponse>(
    `cg:sol:megafilter:${checksUsed}:${sort}:${page}:${opts?.minReserveUsd ?? ""}:${opts?.minH24VolumeUsd ?? ""}`,
    30_000,
    (cg) => cg.onchain.pools.megafilter.get(queryParams),
    () => SAMPLE_SOLANA_MEGAFILTER_POOLS,
    opts,
  );

  return {
    pools: normalizeSolanaPools(res.data),
    checksUsed,
    dataFreshness: res.dataFreshness,
    attribution: COINGECKO_ATTRIBUTION,
  };
}

export async function getSolanaTokenInfo(
  address: string,
  opts?: SolanaQueryOptions,
): Promise<SolanaTokenSecurityInfo> {
  const res = await runWithFallback<InfoGetResponse>(
    `cg:sol:token-info:${address}`,
    45_000,
    (cg) => cg.onchain.networks.tokens.info.get(address, { network: "solana" }),
    () => buildSampleSolanaTokenInfo(address),
    opts,
  );

  const a = res.data.data.attributes;
  const dist = a.holders?.distribution_percentage ?? {};
  const top10Pct = parseFiniteNum(dist.top_10);

  return {
    address: a.address || address,
    name: a.name,
    symbol: a.symbol,
    decimals: a.decimals,
    coingeckoCoinId: a.coingecko_coin_id ?? null,
    imageUrl: a.image?.small ?? a.image_url ?? null,
    mintAuthority: a.mint_authority ?? null,
    freezeAuthority: a.freeze_authority ?? null,
    // CoinGecko reports a revoked authority as "no"; null is undocumented, so not revoked.
    mintRevoked: isAuthorityRevoked(a.mint_authority),
    freezeRevoked: isAuthorityRevoked(a.freeze_authority),
    gtScore: a.gt_score ?? 0,
    gtScoreDetails: a.gt_score_details ?? {},
    gtVerified: Boolean(a.gt_verified),
    isHoneypot: a.is_honeypot ?? "unknown",
    holdersCount: a.holders?.count ?? 0,
    holderDistributionPct: dist,
    top10HoldersPct: top10Pct,
    ...(a.launchpad_details
      ? {
          launchpadDetails: {
            completed: a.launchpad_details.completed,
            completedAt: a.launchpad_details.completed_at,
            graduationPercentage: a.launchpad_details.graduation_percentage,
            migratedDestinationPoolAddress: a.launchpad_details.migrated_destination_pool_address,
          },
        }
      : {}),
    dataFreshness: res.dataFreshness,
    attribution: COINGECKO_ATTRIBUTION,
  };
}

export async function getSolanaTokenPools(
  address: string,
  opts?: SolanaQueryOptions & { page?: number },
): Promise<{
  pools: SolanaPoolSummary[];
  dataFreshness: DataFreshness;
  attribution: Attribution;
}> {
  const page = opts?.page ?? 1;
  const res = await runWithFallback<PoolGetResponse>(
    `cg:sol:token-pools:${address}:${page}`,
    25_000,
    (cg) =>
      cg.onchain.networks.tokens.pools.get(address, {
        network: "solana",
        include: "base_token,quote_token,dex",
        page,
      }),
    () => buildSampleSolanaTokenPools(address),
    opts,
  );

  return {
    pools: normalizeSolanaPools(res.data),
    dataFreshness: res.dataFreshness,
    attribution: COINGECKO_ATTRIBUTION,
  };
}

export async function getSolanaTokenTrades(
  address: string,
  opts?: SolanaQueryOptions & { perPage?: number; minVolumeUsd?: number },
): Promise<{
  trades: SolanaTradeItem[];
  dataFreshness: DataFreshness;
  attribution: Attribution;
}> {
  const perPage = Math.min(300, Math.max(1, opts?.perPage ?? 30));
  const res = await runWithFallback<TokenTradeGetResponse>(
    `cg:sol:token-trades:${address}:${perPage}:${opts?.minVolumeUsd ?? 0}`,
    5_000,
    (cg) =>
      cg.onchain.networks.tokens.trades.get(address, {
        network: "solana",
        per_page: perPage,
        ...(opts?.minVolumeUsd !== undefined
          ? { trade_volume_in_usd_greater_than: opts.minVolumeUsd }
          : {}),
      }),
    () => buildSampleSolanaTokenTrades(address),
    opts,
  );

  return {
    trades: normalizeTrades(res.data.data ?? []),
    dataFreshness: res.dataFreshness,
    attribution: COINGECKO_ATTRIBUTION,
  };
}

export async function getSolanaWalletBalances(
  walletAddress: string,
  opts?: SolanaQueryOptions & { page?: number },
): Promise<SolanaWalletBalancesResult> {
  const page = opts?.page ?? 1;
  const res = await runWithFallback<BalanceGetResponse>(
    `cg:sol:wallet-balances:${walletAddress}:${page}`,
    20_000,
    (cg) =>
      cg.onchain.wallets.balances.get(walletAddress, {
        networks: "solana",
        page,
      }),
    () => buildSampleWalletBalances(walletAddress),
    opts,
  );

  const attr = res.data.data.attributes;
  let unpricedHoldingsCount = 0;
  let computedTotalUsd = 0;

  const balances: SolanaWalletBalanceItem[] = (attr.balances ?? []).map((b) => {
    const isNativeSol =
      b.address === NATIVE_SOL_WALLET_ADDRESS || b.token_type?.toLowerCase() === "native";
    const valueUsd = parseFiniteNum(b.value_usd);
    if (valueUsd === null) {
      unpricedHoldingsCount += 1;
    } else {
      computedTotalUsd += valueUsd;
    }
    return {
      address: b.address,
      name: b.name || (isNativeSol ? "Solana" : "SPL Token"),
      symbol: b.symbol || (isNativeSol ? "SOL" : "SPL"),
      tokenType: b.token_type || (isNativeSol ? "native" : "spl"),
      isNativeSol,
      decimals: b.decimals ?? (isNativeSol ? 9 : 6),
      balance: parseNumOrZero(b.balance),
      balanceRaw: b.balance_raw ?? "0",
      priceUsd: parseFiniteNum(b.price_usd),
      valueUsd,
      change24hPct: parseFiniteNum(b.h24_price_change_percentage),
      coingeckoCoinId: b.coingecko_coin_id ?? (isNativeSol ? "solana" : null),
      totalReserveUsd: parseFiniteNum(b.total_reserve_in_usd),
    };
  });

  const reportedTotalUsd = parseFiniteNum(attr.total_value_usd);

  return {
    walletAddress: attr.wallet_address || walletAddress,
    totalHoldings: attr.total_holdings ?? balances.length,
    totalValueUsd: reportedTotalUsd ?? Number(computedTotalUsd.toFixed(2)),
    unpricedHoldingsCount,
    balances,
    dataFreshness: res.dataFreshness,
    attribution: COINGECKO_ATTRIBUTION,
  };
}

export async function getSolanaWalletPnl(
  walletAddress: string,
  opts?: SolanaQueryOptions & {
    page?: number;
    sort?: "realized_pnl_usd_desc" | "unrealized_pnl_usd_desc" | "total_buy_usd_desc" | "total_sell_usd_desc";
  },
): Promise<SolanaWalletPnlResult> {
  const page = opts?.page ?? 1;
  const sort = opts?.sort ?? "realized_pnl_usd_desc";
  const res = await runWithFallback<PnlGetResponse>(
    `cg:sol:wallet-pnl:${walletAddress}:${page}:${sort}`,
    30_000,
    (cg) =>
      cg.onchain.wallets.pnl.get(walletAddress, {
        networks: "solana",
        page,
        sort,
      }),
    () => buildSampleWalletPnl(walletAddress),
    opts,
  );

  const attr = res.data.data.attributes;
  return {
    walletAddress: attr.wallet_address || walletAddress,
    totalRealizedPnlUsd: parseNumOrZero(attr.total_realized_pnl_usd),
    totalUnrealizedPnlUsd: parseNumOrZero(attr.total_unrealized_pnl_usd),
    totalTokens: attr.total_tokens ?? attr.token_stats?.length ?? 0,
    tokenStats: (attr.token_stats ?? []).map((t) => ({
      address: t.address,
      name: t.name,
      symbol: t.symbol,
      realizedPnlUsd: parseNumOrZero(t.realized_pnl_usd),
      unrealizedPnlUsd: parseFiniteNum(t.unrealized_pnl_usd),
      averageBuyPriceUsd: parseNumOrZero(t.average_buy_price_usd),
      averageSellPriceUsd: parseNumOrZero(t.average_sell_price_usd),
      totalBuyCount: t.total_buy_count ?? 0,
      totalSellCount: t.total_sell_count ?? 0,
      totalBuyUsd: parseNumOrZero(t.total_buy_usd),
      totalSellUsd: parseNumOrZero(t.total_sell_usd),
    })),
    dataFreshness: res.dataFreshness,
    attribution: COINGECKO_ATTRIBUTION,
  };
}

export async function getSolanaWalletTrades(
  walletAddress: string,
  opts?: SolanaQueryOptions & { token?: string; perPage?: number },
): Promise<{
  walletAddress: string;
  trades: SolanaTradeItem[];
  dataFreshness: DataFreshness;
  attribution: Attribution;
}> {
  const perPage = Math.min(300, Math.max(1, opts?.perPage ?? 50));
  const res = await runWithFallback<WalletTradeGetResponse>(
    `cg:sol:wallet-trades:${walletAddress}:${opts?.token ?? "all"}:${perPage}`,
    15_000,
    (cg) =>
      cg.onchain.networks.wallets.trades.get(walletAddress, {
        network: "solana",
        per_page: perPage,
        ...(opts?.token ? { token: opts.token } : {}),
      }),
    () => buildSampleWalletTrades(walletAddress),
    opts,
  );

  return {
    walletAddress,
    trades: normalizeTrades(res.data.data ?? []),
    dataFreshness: res.dataFreshness,
    attribution: COINGECKO_ATTRIBUTION,
  };
}
