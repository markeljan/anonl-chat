import "server-only";

import { tool } from "ai";
import { z } from "zod";
import {
  fetchAlphaNewsProps,
  buildAnonlNoLiquiditySwapProps,
  fetchBlinkSwapProps,
  ChartSampleUnavailableError,
  fetchChartCardProps,
  fetchConfidentialVaultProps,
  fetchRawBinDropProps,
  fetchRwaBreakdownProps,
  fetchTokenLaunchProps,
  fetchTradeRecapProps,
} from "./data-sources";
import { resolveCoinGeckoId, resolveRwaAssetId, type CitedMessageInput } from "./intent";
import { isAnonlSymbol } from "@/lib/solana/anonl-token";
import { fetchPoolScanProps } from "./pool-scan-props";
import { chartUnavailableReply } from "./sample-chart";
import { fetchTokenDossier } from "./token-dossier-props";
import { SOLANA_MINT_PATTERN } from "./token-dossier-card";

export interface AnOnLToolContext {
  origin?: string;
  activeWallet?: string;
  referralCode?: string;
  citedMessages?: CitedMessageInput[];
  /** Per-IP key for the token dossier's per-caller lookup budget. */
  callerKey?: string;
}

export function createAnOnLTools(context: AnOnLToolContext = {}) {
  return {
    getChartData: tool({
      description:
        "Return a CoinGecko USD chart or an explicitly labeled saved series. Its timeframe is the initial view.",
      inputSchema: z.object({
        symbolOrCoinId: z
          .string()
          .describe("Token ticker or CoinGecko ID, e.g. SOL, BONK, JUP, CRCL, NVDA, BTC"),
        timeframe: z.enum(["24h", "7d", "30d", "90d"]).default("7d"),
      }),
      execute: async ({ symbolOrCoinId, timeframe }) => {
        const resolved = resolveCoinGeckoId(symbolOrCoinId);
        if (resolved.coinId === "anonl" || isAnonlSymbol(resolved.symbol)) {
          // No pool and no CoinGecko price for $ANONL: return the honest no-liquidity card.
          const props = buildAnonlNoLiquiditySwapProps({ inputSymbol: "SOL", outputSymbol: "ANONL", origin: context.origin });
          return { cardType: "BlinkSwapCard" as const, props };
        }
        try {
          const props = await fetchChartCardProps({
            coinId: resolved.coinId,
            symbol: resolved.symbol,
            timeframe,
            origin: context.origin,
          });
          return { cardType: "ChartCard" as const, props };
        } catch (error) {
          if (!(error instanceof ChartSampleUnavailableError)) throw error;
          // No live data and no recorded series: no card, and nothing for the model to quote.
          return { found: false as const, reason: "chart_unavailable" as const, message: chartUnavailableReply(resolved.symbol) };
        }
      },
    }),

    scanSolanaPools: tool({
      description:
        "Scan up to 6 newest or trending long-tail Solana pools from CoinGecko onchain data (checks=good_gt_score) with mint/freeze authority and top-10 holder facts. Risk tags are app-computed. A saved sample is not live data.",
      inputSchema: z.object({
        mode: z.enum(["new", "trending"]).default("new"),
      }),
      execute: async ({ mode }) => {
        const props = await fetchPoolScanProps({ mode });
        return { cardType: "PoolScanCard" as const, props };
      },
    }),

    getTokenDossier: tool({
      description:
        "Drill into one Solana token mint with CoinGecko onchain data: token info (mint/freeze authority, holders, top-10 share, socials), its top pool (liquidity, 24h volume, FDV, age), price candles and recent trades, top holders and top traders (CoinGecko fields as given; holdersTraders.status not_covered or not_on_plan is not an outage; holdersTraders.computed is app-computed), plus the six app-computed red-flag checks. A saved sample is not live data and describes a different token. partial true means live data with the sections in missing unavailable. found false (reason not_found or busy) means no dossier: say so, never invent one.",
      inputSchema: z.object({
        mint: z.string().regex(SOLANA_MINT_PATTERN).describe("Solana token mint address, copied exactly from the user or a scan row"),
      }),
      execute: async ({ mint }) => {
        const lookup = await fetchTokenDossier(mint, { callerKey: context.callerKey });
        // Not found or busy: no card, no flags. Say so in prose.
        if (!lookup.found) return lookup;
        return { cardType: "TokenDossierCard" as const, props: lookup.props };
      },
    }),

    buildBlinkSwap: tool({
      description:
        "Return a Solana Blink with fee sharing and an output estimate. Preserve the estimatedOutUi source label. A saved-sample estimate is not a quote.",
      inputSchema: z.object({
        inputSymbol: z.string().default("SOL"),
        outputSymbol: z.string().default("USDC"),
        suggestedAmount: z.number().positive().default(0.5),
      }),
      execute: async ({ inputSymbol, outputSymbol, suggestedAmount }) => {
        const props = await fetchBlinkSwapProps({
          inputSymbol,
          outputSymbol,
          suggestedAmount,
          referralCode: context.referralCode,
          citedMessages: context.citedMessages,
          origin: context.origin,
        });
        return { cardType: "BlinkSwapCard" as const, props };
      },
    }),

    getTradeRecap: tool({
      description:
        "Return an ILLUSTRATIVE SAMPLE TradeRecapCard (fixed example, not an executed trade, no explorer link) showing how fees split across protocol, creator, alpha contributors, and referrer. Always say it is a sample.",
      inputSchema: z.object({
        pair: z.string().default("SOL/USDC"),
        inAmountUi: z.string().default("2.50 SOL"),
        traderHandle: z.string().default("anon#4C19"),
      }),
      execute: async ({ pair, inAmountUi, traderHandle }) => {
        const props = await fetchTradeRecapProps({
          pair,
          inAmountUi,
          traderHandle,
          referralCode: context.referralCode,
        });
        return { cardType: "TradeRecapCard" as const, props };
      },
    }),

    getAlphaNews: tool({
      description:
        "Fetch latest X/CoinGecko alpha narrative with priceDeltaSincePostPct and app-computed conviction score disclaimer.",
      inputSchema: z.object({
        topic: z.string().optional(),
        symbol: z.string().default("CRCL"),
      }),
      execute: async ({ topic, symbol }) => {
        const props = await fetchAlphaNewsProps({
          topic,
          symbol,
          origin: context.origin,
        });
        return { cardType: "NewsTweetCard" as const, props };
      },
    }),

    getRwaBreakdown: tool({
      description:
        "Fetch tokenized equity & RWA analytics (default Circle CRCL, plus NVDA, TSLA, SPY, QQQ, Gold) with Solana issuer counts and NYSE session split.",
      inputSchema: z.object({
        assetOrTicker: z
          .string()
          .default("circle-internet-group")
          .describe("Asset ID or ticker: circle-internet-group (CRCL), nvidia (NVDA), tesla (TSLA), spy, qqq, gold"),
      }),
      execute: async ({ assetOrTicker }) => {
        const assetId = resolveRwaAssetId(assetOrTicker);
        const props = await fetchRwaBreakdownProps({
          assetId,
          origin: context.origin,
        });
        return { cardType: "RwaBreakdownCard" as const, props };
      },
    }),

    getConfidentialVault: tool({
      description:
        "Inspect Token-2022 Confidential Transfers vault state (public balance, encrypted pending/available ciphertexts, claimable $ANONL rewards).",
      inputSchema: z.object({
        mint: z.string().optional(),
      }),
      execute: async ({ mint }) => {
        const props = await fetchConfidentialVaultProps({
          walletAddress: context.activeWallet,
          mint,
          origin: context.origin,
        });
        return { cardType: "ConfidentialVaultCard" as const, props };
      },
    }),

    getRawBinDrop: tool({
      description:
        "Fetch an encrypted Raw Bin alpha drop with CID hash, $0.01 unlock price, and quarantine/moderator status.",
      inputSchema: z.object({
        submissionId: z.string().optional(),
        query: z.string().optional(),
      }),
      execute: async ({ submissionId, query }) => {
        const props = await fetchRawBinDropProps({
          submissionId,
          query,
          origin: context.origin,
        });
        return { cardType: "RawBinDropCard" as const, props };
      },
    }),

    getTokenLaunch: tool({
      description:
        "Fetch or preview a StonkFun-inspired Token-2022 bonding curve launch paired to SOL, USDC, CRCL, or ANONL.",
      inputSchema: z.object({
        symbol: z.string().default("CRCLAI"),
        quoteAsset: z.string().default("CRCL"),
      }),
      execute: async ({ symbol, quoteAsset }) => {
        const props = await fetchTokenLaunchProps({
          symbol,
          quoteAsset,
          origin: context.origin,
        });
        return { cardType: "TokenLaunchCard" as const, props };
      },
    }),
  };
}

export type AnOnLTools = ReturnType<typeof createAnOnLTools>;
