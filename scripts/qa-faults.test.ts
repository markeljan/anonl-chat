import { describe, expect, test } from "bun:test";
import { POOL_RISK_RULES } from "@/lib/ai/pool-scan-card";
import { liveFiguresIn } from "./qa-faults";

describe("qa-faults liveFiguresIn under empty upstream fault", () => {
  test("does not flag an honest 0-row anonl_scan_pools response whose static flagRules mentions $10K", () => {
    const payload = {
      title: "Fresh Solana pools",
      dataFreshness: "live",
      rows: [],
      flagRules: POOL_RISK_RULES,
      note: "No Solana pools passed the filter this time.",
      attribution: "Data by CoinGecko API",
    };
    expect(liveFiguresIn(payload, JSON.stringify(payload), "live", "empty", "mcp:anonl_scan_pools:new")).toBe(false);
  });

  test("still flags non-empty live rows or dollar figures outside static rule text under empty fault", () => {
    const withRow = {
      dataFreshness: "live",
      rows: [{ pool: "FAKE / SOL", liquidityUsd: 50_000 }],
      flagRules: POOL_RISK_RULES,
    };
    expect(liveFiguresIn(withRow, JSON.stringify(withRow), "live", "empty", "mcp:anonl_scan_pools:new")).toBe(true);

    const withDollarNote = {
      dataFreshness: "live",
      rows: [],
      flagRules: POOL_RISK_RULES,
      note: "Top pool has $42,000 liquidity.",
    };
    expect(liveFiguresIn(withDollarNote, JSON.stringify(withDollarNote), "live", "empty", "mcp:anonl_scan_pools:new")).toBe(true);
  });
});
