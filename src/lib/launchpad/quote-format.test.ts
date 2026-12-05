import { describe, expect, test } from "bun:test";
import { formatQuoteAmount, formatReferencePriceUsd } from "./bonding-curve";

describe("paired market chip formatting", () => {
  test("graduation targets show at most two decimals", () => {
    expect(formatQuoteAmount(275.6757)).toBe("275.68");
    expect(formatQuoteAmount(359.1549)).toBe("359.15");
    expect(formatQuoteAmount(85.7143)).toBe("85.71");
    expect(formatQuoteAmount(1234.5)).toBe("1,234.5");
  });

  test("large targets are compact and tiny ones keep three significant digits", () => {
    expect(formatQuoteAmount(51_000)).toBe("51K");
    expect(formatQuoteAmount(2_500_000)).toBe("2.5M");
    expect(formatQuoteAmount(0.012345)).toBe("0.0123");
    expect(formatQuoteAmount(0)).toBe("0");
    expect(formatQuoteAmount(Number.NaN)).toBe("0");
  });

  test("reference prices read as dollars", () => {
    expect(formatReferencePriceUsd(185)).toBe("$185");
    expect(formatReferencePriceUsd(1)).toBe("$1");
    expect(formatReferencePriceUsd(0.5)).toBe("$0.5");
    expect(formatReferencePriceUsd(595)).toBe("$595");
  });
});
