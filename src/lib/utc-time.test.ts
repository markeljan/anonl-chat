import { describe, expect, it } from "bun:test";
import { formatUtcDateTime, formatUtcTime } from "./utc-time";

describe("UTC times on cards", () => {
  it("prints UTC with a UTC label, whatever offset the input carries", () => {
    expect(formatUtcTime("2026-12-05T17:04:04Z")).toBe("17:04 UTC");
    expect(formatUtcTime("2026-12-05T17:04:04Z", { seconds: true })).toBe("17:04:04 UTC");
    expect(formatUtcTime("2026-12-05T12:04:04-05:00", { seconds: true })).toBe("17:04:04 UTC");
    expect(formatUtcTime("2026-12-05T17:04:04+00:00", { seconds: true })).toBe("17:04:04 UTC");
    expect(formatUtcTime(Date.parse("2026-12-05T17:04:04Z"), { seconds: true })).toBe("17:04:04 UTC");
    expect(formatUtcTime(new Date("2026-12-05T17:04:04Z"))).toBe("17:04 UTC");
    expect(formatUtcDateTime("2026-12-04T23:59:30-01:00")).toBe("2026-12-05 00:59 UTC");
    expect(formatUtcDateTime("2026-12-05T17:04:04Z", { seconds: true })).toBe("2026-12-05 17:04:04 UTC");
  });

  it("gives a dash (or the given fallback) for missing or unparseable input", () => {
    for (const bad of [null, undefined, "", "not a date", Number.NaN]) {
      expect(formatUtcTime(bad)).toBe("—");
      expect(formatUtcDateTime(bad)).toBe("—");
    }
    expect(formatUtcTime("garbage", { fallback: "n/a" })).toBe("n/a");
  });

  it("does not depend on the machine's time zone", () => {
    const prev = process.env.TZ;
    process.env.TZ = "America/Los_Angeles";
    try {
      expect(formatUtcTime("2026-12-05T17:04:04Z", { seconds: true })).toBe("17:04:04 UTC");
    } finally {
      if (prev === undefined) delete process.env.TZ;
      else process.env.TZ = prev;
    }
  });
});
