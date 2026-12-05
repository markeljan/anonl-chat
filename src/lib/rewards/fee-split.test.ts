import { describe, expect, test } from "bun:test";
import type { ContextSourceRef } from "@/contracts/rewards";
import { calculateFeeSplit, resolveFeeConfig } from "./fee-split";

function source(index: number): ContextSourceRef {
  return { messageId: "message" + index, authorAnonId: "alpha" + index, weight: (index + 1) / 10,
    sourceType: "alpha", snippet: "" };
}

const card = { creatorAnonId: "creator", contextSources: [source(0)] };

describe("platform fee distribution", () => {
  test("splits the default fee and includes moderators within the protocol share", () => {
    const result = calculateFeeSplit({ grossAmountBaseUnits: 100_000n, card });
    expect(result).toMatchObject({
      effectiveFeeBps: 200, totalFeeBaseUnits: "2000", netSwapBaseUnits: "98000", protocolNetBaseUnits: "800",
      moderatorBaseUnits: "200", creatorBaseUnits: "500", alphaPoolBaseUnits: "500", referrerBaseUnits: "0",
    });
  });

  test("carves 25% from the collected fee after the 10% invitee discount", () => {
    const result = calculateFeeSplit({ grossAmountBaseUnits: 100_000n, card, referral: { ownerAnonId: "referrer" } });
    expect(result).toMatchObject({
      effectiveFeeBps: 180, discountAppliedPct: 10, totalFeeBaseUnits: "1800", referrerBaseUnits: "450",
    });
    expect(result.payouts.find(({ role }) => role === "referrer")?.amountBaseUnits).toBe("450");
  });

  test("conserves actual rounded units for each supported fee and 1–10 sources", () => {
    for (let bps = 0; bps <= 500; bps++) {
      const config = resolveFeeConfig({ totalFeeBps: bps });
      for (let count = 1; count <= 10; count++) {
        const gross = 9_007_199_254_740_993n + BigInt(count * 13);
        const split = calculateFeeSplit({ config, grossAmountBaseUnits: gross, card: {
          ...card, contextSources: Array.from({ length: count }, (_, index) => source(index)),
        }, referral: { ownerAnonId: "referrer" } });
        const fee = gross * BigInt(Math.floor(bps * 0.9)) / 10_000n;
        expect(BigInt(split.totalFeeBaseUnits)).toBe(fee);
        expect(split.payouts.reduce((sum, { amountBaseUnits }) => sum + BigInt(amountBaseUnits), 0n)).toBe(fee);
        const sums = [split.protocolNetBaseUnits, split.moderatorBaseUnits, split.creatorBaseUnits,
          split.alphaPoolBaseUnits, split.referrerBaseUnits];
        expect(sums.reduce((sum, amount) => sum + BigInt(amount), 0n)).toBe(fee);
      }
    }
  });

  test("splits the alpha pool proportionally with a stable tie break", () => {
    const refs = [source(0), source(1), { ...source(2), weight: 0.2 }];
    const input = { grossAmountBaseUnits: 1000n, card: { ...card, contextSources: refs } };
    const first = calculateFeeSplit(input);
    expect(first.payouts.filter(({ role }) => role === "alpha").map(({ amountBaseUnits }) => amountBaseUnits))
      .toEqual(["1", "2", "2"]);
    expect(calculateFeeSplit(input)).toEqual(first);
  });

  test("leaves unattributed shares in treasury and rejects unsupported configuration", () => {
    const split = calculateFeeSplit({ grossAmountBaseUnits: 100_000n });
    expect(split.protocolNetBaseUnits).toBe("1800");
    expect(split.moderatorBaseUnits).toBe("200");
    expect(() => resolveFeeConfig({ totalFeeBps: 501 })).toThrow();
    expect(() => resolveFeeConfig({ totalFeeBps: -1 })).toThrow();
    expect(() => resolveFeeConfig({ moderatorShareOfProtocolBps: 101 })).toThrow();
  });
});
