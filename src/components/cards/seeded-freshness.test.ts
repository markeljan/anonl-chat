import { describe, expect, test } from "bun:test";
import { tapeFreshness } from "./RwaBreakdownCard";
import type { RwaLiveTradeState } from "./useRwaLiveTrades";

const base: RwaLiveTradeState = {
  status: "polling",
  pauseReason: null,
  trades: [],
  solanaMint: "Mint1111111111111111111111111111111111111111",
  dataFreshness: "live",
  lastPollLive: true,
  lastUpdatedAt: "2026-12-07T12:00:00.000Z",
  note: null,
  rankedBySavedMarketCaps: false,
};

describe("seeded RWA card reports its tape as live only when the tape heading says Live", () => {
  test("a live poll", () => {
    expect(tapeFreshness(base)).toBe("live");
  });

  test("ranked by saved market caps, paused, retrying, or a non-live poll is not live", () => {
    expect(tapeFreshness({ ...base, rankedBySavedMarketCaps: true })).toBe("idle");
    expect(tapeFreshness({ ...base, status: "paused", pauseReason: "hidden" })).toBe("idle");
    expect(tapeFreshness({ ...base, status: "retrying" })).toBe("idle");
    expect(tapeFreshness({ ...base, lastPollLive: false, dataFreshness: "partly_saved" })).toBe("idle");
  });

  test("a keyless saved-sample tape is saved", () => {
    expect(tapeFreshness({ ...base, status: "empty", lastPollLive: false, dataFreshness: "saved_sample", solanaMint: null })).toBe("saved");
  });
});
