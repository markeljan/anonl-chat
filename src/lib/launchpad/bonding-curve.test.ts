import { afterAll, describe, expect, mock, test } from "bun:test";
import { rm } from "node:fs/promises";
import path from "node:path";
import { NextRequest } from "next/server";
import { ANONL_CREDIT_SCHEDULE, TokenLaunchSpecSchema } from "@/contracts";
import {
  FLAGSHIP_ANONL_TOKENOMICS,
  QUOTE_ASSET_CONFIGS,
  computeCurveProgress,
  computeFeeSplitBaseUnits,
  computeLaunchQuote,
  computeTransferFeeBps,
  type LaunchQuoteAsset,
} from "./bonding-curve";

mock.module("server-only", () => ({}));
const { GET: launchpadGet, POST: launchpadPost } = await import("@/app/api/launchpad/route");
const { CreateLaunchInputSchema, createLaunch, listLaunches } = await import("./store");

describe("Bonding curve price progression", () => {
  test("spot price and virtual market cap increase strictly across consecutive buys", () => {
    const pairs: LaunchQuoteAsset[] = [
      "SOL",
      "USDC",
      "CRCL",
      "NVDA",
      "SPY",
      "ANONL",
    ];

    for (const pair of pairs) {
      const cfg = QUOTE_ASSET_CONFIGS[pair];
      const clipSize = Number((1000 / cfg.referencePriceUsd).toFixed(4));

      const firstBuy = computeLaunchQuote({
        quoteAsset: pair,
        amountUi: clipSize,
        side: "buy",
        currentQuoteRaisedUi: 0,
        transferFeeBps: 200,
      });

      expect(firstBuy.spotPriceAfterQuote).toBeGreaterThan(
        firstBuy.spotPriceBeforeQuote,
      );
      expect(firstBuy.virtualMarketCapAfterUsd).toBeGreaterThan(
        firstBuy.virtualMarketCapBeforeUsd,
      );
      expect(firstBuy.priceImpactPct).toBeGreaterThan(0);

      const secondBuy = computeLaunchQuote({
        quoteAsset: pair,
        amountUi: clipSize,
        side: "buy",
        currentQuoteRaisedUi: firstBuy.quoteRaisedAfterUi,
        transferFeeBps: 200,
      });

      // Price starts where previous trade ended (up to base-unit rounding)
      expect(secondBuy.spotPriceBeforeQuote).toBeGreaterThan(
        firstBuy.spotPriceBeforeQuote,
      );
      expect(secondBuy.spotPriceAfterQuote).toBeGreaterThan(
        secondBuy.spotPriceBeforeQuote,
      );
      // Later buyer gets strictly fewer tokens for the same quote input
      expect(secondBuy.outputAmountUi).toBeLessThan(firstBuy.outputAmountUi);
      expect(secondBuy.effectivePriceQuote).toBeGreaterThan(
        firstBuy.effectivePriceQuote,
      );
    }
  });
});

describe("Monotonic token output & conservation", () => {
  test("larger quote inputs yield strictly larger token outputs with diminishing marginal rate", () => {
    const sizes = [0.1, 1, 5, 25, 100];
    const results = sizes.map((amountUi) =>
      computeLaunchQuote({
        quoteAsset: "SOL",
        amountUi,
        side: "buy",
        currentQuoteRaisedUi: 10,
        transferFeeBps: 200,
      }),
    );

    for (let i = 1; i < results.length; i++) {
      expect(results[i].outputAmountUi).toBeGreaterThan(
        results[i - 1].outputAmountUi,
      );
      expect(BigInt(results[i].outputAmountBaseUnits)).toBeGreaterThan(
        BigInt(results[i - 1].outputAmountBaseUnits),
      );
      // Average tokens per SOL strictly decreases due to bonding curve convexity
      const ratePrev = results[i - 1].outputAmountUi / sizes[i - 1];
      const rateCurr = results[i].outputAmountUi / sizes[i];
      expect(rateCurr).toBeLessThan(ratePrev);
    }
  });

  test("zero or negative inputs and empty-curve sells yield zero output cleanly", () => {
    const zeroBuy = computeLaunchQuote({
      quoteAsset: "CRCL",
      amountUi: 0,
      side: "buy",
    });
    expect(zeroBuy.outputAmountUi).toBe(0);
    expect(zeroBuy.outputAmountBaseUnits).toBe("0");
    expect(zeroBuy.spotPriceAfterQuote).toBe(zeroBuy.spotPriceBeforeQuote);

    const negBuy = computeLaunchQuote({
      quoteAsset: "USDC",
      amountUi: -50,
      side: "buy",
    });
    expect(negBuy.outputAmountUi).toBe(0);
    expect(negBuy.outputAmountBaseUnits).toBe("0");

    const emptySell = computeLaunchQuote({
      quoteAsset: "NVDA",
      amountUi: 1000,
      side: "sell",
      currentQuoteRaisedUi: 0,
    });
    expect(emptySell.outputAmountUi).toBe(0);
    expect(emptySell.outputAmountBaseUnits).toBe("0");
  });

  test("buy followed by immediate sell of all received tokens never yields free profit", () => {
    const buy = computeLaunchQuote({
      quoteAsset: "USDC",
      amountUi: 500,
      side: "buy",
      currentQuoteRaisedUi: 1000,
      transferFeeBps: 200,
    });
    const sell = computeLaunchQuote({
      quoteAsset: "USDC",
      amountUi: buy.outputAmountUi,
      side: "sell",
      currentQuoteRaisedUi: buy.quoteRaisedAfterUi,
      transferFeeBps: 200,
    });
    expect(sell.outputAmountUi).toBeLessThan(500);

    const zeroFeeBuy = computeLaunchQuote({
      quoteAsset: "USDC",
      amountUi: 500,
      side: "buy",
      currentQuoteRaisedUi: 1000,
      transferFeeBps: 0,
    });
    const zeroFeeSell = computeLaunchQuote({
      quoteAsset: "USDC",
      amountUi: zeroFeeBuy.outputAmountUi,
      side: "sell",
      currentQuoteRaisedUi: zeroFeeBuy.quoteRaisedAfterUi,
      transferFeeBps: 0,
    });
    expect(zeroFeeSell.outputAmountUi).toBeLessThanOrEqual(500);
  });
});

describe("Bonding curve progress clamping 0..100%", () => {
  test("computeCurveProgress clamps negative, normal, overflow, and invalid inputs to [0, 100]", () => {
    expect(computeCurveProgress(-50, 100)).toBe(0);
    expect(computeCurveProgress(0, 100)).toBe(0);
    expect(computeCurveProgress(42.5, 100)).toBe(42.5);
    expect(computeCurveProgress(100, 100)).toBe(100);
    expect(computeCurveProgress(500, 100)).toBe(100);
    expect(computeCurveProgress(50, 0)).toBe(0);
    expect(computeCurveProgress(50, -10)).toBe(0);
    expect(computeCurveProgress(Number.NaN, 100)).toBe(0);
    expect(computeCurveProgress(Number.POSITIVE_INFINITY, 100)).toBe(100);
  });

  test("massive buy past graduation target clamps curveProgressAfterPct at 100 and marks graduated", () => {
    const gradBuy = computeLaunchQuote({
      quoteAsset: "USDC",
      amountUi: 100_000,
      side: "buy",
      currentQuoteRaisedUi: 0,
      transferFeeBps: 200,
    });
    expect(gradBuy.curveProgressAfterPct).toBe(100);
    expect(gradBuy.graduated).toBe(true);
  });
});

describe("Configurable 0..500 bps fee enforcement & BigInt split conservation", () => {
  test("computeTransferFeeBps enforces 0..500 bounds and applies discounts", () => {
    expect(computeTransferFeeBps()).toBe(200);
    expect(computeTransferFeeBps(-25)).toBe(0);
    expect(computeTransferFeeBps(0)).toBe(0);
    expect(computeTransferFeeBps(350)).toBe(350);
    expect(computeTransferFeeBps(500)).toBe(500);
    expect(computeTransferFeeBps(999)).toBe(500);
    expect(computeTransferFeeBps(Number.NaN)).toBe(200);
    // 10% referral discount off 200 bps => 180 bps
    expect(computeTransferFeeBps(200, 10)).toBe(180);
    // 10% referral discount off 500 bps => 450 bps
    expect(computeTransferFeeBps(500, 10)).toBe(450);
  });

  test("BigInt fee splits sum exactly to totalFeeBaseUnits with zero rounding loss", () => {
    const testAmounts = [1n, 777n, 123_456_789n, 99_999_999_999n];
    for (const amount of testAmounts) {
      for (const hasReferral of [false, true]) {
        const split = computeFeeSplitBaseUnits(amount, 200, { hasReferral });
        const sum =
          BigInt(split.protocolNetBaseUnits) +
          BigInt(split.moderatorBaseUnits) +
          BigInt(split.creatorBaseUnits) +
          BigInt(split.alphaBaseUnits) +
          BigInt(split.referrerBaseUnits);
        expect(sum).toBe(BigInt(split.totalFeeBaseUnits));
        expect(
          BigInt(split.totalFeeBaseUnits) + BigInt(split.netAmountBaseUnits),
        ).toBe(amount);
      }
    }

    const referralBuy = computeLaunchQuote({
      quoteAsset: "CRCL",
      amountUi: 10,
      transferFeeBps: 200,
      hasReferralDiscount: true,
    });
    expect(referralBuy.effectiveFeeBps).toBe(180);
    expect(BigInt(referralBuy.feeBreakdown.referrerBaseUnits)).toBeGreaterThan(
      0n,
    );
  });
});

describe("Flagship $ANONL tokenomics and Launchpad store", () => {
  test("flagship tokenomics preserve contract fee & daily credit tier invariants", () => {
    expect(FLAGSHIP_ANONL_TOKENOMICS.transferFeeBps).toBe(200);
    expect(FLAGSHIP_ANONL_TOKENOMICS.maxTransferFeeBps).toBe(500);
    expect(FLAGSHIP_ANONL_TOKENOMICS.confidentialTransfersEnabled).toBe(true);
    expect(FLAGSHIP_ANONL_TOKENOMICS.creditSchedule).toEqual(
      ANONL_CREDIT_SCHEDULE,
    );
    expect(FLAGSHIP_ANONL_TOKENOMICS.graduationTargetUsd).toBe(69_000);
  });

  test("CreateLaunchInputSchema rejects fees > 500 bps and createLaunch generates valid Blink & spec", async () => {
    const invalid = CreateLaunchInputSchema.safeParse({
      name: "Too Expensive",
      symbol: "EXP",
      description: "Attempt to bypass 5% cap",
      quoteAsset: "SOL",
      transferFeeBps: 501,
    });
    expect(invalid.success).toBe(false);

    const created = await createLaunch({
      name: "Circle Spread Alpha",
      symbol: "$crclspd",
      description: "Paired to CRCL RWA from Verified Board drop.",
      quoteAsset: "CRCL",
      sourceAlphaMessageId: "msg-rwa-crcl-001",
      transferFeeBps: 250,
      confidentialEnabled: true,
      initialBuyQuoteUi: 5,
    });

    const parsed = TokenLaunchSpecSchema.parse(created.launch);
    expect(parsed.symbol).toBe("CRCLSPD");
    expect(parsed.quoteAsset).toBe("CRCL");
    expect(parsed.transferFeeBps).toBe(250);
    expect(parsed.bondingCurveProgressPct).toBeGreaterThan(0);
    expect(parsed.bondingCurveProgressPct).toBeLessThanOrEqual(100);
    expect(parsed.blinkUrl.startsWith("/api/actions/swap?")).toBe(true);

    const { launches } = await listLaunches({ quoteAsset: "CRCL" });
    expect(launches.some((l) => l.launchId === parsed.launchId)).toBe(true);
  });
});

describe("/api/launchpad GET & POST route handlers", () => {
  afterAll(async () => {
    await rm(path.join(process.cwd(), ".board-data", "launchpad-launches.json"), {
      force: true,
    });
  });

  test("GET returns $ANONL tokenomics, seeded launches, and StonkFun paired markets", async () => {
    const req = new NextRequest("http://localhost:3000/api/launchpad?previewQuoteAsset=NVDA&amountUi=2");
    const res = await launchpadGet(req);
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      ok: boolean;
      tokenomics: { symbol: string; transferFeeBps: number; maxTransferFeeBps: number };
      launches: unknown[];
      pairedMarkets: { quoteAsset: string }[];
      curvePreview: { quoteAsset: string; outputAmountUi: number } | null;
      attribution: { sourceLabel: string; url: string; computedDisclaimer: string };
    };
    expect(body.ok).toBe(true);
    expect(body.tokenomics.symbol).toBe("ANONL");
    expect(body.tokenomics.transferFeeBps).toBe(200);
    expect(body.tokenomics.maxTransferFeeBps).toBe(500);
    expect(body.launches.length).toBeGreaterThanOrEqual(6);
    expect(body.pairedMarkets.map((m) => m.quoteAsset)).toEqual([
      "SOL",
      "USDC",
      "CRCL",
      "NVDA",
      "SPY",
      "ANONL",
    ]);
    expect(body.curvePreview?.quoteAsset).toBe("NVDA");
    expect(body.curvePreview?.outputAmountUi).toBeGreaterThan(0);
    expect(body.attribution.sourceLabel).toContain("CoinGecko");
    // Scoped like the launch card: only the saved quote price is CoinGecko data.
    expect(body.attribution.sourceLabel).toBe("Saved 2026-12-05 quote price: Data by CoinGecko API");
    expect(body.attribution.sourceLabel).toContain("Data by CoinGecko API");
    expect(body.attribution.url).toBe("https://www.coingecko.com");
    expect(body.attribution.computedDisclaimer).toContain("app-computed — not a CoinGecko field.");
  });

  test("POST creates launch with Blink URL and rejects fees > 500 bps or invalid JSON", async () => {
    const badJsonReq = new NextRequest("http://localhost:3000/api/launchpad", {
      method: "POST",
      body: "{bad json",
    });
    const badJsonRes = await launchpadPost(badJsonReq);
    expect(badJsonRes.status).toBe(400);

    const overFeeReq = new NextRequest("http://localhost:3000/api/launchpad", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "Fee Too High",
        symbol: "HIGH",
        description: "Exceeds 500 bps limit",
        quoteAsset: "SOL",
        transferFeeBps: 600,
      }),
    });
    const overFeeRes = await launchpadPost(overFeeReq);
    expect(overFeeRes.status).toBe(400);

    const validReq = new NextRequest("http://localhost:3000/api/launchpad", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "SPY Vol Hedge",
        symbol: "spyv",
        description: "Created from verified board macro thesis.",
        quoteAsset: "SPY",
        sourceAlphaMessageId: "msg-rwa-spy-004",
        transferFeeBps: 200,
        confidentialEnabled: true,
        initialBuyQuoteUi: 1,
      }),
    });
    const validRes = await launchpadPost(validReq);
    expect(validRes.status).toBe(201);
    const validBody = (await validRes.json()) as {
      ok: boolean;
      blinkUrl: string;
      launch: unknown;
    };
    expect(validBody.ok).toBe(true);
    expect(validBody.blinkUrl.startsWith("/api/actions/swap?")).toBe(true);
    const parsedLaunch = TokenLaunchSpecSchema.parse(validBody.launch);
    expect(parsedLaunch.symbol).toBe("SPYV");
    expect(parsedLaunch.sourceAlphaMessageId).toBe("msg-rwa-spy-004");
  });
});

describe("$ANONL has no price anywhere in the launchpad API", () => {
  test("GET publishes no $ANONL price, marks it unavailable, and lists no $ANONL-paired launch", async () => {
    const res = await launchpadGet(
      new NextRequest("http://localhost:3000/api/launchpad?previewQuoteAsset=ANONL&amountUi=1000"),
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      tokenomics: Record<string, unknown>;
      launches: { quoteAsset: string }[];
      pairedMarkets: {
        quoteAsset: string;
        referencePriceUsd: number | null;
        graduationTargetQuoteUi: number | null;
        quoteAvailable: boolean;
      }[];
      curvePreview: unknown;
      verifiedAlphaPresets: { suggestedQuote: string }[];
    };
    expect("referencePriceUsd" in body.tokenomics).toBe(false);
    expect(body.tokenomics.mintAddress).toBe("CwK7cPKuUFBpP6Riij4NYXk1SkLqr86NJr1SxdjBpf7i");
    expect(body.tokenomics.hasLiquidityPool).toBe(false);
    const anonl = body.pairedMarkets.find((m) => m.quoteAsset === "ANONL");
    expect(anonl?.referencePriceUsd).toBeNull();
    expect(anonl?.graduationTargetQuoteUi).toBeNull();
    expect(anonl?.quoteAvailable).toBe(false);
    expect(body.pairedMarkets.find((m) => m.quoteAsset === "SOL")?.quoteAvailable).toBe(true);
    expect(body.launches.some((l) => l.quoteAsset === "ANONL")).toBe(false);
    expect(body.verifiedAlphaPresets.some((p) => p.suggestedQuote === "ANONL")).toBe(false);
    expect(body.curvePreview).toBeNull();
    expect(JSON.stringify(body)).not.toContain("0.042");
  });

  test("POST rejects a launch paired to $ANONL", async () => {
    const res = await launchpadPost(
      new NextRequest("http://localhost:3000/api/launchpad", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: "Paired To Anonl",
          symbol: "PANL",
          description: "Should be refused until $ANONL has a pool.",
          quoteAsset: "ANONL",
        }),
      }),
    );
    expect(res.status).toBe(400);
    const body = (await res.json()) as { issues: { message: string }[] };
    expect(body.issues.some((i) => i.message.includes("no liquidity pool yet"))).toBe(true);
  });
});
