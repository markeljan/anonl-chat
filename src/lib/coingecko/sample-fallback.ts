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

export const COINGECKO_ATTRIBUTION: Attribution = {
  provider: "CoinGecko",
  url: "https://www.coingecko.com",
  sourceLabel: "Data by CoinGecko API",
  computedDisclaimer: "App-computed — not a CoinGecko field.",
};

export const SAMPLE_SNAPSHOT_TIMESTAMP = "2026-12-04T20:00:00.000Z";

/** Live CoinGecko xStocks CRCLX mint. Sample payloads may display it; they never invent an address. */
export const SAMPLE_CRCLX_SOLANA_MINT = "XsueG8BtpquVJX9LVLLEGuViXUungE6WmK5YZ3p3bd1";

export const SAMPLE_SOLANA_TRENDING_POOLS: TrendingPoolGetNetworkResponse = {
  data: [
    {
      id: "solana_58oQChx4yWmvKdwLLZzBi4ChoCc2fqCUWBkwMihLYQo2",
      type: "pool",
      attributes: {
        address: "58oQChx4yWmvKdwLLZzBi4ChoCc2fqCUWBkwMihLYQo2",
        name: "SOL / USDC",
        pool_created_at: "2023-03-01T10:00:00Z",
        base_token_price_usd: "218.42",
        base_token_price_native_currency: "1.0",
        base_token_price_quote_token: "218.42",
        quote_token_price_usd: "1.00",
        quote_token_price_native_currency: "0.004578",
        quote_token_price_base_token: "0.004578",
        fdv_usd: "128400000000",
        market_cap_usd: "104200000000",
        reserve_in_usd: "84210500.25",
        price_change_percentage: {
          m5: "0.42",
          m15: "0.95",
          m30: "1.34",
          h1: "2.18",
          h6: "4.65",
          h24: "7.84",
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
        base_token_price_usd: "1.46",
        base_token_price_native_currency: "0.006684",
        base_token_price_quote_token: "0.006684",
        quote_token_price_usd: "218.42",
        quote_token_price_native_currency: "1.0",
        quote_token_price_base_token: "149.60",
        fdv_usd: "14600000000",
        market_cap_usd: "1980000000",
        reserve_in_usd: "18920410.12",
        price_change_percentage: {
          m5: "0.85",
          m15: "1.40",
          m30: "2.10",
          h1: "3.42",
          h6: "8.15",
          h24: "14.22",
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
        base_token_price_usd: "142.85",
        base_token_price_native_currency: "0.6540",
        base_token_price_quote_token: "142.85",
        quote_token_price_usd: "1.00",
        quote_token_price_native_currency: "0.004578",
        quote_token_price_base_token: "0.007000",
        fdv_usd: "42855000",
        market_cap_usd: "42855000",
        reserve_in_usd: "6420100.00",
        price_change_percentage: {
          m5: "0.18",
          m15: "0.45",
          m30: "0.92",
          h1: "1.85",
          h6: "3.74",
          h24: "6.41",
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
        quote_token_price_usd: "218.42",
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
        quote_token_price_usd: "142.85",
        quote_token_price_native_currency: "0.654",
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
          base_token_price_usd: address === WRAPPED_SOL_MINT ? "218.42" : "142.85",
          base_token_price_native_currency: address === WRAPPED_SOL_MINT ? "1.0" : "0.654",
          base_token_price_quote_token: address === WRAPPED_SOL_MINT ? "218.42" : "142.85",
          quote_token_price_usd: "1.0",
          quote_token_price_native_currency: "0.004578",
          quote_token_price_base_token: "0.004578",
          fdv_usd: "42855000",
          market_cap_usd: "42855000",
          reserve_in_usd: "6420100.00",
          price_change_percentage: { m5: "0.21", h1: "1.85", h24: "6.41" },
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
  return {
    data: [
      {
        id: `trade_${address.slice(0, 8)}_1`,
        type: "trade",
        attributes: {
          block_number: 392841210,
          block_timestamp: "2026-12-04T19:59:12Z",
          from_token_address: USDC_SOLANA_MINT,
          from_token_amount: "4285.50",
          to_token_address: address,
          to_token_amount: "30.00",
          is_anomalous: false,
          kind: "buy",
          pool_address: `Pool${address.slice(0, 38)}`,
          pool_dex: "raydium",
          price_from_in_currency_token: "1.0",
          price_from_in_usd: "1.0",
          price_to_in_currency_token: "142.85",
          price_to_in_usd: "142.85",
          tx_from_address: "AnonTrader111111111111111111111111111111111",
          tx_hash: "5xSampleTxBuy1111111111111111111111111111111111111111111111111111111",
          volume_in_usd: "4285.50",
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
          to_token_amount: "1785.62",
          is_anomalous: false,
          kind: "sell",
          pool_address: `Pool${address.slice(0, 38)}`,
          pool_dex: "meteora",
          price_from_in_currency_token: "142.85",
          price_from_in_usd: "142.85",
          price_to_in_currency_token: "1.0",
          price_to_in_usd: "1.0",
          tx_from_address: "AnonWhale222222222222222222222222222222222",
          tx_hash: "3ySampleTxSell222222222222222222222222222222222222222222222222222222",
          volume_in_usd: "1785.62",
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
        total_value_usd: "18421.30",
        networks: [
          {
            network: "solana",
            holdings: 3,
            value_usd: "18421.30",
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
            price_usd: "218.42",
            value_usd: "10593.37",
            h24_price_change_percentage: "4.15",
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
        price_btc: 0.00225,
        score: 0,
        data: {
          content: {
            title: "Solana ecosystem inflows",
            description: "High spot and onchain DEX velocity across Solana trenches and tokenized RWAs.",
          },
          market_cap: "$104,200,000,000",
          market_cap_btc: "1074226",
          price: 218.42,
          price_btc: "0.00225",
          price_change_percentage_24h: { usd: 7.84 },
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
        price_btc: 0.000015,
        score: 1,
        data: {
          content: null,
          market_cap: "$1,980,000,000",
          market_cap_btc: "20412",
          price: 1.46,
          price_btc: "0.000015",
          price_change_percentage_24h: { usd: 14.22 },
          sparkline: "",
          total_volume: "$290,000,000",
          total_volume_btc: "2989",
        },
      },
    },
  ],
};

export const SAMPLE_RWA_ISSUERS: IssuerGetListResponse = [
  { id: "backed-finance", name: "Backed Finance (xStocks)" },
  { id: "ondo-finance", name: "Ondo Finance" },
  { id: "dinari", name: "Dinari" },
  { id: "tether", name: "Tether" },
  { id: "paxos", name: "Paxos" },
  { id: "swarm-markets", name: "Swarm Markets" },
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
    name: "Circle",
    symbol: "CRCL",
    assetType: "stock",
    priceUsd: 142.85,
    change24hPct: 6.41,
    totalMarketCapUsd: 78500000,
    tokens: [
      {
        id: "backed-circle-xstock",
        name: "Circle xStock",
        symbol: "CRCLX",
        issuerId: "backed-finance",
        issuerName: "Backed Finance (xStocks)",
        platforms: {
          solana: SAMPLE_CRCLX_SOLANA_MINT,
          ethereum: "0xcrclx0000000000000000000000000000000001",
        },
        marketCapUsd: 42855000,
        priceUsd: 142.85,
        imageUrl: "https://coin-images.coingecko.com/coins/images/6319/small/usdc.png",
      },
      {
        id: "ondo-circle-tokenized",
        name: "Ondo Circle Global Markets",
        symbol: "CRCLon",
        issuerId: "ondo-finance",
        issuerName: "Ondo Finance",
        platforms: {
          ethereum: "0xcrclon0000000000000000000000000000000002",
        },
        marketCapUsd: 29445000,
        priceUsd: 142.78,
        imageUrl: "https://coin-images.coingecko.com/coins/images/26580/small/ONDO.png",
      },
      {
        id: "dinari-circle-dshare",
        name: "Dinari CRCL dShare",
        symbol: "crclx",
        issuerId: "dinari",
        issuerName: "Dinari",
        platforms: {
          arbitrum: "0xcrcldinari000000000000000000000000000003",
        },
        marketCapUsd: 6200000,
        priceUsd: 142.90,
        imageUrl: "https://coin-images.coingecko.com/coins/images/6319/small/usdc.png",
      },
    ],
  },
  nvidia: {
    id: "nvidia",
    name: "NVIDIA",
    symbol: "NVDA",
    assetType: "stock",
    priceUsd: 138.4,
    change24hPct: 3.18,
    totalMarketCapUsd: 112400000,
    tokens: [
      {
        id: "backed-nvidia-xstock",
        name: "NVIDIA xStock",
        symbol: "NVDAX",
        issuerId: "backed-finance",
        issuerName: "Backed Finance (xStocks)",
        platforms: {
          solana: "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh",
          ethereum: "0xnvda000000000000000000000000000000000001",
        },
        marketCapUsd: 68200000,
        priceUsd: 138.4,
        imageUrl: "https://coin-images.coingecko.com/coins/images/4128/small/solana.png",
      },
      {
        id: "ondo-nvidia-tokenized",
        name: "Ondo NVIDIA Global Markets",
        symbol: "NVDAon",
        issuerId: "ondo-finance",
        issuerName: "Ondo Finance",
        platforms: { ethereum: "0xnvdaon000000000000000000000000000000002" },
        marketCapUsd: 44200000,
        priceUsd: 138.35,
        imageUrl: "https://coin-images.coingecko.com/coins/images/26580/small/ONDO.png",
      },
    ],
  },
  tesla: {
    id: "tesla",
    name: "Tesla",
    symbol: "TSLA",
    assetType: "stock",
    priceUsd: 356.2,
    change24hPct: 4.82,
    totalMarketCapUsd: 64100000,
    tokens: [
      {
        id: "backed-tesla-xstock",
        name: "Tesla xStock",
        symbol: "TSLAX",
        issuerId: "backed-finance",
        issuerName: "Backed Finance (xStocks)",
        platforms: {
          solana: "XsDoVfqeBukxuZHWhdvWHBhgEHjGNst4MLodqsJHzoB",
        },
        marketCapUsd: 41600000,
        priceUsd: 356.2,
        imageUrl: "https://coin-images.coingecko.com/coins/images/4128/small/solana.png",
      },
      {
        id: "ondo-tesla-tokenized",
        name: "Ondo Tesla",
        symbol: "TSLAon",
        issuerId: "ondo-finance",
        issuerName: "Ondo Finance",
        platforms: { ethereum: "0xtslaon000000000000000000000000000000002" },
        marketCapUsd: 22500000,
        priceUsd: 356.05,
        imageUrl: "https://coin-images.coingecko.com/coins/images/26580/small/ONDO.png",
      },
    ],
  },
  "spdr-s-p-500-etf-trust": {
    id: "spdr-s-p-500-etf-trust",
    name: "S&P 500",
    symbol: "SPY",
    assetType: "etf",
    priceUsd: 604.15,
    change24hPct: 0.72,
    totalMarketCapUsd: 92800000,
    tokens: [
      {
        id: "backed-spy-xstock",
        name: "SPDR S&P 500 xStock",
        symbol: "SPYX",
        issuerId: "backed-finance",
        issuerName: "Backed Finance (xStocks)",
        platforms: {
          solana: "XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W",
        },
        marketCapUsd: 54800000,
        priceUsd: 604.15,
        imageUrl: "https://coin-images.coingecko.com/coins/images/6319/small/usdc.png",
      },
      {
        id: "ondo-spy-tokenized",
        name: "Ondo SPY",
        symbol: "SPYon",
        issuerId: "ondo-finance",
        issuerName: "Ondo Finance",
        platforms: { ethereum: "0xspyon0000000000000000000000000000000002" },
        marketCapUsd: 38000000,
        priceUsd: 604.05,
        imageUrl: "https://coin-images.coingecko.com/coins/images/26580/small/ONDO.png",
      },
    ],
  },
  "invesco-qqq-etf": {
    id: "invesco-qqq-etf",
    name: "Nasdaq 100",
    symbol: "QQQ",
    assetType: "etf",
    priceUsd: 521.9,
    change24hPct: 1.15,
    totalMarketCapUsd: 48600000,
    tokens: [
      {
        id: "backed-qqq-xstock",
        name: "Invesco QQQ xStock",
        symbol: "QQQX",
        issuerId: "backed-finance",
        issuerName: "Backed Finance (xStocks)",
        platforms: {
          solana: "Xs8S1uUs1zvS2p7iwtsG3b6fkhpvmwz4GYU3gWAmWHZ",
        },
        marketCapUsd: 31200000,
        priceUsd: 521.9,
        imageUrl: "https://coin-images.coingecko.com/coins/images/6319/small/usdc.png",
      },
      {
        id: "dinari-qqq-dshare",
        name: "Dinari QQQ",
        symbol: "QQQd",
        issuerId: "dinari",
        issuerName: "Dinari",
        platforms: { arbitrum: "0xqqqd00000000000000000000000000000000002" },
        marketCapUsd: 17400000,
        priceUsd: 521.85,
        imageUrl: "https://coin-images.coingecko.com/coins/images/6319/small/usdc.png",
      },
    ],
  },
  gold: {
    id: "gold",
    name: "Gold",
    symbol: "XAU",
    assetType: "commodity",
    priceUsd: 2648.5,
    change24hPct: 0.48,
    totalMarketCapUsd: 1410000000,
    tokens: [
      {
        id: "tether-gold",
        name: "Tether Gold",
        symbol: "XAUT",
        issuerId: "tether",
        issuerName: "Tether",
        platforms: { ethereum: "0x68749665ff8d2d112fa859aa293f07a622782f38" },
        marketCapUsd: 785000000,
        priceUsd: 2648.5,
        imageUrl: "https://coin-images.coingecko.com/coins/images/10481/small/Tether_Gold.png",
      },
      {
        id: "pax-gold",
        name: "PAX Gold",
        symbol: "PAXG",
        issuerId: "paxos",
        issuerName: "Paxos",
        platforms: { ethereum: "0x45804880de22913dafe09f4980848ece6ecbaf78" },
        marketCapUsd: 625000000,
        priceUsd: 2647.9,
        imageUrl: "https://coin-images.coingecko.com/coins/images/9519/small/paxgold.png",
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
  const endMs = Date.parse("2026-12-04T20:00:00.000Z");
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
        last: Number((preset.priceUsd / 218.42).toFixed(6)),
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
    currentPriceUsd: 218.42,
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
      solana: { usd: 218.42, usd_24h_change: 7.84 },
      "usd-coin": { usd: 1.0, usd_24h_change: 0.01 },
    };
  }

  return null;
}
