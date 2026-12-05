import "server-only";

import type { MarketGetResponse } from "@coingecko/coingecko-typescript/resources/coins/markets";
import type { NewsGetResponse } from "@coingecko/coingecko-typescript/resources/news";
import type { NewPoolGetNetworkResponse } from "@coingecko/coingecko-typescript/resources/onchain/networks/new-pools";
import type { InfoGetResponse } from "@coingecko/coingecko-typescript/resources/onchain/networks/tokens/info";
import type { PoolGetResponse } from "@coingecko/coingecko-typescript/resources/onchain/networks/tokens/pools";
import type { TradeGetResponse as TokenTradeGetResponse } from "@coingecko/coingecko-typescript/resources/onchain/networks/tokens/trades";
import type { TrendingPoolGetNetworkResponse } from "@coingecko/coingecko-typescript/resources/onchain/networks/trending-pools";
import type { TradeGetResponse as WalletTradeGetResponse } from "@coingecko/coingecko-typescript/resources/onchain/networks/wallets/trades";
import type { MegafilterGetResponse } from "@coingecko/coingecko-typescript/resources/onchain/pools/megafilter";
import type { BalanceGetResponse } from "@coingecko/coingecko-typescript/resources/onchain/wallets/balances";
import type { PnlGetResponse } from "@coingecko/coingecko-typescript/resources/onchain/wallets/pnl";
import type { IssuerGetListResponse } from "@coingecko/coingecko-typescript/resources/rwas/issuers";
import type { MarketChartGetResponse } from "@coingecko/coingecko-typescript/resources/rwas/market-chart";
import type { RwaGetIDResponse, RwaGetMarketsResponse } from "@coingecko/coingecko-typescript/resources/rwas/rwas";
import type { TickerGetResponse } from "@coingecko/coingecko-typescript/resources/rwas/tickers";
import type { TrendingGetResponse } from "@coingecko/coingecko-typescript/resources/search/trending";

import type { Attribution } from "@/contracts/coingecko";
import {
  NATIVE_SOL_WALLET_ADDRESS,
  USDC_SOLANA_MINT,
  WRAPPED_SOL_MINT,
} from "@/contracts/solana";
import sampleRwaHourlyCharts from "./sample-rwa-hourly.json";

function capturedRwaHourlyChart(assetId: string) {
  if (assetId in sampleRwaHourlyCharts) {
    return sampleRwaHourlyCharts[assetId as keyof typeof sampleRwaHourlyCharts];
  }
  return null;
}

export const COINGECKO_ATTRIBUTION: Attribution = {
  provider: "CoinGecko",
  url: "https://www.coingecko.com",
  sourceLabel: "Data by CoinGecko API",
  computedDisclaimer: "App-computed — not a CoinGecko field.",
};

export const SAMPLE_SNAPSHOT_TIMESTAMP = "2026-12-05T17:22:10.000Z";

/** Live CoinGecko xStocks CRCLX mint. Sample payloads may display it; they never invent an address. */
export const SAMPLE_CRCLX_SOLANA_MINT = "XsueG8BtpquVJX9LVLLEGuViXUungE6WmK5YZ3p3bd1";

/** CoinGecko spot SOL at SAMPLE_SNAPSHOT_TIMESTAMP. Used only in labelled saved samples. */
export const SAMPLE_SOL_USD = 55.51;
/** CoinGecko tokenized CRCL at SAMPLE_SNAPSHOT_TIMESTAMP. Used only in labelled saved samples. */
export const SAMPLE_CRCL_USD = 41.03;

export const SAMPLE_SOLANA_TRENDING_POOLS: TrendingPoolGetNetworkResponse = {
  data: [
    {
      id: "solana_58oQChx4yWmvKdwLLZzBi4ChoCc2fqCUWBkwMihLYQo2",
      type: "pool",
      attributes: {
        address: "58oQChx4yWmvKdwLLZzBi4ChoCc2fqCUWBkwMihLYQo2",
        name: "SOL / USDC",
        pool_created_at: "2023-03-01T10:00:00Z",
        base_token_price_usd: String(SAMPLE_SOL_USD),
        base_token_price_native_currency: "1.0",
        base_token_price_quote_token: "55.51",
        quote_token_price_usd: "1.00",
        quote_token_price_native_currency: "0.018015",
        quote_token_price_base_token: "0.018015",
        fdv_usd: "128400000000",
        market_cap_usd: "32896200767",
        reserve_in_usd: "84210500.25",
        price_change_percentage: {
          m5: "0.42",
          m15: "0.95",
          m30: "1.34",
          h1: "2.18",
          h6: "4.65",
          h24: "-14.13",
        },
        transactions: {
          m5: { buys: 410, sells: 318, buyers: 280, sellers: 215 },
          h1: { buys: 4820, sells: 3910, buyers: 1940, sellers: 1620 },
          h24: { buys: 94210, sells: 81430, buyers: 28410, sellers: 24110 },
        },
        volume_usd: {
          m5: "1842100.40",
          h1: "19450320.15",
          h6: "98420100.00",
          h24: "412890340.80",
        },
      },
      relationships: {
        base_token: { data: { id: `solana_${WRAPPED_SOL_MINT}`, type: "token" } },
        quote_token: { data: { id: `solana_${USDC_SOLANA_MINT}`, type: "token" } },
        dex: { data: { id: "raydium", type: "dex" } },
      },
    },
    {
      id: "solana_7qbRF6YsyGuLUVs6Y1q64bdVrfe4ZcUUz1JRdoVNUJnm",
      type: "pool",
      attributes: {
        address: "7qbRF6YsyGuLUVs6Y1q64bdVrfe4ZcUUz1JRdoVNUJnm",
        name: "JUP / SOL",
        pool_created_at: "2024-01-31T15:00:00Z",
        base_token_price_usd: "0.182719",
        base_token_price_native_currency: "0.003292",
        base_token_price_quote_token: "0.003292",
        quote_token_price_usd: "55.51",
        quote_token_price_native_currency: "1.0",
        quote_token_price_base_token: "303.80",
        fdv_usd: "14600000000",
        market_cap_usd: "605905906",
        reserve_in_usd: "18920410.12",
        price_change_percentage: {
          m5: "0.85",
          m15: "1.40",
          m30: "2.10",
          h1: "3.42",
          h6: "8.15",
          h24: "-17.36",
        },
        transactions: {
          m5: { buys: 215, sells: 132, buyers: 164, sellers: 98 },
          h1: { buys: 2410, sells: 1620, buyers: 1120, sellers: 830 },
          h24: { buys: 42190, sells: 31200, buyers: 14200, sellers: 10840 },
        },
        volume_usd: {
          m5: "542100.00",
          h1: "6120400.00",
          h6: "28410000.00",
          h24: "89412000.00",
        },
      },
      relationships: {
        base_token: { data: { id: "solana_JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN", type: "token" } },
        quote_token: { data: { id: `solana_${WRAPPED_SOL_MINT}`, type: "token" } },
        dex: { data: { id: "orca", type: "dex" } },
      },
    },
    {
      id: "solana_CrClPool9x8v7a5k2m4n6p8q1r3s5t7u9v1w3x5y7z9",
      type: "pool",
      attributes: {
        address: "CrClPool9x8v7a5k2m4n6p8q1r3s5t7u9v1w3x5y7z9",
        name: "CRCLx / USDC",
        pool_created_at: "2026-06-15T14:30:00Z",
        base_token_price_usd: "41.03",
        base_token_price_native_currency: "0.7391",
        base_token_price_quote_token: "41.03",
        quote_token_price_usd: "1.00",
        quote_token_price_native_currency: "0.018015",
        quote_token_price_base_token: "0.024373",
        fdv_usd: "85572844",
        market_cap_usd: "85572844",
        reserve_in_usd: "6420100.00",
        price_change_percentage: {
          m5: "0.18",
          m15: "0.45",
          m30: "0.92",
          h1: "1.85",
          h6: "3.74",
          h24: "-9.07",
        },
        transactions: {
          m5: { buys: 38, sells: 19, buyers: 31, sellers: 16 },
          h1: { buys: 412, sells: 220, buyers: 245, sellers: 150 },
          h24: { buys: 5890, sells: 3410, buyers: 2110, sellers: 1480 },
        },
        volume_usd: {
          m5: "92400.00",
          h1: "1120400.00",
          h6: "5480200.00",
          h24: "18920450.00",
        },
      },
      relationships: {
        base_token: { data: { id: "solana_XsueG8BtpquVJX9LVLLEGuViXUungE6WmK5YZ3p3bd1", type: "token" } },
        quote_token: { data: { id: `solana_${USDC_SOLANA_MINT}`, type: "token" } },
        dex: { data: { id: "meteora", type: "dex" } },
      },
    },
  ],
  included: [
    {
      id: `solana_${WRAPPED_SOL_MINT}`,
      type: "token",
      attributes: {
        address: WRAPPED_SOL_MINT,
        name: "Wrapped SOL",
        symbol: "SOL",
        decimals: 9,
        coingecko_coin_id: "solana",
        image_url: "https://coin-images.coingecko.com/coins/images/4128/small/solana.png",
      },
    },
    {
      id: `solana_${USDC_SOLANA_MINT}`,
      type: "token",
      attributes: {
        address: USDC_SOLANA_MINT,
        name: "USD Coin",
        symbol: "USDC",
        decimals: 6,
        coingecko_coin_id: "usd-coin",
        image_url: "https://coin-images.coingecko.com/coins/images/6319/small/usdc.png",
      },
    },
    {
      id: "solana_JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN",
      type: "token",
      attributes: {
        address: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN",
        name: "Jupiter",
        symbol: "JUP",
        decimals: 6,
        coingecko_coin_id: "jupiter-exchange-solana",
        image_url: "https://coin-images.coingecko.com/coins/images/34188/small/jup.png",
      },
    },
    {
      id: "raydium",
      type: "dex",
      attributes: { name: "Raydium" },
    },
    {
      id: "orca",
      type: "dex",
      attributes: { name: "Orca" },
    },
    {
      id: "meteora",
      type: "dex",
      attributes: { name: "Meteora" },
    },
  ],
};

export const SAMPLE_SOLANA_NEW_POOLS: NewPoolGetNetworkResponse = {
  data: [
    {
      id: "solana_NewPoolAlpha111111111111111111111111111111",
      type: "pool",
      attributes: {
        address: "NewPoolAlpha111111111111111111111111111111",
        // Fictional saved-sample token. Never $ANONL, which has no pool or price.
        name: "SAMPLE / SOL",
        pool_created_at: "2026-12-04T19:42:00Z",
        base_token_price_usd: "0.0428",
        base_token_price_native_currency: "0.000196",
        base_token_price_quote_token: "0.000196",
        quote_token_price_usd: "55.51",
        quote_token_price_native_currency: "1.0",
        quote_token_price_base_token: "5102.04",
        fdv_usd: "4280000",
        market_cap_usd: "4280000",
        reserve_in_usd: "385200.00",
        price_change_percentage: {
          m5: "4.12",
          m15: "11.40",
          h1: "28.90",
          h24: "142.50",
        },
        transactions: {
          m5: { buys: 88, sells: 31, buyers: 74, sellers: 25 },
          h1: { buys: 642, sells: 298, buyers: 412, sellers: 201 },
          h24: { buys: 3190, sells: 1420, buyers: 1620, sellers: 840 },
        },
        volume_usd: {
          m5: "62400.00",
          h1: "485200.00",
          h24: "1840200.00",
        },
      },
      relationships: {
        base_token: { data: { id: "solana_SampLeLaunchToken1111111111111111111111", type: "token" } },
        quote_token: { data: { id: `solana_${WRAPPED_SOL_MINT}`, type: "token" } },
        dex: { data: { id: "raydium-launchlab", type: "dex" } },
      },
    },
    {
      id: "solana_NewPoolStonk222222222222222222222222222222",
      type: "pool",
      attributes: {
        address: "NewPoolStonk222222222222222222222222222222",
        name: "TAPE / CRCLx",
        pool_created_at: "2026-12-04T19:15:00Z",
        base_token_price_usd: "0.0114",
        base_token_price_native_currency: "0.000052",
        base_token_price_quote_token: "0.0000798",
        quote_token_price_usd: "41.03",
        quote_token_price_native_currency: "0.7391",
        quote_token_price_base_token: "12531.32",
        fdv_usd: "1140000",
        market_cap_usd: "1140000",
        reserve_in_usd: "148900.00",
        price_change_percentage: {
          m5: "2.40",
          m15: "6.80",
          h1: "19.20",
          h24: "64.10",
        },
        transactions: {
          m5: { buys: 42, sells: 19, buyers: 35, sellers: 17 },
          h1: { buys: 310, sells: 144, buyers: 205, sellers: 102 },
          h24: { buys: 1420, sells: 712, buyers: 780, sellers: 410 },
        },
        volume_usd: {
          m5: "21400.00",
          h1: "194300.00",
          h24: "742100.00",
        },
      },
      relationships: {
        base_token: { data: { id: "solana_TapeMint333333333333333333333333333333333", type: "token" } },
        quote_token: { data: { id: "solana_XsueG8BtpquVJX9LVLLEGuViXUungE6WmK5YZ3p3bd1", type: "token" } },
        dex: { data: { id: "meteora", type: "dex" } },
      },
    },
  ],
  included: [
    {
      id: "raydium-launchlab",
      type: "dex",
      attributes: { name: "Raydium LaunchLab" },
    },
    {
      id: "meteora",
      type: "dex",
      attributes: { name: "Meteora" },
    },
  ],
};

export const SAMPLE_SOLANA_MEGAFILTER_POOLS: MegafilterGetResponse = {
  data: SAMPLE_SOLANA_TRENDING_POOLS.data.map((p) => ({
    ...p,
    relationships: {
      ...p.relationships,
      network: { data: { id: "solana", type: "network" } },
    },
  })),
  included: SAMPLE_SOLANA_TRENDING_POOLS.included,
};

export function buildSampleSolanaTokenInfo(address: string): InfoGetResponse {
  const isSol = address === WRAPPED_SOL_MINT || address === NATIVE_SOL_WALLET_ADDRESS;
  const isUsdc = address === USDC_SOLANA_MINT;
  const isCrcl = address === SAMPLE_CRCLX_SOLANA_MINT || address.toLowerCase().includes("crcl");

  return {
    data: {
      id: `solana_${address}`,
      type: "token",
      attributes: {
        address,
        name: isSol ? "Wrapped SOL" : isUsdc ? "USD Coin" : isCrcl ? "Circle xStock (Solana)" : "Solana Alpha Token",
        symbol: isSol ? "SOL" : isUsdc ? "USDC" : isCrcl ? "CRCLx" : "ALPHA",
        decimals: isSol ? 9 : 6,
        coingecko_coin_id: isSol ? "solana" : isUsdc ? "usd-coin" : isCrcl ? "backed-circle-xstock" : null,
        image_url: isSol
          ? "https://coin-images.coingecko.com/coins/images/4128/small/solana.png"
          : "https://coin-images.coingecko.com/coins/images/6319/small/usdc.png",
        image: {
          small: isSol
            ? "https://coin-images.coingecko.com/coins/images/4128/small/solana.png"
            : "https://coin-images.coingecko.com/coins/images/6319/small/usdc.png",
        },
        banner_image_url: null,
        categories: isCrcl ? ["real-world-assets-rwa", "tokenized-stock"] : ["solana-ecosystem"],
        description: "Sample token metadata cached when CoinGecko Pro API key is unconfigured or rate-limited.",
        developer_address: null,
        developer_holding_percentage: "0.0",
        discord_url: null,
        farcaster_url: null,
        freeze_authority: isUsdc ? "3sNse735...revokedForNonReg" : null,
        mint_authority: isUsdc ? "BJE5MMbq...CircleIssuer" : null,
        gt_category_ids: [],
        gt_score: isSol || isUsdc ? 98 : 84.5,
        gt_score_details: {
          creation: 100,
          holders: 88,
          info: 92,
          pool: 95,
          transaction: 90,
        },
        gt_verified: true,
        holders: {
          count: isSol ? 1950000 : isCrcl ? 4820 : 12450,
          distribution_percentage: {
            top_10: isCrcl ? "31.4" : "18.2",
            "11_30": "14.6",
            "31_50": "9.8",
            rest: isCrcl ? "44.2" : "57.4",
          },
          last_updated: SAMPLE_SNAPSHOT_TIMESTAMP,
        },
        is_honeypot: false,
        is_nsfw: false,
        telegram_handle: null,
        twitter_handle: isCrcl ? "circle" : "solana",
        websites: [isCrcl ? "https://www.circle.com" : "https://solana.com"],
        zora_url: null,
      },
    },
  };
}

export function buildSampleSolanaTokenPools(address: string): PoolGetResponse {
  return {
    data: [
      {
        id: `solana_pool_${address.slice(0, 12)}`,
        type: "pool",
        attributes: {
          address: `Pool${address.slice(0, 38)}`,
          name: `${address === WRAPPED_SOL_MINT ? "SOL" : "TOKEN"} / USDC`,
          pool_created_at: "2025-08-12T12:00:00Z",
          base_token_price_usd: address === WRAPPED_SOL_MINT ? "55.51" : "41.03",
          base_token_price_native_currency: address === WRAPPED_SOL_MINT ? "1.0" : "0.7391",
          base_token_price_quote_token: address === WRAPPED_SOL_MINT ? "55.51" : "41.03",
          quote_token_price_usd: "1.0",
          quote_token_price_native_currency: "0.018015",
          quote_token_price_base_token: "0.018015",
          fdv_usd: address === WRAPPED_SOL_MINT ? "32896200767" : "85572844",
          market_cap_usd: address === WRAPPED_SOL_MINT ? "32896200767" : "85572844",
          reserve_in_usd: "6420100.00",
          price_change_percentage: { m5: "0.21", h1: "1.85", h24: address === WRAPPED_SOL_MINT ? "-14.13" : "-9.07" },
          transactions: {
            h1: { buys: 412, sells: 220, buyers: 245, sellers: 150 },
            h24: { buys: 5890, sells: 3410, buyers: 2110, sellers: 1480 },
          },
          volume_usd: { m5: "92400.00", h1: "1120400.00", h24: "18920450.00" },
        },
        relationships: {
          base_token: { data: { id: `solana_${address}`, type: "token" } },
          quote_token: { data: { id: `solana_${USDC_SOLANA_MINT}`, type: "token" } },
          dex: { data: { id: "raydium", type: "dex" } },
        },
      },
    ],
    included: [
      { id: "raydium", type: "dex", attributes: { name: "Raydium" } },
      {
        id: `solana_${USDC_SOLANA_MINT}`,
        type: "token",
        attributes: { address: USDC_SOLANA_MINT, symbol: "USDC", name: "USD Coin", decimals: 6 },
      },
    ],
  };
}

export function buildSampleSolanaTokenTrades(address: string): TokenTradeGetResponse {
  const isSol = address === WRAPPED_SOL_MINT || address === NATIVE_SOL_WALLET_ADDRESS;
  const px = isSol ? SAMPLE_SOL_USD : SAMPLE_CRCL_USD;
  const price = px.toFixed(2);
  const buyUsd = (30 * px).toFixed(2);
  const sellUsd = (12.5 * px).toFixed(2);
  return {
    data: [
      {
        id: `trade_${address.slice(0, 8)}_1`,
        type: "trade",
        attributes: {
          block_number: 392841210,
          block_timestamp: "2026-12-04T19:59:12Z",
          from_token_address: USDC_SOLANA_MINT,
          from_token_amount: buyUsd,
          to_token_address: address,
          to_token_amount: "30.00",
          is_anomalous: false,
          kind: "buy",
          pool_address: `Pool${address.slice(0, 38)}`,
          pool_dex: "raydium",
          price_from_in_currency_token: "1.0",
          price_from_in_usd: "1.0",
          price_to_in_currency_token: price,
          price_to_in_usd: price,
          tx_from_address: "AnonTrader111111111111111111111111111111111",
          tx_hash: "5xSampleTxBuy1111111111111111111111111111111111111111111111111111111",
          volume_in_usd: buyUsd,
        },
      },
      {
        id: `trade_${address.slice(0, 8)}_2`,
        type: "trade",
        attributes: {
          block_number: 392841198,
          block_timestamp: "2026-12-04T19:57:44Z",
          from_token_address: address,
          from_token_amount: "12.50",
          to_token_address: USDC_SOLANA_MINT,
          to_token_amount: sellUsd,
          is_anomalous: false,
          kind: "sell",
          pool_address: `Pool${address.slice(0, 38)}`,
          pool_dex: "meteora",
          price_from_in_currency_token: price,
          price_from_in_usd: price,
          price_to_in_currency_token: "1.0",
          price_to_in_usd: "1.0",
          tx_from_address: "AnonWhale222222222222222222222222222222222",
          tx_hash: "3ySampleTxSell222222222222222222222222222222222222222222222222222222",
          volume_in_usd: sellUsd,
        },
      },
    ],
    meta: { next_cursor: null },
  };
}

export function buildSampleWalletBalances(walletAddress: string): BalanceGetResponse {
  return {
    data: {
      id: walletAddress,
      type: "wallet_balance",
      attributes: {
        wallet_address: walletAddress,
        total_holdings: 3,
        total_value_usd: "10520.17",
        networks: [
          {
            network: "solana",
            holdings: 3,
            value_usd: "10520.17",
            last_updated_at: SAMPLE_SNAPSHOT_TIMESTAMP,
          },
        ],
        balances: [
          {
            address: NATIVE_SOL_WALLET_ADDRESS,
            name: "Solana",
            symbol: "SOL",
            network: "solana",
            token_type: "native",
            decimals: 9,
            balance: "48.5",
            balance_raw: "48500000000",
            price_usd: "55.51",
            value_usd: "2692.24",
            h24_price_change_percentage: "-14.13",
            coingecko_coin_id: "solana",
            total_reserve_in_usd: "250000000",
          },
          {
            address: USDC_SOLANA_MINT,
            name: "USD Coin",
            symbol: "USDC",
            network: "solana",
            token_type: "spl",
            decimals: 6,
            balance: "7827.93",
            balance_raw: "7827930000",
            price_usd: "1.00",
            value_usd: "7827.93",
            h24_price_change_percentage: "0.01",
            coingecko_coin_id: "usd-coin",
            total_reserve_in_usd: "800000000",
          },
          {
            address: "UnpricedMint99999999999999999999999999999999",
            name: "Unpriced Alpha Receipt",
            symbol: "UNPRICED",
            network: "solana",
            token_type: "spl",
            decimals: 6,
            balance: "1000.0",
            balance_raw: "1000000000",
            price_usd: null,
            value_usd: null,
            h24_price_change_percentage: null,
            coingecko_coin_id: null,
            total_reserve_in_usd: null,
          },
        ],
      },
    },
  };
}

export function buildSampleWalletPnl(walletAddress: string): PnlGetResponse {
  return {
    data: {
      id: walletAddress,
      type: "wallet_pnl",
      attributes: {
        wallet_address: walletAddress,
        total_realized_pnl_usd: "14820.45",
        total_unrealized_pnl_usd: "3910.20",
        total_tokens: 2,
        networks: [
          {
            network: "solana",
            realized_pnl_usd: "14820.45",
            unrealized_pnl_usd: "3910.20",
            tokens: 2,
          },
        ],
        token_stats: [
          {
            address: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN",
            name: "Jupiter",
            symbol: "JUP",
            network: "solana",
            decimals: 6,
            average_buy_price_usd: "0.94",
            average_sell_price_usd: "1.41",
            realized_pnl_usd: "9420.00",
            unrealized_pnl_usd: "2600.00",
            total_buy_count: 14,
            total_buy_token_amount: "25000",
            total_buy_usd: "23500.00",
            total_sell_count: 8,
            total_sell_token_amount: "20000",
            total_sell_usd: "28200.00",
          },
          {
            address: "XsueG8BtpquVJX9LVLLEGuViXUungE6WmK5YZ3p3bd1",
            name: "Circle xStock",
            symbol: "CRCLx",
            network: "solana",
            decimals: 8,
            average_buy_price_usd: "126.40",
            average_sell_price_usd: "142.10",
            realized_pnl_usd: "5400.45",
            unrealized_pnl_usd: "1310.20",
            total_buy_count: 5,
            total_buy_token_amount: "420",
            total_buy_usd: "53088.00",
            total_sell_count: 2,
            total_sell_token_amount: "340",
            total_sell_usd: "48314.00",
          },
        ],
      },
    },
  };
}

export function buildSampleWalletTrades(walletAddress: string): WalletTradeGetResponse {
  return {
    data: [
      {
        id: `wtrade_${walletAddress.slice(0, 8)}_1`,
        type: "trade",
        attributes: {
          block_number: 392841150,
          block_timestamp: "2026-12-04T19:45:00Z",
          from_token_address: USDC_SOLANA_MINT,
          from_token_amount: "2500.00",
          to_token_address: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN",
          to_token_amount: "1712.33",
          is_anomalous: false,
          kind: "buy",
          pool_address: "7qbRF6YsyGuLUVs6Y1q64bdVrfe4ZcUUz1JRdoVNUJnm",
          pool_dex: "orca",
          price_from_in_currency_token: "1.0",
          price_from_in_usd: "1.0",
          price_to_in_currency_token: "1.46",
          price_to_in_usd: "1.46",
          tx_from_address: walletAddress,
          tx_hash: "4wSampleWalletTrade11111111111111111111111111111111111111111111111111",
          volume_in_usd: "2500.00",
        },
      },
    ],
    meta: { next_cursor: null },
  };
}

export const SAMPLE_COINGECKO_NEWS: NewsGetResponse = [
  {
    author: "CoinGecko Research",
    image: "https://static.coingecko.com/s/coingecko-logo-8903d34ce19ca4be1c81f0db30e924154750d208683fad7ae6f2ce06c76d0a56.png",
    posted_at: "2026-12-04T19:15:00.000Z",
    related_coin_ids: ["solana", "circle-internet-group"],
    source_name: "CoinGecko News",
    title: "Tokenized US Equities Volume on Solana Accelerates During Off-Hours Sessions",
    type: "news",
    url: "https://www.coingecko.com/en/news",
  },
  {
    author: "CoinGecko Markets",
    image: "https://static.coingecko.com/s/coingecko-logo-8903d34ce19ca4be1c81f0db30e924154750d208683fad7ae6f2ce06c76d0a56.png",
    posted_at: "2026-12-04T18:40:00.000Z",
    related_coin_ids: ["solana", "jupiter-exchange-solana"],
    source_name: "CoinGecko News",
    title: "Solana DEX Liquidity Concentrates in Raydium LaunchLab and Meteora Dynamic Pools",
    type: "news",
    url: "https://www.coingecko.com/en/news",
  },
];

export const SAMPLE_COINGECKO_TRENDING: TrendingGetResponse = {
  categories: [],
  nfts: [],
  coins: [
    {
      item: {
        id: "solana",
        coin_id: 4128,
        name: "Solana",
        symbol: "SOL",
        market_cap_rank: 5,
        thumb: "https://coin-images.coingecko.com/coins/images/4128/thumb/solana.png",
        small: "https://coin-images.coingecko.com/coins/images/4128/small/solana.png",
        large: "https://coin-images.coingecko.com/coins/images/4128/large/solana.png",
        slug: "solana",
        price_btc: 0.001282,
        score: 0,
        data: {
          content: {
            title: "Solana ecosystem inflows",
            description: "High spot and onchain DEX velocity across Solana trenches and tokenized RWAs.",
          },
          market_cap: "$32,896,200,767",
          market_cap_btc: "759810",
          price: SAMPLE_SOL_USD,
          price_btc: "0.001282",
          price_change_percentage_24h: { usd: -14.1264 },
          sparkline: "",
          total_volume: "$6,420,000,000",
          total_volume_btc: "66185",
        },
      },
    },
    {
      item: {
        id: "jupiter-exchange-solana",
        coin_id: 34188,
        name: "Jupiter",
        symbol: "JUP",
        market_cap_rank: 42,
        thumb: "https://coin-images.coingecko.com/coins/images/34188/thumb/jup.png",
        small: "https://coin-images.coingecko.com/coins/images/34188/small/jup.png",
        large: "https://coin-images.coingecko.com/coins/images/34188/large/jup.png",
        slug: "jupiter-exchange-solana",
        price_btc: 0.00000422,
        score: 1,
        data: {
          content: null,
          market_cap: "$605,905,906",
          market_cap_btc: "20412",
          price: 0.182719,
          price_btc: "0.00000422",
          price_change_percentage_24h: { usd: -17.3552 },
          sparkline: "",
          total_volume: "$290,000,000",
          total_volume_btc: "2989",
        },
      },
    },
  ],
};

export const SAMPLE_RWA_ISSUERS: IssuerGetListResponse = [
  {
    id: "bstocks-ecosystem",
    name: "BTech Holdings Limited",
  },
  {
    id: "xstocks-ecosystem",
    name: "xStocks",
  },
  {
    id: "ondo-tokenized-assets",
    name: "Ondo Finance",
  },
  {
    id: "robinhood-chain-stocks-ecosystem",
    name: "Robinhood Assets (Jersey) Limited",
  },
  {
    id: "reality-ecosystem",
    name: "Reality",
  },
  {
    id: "coinbase-ecosystem",
    name: "Coinbase",
  },
  {
    id: "securitize-ecosystem",
    name: "Securitize",
  },
  {
    id: "dinari-ecosystem",
    name: "Dinari",
  },
  {
    id: "anchored-ecosystem",
    name: "Anchored Capital Ltd (BVI)",
  },
  {
    id: "stove-ecosystem",
    name: "Stove Finance",
  },
  {
    id: "backpack-securities-ecosystem",
    name: "Backpack Securities",
  },
  {
    id: "eqx-ecosystem",
    name: "EQX SPC Ltd.",
  },
  {
    id: "st0x-ecosystem",
    name: "ST0x",
  },
  {
    id: "tether-ecosystem",
    name: "Tether",
  },
  {
    id: "paxos-ecosystem",
    name: "Paxos Global",
  },
  {
    id: "kinesis-ecosystem",
    name: "Kinesis Money",
  },
  {
    id: "goldfish-ecosystem",
    name: "Goldfish",
  },
  {
    id: "pleasing-ecosystem",
    name: "Pleasing Market",
  },
  {
    id: "matrixdock-ecosystem",
    name: "Matrixdock",
  },
  {
    id: "streamex-ecosystem",
    name: "Streamex",
  },
  {
    id: "mks-pamp-ecosystem",
    name: "MKS PAMP",
  },
  {
    id: "vnx-commodities-ag-ecosystem",
    name: "VNX",
  },
  {
    id: "midas-labs-ecosystem",
    name: "Midas Labs",
  },
  {
    id: "comtech-ecosystem",
    name: "ComTech",
  },
  {
    id: "unitas-ecosystem",
    name: "Unitas",
  },
  {
    id: "token-teknoloji-a-s-ecosystem",
    name: "Token Teknoloji",
  },
  {
    id: "japaul-ltd-ecosystem",
    name: "Japaul",
  },
  {
    id: "strato-ecosystem",
    name: "STRATO, Inc.",
  },
];

interface RwaSamplePreset {
  id: string;
  name: string;
  symbol: string;
  assetType: "stock" | "commodity" | "etf";
  priceUsd: number;
  change24hPct: number;
  totalMarketCapUsd: number;
  tokens: Array<{
    id: string;
    name: string;
    symbol: string;
    issuerId: string;
    issuerName: string;
    platforms: Record<string, string>;
    marketCapUsd: number;
    priceUsd: number;
    imageUrl: string;
  }>;
}

const RWA_SAMPLE_PRESETS: Record<string, RwaSamplePreset> = {
  "circle-internet-group": {
    id: "circle-internet-group",
    name: "Circle Internet Group",
    symbol: "CRCL",
    assetType: "stock",
    priceUsd: 41.029,
    change24hPct: -9.0693,
    totalMarketCapUsd: 260468491,
    tokens: [
      {
        id: "circle-internet-group-bstock",
        name: "Circle Internet Group (bStocks Tokenized Stock)",
        symbol: "crclb",
        issuerId: "bstocks-ecosystem",
        issuerName: "BTech Holdings Limited",
        platforms: {
          "binance-smart-chain": "0x80f3d493ebce97e343c53d29a137942416b4ffc0",
        },
        marketCapUsd: 103722561,
        priceUsd: 40.97,
        imageUrl: "https://coin-images.coingecko.com/coins/images/102173742/large/circle-internet-group-tokenized-bStocks-crclb.png?1781196448",
      },
      {
        id: "circle-xstock",
        name: "Circle xStock",
        symbol: "crclx",
        issuerId: "xstocks-ecosystem",
        issuerName: "xStocks",
        platforms: {
          solana: "XsueG8BtpquVJX9LVLLEGuViXUungE6WmK5YZ3p3bd1",
          ethereum: "0xfebded1b0986a8ee107f5ab1a1c5a813491deceb",
          "binance-smart-chain": "0xfebded1b0986a8ee107f5ab1a1c5a813491deceb",
          "arbitrum-one": "0xfebded1b0986a8ee107f5ab1a1c5a813491deceb",
        },
        marketCapUsd: 85572844,
        priceUsd: 41.1,
        imageUrl: "https://coin-images.coingecko.com/coins/images/66918/large/CRCLx.png?1751052233",
      },
      {
        id: "circle-internet-group-ondo-tokenized-stock",
        name: "Circle Internet Group (Ondo Tokenized Stock)",
        symbol: "crclon",
        issuerId: "ondo-tokenized-assets",
        issuerName: "Ondo Finance",
        platforms: {
          ethereum: "0x3632dea96a953c11dac2f00b4a05a32cd1063fae",
          "binance-smart-chain": "0x992879cd8ce0c312d98648875b5a8d6d042cbf34",
          hyperevm: "0x13a81c5e8b4ab05fc721dff7ba95e250b29458f8",
          solana: "6xHEyem9hmkGtVq6XGCiQUGpPsHBaoYuYdFNZa5ondo",
          robinhood: "0x369c4748e98c153e9b7adebc3e71e9e2a5f60dc0",
        },
        marketCapUsd: 55932860,
        priceUsd: 41,
        imageUrl: "https://coin-images.coingecko.com/coins/images/68595/large/crclon_160x160.png?1756129889",
      },
      {
        id: "circle-internet-group-robinhood-tokenized-stock",
        name: "Circle Internet Group • Robinhood Token",
        symbol: "crcl",
        issuerId: "robinhood-chain-stocks-ecosystem",
        issuerName: "Robinhood Assets (Jersey) Limited",
        platforms: {
          robinhood: "0xdf0992e440dd0be65bd8439b609d6d4366bf1cb5",
        },
        marketCapUsd: 7213308,
        priceUsd: 41.14,
        imageUrl: "https://coin-images.coingecko.com/coins/images/102174121/large/0xdf0992e440dd0be65bd8439b609d6d4366bf1cb5.png?1782444593",
      },
      {
        id: "circle-rstock-2",
        name: "Circle Internet Group Tokenized Stock (Reality)",
        symbol: "rcrcl",
        issuerId: "reality-ecosystem",
        issuerName: "Reality",
        platforms: {
          "arbitrum-one": "0x861a85a78c371bc0a02675bbe00a4cbc0826b421",
          "morph-l2": "0x4413dc75387e63a46a0a77307e884164427797c3",
        },
        marketCapUsd: 6584041,
        priceUsd: 41.02,
        imageUrl: "https://coin-images.coingecko.com/coins/images/102176988/large/a026888cb5713fe03b5adb575ed306a0.png?1789116296",
      },
      {
        id: "wrapped-circle-xstock",
        name: "Wrapped Circle xStock",
        symbol: "wcrclx",
        issuerId: "xstocks-ecosystem",
        issuerName: "xStocks",
        platforms: {
          "x-layer": "0xb11134f14d5b94db60d4599dfdc3bf1bba2150e8",
          mantle: "0xa90872aca656ebe47bdebf3b19ec9dd9c5adc7f8",
        },
        marketCapUsd: 1237629,
        priceUsd: 41.11,
        imageUrl: "https://coin-images.coingecko.com/coins/images/102175317/large/wrapped_circl.webp?1786090416",
      },
      {
        id: "circle-internet-group-inc-coinbase-tokenized-stock",
        name: "Circle Internet Group Inc. (Coinbase Tokenized Stock)",
        symbol: "crclc",
        issuerId: "coinbase-ecosystem",
        issuerName: "Coinbase",
        platforms: {
          base: "0xb20000000000000000000019f6e7c675b73c2e4d",
        },
        marketCapUsd: 161461,
        priceUsd: 41.13,
        imageUrl: "https://coin-images.coingecko.com/coins/images/102179169/large/CRCLc-icon-200.png?1791300332",
      },
      {
        id: "circle-internet-group-securitize-tokenized-stock",
        name: "Circle Internet Group (Securitize Tokenized Stock)",
        symbol: "crcl",
        issuerId: "securitize-ecosystem",
        issuerName: "Securitize",
        platforms: {
          solana: "8NxJNxfZKW2ST1ZmNbthRoHbXB9yB4Gi7V7vVV3KH38h",
        },
        marketCapUsd: 27714,
        priceUsd: 44.7,
        imageUrl: "https://coin-images.coingecko.com/coins/images/102180496/large/crcl-sec.png?1796190765",
      },
      {
        id: "circle-internet-group-dinari-tokenized-stock",
        name: "Circle Internet Group (Dinari Tokenized Stock)",
        symbol: "crcl",
        issuerId: "dinari-ecosystem",
        issuerName: "Dinari",
        platforms: {
          ethereum: "0x2ebbd389bf504fa9f0600361ef70c15eb62cc93b",
          base: "0xfee9bee35fa54bf037ea3b49a6c791b989172dd0",
          "arbitrum-one": "0x3135d4565d34fb4a08fe0a1871bd56e0c987ceb0",
          avalanche: "0x2ebbd389bf504fa9f0600361ef70c15eb62cc93b",
        },
        marketCapUsd: 13529,
        priceUsd: 43.28,
        imageUrl: "https://coin-images.coingecko.com/coins/images/102175035/large/dinari-logo-green-with-margin.png?1785402974",
      },
      {
        id: "circle-astock",
        name: "Circle aStock",
        symbol: "acrcl",
        issuerId: "anchored-ecosystem",
        issuerName: "Anchored Capital Ltd (BVI)",
        platforms: {
          "arbitrum-one": "0x72e4f625b68f8d7a08dfb5a88065d6bb90052098",
          monad: "0x72e4f625b68f8d7a08dfb5a88065d6bb90052098",
          ethereum: "0x72e4f625b68f8d7a08dfb5a88065d6bb90052098",
          base: "0x72e4f625b68f8d7a08dfb5a88065d6bb90052098",
          robinhood: "0x72e4f625b68f8d7a08dfb5a88065d6bb90052098",
          "binance-smart-chain": "0x72e4f625b68f8d7a08dfb5a88065d6bb90052098",
        },
        marketCapUsd: 534,
        priceUsd: 43.23,
        imageUrl: "https://coin-images.coingecko.com/coins/images/102175681/large/CRCL.png?1787292252",
      },
      {
        id: "circle-stove-tokenized-stock",
        name: "Circle (Stove Tokenized Stock)",
        symbol: "crcls",
        issuerId: "stove-ecosystem",
        issuerName: "Stove Finance",
        platforms: {
          "arbitrum-one": "0xbe3195d042402bdcebe857c73b7fe2c0976211e8",
          "binance-smart-chain": "0x7a6d1b1eeee5afbdb204299bea53ca5a5a081e0c",
          pharos: "0x07f5e9c5bbea38cd701424b4fba2e999a52fb443",
        },
        marketCapUsd: 489,
        priceUsd: 81.46,
        imageUrl: "https://coin-images.coingecko.com/coins/images/102179230/large/CRCLs.png?1791366497",
      },
      {
        id: "circle-internet-group-backpack-securities",
        name: "Circle Internet Group (Backpack Securities)",
        symbol: "crcl",
        issuerId: "backpack-securities-ecosystem",
        issuerName: "Backpack Securities",
        platforms: {
          solana: "CRCL4kkDNmBCRjfrKJGqSnx7UsboEnjFpTTEvs5KmNmi",
        },
        marketCapUsd: 0,
        priceUsd: 41.029,
        imageUrl: "https://coin-images.coingecko.com/coins/images/102174827/large/CRCL.png?1785008127",
      },
    ],
  },
  nvidia: {
    id: "nvidia",
    name: "Nvidia",
    symbol: "NVDA",
    assetType: "stock",
    priceUsd: 132.749,
    change24hPct: -4.0712,
    totalMarketCapUsd: 358787316,
    tokens: [
      {
        id: "nvidia-bstocks",
        name: "NVIDIA (bStocks Tokenized Stock)",
        symbol: "nvdab",
        issuerId: "bstocks-ecosystem",
        issuerName: "BTech Holdings Limited",
        platforms: {
          "binance-smart-chain": "0x02fca66c1d1afb4e2a7884261eb00f63598a7436",
        },
        marketCapUsd: 152248842,
        priceUsd: 132.68,
        imageUrl: "https://coin-images.coingecko.com/coins/images/102173743/large/nvidia-tokenized-bStocks-nvdab.png?1781196662",
      },
      {
        id: "nvidia-xstock",
        name: "NVIDIA xStock",
        symbol: "nvdax",
        issuerId: "xstocks-ecosystem",
        issuerName: "xStocks",
        platforms: {
          "arbitrum-one": "0xc845b2894dbddd03858fd2d643b4ef725fe0849d",
          ethereum: "0xc845b2894dbddd03858fd2d643b4ef725fe0849d",
          "binance-smart-chain": "0xc845b2894dbddd03858fd2d643b4ef725fe0849d",
          tron: "TNMR6r9Z4cL7eWNrNQ4e4sm2XPhhifexZU",
          ink: "0xc845b2894dbddd03858fd2d643b4ef725fe0849d",
          "the-open-network": "EQCva-Of7acQdU_piADdlcbzsFtA-xJwZoctz8ZOXBdBoaB8",
          solana: "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh",
          mantle: "0xc845b2894dbddd03858fd2d643b4ef725fe0849d",
          "x-layer": "0xc845b2894dbddd03858fd2d643b4ef725fe0849d",
          hyperliquid: "0x8e3a7531199e3f0d6e616a1f9edae9a3",
        },
        marketCapUsd: 119938769,
        priceUsd: 132.96,
        imageUrl: "https://coin-images.coingecko.com/coins/images/55633/large/Ticker_NVDA__Company_Name_NVIDIA_Corp__size_200x200_2x.png?1746862704",
      },
      {
        id: "nvidia-ondo-tokenized-stock",
        name: "NVIDIA (Ondo Tokenized Stock)",
        symbol: "nvdaon",
        issuerId: "ondo-tokenized-assets",
        issuerName: "Ondo Finance",
        platforms: {
          ethereum: "0x2d1f7226bd1f780af6b9a49dcc0ae00e8df4bdee",
          "binance-smart-chain": "0xa9ee28c80f960b889dfbd1902055218cba016f75",
          hyperevm: "0xb989ad9b91886b1aaed8daadb26f028b29b40945",
          solana: "gEGtLTPNQ7jcg25zTetkbmF7teoDLcrfTnQfmn2ondo",
          robinhood: "0xf1b95ae4e7700b962714702ea53784dc8492a856",
        },
        marketCapUsd: 31590323,
        priceUsd: 132.78,
        imageUrl: "https://coin-images.coingecko.com/coins/images/68623/large/nvdaon_160x160.png?1756130268",
      },
      {
        id: "nvidia-robinhood-tokenized-stock",
        name: "NVIDIA • Robinhood Token",
        symbol: "nvda",
        issuerId: "robinhood-chain-stocks-ecosystem",
        issuerName: "Robinhood Assets (Jersey) Limited",
        platforms: {
          robinhood: "0xd0601ce157db5bdc3162bbac2a2c8af5320d9eec",
        },
        marketCapUsd: 18360389,
        priceUsd: 132.69,
        imageUrl: "https://coin-images.coingecko.com/coins/images/102174110/large/0xd0601ce157db5bdc3162bbac2a2c8af5320d9eec.png?1782444565",
      },
      {
        id: "nvidia-rstock-2",
        name: "Nvidia Tokenized Stock (Reality)",
        symbol: "rnvda",
        issuerId: "reality-ecosystem",
        issuerName: "Reality",
        platforms: {
          "arbitrum-one": "0x0a85b6ebe3c150a1979a65656e304033d62b1e12",
          "morph-l2": "0x170e1bcf1224f71132515caf25fded22ec1c50f1",
        },
        marketCapUsd: 14373746,
        priceUsd: 132.69,
        imageUrl: "https://coin-images.coingecko.com/coins/images/102176982/large/6fbfd1a822f7bfdd58f92747b8acb518.png?1789116232",
      },
      {
        id: "nvidia-coinbase-tokenized-stock",
        name: "NVIDIA (Coinbase Tokenized Stock)",
        symbol: "nvdac",
        issuerId: "coinbase-ecosystem",
        issuerName: "Coinbase",
        platforms: {
          base: "0xb20000000000000000000078ee7ce2fe4908108c",
        },
        marketCapUsd: 10611746,
        priceUsd: 132.83,
        imageUrl: "https://coin-images.coingecko.com/coins/images/102175596/large/nvda_200x200.png?1787068801",
      },
      {
        id: "wrapped-nvidia-xstock",
        name: "Wrapped NVIDIA xStock",
        symbol: "wnvdax",
        issuerId: "xstocks-ecosystem",
        issuerName: "xStocks",
        platforms: {
          "arbitrum-one": "0x93e62845c1dd5822ebc807ab71a5fb750decd15a",
          "x-layer": "0xa8ddb5cd96b5222afe198316e9a57caa642850d5",
          ethereum: "0x93e62845c1dd5822ebc807ab71a5fb750decd15a",
          monad: "0xa8ddb5cd96b5222afe198316e9a57caa642850d5",
          mantle: "0x93e62845c1dd5822ebc807ab71a5fb750decd15a",
        },
        marketCapUsd: 3987630,
        priceUsd: 133.12,
        imageUrl: "https://coin-images.coingecko.com/coins/images/55770/large/Ticker_NVDA__Company_Name_NVIDIA_Corp__size_200x200_2x.png?1747330806",
      },
      {
        id: "nvidia-backpack-securities",
        name: "Nvidia (Backpack Securities)",
        symbol: "nvda",
        issuerId: "backpack-securities-ecosystem",
        issuerName: "Backpack Securities",
        platforms: {
          solana: "NVDAVuiB7hwd3m5Wa1JuHNovPaPG6BH1QNztbKFxNjv",
        },
        marketCapUsd: 2671401,
        priceUsd: 133.07,
        imageUrl: "https://coin-images.coingecko.com/coins/images/102174828/large/NVDA.png?1785008323",
      },
      {
        id: "nvidia-eqx-tokenized-stock",
        name: "NVIDIA (EQX Tokenized Stock)",
        symbol: "eqnvda",
        issuerId: "eqx-ecosystem",
        issuerName: "EQX SPC Ltd.",
        platforms: {
          hyperliquid: "0xfcf10d9a2abb0db07aba1bedffb62508",
          hyperevm: "0xa23afe6bd466bdb806a83afdda76f644fc4347cf",
        },
        marketCapUsd: 2653998,
        priceUsd: 132.7,
        imageUrl: "https://coin-images.coingecko.com/coins/images/102180164/large/eqx-NVDA.png?1794069857",
      },
      {
        id: "nvidia-dinari-tokenized-stock",
        name: "NVIDIA (Dinari Tokenized Stock)",
        symbol: "nvda",
        issuerId: "dinari-ecosystem",
        issuerName: "Dinari",
        platforms: {
          ethereum: "0x62ec03c917face0e6841afdafc166bf571e55e4f",
          base: "0x92ecf64fdb76e60b76d78a29ad4bf9d38b7b1b97",
          "arbitrum-one": "0x4dafffddea93ddf1e0e7b61e844331455053ce5c",
          avalanche: "0x4b16f5251cd4c853f28998809dca61cccbcb898b",
          hyperevm: "0x4b16f5251cd4c853f28998809dca61cccbcb898b",
        },
        marketCapUsd: 2213638,
        priceUsd: 133.75,
        imageUrl: "https://coin-images.coingecko.com/coins/images/102174914/large/dinari-logo-green-with-margin.png?1785402544",
      },
      {
        id: "nvdia-securitize-tokenized-stock",
        name: "NVIDIA (Securitize Tokenized Stock)",
        symbol: "nvda",
        issuerId: "securitize-ecosystem",
        issuerName: "Securitize",
        platforms: {
          solana: "6yqHep7MGiy3tTkQv54BkjiATGdVszWZCp36j1VPCsF3",
        },
        marketCapUsd: 29289,
        priceUsd: 138.81,
        imageUrl: "https://coin-images.coingecko.com/coins/images/102180534/large/nvda.png?1796286192",
      },
      {
        id: "nvidia-st0x-tokenized-stock",
        name: "NVIDIA (ST0x Tokenized Stock)",
        symbol: "wtnvda",
        issuerId: "st0x-ecosystem",
        issuerName: "ST0x",
        platforms: {
          base: "0xfb5b41acdba20a3230f84be995173cfb98b8d6e7",
        },
        marketCapUsd: 8284,
        priceUsd: 133.57,
        imageUrl: "https://coin-images.coingecko.com/coins/images/102178390/large/NVDA.png?1789459969",
      },
      {
        id: "nvidia-astock",
        name: "NVIDIA aStock",
        symbol: "anvda",
        issuerId: "anchored-ecosystem",
        issuerName: "Anchored Capital Ltd (BVI)",
        platforms: {
          "arbitrum-one": "0x701193374879131f923532987c7ef363a91a80eb",
          monad: "0x701193374879131f923532987c7ef363a91a80eb",
          ethereum: "0x701193374879131f923532987c7ef363a91a80eb",
          base: "0x701193374879131f923532987c7ef363a91a80eb",
          robinhood: "0x701193374879131f923532987c7ef363a91a80eb",
        },
        marketCapUsd: 8256,
        priceUsd: 133.62,
        imageUrl: "https://coin-images.coingecko.com/coins/images/102175708/large/NVDA.png?1787292343",
      },
      {
        id: "nvidia-stove-tokenized-stock",
        name: "NVIDIA (Stove Tokenized Stock)",
        symbol: "nvdas",
        issuerId: "stove-ecosystem",
        issuerName: "Stove Finance",
        platforms: {
          "arbitrum-one": "0x55e9e4b5e3c46e828b9f25f334a2bcdfb1e2ac2b",
          "binance-smart-chain": "0x20cf06bc1af43a7299936d4dfd0a71ad874ce171",
          pharos: "0x3c990b40b93b9fe40c0bfff1e50ef1df99e1139c",
        },
        marketCapUsd: 0,
        priceUsd: 132.749,
        imageUrl: "https://coin-images.coingecko.com/coins/images/102179100/large/NVDAs.png?1791189101",
      },
    ],
  },
  tesla: {
    id: "tesla",
    name: "Tesla",
    symbol: "TSLA",
    assetType: "stock",
    priceUsd: 406.1706,
    change24hPct: -1.4434,
    totalMarketCapUsd: 124584159,
    tokens: [
      {
        id: "tesla-xstock",
        name: "Tesla xStock",
        symbol: "tslax",
        issuerId: "xstocks-ecosystem",
        issuerName: "xStocks",
        platforms: {
          "arbitrum-one": "0x8ad3c73f833d3f9a523ab01476625f269aeb7cf0",
          mantle: "0x8ad3c73f833d3f9a523ab01476625f269aeb7cf0",
          ethereum: "0x8ad3c73f833d3f9a523ab01476625f269aeb7cf0",
          "binance-smart-chain": "0x8ad3c73f833d3f9a523ab01476625f269aeb7cf0",
          solana: "XsDoVfqeBukxuZHWhdvWHBhgEHjGNst4MLodqsJHzoB",
          "the-open-network": "EQB4IwqWZPUczntdry8vSN2tsJKt-9F7iIb7gEFREYYOB563",
        },
        marketCapUsd: 67027008,
        priceUsd: 406.1,
        imageUrl: "https://coin-images.coingecko.com/coins/images/55638/large/Ticker_TSLA__Company_Name_Tesla_Inc.__size_200x200_2x.png?1746863299",
      },
      {
        id: "tesla-ondo-tokenized-stock",
        name: "Tesla (Ondo Tokenized Stock)",
        symbol: "tslaon",
        issuerId: "ondo-tokenized-assets",
        issuerName: "Ondo Finance",
        platforms: {
          ethereum: "0xf6b1117ec07684d3958cad8beb1b302bfd21103f",
          "binance-smart-chain": "0x2494b603319d4d9f9715c9f4496d9e0364b59d93",
          hyperevm: "0x417883b1709545f1211a25b00ad13455fc7f1bc5",
          solana: "KeGv7bsfR4MheC1CkmnAVceoApjrkvBhHYjWb67ondo",
          robinhood: "0xb197f36c25ba9b66960688882a4dc595c6b04309",
        },
        marketCapUsd: 22409942,
        priceUsd: 405.47,
        imageUrl: "https://coin-images.coingecko.com/coins/images/68628/large/tslaon_160x160.png?1756130306",
      },
      {
        id: "tesla-bstocks-tokenized-stock",
        name: "Tesla (bStocks Tokenized Stock)",
        symbol: "tslab",
        issuerId: "bstocks-ecosystem",
        issuerName: "BTech Holdings Limited",
        platforms: {
          "binance-smart-chain": "0x5b1910eaad6450e50f816082aa078c41f10c292f",
        },
        marketCapUsd: 16198762,
        priceUsd: 406.3,
        imageUrl: "https://coin-images.coingecko.com/coins/images/102173745/large/tesla-tokenized-bStocks-tslab.png?1781197024",
      },
      {
        id: "tesla-eqx-tokenized-stock",
        name: "Tesla (EQX Tokenized Stock)",
        symbol: "eqtsla",
        issuerId: "eqx-ecosystem",
        issuerName: "EQX SPC Ltd.",
        platforms: {
          hyperliquid: "0xdad4f6d7caa2e78c431a61f96feab683",
          hyperevm: "0x883dad2aa97175c0d1569e1de61204ac47b2b8fb",
        },
        marketCapUsd: 5250341,
        priceUsd: 403.87,
        imageUrl: "https://coin-images.coingecko.com/coins/images/102180162/large/eqx-TSLA.png?1794069850",
      },
      {
        id: "tesla-robinhood-tokenized-stock",
        name: "Tesla • Robinhood Token",
        symbol: "tsla",
        issuerId: "robinhood-chain-stocks-ecosystem",
        issuerName: "Robinhood Assets (Jersey) Limited",
        platforms: {
          robinhood: "0x322f0929c4625ed5bad873c95208d54e1c003b2d",
        },
        marketCapUsd: 4144675,
        priceUsd: 406.63,
        imageUrl: "https://coin-images.coingecko.com/coins/images/102174112/large/0x322f0929c4625ed5bad873c95208d54e1c003b2d.png?1782444570",
      },
      {
        id: "tesla-rstock-2",
        name: "Tesla Tokenized Stock (Reality)",
        symbol: "rtsla",
        issuerId: "reality-ecosystem",
        issuerName: "Reality",
        platforms: {
          "arbitrum-one": "0xf912911c9c8d5131929c758e66e6dc54e65cf3ba",
          "morph-l2": "0xa09c9598a7ef2be720cb8e6f0920561931323735",
        },
        marketCapUsd: 3273731,
        priceUsd: 405.78,
        imageUrl: "https://coin-images.coingecko.com/coins/images/102176981/large/d0f60177589e97f07752df43e49ade1a.png?1789116228",
      },
      {
        id: "tesla-coinbase-tokenized-stocks",
        name: "Tesla (Coinbase Tokenized Stocks)",
        symbol: "tslac",
        issuerId: "coinbase-ecosystem",
        issuerName: "Coinbase",
        platforms: {
          base: "0xb2000000000000000000001e800a7f5189430cd0",
        },
        marketCapUsd: 2482069,
        priceUsd: 406.35,
        imageUrl: "https://coin-images.coingecko.com/coins/images/102178285/large/tsla-200.png?1789234081",
      },
      {
        id: "wrapped-tesla-xstock",
        name: "Wrapped Tesla xStock",
        symbol: "wtslax",
        issuerId: "xstocks-ecosystem",
        issuerName: "xStocks",
        platforms: {
          "arbitrum-one": "0x43680abf18cf54898be84c6ef78237cfbd441883",
          "x-layer": "0xc3fdbe3a68ee5de461d30415a8165cf9aefe1171",
          mantle: "0x43680abf18cf54898be84c6ef78237cfbd441883",
          monad: "0xc3fdbe3a68ee5de461d30415a8165cf9aefe1171",
        },
        marketCapUsd: 1900805,
        priceUsd: 406.33,
        imageUrl: "https://coin-images.coingecko.com/coins/images/55826/large/Ticker_TSLA__Company_Name_Tesla_Inc.__size_200x200_2x.png?1747384693",
      },
      {
        id: "tesla-backpack-securities",
        name: "Tesla (Backpack Securities)",
        symbol: "tsla",
        issuerId: "backpack-securities-ecosystem",
        issuerName: "Backpack Securities",
        platforms: {
          solana: "TSLAqBbv4CNCnzWFeB7LmydAyEiNMJtve7DYKLpdK4S",
        },
        marketCapUsd: 1167228,
        priceUsd: 406.35,
        imageUrl: "https://coin-images.coingecko.com/coins/images/102174829/large/TSLA.png?1785008430",
      },
      {
        id: "tesla-dinari-tokenized-stock",
        name: "Tesla (Dinari Tokenized Stock)",
        symbol: "tsla",
        issuerId: "dinari-ecosystem",
        issuerName: "Dinari",
        platforms: {
          ethereum: "0xea142f62ed971651691c6e22c6b78ec488c61f9d",
          base: "0x74ed07d83999bc5db0ffd850da0a6bd782abd39c",
          "arbitrum-one": "0x36d37b6cbca364cf1d843eff8c2f6824491bcf81",
          avalanche: "0x4193c2b9b176763f48b1ef5266aed71f6348ba81",
          hyperevm: "0x4193c2b9b176763f48b1ef5266aed71f6348ba81",
        },
        marketCapUsd: 671838,
        priceUsd: 405.7,
        imageUrl: "https://coin-images.coingecko.com/coins/images/102174917/large/dinari-logo-green-with-margin.png?1785402556",
      },
      {
        id: "tesla-securitize-tokenized-stock",
        name: "Tesla (Securitize Tokenized Stock)",
        symbol: "tsla",
        issuerId: "securitize-ecosystem",
        issuerName: "Securitize",
        platforms: {
          solana: "HMgreFGFGZswE8L2zF2hNeWaSunwFAV93gWiTB9tjFUv",
        },
        marketCapUsd: 54616,
        priceUsd: 410.65,
        imageUrl: "https://coin-images.coingecko.com/coins/images/102180536/large/tsla.png?1796286946",
      },
      {
        id: "tesla-astock",
        name: "Tesla aStock",
        symbol: "atsla",
        issuerId: "anchored-ecosystem",
        issuerName: "Anchored Capital Ltd (BVI)",
        platforms: {
          "arbitrum-one": "0x10fad4a60adb421f8f5ca6f9f2eaf2dbc110e146",
          monad: "0x10fad4a60adb421f8f5ca6f9f2eaf2dbc110e146",
          ethereum: "0x10fad4a60adb421f8f5ca6f9f2eaf2dbc110e146",
          base: "0x10fad4a60adb421f8f5ca6f9f2eaf2dbc110e146",
          robinhood: "0x10fad4a60adb421f8f5ca6f9f2eaf2dbc110e146",
          "binance-smart-chain": "0x10fad4a60adb421f8f5ca6f9f2eaf2dbc110e146",
        },
        marketCapUsd: 11593,
        priceUsd: 405.32,
        imageUrl: "https://coin-images.coingecko.com/coins/images/102175733/large/TSLA.png?1787292426",
      },
      {
        id: "tesla-stove-tokenized-stock",
        name: "Tesla (Stove Tokenized Stock)",
        symbol: "tslas",
        issuerId: "stove-ecosystem",
        issuerName: "Stove Finance",
        platforms: {
          "arbitrum-one": "0xcf435620a39daab43a12437d2ebe41dd751e9ce9",
          "binance-smart-chain": "0x6a7cfbf34438307cdb36947f83bca8a394ef12ed",
          pharos: "0xd380440f4934bfc5c43795aa58680d657d81192a",
        },
        marketCapUsd: 0,
        priceUsd: 406.1706,
        imageUrl: "https://coin-images.coingecko.com/coins/images/102179107/large/TSLAs.png?1791190122",
      },
    ],
  },
  "spdr-s-p-500-etf-trust": {
    id: "spdr-s-p-500-etf-trust",
    name: "SPDR S&P 500 ETF Trust",
    symbol: "SPY",
    assetType: "etf",
    priceUsd: 725.0323,
    change24hPct: -0.8988,
    totalMarketCapUsd: 199614643,
    tokens: [
      {
        id: "sp500-xstock",
        name: "SP500 xStock",
        symbol: "spyx",
        issuerId: "xstocks-ecosystem",
        issuerName: "xStocks",
        platforms: {
          "arbitrum-one": "0x90a2a4c76b5d8c0bc892a69ea28aa775a8f2dd48",
          ethereum: "0x90a2a4c76b5d8c0bc892a69ea28aa775a8f2dd48",
          "binance-smart-chain": "0x90a2a4c76b5d8c0bc892a69ea28aa775a8f2dd48",
          solana: "XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W",
          hyperliquid: "0x29067197b3125c8b82ad0f338e4a31b2",
          monad: "0x90a2a4c76b5d8c0bc892a69ea28aa775a8f2dd48",
        },
        marketCapUsd: 82158947,
        priceUsd: 724.43,
        imageUrl: "https://coin-images.coingecko.com/coins/images/66695/large/Ticker_SPX__Company_Name_SP500__size_200x200_2x.png?1750266819",
      },
      {
        id: "spdr-s-p-500-etf-ondo-tokenized-etf",
        name: "SPDR S&P 500 ETF (Ondo Tokenized ETF)",
        symbol: "spyon",
        issuerId: "ondo-tokenized-assets",
        issuerName: "Ondo Finance",
        platforms: {
          ethereum: "0xfedc5f4a6c38211c1338aa411018dfaf26612c08",
          "binance-smart-chain": "0x6a708ead771238919d85930b5a0f10454e1c331a",
          hyperevm: "0x32ec2792aec02122edd9f28866b720db1e1c1b54",
          solana: "k18WJUULWheRkSpSquYGdNNmtuE2Vbw1hpuUi92ondo",
          robinhood: "0x533c5571ae586985e1fddfaa24304284d970c62a",
        },
        marketCapUsd: 49889628,
        priceUsd: 728.13,
        imageUrl: "https://coin-images.coingecko.com/coins/images/68655/large/spyon_160x160.png?1756156354",
      },
      {
        id: "spy-bstocks-tokenized-stock",
        name: "SPY (bStocks Tokenized Stock)",
        symbol: "spyb",
        issuerId: "bstocks-ecosystem",
        issuerName: "BTech Holdings Limited",
        platforms: {
          "binance-smart-chain": "0x7138b48df7d98d7e3cc221bfe7192d0a178182d8",
        },
        marketCapUsd: 25924087,
        priceUsd: 725.37,
        imageUrl: "https://coin-images.coingecko.com/coins/images/102174366/large/spyb-bstocks.png?1783452995",
      },
      {
        id: "spdr-s-p-500-etf-trust-robinhood-tokenized-stock",
        name: "SPDR S&P 500 ETF Trust • Robinhood Token",
        symbol: "spy",
        issuerId: "robinhood-chain-stocks-ecosystem",
        issuerName: "Robinhood Assets (Jersey) Limited",
        platforms: {
          robinhood: "0x117cc2133c37b721f49de2a7a74833232b3b4c0c",
        },
        marketCapUsd: 19202395,
        priceUsd: 725.03,
        imageUrl: "https://coin-images.coingecko.com/coins/images/102174115/large/0x117cc2133c37b721f49de2a7a74833232b3b4c0c.png?1782444578",
      },
      {
        id: "wrapped-sp500-xstock",
        name: "Wrapped SP500 xStock",
        symbol: "wspyx",
        issuerId: "xstocks-ecosystem",
        issuerName: "xStocks",
        platforms: {
          "x-layer": "0xe7e553cd128f0011777323a0b44a7b96ea1cb540",
          hyperevm: "0xe7e553cd128f0011777323a0b44a7b96ea1cb540",
          ink: "0xe7e553cd128f0011777323a0b44a7b96ea1cb540",
          "arbitrum-one": "0xe7e553cd128f0011777323a0b44a7b96ea1cb540",
          monad: "0xe7e553cd128f0011777323a0b44a7b96ea1cb540",
        },
        marketCapUsd: 10316229,
        priceUsd: 729.51,
        imageUrl: "https://coin-images.coingecko.com/coins/images/102179483/large/wspyx.png?1791952080",
      },
      {
        id: "spdr-s-p-500-etf-rstock",
        name: "SPDR S&P 500 ETF Trust Tokenized Stock (Reality)",
        symbol: "rspy",
        issuerId: "reality-ecosystem",
        issuerName: "Reality",
        platforms: {
          "arbitrum-one": "0x9a0fda21276f245b89d2b7f1120f42e4466b1cb5",
          "morph-l2": "0xaf2e56d0b27e819d24a6d3638a609e5a129b2c63",
        },
        marketCapUsd: 6460358,
        priceUsd: 723.88,
        imageUrl: "https://coin-images.coingecko.com/coins/images/102176983/large/0643c36540602eba0ce8d51dcdcffe33.png?1789116235",
      },
      {
        id: "spdr-s-p-500-etf-trust-eqx-tokenized-etf",
        name: "SPDR S&P 500 ETF Trust (EQX Tokenized ETF)",
        symbol: "eqspy",
        issuerId: "eqx-ecosystem",
        issuerName: "EQX SPC Ltd.",
        platforms: {
          hyperliquid: "0x7a1d6d9667e95042d67abf9a61bb67bb",
          hyperevm: "0x07a76acced707de999a54d39aff62a2d7ac4cc81",
        },
        marketCapUsd: 5071013,
        priceUsd: 724.43,
        imageUrl: "https://coin-images.coingecko.com/coins/images/102180155/large/eqx-SPY.png?1794069243",
      },
      {
        id: "state-street-spdr-s-p-500-etf-trust-backpack-securities",
        name: "State Street SPDR S&P 500 ETF Trust (Backpack Securities)",
        symbol: "spy",
        issuerId: "backpack-securities-ecosystem",
        issuerName: "Backpack Securities",
        platforms: {
          solana: "SPYBo66VJPFjh1pXMb9Le53kDYWTK1zzYVDeVRWtsbi",
        },
        marketCapUsd: 354265,
        priceUsd: 724.92,
        imageUrl: "https://coin-images.coingecko.com/coins/images/102174865/large/SPY.png?1785235313",
      },
      {
        id: "state-street-spdr-s-p-500-etf-trust-dinari-tokenized-etf",
        name: "State Street SPDR S&P 500 ETF Trust (Dinari Tokenized ETF)",
        symbol: "spy",
        issuerId: "dinari-ecosystem",
        issuerName: "Dinari",
        platforms: {
          ethereum: "0xc45fb996f73f23f61d08b5b3618ef3cab53d6dca",
          base: "0x8a768ef1d44939e2c6e36b83a948295962d6f795",
          "arbitrum-one": "0xf4bd09b048248876e39fcf2e0cdf1aee1240a9d2",
          avalanche: "0x82e9e5725da9050e121d12802fcc302752abaa1a",
          hyperevm: "0x82e9e5725da9050e121d12802fcc302752abaa1a",
        },
        marketCapUsd: 315649,
        priceUsd: 728.76,
        imageUrl: "https://coin-images.coingecko.com/coins/images/102174918/large/dinari-logo-green-with-margin.png?1785402559",
      },
      {
        id: "spdr-s-p-500-astock",
        name: "SPDR S&P 500 aStock",
        symbol: "aspy",
        issuerId: "anchored-ecosystem",
        issuerName: "Anchored Capital Ltd (BVI)",
        platforms: {
          "arbitrum-one": "0x4716cfb68c73bff797eea4f94ffad8d198aefc4b",
          monad: "0x4716cfb68c73bff797eea4f94ffad8d198aefc4b",
          ethereum: "0x4716cfb68c73bff797eea4f94ffad8d198aefc4b",
          base: "0x4716cfb68c73bff797eea4f94ffad8d198aefc4b",
          robinhood: "0x4716cfb68c73bff797eea4f94ffad8d198aefc4b",
          "binance-smart-chain": "0x4716cfb68c73bff797eea4f94ffad8d198aefc4b",
        },
        marketCapUsd: 479,
        priceUsd: 723.21,
        imageUrl: "https://coin-images.coingecko.com/coins/images/102175727/large/SPY.png?1787292406",
      },
    ],
  },
  "invesco-qqq-etf": {
    id: "invesco-qqq-etf",
    name: "Invesco QQQ ETF",
    symbol: "QQQ",
    assetType: "etf",
    priceUsd: 649.7401,
    change24hPct: -1.3206,
    totalMarketCapUsd: 152495627,
    tokens: [
      {
        id: "nasdaq-xstock",
        name: "Nasdaq xStock",
        symbol: "qqqx",
        issuerId: "xstocks-ecosystem",
        issuerName: "xStocks",
        platforms: {
          "arbitrum-one": "0xa753a7395cae905cd615da0b82a53e0560f250af",
          solana: "Xs8S1uUs1zvS2p7iwtsG3b6fkhpvmwz4GYU3gWAmWHZ",
          ethereum: "0xa753a7395cae905cd615da0b82a53e0560f250af",
          "binance-smart-chain": "0xa753a7395cae905cd615da0b82a53e0560f250af",
          hyperliquid: "0xbf0ff526276afdfba89c41a520e154fe",
        },
        marketCapUsd: 80003175,
        priceUsd: 649.93,
        imageUrl: "https://coin-images.coingecko.com/coins/images/66696/large/QQQx.png?1750266952",
      },
      {
        id: "invesco-qqq-etf-ondo-tokenized-etf",
        name: "Invesco QQQ ETF (Ondo Tokenized ETF)",
        symbol: "qqqon",
        issuerId: "ondo-tokenized-assets",
        issuerName: "Ondo Finance",
        platforms: {
          ethereum: "0x0e397938c1aa0680954093495b70a9f5e2249aba",
          "binance-smart-chain": "0x0cde6936d305d5b34667fc46425e852efd73559a",
          hyperevm: "0x911e2dcd2b70f44231f3f0f1c6ec9af75068fd85",
          solana: "HrYNm6jTQ71LoFphjVKBTdAE4uja7WsmLG8VxB8ondo",
          robinhood: "0x300fe8a40701ce81460503fb886f9ed81a3b5e14",
        },
        marketCapUsd: 38646238,
        priceUsd: 650.08,
        imageUrl: "https://coin-images.coingecko.com/coins/images/68654/large/qqqon_160x160.png?1756156339",
      },
      {
        id: "invesco-qqq-rstock",
        name: "Invesco QQQ ETF Tokenized Stock (Reality)",
        symbol: "rqqq",
        issuerId: "reality-ecosystem",
        issuerName: "Reality",
        platforms: {
          "arbitrum-one": "0x6760e0064eee21c89c21f6c00b752e37cb1cd6de",
          "morph-l2": "0x2148d65fa844e8326af7beb0c2614d5641a9fae5",
        },
        marketCapUsd: 14391865,
        priceUsd: 648.99,
        imageUrl: "https://coin-images.coingecko.com/coins/images/102176999/large/f24c46d247c5931034f1f21e46a822f8.png?1789116363",
      },
      {
        id: "invesco-qqq-robinhood-tokenized-stock",
        name: "Invesco QQQ • Robinhood Token",
        symbol: "qqq",
        issuerId: "robinhood-chain-stocks-ecosystem",
        issuerName: "Robinhood Assets (Jersey) Limited",
        platforms: {
          robinhood: "0xd5f3879160bc7c32ebb4dc785f8a4f505888de68",
        },
        marketCapUsd: 9088067,
        priceUsd: 650.53,
        imageUrl: "https://coin-images.coingecko.com/coins/images/102174119/large/0xd5f3879160bc7c32ebb4dc785f8a4f505888de68.png?1782444588",
      },
      {
        id: "wrapped-nasdaq-xstock",
        name: "Wrapped Nasdaq xStock",
        symbol: "wqqqx",
        issuerId: "xstocks-ecosystem",
        issuerName: "xStocks",
        platforms: {
          "x-layer": "0x4c1ae29c159838fc1b224636e28e086eb69101f7",
          hyperevm: "0x4c1ae29c159838fc1b224636e28e086eb69101f7",
          ink: "0x4c1ae29c159838fc1b224636e28e086eb69101f7",
          "arbitrum-one": "0x4c1ae29c159838fc1b224636e28e086eb69101f7",
        },
        marketCapUsd: 8382157,
        priceUsd: 651.53,
        imageUrl: "https://coin-images.coingecko.com/coins/images/102179491/large/wqqqx.png?1791956037",
      },
      {
        id: "invesco-qqq-trust-bstocks-tokenized-stock",
        name: "Invesco QQQ Trust (bStocks Tokenized Stock)",
        symbol: "qqqb",
        issuerId: "bstocks-ecosystem",
        issuerName: "BTech Holdings Limited",
        platforms: {
          "binance-smart-chain": "0x205812cdbed920aff76c6580abd681a46d11efc7",
        },
        marketCapUsd: 1209224,
        priceUsd: 649.64,
        imageUrl: "https://coin-images.coingecko.com/coins/images/102174259/large/bstocks_qqqb.png?1782837726",
      },
      {
        id: "invesco-qqq-trust-backpack-securities",
        name: "Invesco QQQ Trust (Backpack Securities)",
        symbol: "qqq",
        issuerId: "backpack-securities-ecosystem",
        issuerName: "Backpack Securities",
        platforms: {
          solana: "QQQvDYxG7g11Rr4rnaJqDddmP9ocH74YhE3mDaG37R9",
        },
        marketCapUsd: 672565,
        priceUsd: 650.92,
        imageUrl: "https://coin-images.coingecko.com/coins/images/102174866/large/QQQ.png?1785235379",
      },
      {
        id: "invesco-qqq-trust-series-1-dinari-tokenized-etf",
        name: "Invesco QQQ Trust, Series 1 (Dinari Tokenized ETF)",
        symbol: "qqq",
        issuerId: "dinari-ecosystem",
        issuerName: "Dinari",
        platforms: {
          ethereum: "0xbb19ea4de2fcd217ca5e4bd413adc49b52855b2b",
          base: "0x0d404bc1a63f7fb5c0500772dc3c3d5444cafa3a",
          "arbitrum-one": "0xad84746c961bc3142b0aefeb0a51a2880bbe4795",
          avalanche: "0xd1234e7dc6c710e9f95c4eec5f90907d0db2daf1",
          hyperevm: "0xd1234e7dc6c710e9f95c4eec5f90907d0db2daf1",
        },
        marketCapUsd: 124163,
        priceUsd: 648.21,
        imageUrl: "https://coin-images.coingecko.com/coins/images/102174974/large/dinari-logo-green-with-margin.png?1785402758",
      },
      {
        id: "invesco-qqq-astock",
        name: "Invesco QQQ aStock",
        symbol: "aqqq",
        issuerId: "anchored-ecosystem",
        issuerName: "Anchored Capital Ltd (BVI)",
        platforms: {
          "arbitrum-one": "0x1446501e886c7f830db9b494a1890cbccc072f57",
          robinhood: "0x1446501e886c7f830db9b494a1890cbccc072f57",
          monad: "0x1446501e886c7f830db9b494a1890cbccc072f57",
          ethereum: "0x1446501e886c7f830db9b494a1890cbccc072f57",
          base: "0x1446501e886c7f830db9b494a1890cbccc072f57",
          "binance-smart-chain": "0x1446501e886c7f830db9b494a1890cbccc072f57",
        },
        marketCapUsd: 10791,
        priceUsd: 647.68,
        imageUrl: "https://coin-images.coingecko.com/coins/images/102175713/large/QQQ.png?1787292360",
      },
      {
        id: "invesco-qqq-trust-eqx-tokenized-etf",
        name: "Invesco QQQ Trust (EQX Tokenized ETF)",
        symbol: "eqqqq",
        issuerId: "eqx-ecosystem",
        issuerName: "EQX SPC Ltd.",
        platforms: {
          hyperliquid: "0x21ec4a5bea95b95778597ace250543a5",
          hyperevm: "0x095cca17f0619596115ea09bbe1d80431685ba1a",
        },
        marketCapUsd: 0,
        priceUsd: 645.99,
        imageUrl: "https://coin-images.coingecko.com/coins/images/102180156/large/eqx-QQQ.png?1794069470",
      },
    ],
  },
  gold: {
    id: "gold",
    name: "Gold",
    symbol: "XAU",
    assetType: "commodity",
    priceUsd: 3750.1372,
    change24hPct: 0.0423,
    totalMarketCapUsd: 5395022481,
    tokens: [
      {
        id: "tether-gold",
        name: "Tether Gold",
        symbol: "xaut",
        issuerId: "tether-ecosystem",
        issuerName: "Tether",
        platforms: {
          ethereum: "0x68749665ff8d2d112fa859aa293f07a622782f38",
        },
        marketCapUsd: 3032895261,
        priceUsd: 3748.94,
        imageUrl: "https://coin-images.coingecko.com/coins/images/10481/large/logo.png?1774627372",
      },
      {
        id: "pax-gold",
        name: "PAX Gold",
        symbol: "paxg",
        issuerId: "paxos-ecosystem",
        issuerName: "Paxos Global",
        platforms: {
          ethereum: "0x45804880de22913dafe09f4980848ece6ecbaf78",
          base: "0xe904aea5e1b110c9174728fa2effc8aed19e98ef",
          solana: "5GgRAEmv8ZxF2PR5hY72Qs5x1bnQ6UK2RbTPoqJ3wSwW",
        },
        marketCapUsd: 1677801692,
        priceUsd: 3751.2,
        imageUrl: "https://coin-images.coingecko.com/coins/images/9519/large/asset-paxg.png?1785284785",
      },
      {
        id: "kinesis-gold",
        name: "Kinesis Gold",
        symbol: "kau",
        issuerId: "kinesis-ecosystem",
        issuerName: "Kinesis Money",
        platforms: {
          ethereum: "0x14dab79fd7b7b3f748d434812fd6a9aac460ea52",
        },
        marketCapUsd: 326029968,
        priceUsd: 120.46,
        imageUrl: "https://coin-images.coingecko.com/coins/images/29788/large/kau-currency-ticker.png?1696528718",
      },
      {
        id: "tether-gold-tokens",
        name: "Tether Gold Tokens",
        symbol: "xaut0",
        issuerId: "tether-ecosystem",
        issuerName: "Tether",
        platforms: {
          hyperevm: "0xf4d9235269a96aadafc9adae454a0618ebe37949",
          plasma: "0x1b64b9025eebb9a6239575df9ea4b9ac46d4d193",
          avalanche: "0x2775d5105276781b4b85ba6ea6a6653beed1dd32",
          monad: "0x01bff41798a0bcf287b996046ca68b395dbc1071",
          celo: "0xaf37e8b6c9ed7f6318979f56fc287d76c30847ff",
          ink: "0xf50258d3c1dd88946c567920b986a12e65b50dac",
          conflux: "0xacc6efbe554397b741baadecf0120780b858f5f4",
          "binance-smart-chain": "0x21caef8a43163eea865baee23b9c2e327696a3bf",
          "the-open-network": "EQA1R_LuQCLHlMgOo1S4G7Y7W1cd0FrAkbA10Zq7rddKxi9k",
          hyperliquid: "0xfd61ec89811ba3cf2ae12d0ed8ef1afd",
          stable: "0xb8ce59fc3717ada4c02eadf9682a9e934f625ebb",
          solana: "AymATz4TCL9sWNEEV9Kvyz45CHVhDZ6kUgjTJPzLpU9P",
          "polygon-pos": "0xf1815bd50389c46847f0bda824ec8da914045d14",
          "arbitrum-one": "0x40461291347e1ecbb09499f3371d3f17f10d7159",
        },
        marketCapUsd: 106615280,
        priceUsd: 3739.67,
        imageUrl: "https://coin-images.coingecko.com/coins/images/66560/large/XAUt0_Token_Icon_Gold.png?1749747942",
      },
      {
        id: "goldfish-gold",
        name: "Goldfish Gold",
        symbol: "ggbr",
        issuerId: "goldfish-ecosystem",
        issuerName: "Goldfish",
        platforms: {
          ethereum: "0x7e2ac793f3e692f388e66c7dc28f739d13b0b71a",
        },
        marketCapUsd: 76438823,
        priceUsd: 3.73,
        imageUrl: "https://coin-images.coingecko.com/coins/images/102172212/large/goldfish_logo_200x200.png?1772212434",
      },
      {
        id: "pleasing-gold",
        name: "Pleasing Gold",
        symbol: "pgold",
        issuerId: "pleasing-ecosystem",
        issuerName: "Pleasing Market",
        platforms: {
          "arbitrum-one": "0x3e76bb02286bfeaa89dd35f11253f2cbce634f91",
          apechain: "0x64ae250e044688ddd04262f17daca23c28d241c2",
        },
        marketCapUsd: 72725989,
        priceUsd: 3728.59,
        imageUrl: "https://coin-images.coingecko.com/coins/images/70395/large/%E9%BB%84%E9%87%91.png?1761795141",
      },
      {
        id: "matrixdock-gold",
        name: "Matrixdock Gold",
        symbol: "xaum",
        issuerId: "matrixdock-ecosystem",
        issuerName: "Matrixdock",
        platforms: {
          ethereum: "0x2103e845c5e135493bb6c2a4f0b8651956ea8682",
          stellar: "CC2RBGYNCFBCVENIDL5BFBWPH4OUZM2UA3OD2K2N54GLMWCC4KWPVAGO",
          hyperliquid: "0x3b059d0e65bc5e1515015a77a3b3ba1f",
          hyperevm: "0x14f0dfc32e8af769961b31ba3e89389bd6797652",
          "plume-network": "0xa0c4f78a29ead4abf6b7f5b3f0d05c0f3eab8ddf",
          sui: "0x9d297676e7a4b771ab023291377b2adfaa4938fb9080b8d12430e4b108b836a9::xaum::XAUM",
          solana: "5aLhp9VnUEKcsdtkfsf2DUgpJfomx7GmYVny24dHUZoB",
          "binance-smart-chain": "0x23ae4fd8e7844cdbc97775496ebd0e8248656028",
          "polygon-pos": "0xa7e22972a19dd924afeedf3db28033b146801081",
          "hashkey-chain": "0x2577217c86ae2e8a5f70abb663b9231e5d47d15a",
          tron: "TDfX64Ariz5usffBJjtDbiMuCXVpKiDCEb",
          arc: "0x178b01f61cbea1d2a5581fe1621be607835ec349",
        },
        marketCapUsd: 65640403,
        priceUsd: 3781.17,
        imageUrl: "https://coin-images.coingecko.com/coins/images/51962/large/xaum_200px_logo_1x.png?1733560735",
      },
      {
        id: "streamex-gldy",
        name: "Streamex GLDY",
        symbol: "gldy",
        issuerId: "streamex-ecosystem",
        issuerName: "Streamex",
        platforms: {
          base: "0x632db1aaace73401a5dc8cde6e9062b8ec0fd819",
        },
        marketCapUsd: 11657687,
        priceUsd: 3787.76,
        imageUrl: "https://coin-images.coingecko.com/coins/images/102172460/large/Logo.png?1773465643",
      },
      {
        id: "gold-token-sa-dgld-tokenized-gold",
        name: "Digital Gold",
        symbol: "dgld",
        issuerId: "mks-pamp-ecosystem",
        issuerName: "MKS PAMP",
        platforms: {
          ethereum: "0xa9299c296d7830a99414d1e5546f5171fa01e9c8",
          solana: "dg1dmo6NZNagkwB6EAfUeaco6CFXFLRhb1KCrsqXTVz",
          base: "0xe908475f8beb7a138b0dc6eb5a05cb27068ffb9a",
        },
        marketCapUsd: 10745209,
        priceUsd: 3814.18,
        imageUrl: "https://coin-images.coingecko.com/coins/images/71141/large/DGLD_Medallion_Square_BlackOnGold_200.png?1785998896",
      },
      {
        id: "vnx-gold",
        name: "VNX Gold",
        symbol: "vnxau",
        issuerId: "vnx-commodities-ag-ecosystem",
        issuerName: "VNX",
        platforms: {
          ethereum: "0x6d57b2e05f26c26b549231c866bdd39779e4a488",
          etherlink: "0x93f5475da60143c50e8be3fed10c143b0cf8b9e9",
          tezos: "KT1LSH97386CURN9FgRNqdQJoHaHY6e1vxUv",
          base: "0xac3fe22294beaed9d1fd752323a6d06d12ff3098",
          solana: "9TPL8droGJ7jThsq4momaoz6uhTcvX2SeMqipoPmNa8R",
          "polygon-pos": "0xc8bb8eda94931ca2f20ef43ea7dbd58e68400400",
        },
        marketCapUsd: 5251798,
        priceUsd: 119.36,
        imageUrl: "https://coin-images.coingecko.com/coins/images/28019/large/VNX_Token_logo_%283%29.png?1696527035",
      },
      {
        id: "goldzip-gold",
        name: "GoldZip Gold",
        symbol: "xgz",
        issuerId: "midas-labs-ecosystem",
        issuerName: "Midas Labs",
        platforms: {
          ethereum: "0x69af64f409c08e9076bf7f3ed9db3a7409717161",
        },
        marketCapUsd: 4704609,
        priceUsd: 120.63,
        imageUrl: "https://coin-images.coingecko.com/coins/images/102173928/large/GZ_icon.png?1781334698",
      },
      {
        id: "comtech-gold",
        name: "Comtech Gold",
        symbol: "cgo",
        issuerId: "comtech-ecosystem",
        issuerName: "ComTech",
        platforms: {
          "xdc-network": "xdc8f9920283470f52128bf11b0c14e798be704fd15",
        },
        marketCapUsd: 2919846,
        priceUsd: 121.66,
        imageUrl: "https://coin-images.coingecko.com/coins/images/25682/large/CGO_200x200.png?1696524810",
      },
      {
        id: "unitas-gold",
        name: "Unitas Gold",
        symbol: "xgld",
        issuerId: "unitas-ecosystem",
        issuerName: "Unitas",
        platforms: {
          "binance-smart-chain": "0xe60106a5cab7e7c64830919d36ab20caaf50ac91",
        },
        marketCapUsd: 1621718,
        priceUsd: 3780.68,
        imageUrl: "https://coin-images.coingecko.com/coins/images/102173632/large/XGLD_200.png?1780589002",
      },
      {
        id: "gram-gold",
        name: "Gram Gold",
        symbol: "gramg",
        issuerId: "token-teknoloji-a-s-ecosystem",
        issuerName: "Token Teknoloji",
        platforms: {
          avalanche: "0xae55ab6a966863cb4c774ba8e6c0a37cfbea01f9",
          "polygon-pos": "0xae55ab6a966863cb4c774ba8e6c0a37cfbea01f9",
        },
        marketCapUsd: 0,
        priceUsd: 122.94,
        imageUrl: "https://coin-images.coingecko.com/coins/images/34128/large/gramg.png?1704175641",
      },
      {
        id: "jp-gold-coin",
        name: "JP Gold Coin",
        symbol: "jpgc",
        issuerId: "japaul-ltd-ecosystem",
        issuerName: "Japaul",
        platforms: {
          solana: "JPGCPKWfGCEMRraSKhsCcn1qvs7qVaLjmq6ihveXn62",
        },
        marketCapUsd: 0,
        priceUsd: 130.8,
        imageUrl: "https://coin-images.coingecko.com/coins/images/102171905/large/Jpgc_logo.jpg?1770313155",
      },
      {
        id: "strato-goldst-tokenized-gold",
        name: "Ethereum GOLDST",
        symbol: "goldst",
        issuerId: "strato-ecosystem",
        issuerName: "STRATO, Inc.",
        platforms: {
          ethereum: "0xf6c8a66788fddea78eb4654a8b5674b2fe1857cb",
        },
        marketCapUsd: 0,
        priceUsd: 3892.51,
        imageUrl: "https://coin-images.coingecko.com/coins/images/102172801/large/goldst.png?1785600963",
      },
      {
        id: "token-teknoloji-a-s-ons-gold",
        name: "Token Teknoloji A.Ş. ONS Gold",
        symbol: "onsg",
        issuerId: "token-teknoloji-a-s-ecosystem",
        issuerName: "Token Teknoloji",
        platforms: {},
        marketCapUsd: 0,
        priceUsd: 3803.88,
        imageUrl: "https://coin-images.coingecko.com/coins/images/38289/large/onsg.png?1716998455",
      },
    ],
  },
};

export function getSampleRwaPreset(assetId: string): RwaSamplePreset {
  return (
    RWA_SAMPLE_PRESETS[assetId] ?? {
      id: assetId,
      name: assetId.replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()),
      symbol: assetId.slice(0, 4).toUpperCase(),
      assetType: "stock",
      priceUsd: 100,
      change24hPct: 1.25,
      totalMarketCapUsd: 12000000,
      tokens: [
        {
          id: `${assetId}-token`,
          name: `${assetId} Token`,
          symbol: assetId.slice(0, 4).toUpperCase(),
          issuerId: "backed-finance",
          issuerName: "Backed Finance (xStocks)",
          platforms: { ethereum: "0x0000000000000000000000000000000000000001" },
          marketCapUsd: 12000000,
          priceUsd: 100,
          imageUrl: "https://coin-images.coingecko.com/coins/images/6319/small/usdc.png",
        },
      ],
    }
  );
}

export function buildSampleRwaGetIdResponse(assetId: string): RwaGetIDResponse {
  const preset = getSampleRwaPreset(assetId);
  return {
    id: preset.id,
    name: preset.name,
    symbol: preset.symbol.toLowerCase(),
    asset_type: preset.assetType,
    web_slug: preset.id,
    last_updated: SAMPLE_SNAPSHOT_TIMESTAMP,
    image: {
      thumb: preset.tokens[0]?.imageUrl,
      small: preset.tokens[0]?.imageUrl,
      large: preset.tokens[0]?.imageUrl,
    },
    tokenized_market_data: {
      current_price: preset.priceUsd,
      price_change_percentage_24h: preset.change24hPct,
      market_cap: preset.totalMarketCapUsd,
      total_volume: Math.round(preset.totalMarketCapUsd * 0.14),
      high_24h: Number((preset.priceUsd * 1.032).toFixed(2)),
      low_24h: Number((preset.priceUsd * 0.968).toFixed(2)),
      last_updated: SAMPLE_SNAPSHOT_TIMESTAMP,
    },
    tokens: preset.tokens.map((t) => ({
      id: t.id,
      name: t.name,
      symbol: t.symbol,
      issuer_details: { id: t.issuerId, name: t.issuerName },
      platforms: t.platforms,
    })),
  };
}

export function buildSampleRwaTokenMarkets(assetId: string): MarketGetResponse {
  const preset = getSampleRwaPreset(assetId);
  return preset.tokens.map((t, index) => ({
    id: t.id,
    symbol: t.symbol.toLowerCase(),
    name: t.name,
    image: t.imageUrl,
    current_price: t.priceUsd,
    market_cap: t.marketCapUsd,
    market_cap_rank: index + 100,
    fully_diluted_valuation: t.marketCapUsd,
    total_volume: Math.round(t.marketCapUsd * 0.12),
    high_24h: Number((t.priceUsd * 1.03).toFixed(2)),
    low_24h: Number((t.priceUsd * 0.97).toFixed(2)),
    price_change_24h: Number(((t.priceUsd * preset.change24hPct) / 100).toFixed(4)),
    price_change_percentage_24h: preset.change24hPct,
    market_cap_change_24h: null,
    market_cap_change_percentage_24h: null,
    circulating_supply: Math.round(t.marketCapUsd / Math.max(t.priceUsd, 0.01)),
    total_supply: Math.round(t.marketCapUsd / Math.max(t.priceUsd, 0.01)),
    max_supply: null,
    ath: Number((t.priceUsd * 1.18).toFixed(2)),
    ath_change_percentage: -15.2,
    ath_date: "2026-10-15T12:00:00.000Z",
    atl: Number((t.priceUsd * 0.62).toFixed(2)),
    atl_change_percentage: 61.3,
    atl_date: "2025-11-02T12:00:00.000Z",
    roi: null,
    last_updated: SAMPLE_SNAPSHOT_TIMESTAMP,
  }));
}

export function buildSampleRwaMarketChart(
  assetId: string,
  interval: "daily" | "hourly" = "daily",
): MarketChartGetResponse {
  const preset = getSampleRwaPreset(assetId);
  if (interval === "hourly") {
    const captured = capturedRwaHourlyChart(preset.id);
    if (captured && captured.tokenized_prices.length >= 2) {
      return captured;
    }
  }
  const endMs = Date.parse(SAMPLE_SNAPSHOT_TIMESTAMP);
  const pointsCount = interval === "hourly" ? 24 * 14 : 60;
  const stepMs = interval === "hourly" ? 3_600_000 : 86_400_000;
  const basePrice = preset.priceUsd * 0.88;
  const endPrice = preset.priceUsd;

  const prices: Array<Array<number>> = [];
  const marketCaps: Array<Array<number>> = [];
  const totalVolumes: Array<Array<number>> = [];

  for (let i = 0; i < pointsCount; i++) {
    const ts = endMs - (pointsCount - 1 - i) * stepMs;
    const progress = pointsCount > 1 ? i / (pointsCount - 1) : 1;
    const wave = Math.sin(i * 0.45) * 0.012 + Math.cos(i * 0.21) * 0.007;
    const price = Number((basePrice + (endPrice - basePrice) * progress * (1 + wave)).toFixed(4));
    prices.push([ts, price]);
    marketCaps.push([ts, Math.round(preset.totalMarketCapUsd * (0.88 + 0.12 * progress))]);
    totalVolumes.push([ts, Math.round(preset.totalMarketCapUsd * (0.09 + Math.abs(wave)))]);
  }

  return {
    tokenized_prices: prices,
    tokenized_market_caps: marketCaps,
    tokenized_total_volumes: totalVolumes,
  };
}

export function buildSampleRwaTickers(assetId: string): TickerGetResponse {
  const preset = getSampleRwaPreset(assetId);
  const topToken = preset.tokens[0];
  return {
    name: preset.name,
    tickers: [
      {
        base: topToken?.symbol ?? preset.symbol,
        target: "USDC",
        coin_id: topToken?.id ?? preset.id,
        target_coin_id: "usd-coin",
        coin_mcap_usd: topToken?.marketCapUsd ?? preset.totalMarketCapUsd,
        last: preset.priceUsd,
        volume: 14200,
        bid_ask_spread_percentage: 0.14,
        is_anomaly: false,
        is_stale: false,
        converted_last: { usd: preset.priceUsd },
        converted_volume: { usd: Math.round(preset.priceUsd * 14200) },
        last_fetch_at: SAMPLE_SNAPSHOT_TIMESTAMP,
        last_traded_at: SAMPLE_SNAPSHOT_TIMESTAMP,
        timestamp: SAMPLE_SNAPSHOT_TIMESTAMP,
        token_info_url: null,
        trade_url: "https://jup.ag",
        market: {
          identifier: "meteora",
          name: "Meteora",
          has_trading_incentive: false,
        },
      },
      {
        base: topToken?.symbol ?? preset.symbol,
        target: "SOL",
        coin_id: topToken?.id ?? preset.id,
        target_coin_id: "solana",
        coin_mcap_usd: topToken?.marketCapUsd ?? preset.totalMarketCapUsd,
        last: Number((preset.priceUsd / SAMPLE_SOL_USD).toFixed(6)),
        volume: 6420,
        bid_ask_spread_percentage: 0.22,
        is_anomaly: false,
        is_stale: false,
        converted_last: { usd: preset.priceUsd },
        converted_volume: { usd: Math.round(preset.priceUsd * 6420) },
        last_fetch_at: SAMPLE_SNAPSHOT_TIMESTAMP,
        last_traded_at: SAMPLE_SNAPSHOT_TIMESTAMP,
        timestamp: SAMPLE_SNAPSHOT_TIMESTAMP,
        token_info_url: null,
        trade_url: "https://raydium.io",
        market: {
          identifier: "raydium",
          name: "Raydium",
          has_trading_incentive: false,
        },
      },
    ],
  };
}

export function buildSampleRwaMarketsOverview(): RwaGetMarketsResponse {
  return Object.values(RWA_SAMPLE_PRESETS).map((preset) => ({
    id: preset.id,
    name: preset.name,
    symbol: preset.symbol.toLowerCase(),
    asset_type: preset.assetType,
    image: preset.tokens[0]?.imageUrl ?? "",
    tokenized_market_data: {
      current_price: preset.priceUsd,
      price_change_percentage_24h: preset.change24hPct,
      market_cap: preset.totalMarketCapUsd,
      total_volume: Math.round(preset.totalMarketCapUsd * 0.14),
      last_updated: SAMPLE_SNAPSHOT_TIMESTAMP,
    },
  }));
}

export const SAMPLE_QUOTE_COIN_LOGOS: Record<
  string,
  { id: string; symbol: string; name: string; image: string; currentPriceUsd: number | null }
> = {
  "usd-coin": {
    id: "usd-coin",
    symbol: "usdc",
    name: "USD Coin",
    image: "https://coin-images.coingecko.com/coins/images/6319/small/usdc.png",
    currentPriceUsd: 1.0,
  },
  solana: {
    id: "solana",
    symbol: "sol",
    name: "Solana",
    image: "https://coin-images.coingecko.com/coins/images/4128/small/solana.png",
    currentPriceUsd: SAMPLE_SOL_USD,
  },
  tether: {
    id: "tether",
    symbol: "usdt",
    name: "Tether",
    image: "https://coin-images.coingecko.com/coins/images/325/small/Tether.png",
    currentPriceUsd: 1.0,
  },
};

export function resolveSampleFallbackForPath(
  rawPath: string,
  query?: Record<string, string>,
): unknown | null {
  const path = rawPath.replace(/^\/+/, "");

  if (path === "onchain/networks/solana/trending_pools") {
    return SAMPLE_SOLANA_TRENDING_POOLS;
  }
  if (path === "onchain/networks/solana/new_pools") {
    return SAMPLE_SOLANA_NEW_POOLS;
  }
  if (path === "onchain/pools/megafilter") {
    return SAMPLE_SOLANA_MEGAFILTER_POOLS;
  }

  const tokenInfoMatch = path.match(/^onchain\/networks\/solana\/tokens\/([^/]+)\/info$/);
  if (tokenInfoMatch) {
    return buildSampleSolanaTokenInfo(tokenInfoMatch[1]);
  }

  const tokenPoolsMatch = path.match(/^onchain\/networks\/solana\/tokens\/([^/]+)\/pools$/);
  if (tokenPoolsMatch) {
    return buildSampleSolanaTokenPools(tokenPoolsMatch[1]);
  }

  const tokenTradesMatch = path.match(/^onchain\/networks\/solana\/tokens\/([^/]+)\/trades$/);
  if (tokenTradesMatch) {
    return buildSampleSolanaTokenTrades(tokenTradesMatch[1]);
  }

  const poolTradesMatch = path.match(/^onchain\/networks\/solana\/pools\/([^/]+)\/trades$/);
  if (poolTradesMatch) {
    return buildSampleSolanaTokenTrades(poolTradesMatch[1]);
  }

  const walletBalancesMatch = path.match(/^onchain\/wallets\/([^/]+)\/balances$/);
  if (walletBalancesMatch) {
    return buildSampleWalletBalances(walletBalancesMatch[1]);
  }

  const walletPnlMatch = path.match(/^onchain\/wallets\/([^/]+)\/pnl$/);
  if (walletPnlMatch) {
    return buildSampleWalletPnl(walletPnlMatch[1]);
  }

  const walletTradesMatch = path.match(/^onchain\/networks\/solana\/wallets\/([^/]+)\/trades$/);
  if (walletTradesMatch) {
    return buildSampleWalletTrades(walletTradesMatch[1]);
  }

  if (path === "news") {
    return SAMPLE_COINGECKO_NEWS;
  }
  if (path === "search/trending") {
    return SAMPLE_COINGECKO_TRENDING;
  }
  if (path === "rwas/issuers/list") {
    return SAMPLE_RWA_ISSUERS;
  }
  if (path === "rwas/markets") {
    return buildSampleRwaMarketsOverview();
  }

  const rwaChartMatch = path.match(/^rwas\/([^/]+)\/market_chart$/);
  if (rwaChartMatch) {
    const interval = query?.interval === "hourly" ? "hourly" : "daily";
    return buildSampleRwaMarketChart(rwaChartMatch[1], interval);
  }

  const rwaTickersMatch = path.match(/^rwas\/([^/]+)\/tickers$/);
  if (rwaTickersMatch) {
    return buildSampleRwaTickers(rwaTickersMatch[1]);
  }

  const rwaIdMatch = path.match(/^rwas\/([^/]+)$/);
  if (rwaIdMatch) {
    return buildSampleRwaGetIdResponse(rwaIdMatch[1]);
  }

  if (path === "coins/markets") {
    const ids = (query?.ids ?? "").split(",").filter(Boolean);
    if (ids.length === 0) {
      return buildSampleRwaTokenMarkets("circle-internet-group");
    }
    return ids.map((id) => {
      const quote = SAMPLE_QUOTE_COIN_LOGOS[id];
      if (quote) {
        return {
          id: quote.id,
          symbol: quote.symbol,
          name: quote.name,
          image: quote.image,
          current_price: quote.currentPriceUsd,
          market_cap: null,
        };
      }
      return {
        id,
        symbol: id.slice(0, 5),
        name: id,
        image: "https://coin-images.coingecko.com/coins/images/6319/small/usdc.png",
        current_price: 100,
        market_cap: 10_000_000,
      };
    });
  }

  if (path === "simple/token_price/solana") {
    const mint = query?.contract_addresses;
    if (mint === WRAPPED_SOL_MINT) return { [mint]: { usd: SAMPLE_QUOTE_COIN_LOGOS.solana.currentPriceUsd } };
    if (mint === USDC_SOLANA_MINT) return { [mint]: { usd: 1 } };
    return null;
  }

  if (path === "simple/price") {
    return {
      solana: { usd: SAMPLE_SOL_USD, usd_24h_change: -14.1264 },
      "usd-coin": { usd: 1.0, usd_24h_change: 0.01 },
    };
  }

  return null;
}
