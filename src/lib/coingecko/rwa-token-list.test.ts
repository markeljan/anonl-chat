import { describe, expect, mock, test } from "bun:test";
import type { RwaAnalyticsSnapshot, RwaIssuerToken } from "@/contracts/coingecko";

mock.module("server-only", () => ({}));

const {
  attachMarketCapFreshness,
  attachTokenListFreshness,
  buildRwaTokensWithDeduplication,
  liveRwaTapeMint,
  readMarketCapFreshness,
  readTokenListFreshness,
  tokenListIsLive,
} = await import("./rwa");
const { pickTopSolanaIssuerToken } = await import("@/lib/ai/swap-assets");

const LIVE_CRCLX_MINT = "XsueG8BtpquVJX9LVLLEGuViXUungE6WmK5YZ3p3bd1";
const LIVE_NVDAX_MINT = "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh";

function snapshot(tokenListFreshness?: "live" | "partly_saved" | "saved_sample"): RwaAnalyticsSnapshot {
  const solTokens: RwaIssuerToken[] = [
    {
      id: "xstocks-circle",
      issuer: "xStocks",
      symbol: "CRCLX",
      chains: ["solana"],
      solanaMint: LIVE_CRCLX_MINT,
      marketCapUsd: 1,
      priceUsd: 142,
      dupSymbol: false,
    },
  ];
  const base: RwaAnalyticsSnapshot = {
    assetId: "circle-internet-group",
    name: "Circle",
    symbol: "CRCL",
    assetClass: "stock",
    totalMarketCapUsd: 1,
    priceUsd: 142,
    change24hPct: 1,
    issuerCount: 1,
    tokens: solTokens,
    solTokens,
    chartSeries: [],
    solPools: [],
    recentTrades: [],
    nyseSplit: null,
    dataFreshness: "partly_saved",
    attribution: {
      provider: "CoinGecko",
      url: "https://www.coingecko.com",
      sourceLabel: "Data by CoinGecko API",
    },
  };
  return tokenListFreshness ? attachTokenListFreshness(base, tokenListFreshness) : base;
}

describe("RWA token-list freshness is tracked separately from overall snapshot freshness", () => {
  test("a mint is used only when the token list itself is live", () => {
    expect(liveRwaTapeMint(snapshot("live"))).toBe(LIVE_CRCLX_MINT);
    expect(tokenListIsLive(snapshot("live"))).toBe(true);
    expect(liveRwaTapeMint(snapshot("saved_sample"))).toBeNull();
    expect(liveRwaTapeMint(snapshot("partly_saved"))).toBeNull();
    expect(liveRwaTapeMint(snapshot())).toBeNull();
    expect(readTokenListFreshness(snapshot())).toBeUndefined();
  });

  test("Zod-stripped snapshots fail closed until freshness is reattached", () => {
    const parsed = snapshot("live");
    const clone = { ...parsed } as RwaAnalyticsSnapshot;
    expect(readTokenListFreshness(parsed)).toBe("live");
    expect(readTokenListFreshness(clone)).toBe("live");
    delete (clone as { tokenListFreshness?: string }).tokenListFreshness;
    expect(liveRwaTapeMint(clone)).toBeNull();
  });

  test("the tape mint is the highest-market-cap Solana issuer, even if it is not first", () => {
    const base = snapshot("live");
    const unsorted = {
      ...base,
      solTokens: [
        {
          id: "low-cap",
          issuer: "Ondo Finance",
          symbol: "CRCLON",
          chains: ["solana"],
          solanaMint: LIVE_NVDAX_MINT,
          marketCapUsd: 1,
          priceUsd: 142,
          dupSymbol: false,
        },
        {
          id: "xstocks-circle",
          issuer: "xStocks",
          symbol: "CRCLX",
          chains: ["solana"],
          solanaMint: LIVE_CRCLX_MINT,
          marketCapUsd: 91_082_031,
          priceUsd: 142,
          dupSymbol: false,
        },
      ],
    };
    expect(liveRwaTapeMint(attachTokenListFreshness(unsorted, "live"))).toBe(LIVE_CRCLX_MINT);
  });

  test("a live /coins/markets row with a null cap does not yield a top Solana mint", () => {
    const { solTokens } = buildRwaTokensWithDeduplication(
      [
        {
          id: "xstocks-circle",
          symbol: "CRCLX",
          name: "xStocks CRCLX",
          issuer_details: { id: "xstocks", name: "xStocks" },
          platforms: { solana: LIVE_CRCLX_MINT },
        },
      ],
      [{ id: "xstocks-circle", symbol: "crclx", market_cap: null, current_price: 142.85 }] as never,
    );
    expect(solTokens).toHaveLength(1);
    expect(solTokens[0]?.marketCapUsd).toBe(0);
    expect(pickTopSolanaIssuerToken(solTokens)).toBeNull();
    expect(liveRwaTapeMint(attachTokenListFreshness({ ...snapshot("live"), solTokens }, "live"))).toBeNull();
  });

  test("market-cap freshness is tracked separately from the token list", () => {
    const liveList = snapshot("live");
    attachMarketCapFreshness(liveList, "saved_sample");
    expect(readTokenListFreshness(liveList)).toBe("live");
    expect(readMarketCapFreshness(liveList)).toBe("saved_sample");
    expect(liveRwaTapeMint(liveList)).toBe(LIVE_CRCLX_MINT);
  });
});
