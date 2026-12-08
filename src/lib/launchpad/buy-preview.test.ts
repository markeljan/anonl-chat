import { describe, expect, test } from "bun:test";
import { QUOTE_ASSET_CONFIGS } from "./bonding-curve";
import {
  DEFAULT_LAUNCH_BUY_AMOUNT,
  buildLaunchBuyPayIntent,
  estimateLaunchBuyUsd,
  launchBuyUnpricedReason,
} from "./buy-preview";
import { SEEDED_LAUNCHES } from "./store";

describe("launch buy dollar value comes from the saved quote price", () => {
  test("0.5 CRCL is 0.5 × the saved CRCL price, never a floor of $1", () => {
    const estimate = estimateLaunchBuyUsd("CRCL", 0.5);
    expect(estimate?.amountUsd).toBe(0.5 * QUOTE_ASSET_CONFIGS.CRCL.referencePriceUsd);
    expect(estimate?.amountUsd).toBe(20.5);
    expect(estimate?.derivation).toBe("0.5 CRCL × $41 = $20.50");
  });

  test("every seeded launch and every card preset multiplies its own quote price", () => {
    expect(SEEDED_LAUNCHES).toHaveLength(6);
    for (const launch of SEEDED_LAUNCHES) {
      for (const amount of [0.1, 0.5, 1, DEFAULT_LAUNCH_BUY_AMOUNT]) {
        const price = QUOTE_ASSET_CONFIGS[launch.quoteAsset as keyof typeof QUOTE_ASSET_CONFIGS].referencePriceUsd;
        const estimate = estimateLaunchBuyUsd(launch.quoteAsset, amount);
        expect(estimate).not.toBeNull();
        expect(estimate!.amountUsd).toBeCloseTo(amount * price, 6);
        expect(estimate!.amountLabel).toBe(`${amount} ${launch.quoteAsset}`);
        expect(estimate!.referencePriceUsd).toBe(price);
      }
    }
    expect(estimateLaunchBuyUsd("SOL", 0.1)?.derivation).toBe("0.1 SOL × $56 = $5.60");
    expect(estimateLaunchBuyUsd("USDC", 0.1)?.derivation).toBe("0.1 USDC × $1 = $0.100");
    expect(estimateLaunchBuyUsd("NVDA", 1)?.derivation).toBe("1 NVDA × $133 = $133.00");
    expect(estimateLaunchBuyUsd("SPY", 0.5)?.derivation).toBe("0.5 SPY × $725 = $362.50");
  });

  test("no price means no dollar figure: $ANONL, unknown assets and non-positive amounts", () => {
    expect(estimateLaunchBuyUsd("ANONL", 1)).toBeNull();
    expect(estimateLaunchBuyUsd("DOGE", 1)).toBeNull();
    expect(estimateLaunchBuyUsd("constructor", 1)).toBeNull();
    expect(estimateLaunchBuyUsd("CRCL", 0)).toBeNull();
    expect(estimateLaunchBuyUsd("CRCL", Number.NaN)).toBeNull();
    expect(buildLaunchBuyPayIntent({ symbol: "X", quoteAsset: "ANONL", amountUi: 1 })).toBeNull();
    expect(launchBuyUnpricedReason("ANONL")).toContain("no saved price for ANONL");
  });

  test("the pay dialog text names the amount, the arithmetic, the saved price's date and credit", () => {
    const intent = buildLaunchBuyPayIntent({ symbol: "CRCLGAP", quoteAsset: "CRCL", amountUi: 0.5 });
    expect(intent).toEqual({
      title: "Preview buy · 0.5 CRCL of $CRCLGAP",
      subtitle:
        "0.5 CRCL × $41 = $20.50. Saved 2026-12-05 quote price: Data by CoinGecko API. App-computed — not a CoinGecko field.",
      amountUsd: 20.5,
    });
  });
});
