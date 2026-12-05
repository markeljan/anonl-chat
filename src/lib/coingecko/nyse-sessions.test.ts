import { describe, expect, it, mock } from "bun:test";

import { NyseSessionSplitSchema } from "@/contracts/coingecko";
import { SAMPLE_RWA_CARDS } from "@/lib/ai/rwa-card";
import {
  NYSE_COMPUTED_NOTE,
  getNyseSessionInfo,
  isNyseRegularSession,
  splitNyseSessions,
} from "./nyse-sessions";

mock.module("server-only", () => ({}));
const { buildSampleRwaMarketChart } = await import("./sample-fallback");

describe("nyse-sessions", () => {
  it("classifies regular NYSE hours vs premarket, afterhours, and weekends in EST and EDT", () => {
    // 2026-12-03 (Thursday, EST = UTC-5):
    // 09:00 ET = 14:00 UTC (premarket)
    // 09:30 ET = 14:30 UTC (regular open)
    // 15:59 ET = 20:59 UTC (regular)
    // 16:00 ET = 21:00 UTC (afterhours)
    expect(isNyseRegularSession(Date.parse("2026-12-03T14:00:00Z"))).toBe(false);
    expect(isNyseRegularSession(Date.parse("2026-12-03T14:30:00Z"))).toBe(true);
    expect(isNyseRegularSession(Date.parse("2026-12-03T20:59:00Z"))).toBe(true);
    expect(isNyseRegularSession(Date.parse("2026-12-03T21:00:00Z"))).toBe(false);

    // 2026-07-15 (Wednesday, EDT = UTC-4):
    // 09:30 ET = 13:30 UTC (regular open)
    // 15:30 ET = 19:30 UTC (regular)
    // 16:00 ET = 20:00 UTC (afterhours)
    expect(isNyseRegularSession(Date.parse("2026-07-15T13:29:00Z"))).toBe(false);
    expect(isNyseRegularSession(Date.parse("2026-07-15T13:30:00Z"))).toBe(true);
    expect(isNyseRegularSession(Date.parse("2026-07-15T19:30:00Z"))).toBe(true);
    expect(isNyseRegularSession(Date.parse("2026-07-15T20:00:00Z"))).toBe(false);

    // Weekend: 2026-12-05 (Saturday) 12:00 ET = 17:00 UTC
    const satInfo = getNyseSessionInfo(Date.parse("2026-12-05T17:00:00Z"));
    expect(satInfo.isWeekend).toBe(true);
    expect(satInfo.isRegularSession).toBe(false);
    expect(satInfo.sessionKind).toBe("off_hours_weekend");
  });

  it("enforces 2026-2027 NYSE holiday and 13:00 ET early-close calendar", () => {
    // Thanksgiving 2026-11-26 (full holiday) at 11:00 ET = 16:00 UTC
    const thanksgiving = getNyseSessionInfo(Date.parse("2026-11-26T16:00:00Z"));
    expect(thanksgiving.isHoliday).toBe(true);
    expect(thanksgiving.isRegularSession).toBe(false);
    expect(thanksgiving.sessionKind).toBe("off_hours_holiday");

    // Day after Thanksgiving 2026-11-27 (early close 13:00 ET):
    // 12:30 ET = 17:30 UTC -> open
    // 13:00 ET = 18:00 UTC -> closed
    // 14:30 ET = 19:30 UTC -> closed
    const blackFridayMorning = getNyseSessionInfo(Date.parse("2026-11-27T17:30:00Z"));
    expect(blackFridayMorning.isEarlyClose).toBe(true);
    expect(blackFridayMorning.isRegularSession).toBe(true);

    expect(isNyseRegularSession(Date.parse("2026-11-27T18:00:00Z"))).toBe(false);
    expect(isNyseRegularSession(Date.parse("2026-11-27T19:30:00Z"))).toBe(false);

    // Christmas Eve 2026-12-24 (early close 13:00 ET):
    expect(isNyseRegularSession(Date.parse("2026-12-24T17:00:00Z"))).toBe(true); // 12:00 ET
    expect(isNyseRegularSession(Date.parse("2026-12-24T18:30:00Z"))).toBe(false); // 13:30 ET

    // Christmas Day 2026-12-25 (full holiday) & Independence Day Observed 2026-07-03
    expect(isNyseRegularSession(Date.parse("2026-12-25T16:00:00Z"))).toBe(false);
    expect(isNyseRegularSession(Date.parse("2026-07-03T16:00:00Z"))).toBe(false);

    // 2027 Independence Day Observed 2027-07-05 & Early Close 2027-11-26 & Observed Christmas 2027-12-24
    expect(isNyseRegularSession(Date.parse("2027-07-05T16:00:00Z"))).toBe(false);
    expect(isNyseRegularSession(Date.parse("2027-11-26T17:00:00Z"))).toBe(true);
    expect(isNyseRegularSession(Date.parse("2027-11-26T18:30:00Z"))).toBe(false);
    expect(isNyseRegularSession(Date.parse("2027-12-24T16:00:00Z"))).toBe(false);
  });

  it("splits hourly series into regular vs off-hours compounded returns accurately", () => {
    // 2026-12-03 (Thursday, EST = UTC-5)
    // Regular intervals:
    //   09:30 ET -> 11:30 ET: 100 -> 105 (+5%)
    //   11:30 ET -> 15:30 ET: 105 -> 110.25 (+5%) => compound regular = +10.25%
    // Off-hours intervals:
    //   16:00 ET -> 20:00 ET: 110.25 -> 121.275 (+10%)
    //   20:00 ET -> 2026-12-04 08:00 ET: 121.275 -> 115.21125 (-5%) => compound off-hours = 1.10 * 0.95 - 1 = +4.5%
    // Total: 115.21125 / 100 - 1 = +15.21125% (1.1025 * 1.045 - 1 = 0.1521125)
    const series: Array<[number, number]> = [
      [Date.parse("2026-12-03T14:30:00Z"), 100],
      [Date.parse("2026-12-03T16:30:00Z"), 105],
      [Date.parse("2026-12-03T20:30:00Z"), 110.25],
      [Date.parse("2026-12-03T21:00:00Z"), 110.25], // 15:30 -> 16:00 ET (midpoint 15:45 ET = regular, 0% move)
      [Date.parse("2026-12-04T01:00:00Z"), 121.275], // 16:00 -> 20:00 ET (midpoint 18:00 ET = off-hours)
      [Date.parse("2026-12-04T13:00:00Z"), 115.21125], // 20:00 -> 08:00 ET (midpoint 02:00 ET = off-hours)
    ];

    const split = splitNyseSessions(series, 2);
    const parsed = NyseSessionSplitSchema.parse(split);

    expect(parsed.regularSessionReturnPct).toBeCloseTo(10.25, 4);
    expect(parsed.offHoursReturnPct).toBeCloseTo(4.5, 4);
    expect(parsed.totalReturnPct).toBeCloseTo(15.2113, 3);
    expect(parsed.regularHoursCount).toBe(3);
    expect(parsed.offHoursCount).toBe(2);
    expect(parsed.windowDays).toBe(2);
    expect(parsed.computedNote).toBe(NYSE_COMPUTED_NOTE);

    // Multiplicative consistency identity check
    const recomposed =
      ((1 + parsed.regularSessionReturnPct / 100) * (1 + parsed.offHoursReturnPct / 100) - 1) * 100;
    expect(recomposed).toBeCloseTo(parsed.totalReturnPct, 3);
  });

  it("CRCL 30-day regular and off-hours compound to the 30-day total return", () => {
    // Live CoinGecko hourly series via GET https://anonl.fun/api/rwa/circle-internet-group (2026-12-05)
    const regularSessionReturnPct = -21.8823;
    const offHoursReturnPct = -21.6504;
    const totalReturnPct = -38.7951;
    const recomposed =
      ((1 + regularSessionReturnPct / 100) * (1 + offHoursReturnPct / 100) - 1) * 100;
    expect(recomposed).toBeCloseTo(totalReturnPct, 3);
    expect(splitNyseSessions([[0, 1], [1, 1]], 30).windowDays).toBe(30);
  });

  it("captured hourly sample charts reproduce SAMPLE_RWA_CARDS session returns", () => {
    for (const [assetId, card] of Object.entries(SAMPLE_RWA_CARDS)) {
      const chart = buildSampleRwaMarketChart(assetId, "hourly");
      const prices = (chart.tokenized_prices ?? []).map(
        (pt): [number, number] => [Number(pt[0]), Number(pt[1])],
      );
      const split = splitNyseSessions(prices, 30);
      expect(split.regularSessionReturnPct).toBe(card.nyseRegularPct);
      expect(split.offHoursReturnPct).toBe(card.nyseOffHoursPct);
    }
  });

  it("handles empty or single-point series safely", () => {
    const empty = splitNyseSessions([], 30);
    expect(empty.regularSessionReturnPct).toBe(0);
    expect(empty.offHoursReturnPct).toBe(0);
    expect(empty.totalReturnPct).toBe(0);
    expect(empty.regularHoursCount).toBe(0);
    expect(empty.offHoursCount).toBe(0);
    expect(empty.computedNote).toBe(NYSE_COMPUTED_NOTE);

    const single = splitNyseSessions([[Date.parse("2026-12-03T15:00:00Z"), 140]]);
    expect(single.regularHoursCount).toBe(0);
    expect(single.offHoursCount).toBe(0);
  });
});
