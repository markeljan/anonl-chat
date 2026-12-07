import { afterEach, describe, expect, mock, test } from "bun:test";

mock.module("server-only", () => ({}));

const { CAPTURED_CHART_COIN_IDS, coveredTimeframe, recordedWindow, sampleChartSeries, thinRecordedSeries } = await import(
  "./sample-chart"
);
const { fetchChartCardProps } = await import("./data-sources");
const { unknownChartSymbol, SYMBOL_TO_COINGECKO_ID } = await import("./intent");
const { createAnOnLTools } = await import("./tools");
const { RWA_TRACKED_ASSETS } = await import("@/contracts/coingecko");
const recordedFile = (await import("./sample-chart-series.json")).default as unknown as {
  series: Record<string, Array<[number, number]>>;
};
const { generateDeterministicFallback } = await import("./agent");
const { handleMcpRequest } = await import("@/lib/agents/mcp");
const { CHART_SAMPLE_ATTRIBUTION, CHART_LIVE_ATTRIBUTION } = await import("./sample-labels");
const { getCoinGeckoCache } = await import("@/lib/coingecko/cache");
const { SWAP_ASSETS } = await import("./swap-assets");
const { WRAPPED_SOL_MINT } = await import("@/contracts/solana");

const HOUR = 3_600_000;
const realFetch = globalThis.fetch;
const savedKey = process.env.COINGECKO_API_KEY;
const savedProKey = process.env.COINGECKO_PRO_API_KEY;

function keyless() {
  delete process.env.COINGECKO_API_KEY;
  delete process.env.COINGECKO_PRO_API_KEY;
  globalThis.fetch = (async () => {
    throw new Error("no network in this test");
  }) as unknown as typeof fetch;
}

afterEach(() => {
  globalThis.fetch = realFetch;
  if (savedKey === undefined) delete process.env.COINGECKO_API_KEY;
  else process.env.COINGECKO_API_KEY = savedKey;
  if (savedProKey === undefined) delete process.env.COINGECKO_PRO_API_KEY;
  else process.env.COINGECKO_PRO_API_KEY = savedProKey;
});

describe("keyless chart sample is a recorded CoinGecko series", () => {
  test("every sample coin has a recorded series of at least 90 days", () => {
    for (const id of CAPTURED_CHART_COIN_IDS) {
      const s = sampleChartSeries(id);
      expect(s?.length ?? 0).toBeGreaterThan(100);
      expect(coveredTimeframe(s!, "90d")).toBe("90d");
    }
  });

  test("thinRecordedSeries keeps the ends, hourly for 7 days, 6-hourly before", () => {
    const raw: Array<[number, number]> = Array.from({ length: 24 * 30 + 1 }, (_, i) => [i * HOUR, 100 + i]);
    const thin = thinRecordedSeries(raw);
    expect(thin[0]).toEqual(raw[0]);
    expect(thin[thin.length - 1]).toEqual(raw[raw.length - 1]);
    const end = raw[raw.length - 1][0];
    const recent = thin.filter(([t]) => end - t <= 7 * 24 * HOUR);
    expect(recent.length).toBe(7 * 24 + 1);
    const older = thin.filter(([t]) => end - t > 7 * 24 * HOUR);
    for (let i = 1; i < older.length; i++) expect(older[i][0] - older[i - 1][0]).toBe(6 * HOUR);
  });

  test("without a key, /chart SOL 7d shows recorded points and a change computed from first and last", async () => {
    keyless();
    const props = await fetchChartCardProps({ coinId: "solana", symbol: "SOL", timeframe: "7d" });
    const series = sampleChartSeries("solana")!;
    const recorded = new Map(series.map(([t, p]) => [t, p]));
    expect(props.attribution).toBe(CHART_SAMPLE_ATTRIBUTION);
    expect(props.timeframe).toBe("7d");
    for (const point of props.points) expect(recorded.get(point.ts)).toBe(point.price);
    const first = props.points[0].price;
    const last = props.points[props.points.length - 1].price;
    expect(props.currentPriceUsd).toBe(last);
    expect(props.changePct).toBe(Number((((last - first) / first) * 100).toFixed(2)));
    expect(props.points[props.points.length - 1].ts).toBe(series[series.length - 1][0]);
    expect(props.points[props.points.length - 1].ts - props.points[0].ts).toBeLessThanOrEqual(7 * 24 * HOUR);
  });

  test("a tokenized RWA asks for 90d but shows the 30 days that were recorded, and says so", async () => {
    keyless();
    const series = sampleChartSeries("nvidia");
    expect(series).toBeDefined();
    const props = await fetchChartCardProps({ coinId: "nvidia", symbol: "NVDA", timeframe: "90d" });
    expect(props.timeframe).toBe("30d");
    expect(recordedWindow(series, "30d")?.points).toEqual(props.points);
  });
});

describe("an unknown symbol gets no chart", () => {
  test("unknownChartSymbol names a symbol CoinGecko cannot resolve, and leaves known ones alone", () => {
    expect(unknownChartSymbol("what's the price of ZZQXNOTACOIN?")).toBe("ZZQXNOTACOIN");
    expect(unknownChartSymbol("/chart ZZQXNOTACOIN 7d")).toBe("ZZQXNOTACOIN");
    expect(unknownChartSymbol("/chart SOL 7d")).toBeNull();
    expect(unknownChartSymbol("price of bonk")).toBeNull();
    expect(unknownChartSymbol("show me a chart")).toBeNull();
  });

  test("the reply for an unknown symbol has no card and no figure", async () => {
    keyless();
    const reply = await generateDeterministicFallback({ promptText: "what's the price of ZZQXNOTACOIN?" });
    expect(reply.cards).toEqual([]);
    expect(reply.summaryText).toContain("ZZQXNOTACOIN is not a coin this app can chart");
    expect(reply.summaryText).not.toMatch(/\d/);
    expect(JSON.stringify(reply.spec)).not.toContain("ChartCard");
  });

  test("/chart SOL still charts", async () => {
    keyless();
    const reply = await generateDeterministicFallback({ promptText: "/chart SOL 7d" });
    expect(JSON.stringify(reply.spec)).toContain("ChartCard");
  });
});

test("MCP anonl_create_blink labels its fee split as app-computed", async () => {
  const res = await handleMcpRequest({
    jsonrpc: "2.0",
    id: 1,
    method: "tools/call",
    params: { name: "anonl_create_blink", arguments: { inputSymbol: "SOL", outputSymbol: "USDC", amount: 0.5 } },
  });
  const data = (res.json as { result: { structuredContent: Record<string, unknown> } }).result.structuredContent;
  expect(data.feeBps).toBe(200);
  expect(String(data.computedDisclaimer)).toContain("App-computed — not a CoinGecko field.");
});

describe("keyless, every chartable coin gets a chart or a no-figure reply, never an error", () => {
  const TIMEFRAMES = ["24h", "7d", "30d", "90d"] as const;
  const symbols = [...new Set([...Object.keys(SYMBOL_TO_COINGECKO_ID), ...RWA_TRACKED_ASSETS.map((a) => a.ticker)])];

  function assertChartOrNoFigure(reply: { summaryText: string; spec: unknown; cards: Array<{ type: string }> }, label: string) {
    const types = reply.cards.map((c) => c.type);
    if (types.includes("ChartCard")) return;
    if (types.includes("BlinkSwapCard")) {
      // $ANONL: the honest no-liquidity card, never a chart.
      expect(label).toMatch(/ANONL/);
      return;
    }
    expect(reply.cards).toEqual([]);
    expect(reply.summaryText).not.toMatch(/\d/);
  }

  test("every symbol in SYMBOL_TO_COINGECKO_ID and every tracked RWA, over all four timeframes", async () => {
    keyless();
    for (const symbol of symbols) {
      for (const tf of TIMEFRAMES) {
        const prompt = `/chart ${symbol} ${tf}`;
        const reply = await generateDeterministicFallback({ promptText: prompt });
        assertChartOrNoFigure(reply, prompt);
      }
    }
  });

  test("every coin id the chat can resolve has a recorded series", () => {
    const ids = new Set([...Object.values(SYMBOL_TO_COINGECKO_ID), ...RWA_TRACKED_ASSETS.map((a) => a.id)]);
    ids.delete("anonl");
    for (const id of ids) expect(sampleChartSeries(id)?.length ?? 0).toBeGreaterThan(100);
  });

  test("a coin with no recording gets a text reply in chat, chart-and-swap and the model tool", async () => {
    keyless();
    const saved = recordedFile.series["pyth-network"];
    delete recordedFile.series["pyth-network"];
    try {
      const chat = await generateDeterministicFallback({ promptText: "/chart PYTH 7d" });
      expect(chat.cards).toEqual([]);
      expect(chat.summaryText).toBe(
        "No live CoinGecko chart for PYTH right now and no recorded series to show instead, so no chart or price is shown.",
      );

      const bundle = await generateDeterministicFallback({ promptText: "chart and swap PYTH" });
      expect(bundle.cards.map((c) => c.type)).not.toContain("ChartCard");
      expect(bundle.summaryText).toContain("No live CoinGecko chart for PYTH");

      const tools = createAnOnLTools({});
      const execute = tools.getChartData.execute as (input: { symbolOrCoinId: string; timeframe: "7d" }, opts: unknown) => Promise<unknown>;
      const out = await execute({ symbolOrCoinId: "PYTH", timeframe: "7d" }, { toolCallId: "t", messages: [] });
      expect(out).toEqual({
        found: false,
        reason: "chart_unavailable",
        message: "No live CoinGecko chart for PYTH right now and no recorded series to show instead, so no chart or price is shown.",
      });
    } finally {
      recordedFile.series["pyth-network"] = saved;
    }
  });
});

describe("a chart names and links only the coin asked for", () => {
  const ids = [...new Set(Object.values(SYMBOL_TO_COINGECKO_ID))].filter((id) => id !== "anonl");
  const symbolFor = (id: string) => Object.entries(SYMBOL_TO_COINGECKO_ID).find(([, v]) => v === id)![0];

  function assertOwnIdentity(props: { title: string; solanaMint?: string; symbol: string }, id: string) {
    if (id === "solana") {
      expect(props.solanaMint).toBe(WRAPPED_SOL_MINT);
      return;
    }
    expect(props.title).not.toMatch(/Solana/);
    expect(props.solanaMint).not.toBe(WRAPPED_SOL_MINT);
    const swapMint = SWAP_ASSETS[props.symbol]?.mint;
    // A mint is either the coin's own verified one or absent.
    if (props.solanaMint !== undefined) expect(props.solanaMint).toBe(swapMint);
  }

  test("recorded branch (keyless), every coin id chat resolves", async () => {
    keyless();
    for (const id of ids) {
      const props = await fetchChartCardProps({ coinId: id, symbol: symbolFor(id), timeframe: "7d" });
      expect(props.attribution).toBe(CHART_SAMPLE_ATTRIBUTION);
      assertOwnIdentity(props, id);
    }
  });

  test("live branch (mocked CoinGecko), every coin id chat resolves", async () => {
    process.env.COINGECKO_API_KEY = "test-key";
    getCoinGeckoCache().invalidate();
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ prices: [[1_765_000_000_000, 1.5], [1_765_003_600_000, 1.6]] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      })) as unknown as typeof fetch;
    try {
      for (const id of ids) {
        const props = await fetchChartCardProps({ coinId: id, symbol: symbolFor(id), timeframe: "24h" });
        expect(props.attribution).toBe(CHART_LIVE_ATTRIBUTION);
        assertOwnIdentity(props, id);
      }
    } finally {
      getCoinGeckoCache().invalidate();
    }
  });

  test("named coins get their own names; a coin with no entry is titled by its symbol, with no mint", async () => {
    keyless();
    const title = async (coinId: string, symbol: string) => (await fetchChartCardProps({ coinId, symbol, timeframe: "7d" })).title;
    expect(await title("pyth-network", "PYTH")).toBe("Pyth Network (PYTH)");
    expect(await title("jito-governance-token", "JTO")).toBe("Jito (JTO)");
    expect(await title("render-token", "RENDER")).toBe("Render (RENDER)");
    expect(await title("usd-coin", "USDC")).toBe("USDC (USDC)");
    expect((await fetchChartCardProps({ coinId: "usd-coin", symbol: "USDC", timeframe: "7d" })).solanaMint).toBe(SWAP_ASSETS.USDC.mint);

    process.env.COINGECKO_API_KEY = "test-key";
    getCoinGeckoCache().invalidate();
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ prices: [[1_765_000_000_000, 2], [1_765_003_600_000, 3]] }), { status: 200 })) as unknown as typeof fetch;
    try {
      const props = await fetchChartCardProps({ coinId: "some-new-coin", symbol: "NEWC", timeframe: "24h" });
      expect(props.title).toBe("NEWC");
      expect(props.solanaMint).toBeUndefined();
    } finally {
      getCoinGeckoCache().invalidate();
    }
  });
});
