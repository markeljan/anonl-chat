import { afterEach, describe, expect, mock, test } from "bun:test";
import { WRAPPED_SOL_MINT } from "@/contracts/solana";
import type { RwaAnalyticsSnapshot } from "@/contracts/coingecko";

mock.module("server-only", () => ({}));

/** Live CoinGecko RWA snapshot, 2026-12-05, GET https://anonl.fun/api/rwa/circle-internet-group */
const LIVE_CRCLX_MINT = "XsueG8BtpquVJX9LVLLEGuViXUungE6WmK5YZ3p3bd1";

const holder: { snapshot: RwaAnalyticsSnapshot | null } = { snapshot: null };

mock.module("@/lib/coingecko/rwa", () => ({
  getRwaAnalyticsSnapshot: async () => holder.snapshot,
}));

const { fetchBlinkSwapProps } = await import("./data-sources");

const realFetch = globalThis.fetch;

afterEach(() => {
  holder.snapshot = null;
  globalThis.fetch = realFetch;
});

function liveCircleSnapshot(): RwaAnalyticsSnapshot {
  return {
    assetId: "circle-internet-group",
    name: "Circle",
    symbol: "CRCL",
    assetClass: "stock",
    totalMarketCapUsd: 91_082_031,
    priceUsd: 142.85,
    change24hPct: 1.2,
    issuerCount: 4,
    tokens: [],
    solTokens: [
      {
        id: "xstocks-circle",
        symbol: "CRCLX",
        issuer: "xStocks",
        chains: ["solana"],
        solanaMint: LIVE_CRCLX_MINT,
        marketCapUsd: 91_082_031,
        priceUsd: 142.85,
        dupSymbol: false,
      },
    ],
    chartSeries: [],
    solPools: [],
    recentTrades: [],
    nyseSplit: null,
    dataFreshness: "live",
    attribution: {
      provider: "CoinGecko",
      url: "https://www.coingecko.com",
      sourceLabel: "Data by CoinGecko API",
    },
  };
}

describe("fetchBlinkSwapProps RWA mint resolution", () => {
  test("a live CoinGecko Solana issuer mint produces a shareable CRCL Blink that names the issuer", async () => {
    holder.snapshot = liveCircleSnapshot();
    globalThis.fetch = mock(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("jup.ag")) {
        return new Response(JSON.stringify({ outAmount: "12345678", priceImpactPct: 0.12 }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      return new Response("{}", { status: 404 });
    }) as unknown as typeof fetch;

    const card = await fetchBlinkSwapProps({
      inputSymbol: "SOL",
      outputSymbol: "CRCL",
      suggestedAmount: 0.5,
    });
    expect(card.outputMint).toBe(LIVE_CRCLX_MINT);
    expect(card.inputMint).toBe(WRAPPED_SOL_MINT);
    expect(card.title).toContain("xStocks CRCLX");
    expect(card.title).toContain("CRCLX");
    expect(card.blinkUrl).toContain("/blink/");
    expect(card.estimatedOutUi).toContain("CRCLX");
    expect(card.estimatedOutUi).not.toBe("Unavailable");
  });

  test("saved-sample snapshots keep the honest no-route card and never use the sample mint", async () => {
    holder.snapshot = {
      ...liveCircleSnapshot(),
      dataFreshness: "saved_sample",
      solTokens: [
        {
          id: "sample",
          symbol: "CRCLX",
          issuer: "Backed Finance (xStocks)",
          chains: ["solana"],
          solanaMint: "Xs3eVY75rUZR3xN4vP8qK9mL2wJ6tF1yH5nC8bR4dCRCL",
          marketCapUsd: 42_855_000,
          priceUsd: 142.85,
          dupSymbol: false,
        },
      ],
    };
    const jup = mock(async () => new Response("{}", { status: 500 }));
    globalThis.fetch = jup as unknown as typeof fetch;

    const card = await fetchBlinkSwapProps({ inputSymbol: "SOL", outputSymbol: "CRCL" });
    expect(card.outputMint).toBe("");
    expect(card.blinkUrl).toBe("");
    expect(card.estimatedOutUi).toBe("Unavailable");
    expect(card.title).toContain("no Solana route from CoinGecko");
    expect(jup).not.toHaveBeenCalled();
  });

  test("a live asset with no Solana token stays a no-route preview", async () => {
    holder.snapshot = { ...liveCircleSnapshot(), solTokens: [], dataFreshness: "live" };
    const card = await fetchBlinkSwapProps({ inputSymbol: "USDC", outputSymbol: "CRCL" });
    expect(card.outputMint).toBe("");
    expect(card.blinkUrl).toBe("");
  });
});
