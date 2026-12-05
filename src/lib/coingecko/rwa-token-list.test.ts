import { describe, expect, mock, test } from "bun:test";
import type { RwaAnalyticsSnapshot, RwaIssuerToken } from "@/contracts/coingecko";

mock.module("server-only", () => ({}));

const {
  attachTokenListFreshness,
  liveRwaTapeMint,
  readTokenListFreshness,
  tokenListIsLive,
} = await import("./rwa");

const LIVE_CRCLX_MINT = "XsueG8BtpquVJX9LVLLEGuViXUungE6WmK5YZ3p3bd1";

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
});
