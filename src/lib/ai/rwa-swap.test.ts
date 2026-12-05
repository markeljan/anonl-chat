import { afterEach, describe, expect, mock, test } from "bun:test";
import { USDC_SOLANA_MINT, WRAPPED_SOL_MINT } from "@/contracts/solana";
import type { RwaAnalyticsSnapshot, RwaIssuerToken } from "@/contracts/coingecko";

mock.module("server-only", () => ({}));

/** Live CoinGecko RWA snapshot, 2026-12-05, GET https://anonl.fun/api/rwa/circle-internet-group */
const LIVE_CRCLX_MINT = "XsueG8BtpquVJX9LVLLEGuViXUungE6WmK5YZ3p3bd1";
/** Live on-chain 2026-12-05: Ondo CRCLON, 9 decimals */
const LIVE_CRCLON_MINT = "6xHEyem9hmkGtVq6XGCiQUGpPsHBaoYuYdFNZa5ondo";
/** Live on-chain 2026-12-05: Backpack CRCL, 6 decimals */
const LIVE_BACKPACK_CRCL_MINT = "CRCL4kkDNmBCRjfrKJGqSnx7UsboEnjFpTTEvs5KmNmi";

const holder: { snapshot: RwaAnalyticsSnapshot | null } = { snapshot: null };
const tokenDecimals: {
  freshness: "live" | "saved_sample";
  byMint: Record<string, number>;
} = { freshness: "live", byMint: {} };

mock.module("@/lib/coingecko/rwa", () => ({
  getRwaAnalyticsSnapshot: async () => holder.snapshot,
}));

const { getCoinGeckoCache } = await import("@/lib/coingecko/cache");
const { fetchBlinkSwapProps } = await import("./data-sources");

const realFetch = globalThis.fetch;
const savedKey = process.env.COINGECKO_API_KEY;
const savedProKey = process.env.COINGECKO_PRO_API_KEY;

afterEach(() => {
  holder.snapshot = null;
  tokenDecimals.freshness = "live";
  tokenDecimals.byMint = {};
  globalThis.fetch = realFetch;
  getCoinGeckoCache().invalidate();
  if (savedKey === undefined) delete process.env.COINGECKO_API_KEY;
  else process.env.COINGECKO_API_KEY = savedKey;
  if (savedProKey === undefined) delete process.env.COINGECKO_PRO_API_KEY;
  else process.env.COINGECKO_PRO_API_KEY = savedProKey;
});

function solToken(partial: Partial<RwaIssuerToken> & Pick<RwaIssuerToken, "id" | "symbol" | "issuer" | "solanaMint">): RwaIssuerToken {
  return {
    chains: ["solana"],
    marketCapUsd: 1,
    priceUsd: 142.85,
    dupSymbol: false,
    ...partial,
  };
}

function liveCircleSnapshot(solTokens?: RwaIssuerToken[]): RwaAnalyticsSnapshot {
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
    solTokens: solTokens ?? [
      solToken({
        id: "xstocks-circle",
        symbol: "CRCLX",
        issuer: "xStocks",
        solanaMint: LIVE_CRCLX_MINT,
        marketCapUsd: 91_082_031,
      }),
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

function mockJupiter(outAmount = "1234567890") {
  process.env.COINGECKO_API_KEY = "test-key-not-real";
  const calls: string[] = [];
  globalThis.fetch = mock(async (input: RequestInfo | URL) => {
    const url = String(input);
    const tokenMatch = /onchain\/networks\/solana\/tokens\/([^?/]+)/.exec(url);
    if (tokenMatch) {
      if (tokenDecimals.freshness !== "live") {
        return new Response("{}", { status: 503 });
      }
      const mint = decodeURIComponent(tokenMatch[1]);
      if (!(mint in tokenDecimals.byMint)) {
        return new Response(JSON.stringify({ data: { attributes: {} } }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      return new Response(
        JSON.stringify({ data: { attributes: { decimals: tokenDecimals.byMint[mint] } } }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }
    if (url.includes("jup.ag")) {
      calls.push(url);
      const parsed = new URL(url);
      return new Response(
        JSON.stringify({
          inputMint: parsed.searchParams.get("inputMint"),
          outputMint: parsed.searchParams.get("outputMint"),
          inAmount: parsed.searchParams.get("amount"),
          outAmount,
          priceImpactPct: 0.12,
        }),
        {
          status: 200,
          headers: { "content-type": "application/json" },
        },
      );
    }
    return new Response("{}", { status: 404 });
  }) as unknown as typeof fetch;
  return calls;
}

function jupiterAmount(url: string): string | null {
  return new URL(url).searchParams.get("amount");
}

describe("fetchBlinkSwapProps RWA mint resolution", () => {
  test("a live CoinGecko Solana issuer mint produces a shareable CRCL Blink that names the issuer", async () => {
    holder.snapshot = liveCircleSnapshot();
    tokenDecimals.byMint[LIVE_CRCLX_MINT] = 8;
    mockJupiter("12345678");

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
        solToken({
          id: "sample",
          symbol: "CRCLX",
          issuer: "Backed Finance (xStocks)",
          solanaMint: "Xs3eVY75rUZR3xN4vP8qK9mL2wJ6tF1yH5nC8bR4dCRCL",
          marketCapUsd: 42_855_000,
        }),
      ],
    };
    tokenDecimals.byMint["Xs3eVY75rUZR3xN4vP8qK9mL2wJ6tF1yH5nC8bR4dCRCL"] = 8;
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
    holder.snapshot = liveCircleSnapshot([]);
    const card = await fetchBlinkSwapProps({ inputSymbol: "USDC", outputSymbol: "CRCL" });
    expect(card.outputMint).toBe("");
    expect(card.blinkUrl).toBe("");
  });

  test("a 9-decimal top token scales the output preview and the CRCL input base units", async () => {
    holder.snapshot = liveCircleSnapshot([
      solToken({
        id: "ondo-circle",
        symbol: "CRCLON",
        issuer: "Ondo Finance",
        solanaMint: LIVE_CRCLON_MINT,
        marketCapUsd: 59_126_294,
      }),
    ]);
    tokenDecimals.byMint[LIVE_CRCLON_MINT] = 9;

    const outCalls = mockJupiter("1234567890");
    const asOutput = await fetchBlinkSwapProps({
      inputSymbol: "SOL",
      outputSymbol: "CRCL",
      suggestedAmount: 0.5,
    });
    expect(asOutput.outputMint).toBe(LIVE_CRCLON_MINT);
    expect(asOutput.estimatedOutUi).toBe("1.23456789 CRCLON · Live Jupiter quote at card creation");
    expect(asOutput.blinkUrl).toContain("/blink/");

    const inCalls = mockJupiter("1000000000");
    const asInput = await fetchBlinkSwapProps({
      inputSymbol: "CRCL",
      outputSymbol: "SOL",
      suggestedAmount: 0.5,
    });
    expect(asInput.inputMint).toBe(LIVE_CRCLON_MINT);
    expect(asInput.outputMint).toBe(WRAPPED_SOL_MINT);
    expect(jupiterAmount(inCalls[0] ?? "")).toBe("500000000");
    expect(asInput.estimatedOutUi).toContain("SOL");
    expect(outCalls.length).toBe(1);
  });

  test("a 6-decimal top token scales the output preview and the CRCL input base units", async () => {
    holder.snapshot = liveCircleSnapshot([
      solToken({
        id: "backpack-circle",
        symbol: "CRCL",
        issuer: "Backpack",
        solanaMint: LIVE_BACKPACK_CRCL_MINT,
        marketCapUsd: 12_000,
      }),
    ]);
    tokenDecimals.byMint[LIVE_BACKPACK_CRCL_MINT] = 6;

    mockJupiter("1234567890");
    const asOutput = await fetchBlinkSwapProps({
      inputSymbol: "USDC",
      outputSymbol: "CRCL",
      suggestedAmount: 0.5,
    });
    expect(asOutput.outputMint).toBe(LIVE_BACKPACK_CRCL_MINT);
    expect(asOutput.inputMint).toBe(USDC_SOLANA_MINT);
    expect(asOutput.estimatedOutUi).toBe("1234.56789 CRCL · Live Jupiter quote at card creation");

    const inCalls = mockJupiter("1000000");
    const asInput = await fetchBlinkSwapProps({
      inputSymbol: "CRCL",
      outputSymbol: "USDC",
      suggestedAmount: 0.5,
    });
    expect(asInput.inputMint).toBe(LIVE_BACKPACK_CRCL_MINT);
    expect(jupiterAmount(inCalls[0] ?? "")).toBe("500000");
    expect(asInput.estimatedOutUi).toContain("USDC");
  });

  test("unresolved live decimals keep the honest no-route card", async () => {
    holder.snapshot = liveCircleSnapshot();
    const jupCalls = mockJupiter();

    const asOutput = await fetchBlinkSwapProps({ inputSymbol: "SOL", outputSymbol: "CRCL" });
    expect(asOutput.outputMint).toBe("");
    expect(asOutput.blinkUrl).toBe("");
    expect(asOutput.estimatedOutUi).toBe("Unavailable");
    expect(asOutput.title).toContain("no Solana route from CoinGecko");

    const asInput = await fetchBlinkSwapProps({ inputSymbol: "CRCL", outputSymbol: "SOL" });
    expect(asInput.inputMint).toBe("");
    expect(asInput.blinkUrl).toBe("");
    expect(jupCalls).toHaveLength(0);

    tokenDecimals.freshness = "saved_sample";
    tokenDecimals.byMint[LIVE_CRCLX_MINT] = 8;
    getCoinGeckoCache().invalidate();
    const sampleDecimals = await fetchBlinkSwapProps({ inputSymbol: "SOL", outputSymbol: "CRCL" });
    expect(sampleDecimals.outputMint).toBe("");
    expect(jupCalls).toHaveLength(0);
  });
});
