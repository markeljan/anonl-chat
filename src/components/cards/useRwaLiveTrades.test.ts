import { afterEach, beforeEach, describe, expect, jest, mock, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { RwaBreakdownCard } from "./RwaBreakdownCard";
import {
  LIVE_TRADE_FETCH_TIMEOUT_MS,
  LIVE_TRADE_IDLE_MS,
  LIVE_TRADE_POLL_MS,
  LIVE_TRADE_RETRY_MS,
  LIVE_TRADE_TAPE_ROWS,
  MAX_LIVE_TRADE_ASSETS,
  mergeRwaLiveTrades,
  notifyRwaLiveTradeActivity,
  resetRwaLiveTradePoller,
  setRwaLiveTradeTabHidden,
  subscribeRwaLiveTrades,
  type RwaLiveTrade,
  type RwaLiveTradeState,
} from "./useRwaLiveTrades";

const LIVE_CRCLX_MINT = "XsueG8BtpquVJX9LVLLEGuViXUungE6WmK5YZ3p3bd1";

const livePayload = {
  ok: true,
  assetId: "circle-internet-group",
  solanaMint: LIVE_CRCLX_MINT,
  dataFreshness: "live",
  trades: [
    {
      txHash: "5LiveTradeHash111111111111111111111111111111111111111111111111111",
      kind: "buy",
      amountUsd: 128.5,
      priceUsd: 142.8,
      timestamp: "2026-12-05T12:00:00Z",
      poolAddress: "GYqHjuDzTiw7i52Xv1qohDE6eJr6eSZpsrBVikGZyaFV",
      poolDex: "raydium-clmm",
    },
  ],
};

const realFetch = globalThis.fetch;
let fetchCount = 0;
let fetchImpl: (
  input?: RequestInfo | URL,
  init?: RequestInit,
) => Promise<Pick<Response, "ok" | "status" | "json">> = async () => jsonResponse(livePayload);

function jsonResponse(body: unknown, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  };
}

function trade(partial: Partial<RwaLiveTrade> & Pick<RwaLiveTrade, "txHash" | "timestamp">): RwaLiveTrade {
  return {
    kind: "buy",
    amountUsd: 100,
    priceUsd: 82,
    poolDex: "raydium-clmm",
    ...partial,
  };
}

const circleCardProps = {
  assetId: "circle-internet-group",
  name: "Circle",
  symbol: "CRCL",
  priceUsd: 142.85,
  change24hPct: 1.2,
  totalMarketCapUsd: 1,
  issuerCount: 1,
  solanaIssuerCount: 1,
  topIssuers: [{ issuer: "xStocks", symbol: "CRCLX", marketCapUsd: 1, hasSolanaMint: true }],
  nyseRegularPct: 0,
  nyseOffHoursPct: 0,
  attribution: "Data by CoinGecko API",
};

beforeEach(() => {
  fetchCount = 0;
  fetchImpl = async () => jsonResponse(livePayload);
  globalThis.fetch = mock(async (input: RequestInfo | URL, init?: RequestInit) => {
    fetchCount += 1;
    return fetchImpl(input, init);
  }) as unknown as typeof fetch;
  jest.useFakeTimers();
  resetRwaLiveTradePoller();
});

afterEach(() => {
  resetRwaLiveTradePoller();
  jest.useRealTimers();
  globalThis.fetch = realFetch;
});

async function flush() {
  for (let i = 0; i < 12; i += 1) await Promise.resolve();
}

describe("useRwaLiveTrades / shared 5s poller", () => {
  test("mergeRwaLiveTrades sorts newest-first with a signature tie-break and drops duplicate signatures", () => {
    const older = trade({ txHash: "sig-older", timestamp: "2026-12-05T12:00:01Z" });
    const newer = trade({ txHash: "sig-newer", timestamp: "2026-12-05T12:00:09Z" });
    const tiedA = trade({ txHash: "sig-a", timestamp: "2026-12-05T12:00:05Z", amountUsd: 1 });
    const tiedB = trade({ txHash: "sig-b", timestamp: "2026-12-05T12:00:05Z", amountUsd: 2 });
    const dupNewer = trade({ txHash: "sig-newer", timestamp: "2026-12-05T12:00:09Z", amountUsd: 999 });
    const merged = mergeRwaLiveTrades(
      [older, tiedB],
      [newer, tiedA, older, dupNewer],
    );
    expect(merged.map((row) => row.txHash)).toEqual(["sig-newer", "sig-a", "sig-b", "sig-older"]);
    expect(merged.find((row) => row.txHash === "sig-newer")?.amountUsd).toBe(999);
  });

  test("polls immediately and again on the 5s interval", async () => {
    const states: RwaLiveTradeState[] = [];
    const unsub = subscribeRwaLiveTrades("circle-internet-group", (state) => states.push(state));
    expect(fetchCount).toBe(1);
    await flush();
    expect(states.at(-1)?.solanaMint).toBe(LIVE_CRCLX_MINT);
    expect(states.at(-1)?.status).toBe("polling");
    jest.advanceTimersByTime(LIVE_TRADE_POLL_MS);
    await flush();
    expect(fetchCount).toBe(2);
    unsub();
  });

  test("pauses while the tab is hidden and resumes when it is visible again", async () => {
    const states: RwaLiveTradeState[] = [];
    const unsub = subscribeRwaLiveTrades("circle-internet-group", (state) => states.push(state));
    await flush();
    setRwaLiveTradeTabHidden(true);
    expect(states.at(-1)?.status).toBe("paused");
    expect(states.at(-1)?.pauseReason).toBe("hidden");
    expect(states.at(-1)?.lastPollLive).toBe(false);
    const atPause = fetchCount;
    jest.advanceTimersByTime(LIVE_TRADE_POLL_MS * 3);
    expect(fetchCount).toBe(atPause);
    setRwaLiveTradeTabHidden(false);
    expect(states.at(-1)?.status).toBe("polling");
    expect(states.at(-1)?.pauseReason).toBeNull();
    expect(fetchCount).toBe(atPause + 1);
    unsub();
  });

  test("pauses after 3 minutes idle and resumes on activity", async () => {
    const states: RwaLiveTradeState[] = [];
    const unsub = subscribeRwaLiveTrades("nvidia", (state) => states.push(state));
    await flush();
    jest.advanceTimersByTime(LIVE_TRADE_IDLE_MS);
    expect(states.at(-1)?.status).toBe("paused");
    expect(states.at(-1)?.pauseReason).toBe("idle");
    const atPause = fetchCount;
    jest.advanceTimersByTime(LIVE_TRADE_POLL_MS);
    expect(fetchCount).toBe(atPause);
    notifyRwaLiveTradeActivity();
    expect(states.at(-1)?.status).toBe("polling");
    expect(fetchCount).toBe(atPause + 1);
    unsub();
  });

  test("idle pause is applied when the idle timer fires, not on the next retry tick", async () => {
    fetchImpl = async () => jsonResponse({ error: "rate limited" }, 429);
    const states: RwaLiveTradeState[] = [];
    const unsub = subscribeRwaLiveTrades("circle-internet-group", (state) => states.push(state));
    await flush();
    expect(states.at(-1)?.status).toBe("retrying");
    jest.advanceTimersByTime(LIVE_TRADE_IDLE_MS - 1);
    expect(states.at(-1)?.status).toBe("retrying");
    expect(states.at(-1)?.pauseReason).toBeNull();
    const htmlRetrying = renderToStaticMarkup(createElement(RwaBreakdownCard, circleCardProps));
    expect(htmlRetrying).toContain("Retrying · last updated");
    const atAlmostIdle = fetchCount;
    jest.advanceTimersByTime(1);
    expect(states.at(-1)?.status).toBe("paused");
    expect(states.at(-1)?.pauseReason).toBe("idle");
    expect(fetchCount).toBe(atAlmostIdle);
    const htmlIdle = renderToStaticMarkup(createElement(RwaBreakdownCard, circleCardProps));
    expect(htmlIdle).toContain("Paused · last updated");
    expect(htmlIdle).toContain("Paused · idle 3 min");
    expect(htmlIdle).toContain("paused · idle 3 min");
    expect(htmlIdle).not.toContain("Retrying · last updated");
    notifyRwaLiveTradeActivity();
    expect(states.at(-1)?.status).toBe("retrying");
    const htmlResumed = renderToStaticMarkup(createElement(RwaBreakdownCard, circleCardProps));
    expect(htmlResumed).toContain("Retrying · last updated");
    expect(htmlResumed).not.toContain("Paused · idle 3 min");
    expect(fetchCount).toBe(atAlmostIdle);
    unsub();
  });

  test("resuming after a hidden tab keeps the remaining error backoff", async () => {
    const states: RwaLiveTradeState[] = [];
    const unsub = subscribeRwaLiveTrades("circle-internet-group", (state) => states.push(state));
    await flush();
    fetchImpl = async () => jsonResponse({ error: "rate limited" }, 429);
    jest.advanceTimersByTime(LIVE_TRADE_POLL_MS);
    await flush();
    expect(states.at(-1)?.status).toBe("retrying");
    const afterFail = fetchCount;
    jest.advanceTimersByTime(5_000);
    expect(fetchCount).toBe(afterFail);
    setRwaLiveTradeTabHidden(true);
    expect(states.at(-1)?.status).toBe("paused");
    expect(states.at(-1)?.pauseReason).toBe("hidden");
    const htmlPaused = renderToStaticMarkup(createElement(RwaBreakdownCard, circleCardProps));
    expect(htmlPaused).toContain("Paused · last updated");
    expect(htmlPaused).toContain("Paused · tab hidden");
    setRwaLiveTradeTabHidden(false);
    expect(states.at(-1)?.status).toBe("retrying");
    expect(states.at(-1)?.pauseReason).toBeNull();
    expect(fetchCount).toBe(afterFail);
    const htmlRetrying = renderToStaticMarkup(createElement(RwaBreakdownCard, circleCardProps));
    expect(htmlRetrying).toContain("Retrying · last updated");
    expect(htmlRetrying).not.toContain("Paused · tab hidden");
    jest.advanceTimersByTime(LIVE_TRADE_RETRY_MS[0] - 5_000 - 1);
    await flush();
    expect(fetchCount).toBe(afterFail);
    jest.advanceTimersByTime(1);
    await flush();
    expect(fetchCount).toBe(afterFail + 1);
    unsub();
  });

  test("out-of-order polls are stored newest-first and duplicate signatures collapse", async () => {
    fetchImpl = async () =>
      jsonResponse({
        ...livePayload,
        trades: [
          { ...livePayload.trades[0], txHash: "sig-mid", timestamp: "2026-12-05T12:00:04Z" },
          { ...livePayload.trades[0], txHash: "sig-new", timestamp: "2026-12-05T12:00:09Z" },
          { ...livePayload.trades[0], txHash: "sig-old", timestamp: "2026-12-05T12:00:01Z" },
          { ...livePayload.trades[0], txHash: "sig-mid", timestamp: "2026-12-05T12:00:04Z" },
        ],
      });
    const states: RwaLiveTradeState[] = [];
    const unsub = subscribeRwaLiveTrades("circle-internet-group", (state) => states.push(state));
    await flush();
    expect(states.at(-1)?.trades.map((row) => row.txHash)).toEqual(["sig-new", "sig-mid", "sig-old"]);
    const html = renderToStaticMarkup(createElement(RwaBreakdownCard, circleCardProps));
    expect(html.match(/<li /g)?.length).toBe(3);

    fetchImpl = async () =>
      jsonResponse({
        ...livePayload,
        trades: [
          { ...livePayload.trades[0], txHash: "sig-mid", timestamp: "2026-12-05T12:00:04Z" },
          { ...livePayload.trades[0], txHash: "sig-newest", timestamp: "2026-12-05T12:00:11Z" },
        ],
      });
    jest.advanceTimersByTime(LIVE_TRADE_POLL_MS);
    await flush();
    expect(states.at(-1)?.trades.map((row) => row.txHash)).toEqual([
      "sig-newest",
      "sig-new",
      "sig-mid",
      "sig-old",
    ]);
    unsub();
  });

  test("unsubscribe (unmount) clears the interval", async () => {
    const unsub = subscribeRwaLiveTrades("tesla", () => undefined);
    await flush();
    unsub();
    const atUnsub = fetchCount;
    jest.advanceTimersByTime(LIVE_TRADE_POLL_MS * 2);
    expect(fetchCount).toBe(atUnsub);
  });

  test("multiple subscribers for one asset share a single poll; extra assets are capped", async () => {
    const unsubA1 = subscribeRwaLiveTrades("circle-internet-group", () => undefined);
    const unsubA2 = subscribeRwaLiveTrades("circle-internet-group", () => undefined);
    await flush();
    expect(fetchCount).toBe(1);

    const unsubB = subscribeRwaLiveTrades("nvidia", () => undefined);
    await flush();
    expect(fetchCount).toBe(2);

    const capped: RwaLiveTradeState[] = [];
    const unsubC = subscribeRwaLiveTrades("tesla", (state) => capped.push(state));
    expect(capped.at(-1)?.pauseReason).toBe("rate_cap");
    expect(fetchCount).toBe(2);
    expect(MAX_LIVE_TRADE_ASSETS).toBe(2);

    unsubA1();
    unsubA2();
    await flush();
    expect(capped.at(-1)?.pauseReason).not.toBe("rate_cap");
    expect(fetchCount).toBe(3);
    unsubB();
    unsubC();
  });

  test("a saved-sample 200 with no mint idles empty instead of retrying", async () => {
    fetchImpl = async () =>
      jsonResponse({
        ok: true,
        assetId: "tesla",
        solanaMint: null,
        trades: [],
        note: "Live trade tape needs a server CoinGecko key. This sample has no saved trades.",
        dataFreshness: "saved_sample",
        tokenListFreshness: "saved_sample",
      });
    const states: RwaLiveTradeState[] = [];
    const unsub = subscribeRwaLiveTrades("tesla", (state) => states.push(state));
    await flush();
    expect(states.at(-1)?.status).toBe("empty");
    expect(states.at(-1)?.lastPollLive).toBe(false);
    expect(states.at(-1)?.dataFreshness).toBe("saved_sample");
    expect(states.at(-1)?.note).toContain("Live trade tape needs a server CoinGecko key");
    expect(states.at(-1)?.note).toContain("This sample has no saved trades");
    const afterEmpty = fetchCount;
    jest.advanceTimersByTime(LIVE_TRADE_RETRY_MS[0] + LIVE_TRADE_POLL_MS);
    await flush();
    expect(fetchCount).toBe(afterEmpty);
    const html = renderToStaticMarkup(
      createElement(RwaBreakdownCard, {
        assetId: "tesla",
        name: "Tesla",
        symbol: "TSLA",
        priceUsd: 356.2,
        change24hPct: 4.82,
        totalMarketCapUsd: 1,
        issuerCount: 2,
        solanaIssuerCount: 1,
        topIssuers: [{ issuer: "xStocks", symbol: "TSLAX", marketCapUsd: 1, hasSolanaMint: true }],
        nyseRegularPct: 0,
        nyseOffHoursPct: 0,
        attribution: "Data by CoinGecko API · saved sample",
      }),
    );
    expect(html).toContain("Live trade tape needs a server CoinGecko key. This sample has no saved trades.");
    expect(html).toContain("Saved sample, not live");
    expect(html).toContain("Data by CoinGecko API");
    expect(html).not.toContain("no Solana mint to poll");
    expect(html).not.toContain("No live CoinGecko Solana token list");
    expect(html).not.toMatch(/Data by CoinGecko APIno /);
    expect(html).not.toContain("Retrying · last updated");
    expect(html).not.toContain("Waiting for CoinGecko trades");
    expect(html).not.toContain("Live Solana tape");
    unsub();
  });

  test("an asset with no Solana mint stops polling and keeps a friendly empty state", async () => {
    fetchImpl = async () =>
      jsonResponse({
        ok: true,
        assetId: "gold",
        solanaMint: null,
        trades: [],
        note: "No Solana-minted issuer token available for this RWA",
        dataFreshness: "live",
        tokenListFreshness: "live",
      });
    const states: RwaLiveTradeState[] = [];
    const unsub = subscribeRwaLiveTrades("gold", (state) => states.push(state));
    await flush();
    expect(states.at(-1)?.status).toBe("empty");
    expect(states.at(-1)?.note).toContain("No Solana-minted issuer token");
    const afterEmpty = fetchCount;
    jest.advanceTimersByTime(LIVE_TRADE_POLL_MS * 2);
    expect(fetchCount).toBe(afterEmpty);
    unsub();
  });

  test("a 503 without a mint backs off and labels the tape as retrying, not live", async () => {
    fetchImpl = async () =>
      jsonResponse(
        {
          ok: false,
          error: "Live trade data temporarily unavailable",
          dataFreshness: "saved_sample",
        },
        503,
      );
    const states: RwaLiveTradeState[] = [];
    const unsub = subscribeRwaLiveTrades("circle-internet-group", (state) => states.push(state));
    await flush();
    expect(states.at(-1)?.status).toBe("retrying");
    expect(states.at(-1)?.lastPollLive).toBe(false);
    expect(states.at(-1)?.dataFreshness).toBe("saved_sample");
    const html = renderToStaticMarkup(
      createElement(RwaBreakdownCard, {
        assetId: "circle-internet-group",
        name: "Circle",
        symbol: "CRCL",
        priceUsd: 142.85,
        change24hPct: 1.2,
        totalMarketCapUsd: 1,
        issuerCount: 1,
        solanaIssuerCount: 1,
        topIssuers: [{ issuer: "xStocks", symbol: "CRCLX", marketCapUsd: 1, hasSolanaMint: true }],
        nyseRegularPct: 0,
        nyseOffHoursPct: 0,
        attribution: "Data by CoinGecko API",
      }),
    );
    expect(html).toContain("Retrying · last updated");
    expect(html).not.toContain("Live Solana tape");
    expect(html).toContain("data-live=\"false\"");
    jest.advanceTimersByTime(LIVE_TRADE_POLL_MS);
    await flush();
    expect(fetchCount).toBe(1);
    jest.advanceTimersByTime(LIVE_TRADE_RETRY_MS[0] - LIVE_TRADE_POLL_MS);
    await flush();
    expect(fetchCount).toBe(2);
    unsub();
  });

  test("unavailable upstream is labelled as a saved sample and backs off", async () => {
    fetchImpl = async () =>
      jsonResponse({
        ok: true,
        assetId: "circle-internet-group",
        solanaMint: LIVE_CRCLX_MINT,
        trades: livePayload.trades,
        dataFreshness: "saved_sample",
      });
    const states: RwaLiveTradeState[] = [];
    const unsub = subscribeRwaLiveTrades("circle-internet-group", (state) => states.push(state));
    await flush();
    expect(states.at(-1)?.dataFreshness).toBe("saved_sample");
    expect(states.at(-1)?.status).toBe("retrying");
    expect(states.at(-1)?.lastPollLive).toBe(false);
    expect(states.at(-1)?.trades).toHaveLength(1);
    const afterSample = fetchCount;
    jest.advanceTimersByTime(LIVE_TRADE_POLL_MS);
    await flush();
    expect(fetchCount).toBe(afterSample);
    jest.advanceTimersByTime(LIVE_TRADE_RETRY_MS[0] - LIVE_TRADE_POLL_MS);
    await flush();
    expect(fetchCount).toBe(afterSample + 1);
    unsub();
  });

  test("RwaBreakdownCard skips polling when the asset has no Solana issuer and shows a friendly empty tape", () => {
    const html = renderToStaticMarkup(
      createElement(RwaBreakdownCard, {
        assetId: "gold",
        name: "Gold",
        symbol: "XAU",
        priceUsd: 2648,
        change24hPct: 0.4,
        totalMarketCapUsd: 1,
        issuerCount: 2,
        solanaIssuerCount: 0,
        topIssuers: [{ issuer: "Tether", symbol: "XAUT", marketCapUsd: 1, hasSolanaMint: false }],
        nyseRegularPct: 0,
        nyseOffHoursPct: 0,
        attribution: "Data by CoinGecko API",
      }),
    );
    expect(html).toContain("rwa-live-tape");
    expect(html).toContain("No Solana-minted issuer token");
    expect(html).toContain("Data by CoinGecko API");
    expect(html).toContain(" · no Solana mint to poll");
    expect(html).not.toMatch(/Data by CoinGecko APIno /);
    expect(html).not.toContain("Live Solana tape");
    expect(html).not.toContain("Live Solana trade tape");
    expect(fetchCount).toBe(0);
  });

  test("a failed poll keeps trades but drops the live label", async () => {
    const states: RwaLiveTradeState[] = [];
    const unsub = subscribeRwaLiveTrades("circle-internet-group", (state) => states.push(state));
    await flush();
    expect(states.at(-1)?.lastPollLive).toBe(true);
    expect(states.at(-1)?.trades).toHaveLength(1);
    const updatedAt = states.at(-1)?.lastUpdatedAt;
    expect(updatedAt).toBeTruthy();

    fetchImpl = async () => jsonResponse({ error: "rate limited" }, 429);
    jest.advanceTimersByTime(LIVE_TRADE_POLL_MS);
    await flush();
    expect(states.at(-1)?.trades).toHaveLength(1);
    expect(states.at(-1)?.status).toBe("retrying");
    expect(states.at(-1)?.lastPollLive).toBe(false);
    expect(states.at(-1)?.lastUpdatedAt).toBe(updatedAt);
    expect(states.at(-1)?.dataFreshness).not.toBe("live");
    unsub();
  });

  test("the card says live only after a live poll, labels partly_saved, and shows last-updated when paused", async () => {
    const circleProps = {
      assetId: "circle-internet-group",
      name: "Circle",
      symbol: "CRCL",
      priceUsd: 142.85,
      change24hPct: 1.2,
      totalMarketCapUsd: 1,
      issuerCount: 1,
      solanaIssuerCount: 1,
      topIssuers: [{ issuer: "xStocks", symbol: "CRCLX", marketCapUsd: 1, hasSolanaMint: true }],
      nyseRegularPct: 0,
      nyseOffHoursPct: 0,
      attribution: "Data by CoinGecko API",
    };

    const unsub = subscribeRwaLiveTrades("circle-internet-group", () => undefined);
    await flush();
    const liveHtml = renderToStaticMarkup(createElement(RwaBreakdownCard, circleProps));
    expect(liveHtml).toContain("Live Solana tape");
    expect(liveHtml).toContain("data-live=\"true\"");

    fetchImpl = async () => jsonResponse({ error: "rate limited" }, 429);
    jest.advanceTimersByTime(LIVE_TRADE_POLL_MS);
    await flush();
    const retryHtml = renderToStaticMarkup(createElement(RwaBreakdownCard, circleProps));
    expect(retryHtml).toContain("Retrying · last updated");
    expect(retryHtml).not.toContain("Live Solana tape");
    expect(retryHtml).toContain("data-live=\"false\"");
    unsub();
    resetRwaLiveTradePoller();

    fetchImpl = async () =>
      jsonResponse({
        ...livePayload,
        dataFreshness: "partly_saved",
      });
    const unsubPartly = subscribeRwaLiveTrades("circle-internet-group", () => undefined);
    await flush();
    const partlyHtml = renderToStaticMarkup(createElement(RwaBreakdownCard, circleProps));
    expect(partlyHtml).toContain("Partly saved");
    expect(partlyHtml).not.toContain("Live Solana tape");
    expect(partlyHtml).toContain("rwa-live-tape-partly-saved");
    unsubPartly();
  });

  test("a hidden tab drops the live heading and shows Paused · last updated", async () => {
    const circleProps = {
      assetId: "circle-internet-group",
      name: "Circle",
      symbol: "CRCL",
      priceUsd: 142.85,
      change24hPct: 1.2,
      totalMarketCapUsd: 1,
      issuerCount: 1,
      solanaIssuerCount: 1,
      topIssuers: [{ issuer: "xStocks", symbol: "CRCLX", marketCapUsd: 1, hasSolanaMint: true }],
      nyseRegularPct: 0,
      nyseOffHoursPct: 0,
      attribution: "Data by CoinGecko API",
    };
    const unsub = subscribeRwaLiveTrades("circle-internet-group", () => undefined);
    await flush();
    setRwaLiveTradeTabHidden(true);
    const html = renderToStaticMarkup(createElement(RwaBreakdownCard, circleProps));
    expect(html).toContain("Paused · last updated");
    expect(html).not.toContain("Live Solana tape");
    expect(html).toContain("data-live=\"false\"");
    expect(html).toContain("data-visible-rows=\"" + LIVE_TRADE_TAPE_ROWS + "\"");
    expect(html).toContain("last 30 days, cumulative");
    expect(LIVE_TRADE_TAPE_ROWS).toBe(6);
    unsub();
  });

  test("a transient non-live poll with a null mint keeps trades and retries", async () => {
    const states: RwaLiveTradeState[] = [];
    const unsub = subscribeRwaLiveTrades("circle-internet-group", (state) => states.push(state));
    await flush();
    expect(states.at(-1)?.trades).toHaveLength(1);
    expect(states.at(-1)?.solanaMint).toBe(LIVE_CRCLX_MINT);

    fetchImpl = async () =>
      jsonResponse({
        ok: true,
        assetId: "circle-internet-group",
        solanaMint: null,
        trades: [],
        note: "Live trade tape needs a server CoinGecko key. This sample has no saved trades.",
        dataFreshness: "saved_sample",
        tokenListFreshness: "saved_sample",
      });
    jest.advanceTimersByTime(LIVE_TRADE_POLL_MS);
    await flush();
    expect(states.at(-1)?.status).toBe("retrying");
    expect(states.at(-1)?.lastPollLive).toBe(false);
    expect(states.at(-1)?.trades).toHaveLength(1);
    expect(states.at(-1)?.solanaMint).toBe(LIVE_CRCLX_MINT);
    const afterTransient = fetchCount;
    jest.advanceTimersByTime(LIVE_TRADE_POLL_MS);
    expect(fetchCount).toBe(afterTransient);
    jest.advanceTimersByTime(LIVE_TRADE_RETRY_MS[0] - LIVE_TRADE_POLL_MS);
    await flush();
    expect(fetchCount).toBe(afterTransient + 1);
    unsub();
  });

  test("saved market-cap ranking is labelled on the mint line", async () => {
    fetchImpl = async () =>
      jsonResponse({
        ...livePayload,
        rankedBySavedMarketCaps: true,
      });
    const unsub = subscribeRwaLiveTrades("circle-internet-group", () => undefined);
    await flush();
    const html = renderToStaticMarkup(
      createElement(RwaBreakdownCard, {
        assetId: "circle-internet-group",
        name: "Circle",
        symbol: "CRCL",
        priceUsd: 142.85,
        change24hPct: 1.2,
        totalMarketCapUsd: 1,
        issuerCount: 1,
        solanaIssuerCount: 1,
        topIssuers: [{ issuer: "xStocks", symbol: "CRCLX", marketCapUsd: 1, hasSolanaMint: true }],
        nyseRegularPct: 0,
        nyseOffHoursPct: 0,
        attribution: "Data by CoinGecko API",
      }),
    );
    expect(html).toContain("ranked by saved market caps");
    expect(html).toContain("Solana tape · ranked by saved market caps");
    expect(html).not.toContain("Live Solana tape");
    expect(html).not.toContain("highest-market-cap");
    unsub();
  });

  test("a hung poll times out and retries instead of keeping Live on stale rows", async () => {
    const states: RwaLiveTradeState[] = [];
    const unsub = subscribeRwaLiveTrades("circle-internet-group", (state) => states.push(state));
    await flush();
    expect(states.at(-1)?.lastPollLive).toBe(true);
    expect(states.at(-1)?.status).toBe("polling");

    fetchImpl = (_input, init) =>
      new Promise((_, reject) => {
        const signal = init?.signal;
        const abort = () => {
          const err = new Error("The operation was aborted.");
          err.name = "AbortError";
          reject(err);
        };
        if (!signal) return;
        if (signal.aborted) {
          abort();
          return;
        }
        signal.addEventListener("abort", abort, { once: true });
      });

    jest.advanceTimersByTime(LIVE_TRADE_POLL_MS);
    await flush();
    expect(states.at(-1)?.lastPollLive).toBe(true);
    expect(states.at(-1)?.status).toBe("polling");

    jest.advanceTimersByTime(LIVE_TRADE_FETCH_TIMEOUT_MS);
    await flush();
    expect(states.at(-1)?.status).toBe("retrying");
    expect(states.at(-1)?.lastPollLive).toBe(false);
    expect(states.at(-1)?.trades).toHaveLength(1);
    const html = renderToStaticMarkup(
      createElement(RwaBreakdownCard, {
        assetId: "circle-internet-group",
        name: "Circle",
        symbol: "CRCL",
        priceUsd: 142.85,
        change24hPct: 1.2,
        totalMarketCapUsd: 1,
        issuerCount: 1,
        solanaIssuerCount: 1,
        topIssuers: [{ issuer: "xStocks", symbol: "CRCLX", marketCapUsd: 1, hasSolanaMint: true }],
        nyseRegularPct: 0,
        nyseOffHoursPct: 0,
        attribution: "Data by CoinGecko API",
      }),
    );
    expect(html).toContain("Retrying · last updated");
    expect(html).toContain("retrying · pauses when this tab is hidden or idle 3 min");
    expect(html).not.toContain("Live Solana tape");
    expect(html).not.toContain(">5s poll");
    unsub();
  });

  test("the tape lists six rows by default and offers show more", async () => {
    fetchImpl = async () =>
      jsonResponse({
        ...livePayload,
        trades: Array.from({ length: 8 }, (_, index) => ({
          ...livePayload.trades[0],
          txHash: `trade-${index}-${"1".repeat(48)}`,
        })),
      });
    const unsub = subscribeRwaLiveTrades("circle-internet-group", () => undefined);
    await flush();
    const html = renderToStaticMarkup(
      createElement(RwaBreakdownCard, {
        assetId: "circle-internet-group",
        name: "Circle",
        symbol: "CRCL",
        priceUsd: 142.85,
        change24hPct: 1.2,
        totalMarketCapUsd: 1,
        issuerCount: 1,
        solanaIssuerCount: 1,
        topIssuers: [{ issuer: "xStocks", symbol: "CRCLX", marketCapUsd: 1, hasSolanaMint: true }],
        nyseRegularPct: 0,
        nyseOffHoursPct: 0,
        attribution: "Data by CoinGecko API",
      }),
    );
    expect(html.match(/<li /g)?.length).toBe(LIVE_TRADE_TAPE_ROWS);
    expect(html).toContain("Show more (2)");
    unsub();
  });

  test("retrying assets occupy the two-asset cap", async () => {
    fetchImpl = async () => jsonResponse({ error: "rate limited" }, 429);
    const unsubA = subscribeRwaLiveTrades("circle-internet-group", () => undefined);
    const unsubB = subscribeRwaLiveTrades("nvidia", () => undefined);
    await flush();
    expect(fetchCount).toBe(2);
    const capped: RwaLiveTradeState[] = [];
    const unsubC = subscribeRwaLiveTrades("tesla", (state) => capped.push(state));
    expect(capped.at(-1)?.pauseReason).toBe("rate_cap");
    expect(fetchCount).toBe(2);
    jest.advanceTimersByTime(LIVE_TRADE_RETRY_MS[0]);
    await flush();
    expect(fetchCount).toBe(4);
    expect(capped.at(-1)?.pauseReason).toBe("rate_cap");
    unsubA();
    unsubB();
    unsubC();
  });

  test("mousemove does not re-emit an unchanged rate-cap pause", async () => {
    const unsubA = subscribeRwaLiveTrades("circle-internet-group", () => undefined);
    const unsubB = subscribeRwaLiveTrades("nvidia", () => undefined);
    await flush();
    const capped: RwaLiveTradeState[] = [];
    const unsubC = subscribeRwaLiveTrades("tesla", (state) => capped.push(state));
    expect(capped.at(-1)?.pauseReason).toBe("rate_cap");
    const n = capped.length;
    notifyRwaLiveTradeActivity();
    notifyRwaLiveTradeActivity();
    notifyRwaLiveTradeActivity();
    expect(capped.length).toBe(n);
    unsubA();
    unsubB();
    unsubC();
  });

  test("an in-flight poll that finishes after the tab hides is dropped as paused", async () => {
    let resolveFetch: ((value: ReturnType<typeof jsonResponse>) => void) | undefined;
    fetchImpl = () =>
      new Promise((resolve) => {
        resolveFetch = resolve;
      });
    const states: RwaLiveTradeState[] = [];
    const unsub = subscribeRwaLiveTrades("circle-internet-group", (state) => states.push(state));
    expect(fetchCount).toBe(1);
    setRwaLiveTradeTabHidden(true);
    expect(states.at(-1)?.status).toBe("paused");
    expect(states.at(-1)?.pauseReason).toBe("hidden");
    expect(states.at(-1)?.lastPollLive).toBe(false);
    resolveFetch?.(jsonResponse(livePayload));
    await flush();
    expect(states.at(-1)?.status).toBe("paused");
    expect(states.at(-1)?.pauseReason).toBe("hidden");
    expect(states.at(-1)?.lastPollLive).toBe(false);
    expect(states.at(-1)?.trades).toHaveLength(0);
    const html = renderToStaticMarkup(
      createElement(RwaBreakdownCard, {
        assetId: "circle-internet-group",
        name: "Circle",
        symbol: "CRCL",
        priceUsd: 142.85,
        change24hPct: 1.2,
        totalMarketCapUsd: 1,
        issuerCount: 1,
        solanaIssuerCount: 1,
        topIssuers: [{ issuer: "xStocks", symbol: "CRCLX", marketCapUsd: 1, hasSolanaMint: true }],
        nyseRegularPct: 0,
        nyseOffHoursPct: 0,
        attribution: "Data by CoinGecko API",
      }),
    );
    expect(html).toContain("Paused · last updated");
    expect(html).not.toContain("Live Solana tape");
    expect(html).toContain("data-live=\"false\"");
    unsub();
  });
});
