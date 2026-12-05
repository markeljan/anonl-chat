import { afterEach, describe, expect, it, mock, spyOn } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { USDC_SOLANA_MINT, WRAPPED_SOL_MINT } from "@/contracts/solana";
import type { BlinkSwapCardProps } from "@/contracts/cards";

mock.module("server-only", () => ({}));

const { markBlinkOutput, readBlinkOutput } = await import("./blink-quote");
const { SEED_QUOTE_CLIENT_TIMEOUT_MS, SEED_QUOTE_SERVER_BUDGET_MS, SEED_SWAP_CARD_ID, acceptSeedQuote, requestSeedQuote, seedSampleEstimate, wantsSeedLiveQuote } = await import("./seed-swap");
const { SEED_QUOTE_TTL_MS, fetchSeedSwapQuote, resetSeedQuoteCache } = await import("./seed-swap-quote");
const { SOL_SAMPLE_USD, SWAP_ASSETS } = await import("./swap-assets");
const { BlinkSwapCard } = await import("@/components/cards/BlinkSwapCard");
const { formatTradeTime } = await import("@/components/cards/RwaBreakdownCard");

const seed: BlinkSwapCardProps = {
  cardId: SEED_SWAP_CARD_ID,
  title: "Swap SOL -> USDC via Jupiter Blink",
  inputMint: WRAPPED_SOL_MINT,
  outputMint: USDC_SOLANA_MINT,
  inputSymbol: "SOL",
  outputSymbol: "USDC",
  suggestedAmount: 0.5,
  estimatedOutUi: seedSampleEstimate(200),
  priceImpactPct: 0.05,
  feeBps: 200,
  protocolBps: 100,
  creatorBps: 50,
  alphaBps: 50,
  creatorHandle: "anon#7741",
  contextSources: [],
  blinkUrl: "/api/actions/swap",
  referralApplied: false,
};

describe("seeded swap card sample", () => {
  it("derives the saved sample from SOL's saved price, net of the fee, and labels it as a sample", () => {
    expect(SWAP_ASSETS.SOL.fallbackUsd).toBe(SOL_SAMPLE_USD);
    expect(seedSampleEstimate(200)).toBe("27.24 USDC · Saved-sample estimate · not a quote");
    expect(seedSampleEstimate(180)).toBe("27.30 USDC · Saved-sample estimate · not a quote");
    expect(readBlinkOutput(seed)).toMatchObject({ output: "27.24 USDC", origin: "sample", originLabel: "Saved sample · not a live quote" });
  });

  it("renders as the labelled sample before any live quote (server render, keyless)", () => {
    const html = renderToStaticMarkup(createElement(BlinkSwapCard, seed));
    expect(html).toContain("27.24 USDC");
    expect(html).toContain("Saved-sample estimate · not a quote");
    expect(html).toContain("Saved sample · not a live quote");
    expect(html).not.toContain("Live Jupiter quote");
  });
});

describe("which cards ask for a live quote", () => {
  it("only the untouched seeded SOL→USDC sample card", () => {
    expect(wantsSeedLiveQuote(seed)).toBe(true);
    expect(wantsSeedLiveQuote({ ...seed, feeBps: 180, estimatedOutUi: seedSampleEstimate(180) })).toBe(true);
    expect(wantsSeedLiveQuote({ ...seed, cardId: "blink-sol-usdc-123" })).toBe(false);
    expect(wantsSeedLiveQuote({ ...seed, suggestedAmount: 1 })).toBe(false);
    expect(wantsSeedLiveQuote({ ...seed, feeBps: 300 })).toBe(false);
    expect(wantsSeedLiveQuote({ ...seed, outputMint: WRAPPED_SOL_MINT })).toBe(false);
    expect(wantsSeedLiveQuote({ ...seed, estimatedOutUi: markBlinkOutput("27.10 USDC", "jupiter") })).toBe(false);
    expect(wantsSeedLiveQuote({ ...seed, estimatedOutUi: "27.10 USDC" })).toBe(false);
  });
});

describe("accepting a seed quote", () => {
  it("accepts only a live Jupiter-marked amount, so the source line and pill switch together", () => {
    const live = markBlinkOutput("27.25 USDC", "jupiter");
    const accepted = acceptSeedQuote(seed, { live: true, estimatedOutUi: live, priceImpactPct: 0.0001 });
    expect(accepted).toEqual({ estimatedOutUi: live, priceImpactPct: 0.0001 });
    const shown = readBlinkOutput({ ...seed, ...accepted! });
    expect(shown).toMatchObject({ output: "27.25 USDC", label: "Live Jupiter quote at card creation", origin: "jupiter_live", originLabel: "Live quote from Jupiter · not CoinGecko data" });
    const html = renderToStaticMarkup(createElement(BlinkSwapCard, { ...seed, ...accepted! }));
    expect(html).toContain("Live quote from Jupiter · not CoinGecko data");
    expect(html).not.toContain("Saved-sample estimate");
  });

  it("rejects anything else, keeping the sample", () => {
    expect(acceptSeedQuote(seed, null)).toBeNull();
    expect(acceptSeedQuote(seed, { live: false })).toBeNull();
    expect(acceptSeedQuote(seed, { live: true, estimatedOutUi: seedSampleEstimate(200) })).toBeNull();
    expect(acceptSeedQuote(seed, { live: true, estimatedOutUi: "27.25 USDC" })).toBeNull();
    expect(acceptSeedQuote(seed, { live: true, estimatedOutUi: markBlinkOutput("lots USDC", "jupiter") })).toBeNull();
    expect(acceptSeedQuote(seed, { live: true, estimatedOutUi: "9".repeat(200) })).toBeNull();
    expect(acceptSeedQuote(seed, { live: true, estimatedOutUi: markBlinkOutput("27.25 USDC", "jupiter"), priceImpactPct: 7 })).toEqual({
      estimatedOutUi: markBlinkOutput("27.25 USDC", "jupiter"),
      priceImpactPct: 0,
    });
  });
});

describe("seed quote fetch", () => {
  it("calls Jupiter at most once per fee tier per TTL, and reports live: false on failure", async () => {
    resetSeedQuoteCache();
    const calls: Array<{ feeBps: number; inBaseUnits: bigint }> = [];
    const quote = (async (req: { feeBps: number; inBaseUnits: bigint }) => {
      calls.push(req);
      return { estimatedOutUi: markBlinkOutput("27.25 USDC", "jupiter"), priceImpactPct: 0 };
    }) as unknown as Parameters<typeof fetchSeedSwapQuote>[2];
    const t = 1_000_000;
    const all = await Promise.all([fetchSeedSwapQuote(200, t, quote), fetchSeedSwapQuote(200, t + 1, quote), fetchSeedSwapQuote(200, t + SEED_QUOTE_TTL_MS - 1, quote)]);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ feeBps: 200, inBaseUnits: 500_000_000n });
    expect(all.every((r) => r.live && r.estimatedOutUi === markBlinkOutput("27.25 USDC", "jupiter"))).toBe(true);
    await fetchSeedSwapQuote(180, t, quote);
    expect(calls).toHaveLength(2);
    await fetchSeedSwapQuote(200, t + SEED_QUOTE_TTL_MS, quote);
    expect(calls).toHaveLength(3);

    resetSeedQuoteCache();
    const none = (async () => null) as unknown as Parameters<typeof fetchSeedSwapQuote>[2];
    expect(await fetchSeedSwapQuote(200, t, none)).toEqual({ live: false });
    resetSeedQuoteCache();
    const boom = (async () => {
      throw new Error("timeout");
    }) as unknown as Parameters<typeof fetchSeedSwapQuote>[2];
    expect(await fetchSeedSwapQuote(200, t, boom)).toEqual({ live: false });
    resetSeedQuoteCache();
  });

  it("the route refuses fee tiers the seeded card does not use", async () => {
    const { GET } = await import("@/app/api/quote/seed/route");
    const { NextRequest } = await import("next/server");
    const res = await GET(new NextRequest("http://localhost/api/quote/seed?feeBps=999"));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ live: false, error: "unsupported_fee" });
  });
});

describe("seed quote route with Jupiter out of reach (real liveJupiterEstimate, network mocked)", () => {
  const savedV1 = process.env.JUPITER_V1_URL;
  afterEach(() => {
    mock.restore();
    resetSeedQuoteCache();
    if (savedV1 === undefined) delete process.env.JUPITER_V1_URL;
    else process.env.JUPITER_V1_URL = savedV1;
  });

  async function seedRoute() {
    const { GET } = await import("@/app/api/quote/seed/route");
    const { NextRequest } = await import("next/server");
    const started = performance.now();
    const res = await GET(new NextRequest("http://localhost/api/quote/seed?feeBps=200"));
    return { res, ms: performance.now() - started };
  }

  function network(answer: (url: URL, signal?: AbortSignal | null) => Promise<Response>) {
    const hosts: string[] = [];
    spyOn(globalThis, "fetch").mockImplementation(Object.assign(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = new URL(input instanceof Request ? input.url : input);
        hosts.push(url.origin);
        return answer(url, init?.signal);
      }, { preconnect: globalThis.fetch.preconnect },
    ));
    return hosts;
  }

  it("answers live: false at once when every host refuses the connection", async () => {
    resetSeedQuoteCache();
    const hosts = network(async () => {
      throw new TypeError("fetch failed", { cause: { code: "ECONNREFUSED" } });
    });
    const { res, ms } = await seedRoute();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ live: false });
    expect(hosts).toEqual(["https://lite-api.jup.ag", "https://api.jup.ag"]);
    expect(ms).toBeLessThan(500);
  });

  it("gives up within the 2.5 s seed budget when Jupiter never answers, however many hosts there are", async () => {
    process.env.JUPITER_V1_URL = "http://127.0.0.1:9/swap/v1";
    resetSeedQuoteCache();
    // A host that accepts the request and never answers: only the abort signal ends it.
    const hosts = network((_url, signal) => new Promise<Response>((_resolve, reject) => {
      signal?.addEventListener("abort", () => reject(signal.reason), { once: true });
    }));
    const { res, ms } = await seedRoute();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ live: false });
    expect(hosts[0]).toBe("http://127.0.0.1:9");
    expect(ms).toBeGreaterThanOrEqual(2_400);
    expect(ms).toBeLessThan(3_000);
  }, 10_000);
});

describe("seed quote request from the browser", () => {
  // A server that accepts the request and never answers: only the abort signal ends it.
  const stalled = Object.assign(
    (_input: RequestInfo | URL, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(init.signal!.reason), { once: true });
    }),
    { preconnect: globalThis.fetch.preconnect },
  ) as typeof fetch;

  it("waits longer than the server's 2.5 s Jupiter budget, so a late server quote is not thrown away", () => {
    expect(SEED_QUOTE_SERVER_BUDGET_MS).toBe(2_500);
    expect(SEED_QUOTE_CLIENT_TIMEOUT_MS).toBe(4_000);
    expect(SEED_QUOTE_CLIENT_TIMEOUT_MS).toBeGreaterThan(SEED_QUOTE_SERVER_BUDGET_MS + 1_000);
  });

  it("gives up after 4 s by default and resolves null, so the card keeps its sample", async () => {
    const started = performance.now();
    expect(await requestSeedQuote(200, new AbortController().signal, stalled)).toBeNull();
    const ms = performance.now() - started;
    expect(ms).toBeGreaterThanOrEqual(3_900);
    expect(ms).toBeLessThan(4_500);
  }, 10_000);

  it("a server answer at 3 s (inside the client wait) still arrives", async () => {
    const late = Object.assign(
      (_input: RequestInfo | URL, init?: RequestInit) => new Promise<Response>((resolve, reject) => {
        const t = setTimeout(() => resolve(Response.json({ live: false, late: true })), 3_000);
        init?.signal?.addEventListener("abort", () => { clearTimeout(t); reject(init.signal!.reason); }, { once: true });
      }),
      { preconnect: globalThis.fetch.preconnect },
    ) as typeof fetch;
    expect(await requestSeedQuote(200, new AbortController().signal, late)).toEqual({ live: false, late: true });
  }, 10_000);

  it("works without AbortSignal.any or AbortSignal.timeout (Safari before 17.4)", async () => {
    const any = Object.getOwnPropertyDescriptor(AbortSignal, "any");
    const timeout = Object.getOwnPropertyDescriptor(AbortSignal, "timeout");
    Object.defineProperty(AbortSignal, "any", { value: undefined, configurable: true, writable: true });
    Object.defineProperty(AbortSignal, "timeout", { value: undefined, configurable: true, writable: true });
    try {
      const ok = Object.assign(async () => Response.json({ live: false }), { preconnect: globalThis.fetch.preconnect }) as typeof fetch;
      expect(await requestSeedQuote(200, new AbortController().signal, ok)).toEqual({ live: false });
      expect(await requestSeedQuote(200, new AbortController().signal, stalled, 50)).toBeNull();
    } finally {
      if (any) Object.defineProperty(AbortSignal, "any", any);
      if (timeout) Object.defineProperty(AbortSignal, "timeout", timeout);
    }
  });

  it("a caller abort ends the request and clears its timer", async () => {
    const setSpy = spyOn(globalThis, "setTimeout");
    const clearSpy = spyOn(globalThis, "clearTimeout");
    try {
      const controller = new AbortController();
      const pending = requestSeedQuote(200, controller.signal, stalled);
      expect(setSpy).toHaveBeenCalledTimes(1);
      const timer = setSpy.mock.results[0].value;
      controller.abort();
      expect(await pending).toBeNull();
      expect(clearSpy).toHaveBeenCalledWith(timer);
    } finally {
      setSpy.mockRestore();
      clearSpy.mockRestore();
    }
  });

  it("an already-aborted caller signal returns null without a request", async () => {
    let calls = 0;
    const counted = Object.assign(async () => { calls += 1; return Response.json({}); }, { preconnect: globalThis.fetch.preconnect }) as typeof fetch;
    const controller = new AbortController();
    controller.abort();
    expect(await requestSeedQuote(200, controller.signal, counted)).toBeNull();
    expect(calls).toBe(0);
  });

  it("stops at once when the card unmounts (caller abort)", async () => {
    const controller = new AbortController();
    const pending = requestSeedQuote(200, controller.signal, stalled);
    controller.abort();
    expect(await pending).toBeNull();
  });

  it("returns the body on success and null on an error status or network failure", async () => {
    const urls: string[] = [];
    const ok = Object.assign(async (input: RequestInfo | URL) => {
      urls.push(String(input));
      return Response.json({ live: false });
    }, { preconnect: globalThis.fetch.preconnect }) as typeof fetch;
    expect(await requestSeedQuote(180, new AbortController().signal, ok)).toEqual({ live: false });
    expect(urls).toEqual(["/api/quote/seed?feeBps=180"]);
    const err = Object.assign(async () => Response.json({}, { status: 500 }), { preconnect: globalThis.fetch.preconnect }) as typeof fetch;
    expect(await requestSeedQuote(200, new AbortController().signal, err)).toBeNull();
    const down = Object.assign(async () => { throw new TypeError("fetch failed"); }, { preconnect: globalThis.fetch.preconnect }) as typeof fetch;
    expect(await requestSeedQuote(200, new AbortController().signal, down)).toBeNull();
  });
});

describe("RWA tape times", () => {
  it("are UTC with a UTC label, not the viewer's local wall clock", () => {
    expect(formatTradeTime("2026-12-05T17:04:04Z")).toBe("17:04:04 UTC");
    expect(formatTradeTime("2026-12-05T12:04:04-05:00")).toBe("17:04:04 UTC");
    expect(formatTradeTime("")).toBe("—");
  });
});
