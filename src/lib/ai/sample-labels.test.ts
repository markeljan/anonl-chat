import { afterEach, describe, expect, mock, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextRequest } from "next/server";
import { TradeRecapCardPropsSchema } from "@/contracts/cards";

mock.module("server-only", () => ({}));

const {
  CHART_LIVE_ATTRIBUTION,
  CHART_SAMPLE_ATTRIBUTION,
  ILLUSTRATIVE_RECAP_FIGURES,
  ILLUSTRATIVE_TRADE_RECAP_SIGNATURE,
  isIllustrativeTradeRecap,
  isSampleChart,
  tradeRecapExplorerUrl,
} = await import("./sample-labels");
const { fetchChartCardProps, fetchTradeRecapProps } = await import("./data-sources");
const { generateDeterministicFallback } = await import("./agent");
const { AnonlNoLiquidityError } = await import("@/lib/solana/anonl-token");
const { TradeRecapCard } = await import("@/components/cards/TradeRecapCard");
const { GET: chartGet } = await import("@/app/api/chart/route");
const { getCoinGeckoCache } = await import("@/lib/coingecko/cache");

// A real, finalized mainnet signature ($ANONL mint tx) used only as a well-formed example.
const REAL_SIGNATURE =
  "4y4mAC8x7LJSi9sJ5YRSgmfNsKN2BhgvYMQCMwFYAjCAj6y46iSpBUAaUBsx6iGhwQThN27NvR9WK7zztTVG5uWT";
const LEGACY_FAKE_SIGNATURE = "5xK9mN3pQrStUvWxYz1234567890AbCdEfGhIjKlMnOpQrSt";

const realFetch = globalThis.fetch;
const savedKey = process.env.COINGECKO_API_KEY;
const savedProKey = process.env.COINGECKO_PRO_API_KEY;

afterEach(() => {
  globalThis.fetch = realFetch;
  if (savedKey === undefined) delete process.env.COINGECKO_API_KEY;
  else process.env.COINGECKO_API_KEY = savedKey;
  if (savedProKey === undefined) delete process.env.COINGECKO_PRO_API_KEY;
  else process.env.COINGECKO_PRO_API_KEY = savedProKey;
});

describe("/recap illustrative sample", () => {
  test("fetchTradeRecapProps returns the sentinel signature and no explorer link", async () => {
    const props = await fetchTradeRecapProps({});
    expect(TradeRecapCardPropsSchema.safeParse(props).success).toBe(true);
    expect(props.txSignature).toBe(ILLUSTRATIVE_TRADE_RECAP_SIGNATURE);
    expect(props.explorerUrl).toBe("");
    expect(isIllustrativeTradeRecap(props)).toBe(true);
    expect(tradeRecapExplorerUrl(props)).toBeNull();
  });

  test("illustrative figures are plausible and add up: PnL = sale − cost basis − fee", async () => {
    const props = await fetchTradeRecapProps({});
    const f = ILLUSTRATIVE_RECAP_FIGURES;
    expect(props.inAmountUi).toBe("2.50 SOL");
    expect(props.outAmountUi).toBe("139.00 USDC");
    expect(props.feePaidUsd).toBe(2.78);
    expect(props.realizedPnlUsd).toBe(4.97);
    expect(f.realizedPnlUsd).toBeCloseTo(f.outUsdc - f.inSol * f.entryUsdPerSol - f.feeUsd, 2);
    // A single swap's realized PnL stays a small share of its size (was $64.25 on $139).
    expect(Math.abs(props.realizedPnlUsd ?? 0) / f.outUsdc).toBeLessThan(0.1);
    const html = renderToStaticMarkup(createElement(TradeRecapCard, props));
    // The illustrative card shows no PnL line at all; the figure is only in the props.
    expect(html).not.toContain("4.97");
    expect(html).not.toContain("64.25");
    expect(html).toContain("Illustrative sample");
  });

  test("legacy made-up signature is treated as illustrative; a real signature is not", () => {
    expect(isIllustrativeTradeRecap({ txSignature: LEGACY_FAKE_SIGNATURE })).toBe(true);
    expect(tradeRecapExplorerUrl({ txSignature: LEGACY_FAKE_SIGNATURE, explorerUrl: `https://solscan.io/tx/${LEGACY_FAKE_SIGNATURE}` })).toBeNull();
    expect(isIllustrativeTradeRecap({ txSignature: REAL_SIGNATURE })).toBe(false);
    expect(tradeRecapExplorerUrl({ txSignature: REAL_SIGNATURE, explorerUrl: "" })).toBe(
      `https://solscan.io/tx/${REAL_SIGNATURE}`,
    );
  });

  test("TradeRecapCard shows a visible badge and no explorer link for the sample", async () => {
    const props = await fetchTradeRecapProps({});
    const html = renderToStaticMarkup(createElement(TradeRecapCard, props));
    expect(html).toContain("Illustrative sample");
    expect(html).toContain("illustrative-sample-badge");
    expect(html).not.toContain("View on Solana Explorer");
    expect(html).not.toContain("solscan.io");
    expect(html).not.toContain("Executed");
  });

  test("TradeRecapCard keeps the explorer link for a real signature", () => {
    const props = TradeRecapCardPropsSchema.parse({
      txSignature: REAL_SIGNATURE,
      traderHandle: "anon#4C19",
      pair: "SOL/USDC",
      inAmountUi: "1 SOL",
      outAmountUi: "150 USDC",
      feePaidUsd: 3,
      protocolEarnedUsd: 1.5,
      creatorEarnedUsd: 0.75,
      alphaContributorsEarnedUsd: 0.75,
      explorerUrl: `https://solscan.io/tx/${REAL_SIGNATURE}`,
    });
    const html = renderToStaticMarkup(createElement(TradeRecapCard, props));
    expect(html).toContain("View on Solana Explorer");
    expect(html).not.toContain("illustrative-sample-badge");
  });

  test("the illustrative recap carries no CoinGecko credit (none of its figures is CoinGecko data); a real one keeps it", async () => {
    const sample = renderToStaticMarkup(createElement(TradeRecapCard, await fetchTradeRecapProps({})));
    expect(sample).not.toContain('href="https://www.coingecko.com"');
    expect(sample).toContain("No CoinGecko data on this card");
    expect(sample).toContain("App-computed — not a CoinGecko field.");
    const real = renderToStaticMarkup(
      createElement(
        TradeRecapCard,
        TradeRecapCardPropsSchema.parse({
          txSignature: REAL_SIGNATURE,
          traderHandle: "anon#4C19",
          pair: "SOL/USDC",
          inAmountUi: "1 SOL",
          outAmountUi: "150 USDC",
          feePaidUsd: 3,
          protocolEarnedUsd: 1.5,
          creatorEarnedUsd: 0.75,
          alphaContributorsEarnedUsd: 0.75,
          explorerUrl: `https://solscan.io/tx/${REAL_SIGNATURE}`,
        }),
      ),
    );
    expect(real).toContain('href="https://www.coingecko.com"');
    expect(real).not.toContain("No CoinGecko data on this card");
  });

  test("deterministic /recap reply says it is an illustrative sample", async () => {
    const result = await generateDeterministicFallback({ promptText: "/recap" });
    expect(result.summaryText).toContain("Illustrative sample, not an executed trade");
  });
});

describe("/chart data path", () => {
  test("live: calls CoinGecko Pro market_chart directly (no internal /api/coingecko hop)", async () => {
    getCoinGeckoCache().invalidate();
    process.env.COINGECKO_API_KEY = "test-key-not-real";
    const calls: string[] = [];
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      calls.push(url);
      return new Response(JSON.stringify({ prices: [[1, 100], [2, 105], [3, 110]] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }) as typeof fetch;

    const props = await fetchChartCardProps({ coinId: "jupiter-exchange-solana", symbol: "JUP", timeframe: "90d", origin: "http://localhost:3000" });
    expect(calls.some((u) => u.includes("/api/coingecko"))).toBe(false);
    expect(calls).toContain(
      "https://pro-api.coingecko.com/api/v3/coins/jupiter-exchange-solana/market_chart?vs_currency=usd&days=90",
    );
    expect(props.attribution).toBe(CHART_LIVE_ATTRIBUTION);
    expect(isSampleChart(props)).toBe(false);
    expect(props.currentPriceUsd).toBe(110);
  });

  test("no key: returns a series that is visibly labelled as a saved sample", async () => {
    delete process.env.COINGECKO_API_KEY;
    delete process.env.COINGECKO_PRO_API_KEY;
    const props = await fetchChartCardProps({ coinId: "bonk", symbol: "BONK", timeframe: "30d" });
    expect(props.attribution).toBe(CHART_SAMPLE_ATTRIBUTION);
    expect(props.attribution.toLowerCase()).toContain("coingecko");
    expect(isSampleChart(props)).toBe(true);
    const result = await generateDeterministicFallback({ promptText: "/chart BONK 30d" });
    expect(result.summaryText).toContain("saved sample, not live data");
  });

  test("no key: /rwa desk prose names saved sample, not live telemetry", async () => {
    delete process.env.COINGECKO_API_KEY;
    delete process.env.COINGECKO_PRO_API_KEY;
    const result = await generateDeterministicFallback({ promptText: "/rwa tesla" });
    expect(result.summaryText).toContain("Saved sample, not live data");
    expect(result.summaryText).toContain("Tesla (TSLA)");
    expect(result.summaryText).not.toContain("live on Solana");
  });

  test("never charts $ANONL", async () => {
    await expect(fetchChartCardProps({ coinId: "anonl", symbol: "ANONL" })).rejects.toBeInstanceOf(
      AnonlNoLiquidityError,
    );
  });

  test("GET /api/chart serves ChartCard props and rejects $ANONL and bad input", async () => {
    delete process.env.COINGECKO_API_KEY;
    delete process.env.COINGECKO_PRO_API_KEY;
    const ok = await chartGet(new NextRequest("http://localhost:3000/api/chart?coinId=solana&timeframe=24h"));
    expect(ok.status).toBe(200);
    const body = (await ok.json()) as { coinId: string; timeframe: string; points: unknown[]; attribution: string };
    expect(body.coinId).toBe("solana");
    expect(body.timeframe).toBe("24h");
    expect(body.points.length).toBeGreaterThanOrEqual(2);
    expect(body.attribution).toBe(CHART_SAMPLE_ATTRIBUTION);

    const unknown = await chartGet(new NextRequest("http://localhost:3000/api/chart?coinId=dogwifcoin&timeframe=7d"));
    expect(((await unknown.json()) as { coinId: string }).coinId).toBe("dogwifcoin");

    const anonl = await chartGet(new NextRequest("http://localhost:3000/api/chart?coinId=anonl"));
    expect(anonl.status).toBe(409);

    const bad = await chartGet(new NextRequest("http://localhost:3000/api/chart?coinId=../../etc"));
    expect(bad.status).toBe(400);
  });
});
