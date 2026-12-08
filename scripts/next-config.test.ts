import { describe, expect, it } from "bun:test";
import nextConfig from "../next.config";

describe("next.config", () => {
  it("hides the next dev badge that covered the footer's CoinGecko attribution (judge rehearsal, 2026-12-08)", () => {
    expect(nextConfig.devIndicators).toBe(false);
  });

  it("keeps next dev from rewriting the tracked AGENTS.md and allows the documented 127.0.0.1 origin", () => {
    expect(nextConfig.agentRules).toBe(false);
    expect(nextConfig.allowedDevOrigins).toContain("127.0.0.1");
  });
});
