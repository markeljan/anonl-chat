import { describe, expect, mock, test } from "bun:test";
import { extractFigures } from "./figures";
import { classifyFigure, collectLeaves, displays, liveClaims, type TraceContext } from "./trace";
import { auditAnswer, claimSentences, type Answer } from "./audit";

mock.module("server-only", () => ({}));
const { chartIdentityFindings, sampleEstimateLeaves } = await import("./sources");

const NOW = Date.parse("2026-12-07T18:30:00Z");

function ctx(over: Partial<TraceContext> = {}): TraceContext {
  return {
    payload: [],
    upstream: [],
    sample: [],
    constants: [{ name: "POOL_FLAG_CHECKS", value: 6, unit: "plain" }, { name: "LOW_LIQUIDITY_USD", value: 10_000, unit: "usd" }],
    computedPaths: [/(?:^|\.)computed\./],
    computedCounts: [/(?:^|\.)flags\.length$/],
    nowMs: NOW,
    ...over,
  };
}

const figure = (text: string) => {
  const found = extractFigures(text).figures;
  expect(found).toHaveLength(1);
  return found[0];
};

describe("extractFigures", () => {
  test("reads money, percentages, durations and dates with their precision", () => {
    expect(figure("Liquidity $575.0K")).toMatchObject({ unit: "usd", value: 575_000, ulp: 100 });
    expect(figure("Top 10 hold 96.0%").unit).toBe("pct");
    expect(figure("change −54.0%").value).toBe(-54);
    expect(figure("age 14h")).toMatchObject({ unit: "duration", value: 14 * 3600 });
    expect(figure("as of 2026-12-05 18:30 UTC")).toMatchObject({ unit: "datetime", precision: "minute" });
    expect(figure("candles · 12-03 18:00")).toMatchObject({ unit: "datetime", partial: "yearless" });
    expect(figure("price $1.234e-7").value).toBeCloseTo(1.234e-7, 12);
  });

  test("skips identifiers, command examples, window names and the address format", () => {
    const text =
      "Mint DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263 · 7QCM…X9S9 · anon#4821 · try /swap 0.5 SOL to USDC or /chart SOL 7d · 24h volume · Top 10 holders · 32 to 44 base58 characters · https://x.test/a1";
    expect(extractFigures(text).figures).toEqual([]);
  });

  test("an HTTP status in a log line is not a figure, the counts after it are", () => {
    const found = extractFigures("GET /api/mcp 200: 8 tools · tools/call anonl_scan_pools 200: 6 rows").figures;
    expect(found.map((f) => f.raw)).toEqual(["8", "6"]);
  });
});

describe("displays", () => {
  test("accepts the app's rounding or truncation, nothing wider", () => {
    const f = figure("$575.0K");
    expect(displays(f, 575_012.3)).toBe(true);
    expect(displays(f, 574_960)).toBe(true);
    expect(displays(f, 576_000)).toBe(false);
    expect(displays(figure("98.6%"), 98.64)).toBe(true);
    expect(displays(figure("98.6%"), 98.9)).toBe(false);
  });
});

describe("classifyFigure", () => {
  const upstream = collectLeaves({ data: [{ attributes: { reserve_in_usd: "575012.3", pool_created_at: "2026-12-07T04:10:00Z" } }] }, "upstream", "coingecko /onchain/pools/megafilter");

  test("traces a card figure through its payload field to the upstream value", () => {
    const payload = collectLeaves({ rows: [{ liquidityUsd: 575_012.3, flags: ["Top 10 holders own 98.6%"] }] }, "payload", "data-pool-scan", { lengths: true });
    const c = classifyFigure(figure("Liquidity $575.0K"), ctx({ payload, upstream }));
    expect(c.class).toBe("traced");
    expect(c.evidence).toContain("reserve_in_usd");
  });

  test("a payload value with no upstream or sample source is untraced, and names the field", () => {
    const payload = collectLeaves({ rows: [{ liquidityUsd: 612_000 }] }, "payload", "data-pool-scan");
    const c = classifyFigure(figure("Liquidity $612.0K"), ctx({ payload, upstream }));
    expect(c.class).toBe("untraced");
    expect(c.evidence).toContain("rows[].liquidityUsd has no upstream or sample source");
  });

  test("a figure off by more than rounding is untraced (mutation check)", () => {
    const payload = collectLeaves({ rows: [{ liquidityUsd: 575_012.3 }] }, "payload", "data-pool-scan");
    expect(classifyFigure(figure("Liquidity $632.5K"), ctx({ payload, upstream })).class).toBe("untraced");
  });

  test("the closest value wins: '1 of 6 flags' is the flag count, not a 0.5% share rounded up", () => {
    const payload = collectLeaves({ rows: [{ top10HoldersPct: 0.5, flags: ["Liquidity under $10K"] }, { flags: [] }] }, "payload", "data-pool-scan", { lengths: true });
    const c = classifyFigure(extractFigures("1 of 6 flags").figures[0], ctx({ payload, upstream: collectLeaves({ top_10: 0.5 }, "upstream", "x") }));
    expect(c).toEqual({ class: "app_computed", evidence: "count of app-computed rows[].flags.length" });
    expect(classifyFigure(extractFigures("1 of 6 flags").figures[1], ctx()).evidence).toBe("rule constant POOL_FLAG_CHECKS");
  });

  test("a saved-sample value counts only when the answer says it is saved", () => {
    const sample = collectLeaves({ price: 41.03 }, "sample", "sample-fallback.SAMPLE_CRCL_USD");
    expect(classifyFigure(figure("$41.03"), ctx({ sample, answerSaved: true })).class).toBe("saved_sample");
    expect(classifyFigure(figure("$41.03"), ctx({ sample, answerSaved: false })).class).toBe("untraced");
  });

  test("an age is app-computed only between a data timestamp and the answer's scan time", () => {
    const payload = collectLeaves({ asOf: "2026-12-07T18:18:00Z" }, "payload", "data-pool-scan");
    expect(classifyFigure(figure("age 14h"), ctx({ payload, upstream })).class).toBe("app_computed");
    expect(classifyFigure(figure("age 15h"), ctx({ payload, upstream })).class).toBe("untraced");
  });

  test("a duration shown from a field named for its unit takes that field's class", () => {
    const payload = collectLeaves({ holdersTraders: { computed: { holderChangeWindowMinutes: 16 } } }, "payload", "data-token-dossier");
    expect(classifyFigure(figure("over the last 16m"), ctx({ payload }))).toMatchObject({ class: "app_computed" });
    expect(classifyFigure(figure("over the last 17m"), ctx({ payload })).class).toBe("untraced");
  });

  test("a low-precision value matched only by value against an unrelated field is marked weak", () => {
    const payload = collectLeaves({ issuers: 11 }, "payload", "spec");
    const c = classifyFigure(figure("11 issuers"), ctx({ payload, upstream: collectLeaves({ transactions: { buys: 11 } }, "upstream", "x") }));
    expect(c).toMatchObject({ class: "traced", weak: true });
  });
});

describe("liveClaims and claimSentences", () => {
  test("a negated or conditional 'live' is not a claim", () => {
    expect(liveClaims("Rows are a recorded scan, not a live look.")).toEqual([]);
    expect(liveClaims("Live CoinGecko data is unavailable, so this is a saved sample.")).toEqual([]);
    expect(liveClaims("swapSymbol is set only for live data.")).toEqual([]);
    expect(liveClaims("Live CoinGecko onchain data.")).toEqual(["Live CoinGecko onchain data."]);
  });

  test("trend and advice words are flagged; a mint ending in 'pump' or a quoted pool name is not", () => {
    expect(claimSentences("SANTA is pumping hard.")).toEqual(["SANTA is pumping hard."]);
    expect(claimSentences('pool "MOON PUMP / SOL" mint TnHz…pump age 1h.')).toEqual([]);
    expect(claimSentences("The text never calls a token safe.")).toEqual([]);
  });
});

describe("auditAnswer", () => {
  const base = { upstream: [], sample: [], constants: ctx().constants, computedPaths: ctx().computedPaths, computedCounts: ctx().computedCounts, nowMs: NOW };

  test("an app-computed figure without its label is a finding", () => {
    const answer: Answer = {
      caseId: "t",
      note: "",
      request: "",
      surfaces: [{ id: "card:X", text: "Holder change +12.0%" }],
      payloads: [{ ref: "p", doc: { computed: { holderChangePct: 12 } } }],
    };
    const report = auditAnswer(answer, base);
    expect(report.findings.map((f) => f.kind)).toEqual(["missing_label"]);
    answer.surfaces[0].text += " App-computed — not a CoinGecko field.";
    expect(auditAnswer(answer, base).findings).toEqual([]);
  });

  test("an answer that should show no figure fails on any figure", () => {
    const report = auditAnswer(
      { caseId: "t", note: "", request: "", expectNoFigures: true, surfaces: [{ id: "text", text: "FOO trades at $1.20." }], payloads: [] },
      base,
    );
    expect(report.findings.map((f) => f.kind)).toEqual(["untraced", "figure_on_no_data_answer"]);
  });

  test("a live claim over saved data is a finding", () => {
    const report = auditAnswer(
      {
        caseId: "t",
        note: "",
        request: "",
        surfaces: [{ id: "text", text: "Live CoinGecko pool data: 6 pools. Saved sample." }],
        payloads: [{ ref: "p", doc: { dataFreshness: "saved_sample", rows: [1, 2, 3, 4, 5, 6] } }],
      },
      base,
    );
    expect(report.findings.map((f) => f.kind)).toContain("live_claim_over_saved");
  });
});

describe("swap estimate from saved prices (Jupiter down)", () => {
  const card = (estimate: string) => ({
    inputSymbol: "SOL",
    outputSymbol: "USDC",
    suggestedAmount: 0.5,
    feeBps: 200,
    estimatedOutUi: `${estimate} USDC · Saved-sample estimate · not a quote`,
  });
  const base = { upstream: [], sample: [], constants: ctx().constants, computedPaths: ctx().computedPaths, computedCounts: ctx().computedCounts, nowMs: NOW };
  const answer = (estimate: string): Answer => ({
    caseId: "t",
    note: "",
    request: "",
    surfaces: [{ id: "card:BlinkSwapCard", text: `Estimated Out (USDC) ${estimate} USDC Saved-sample estimate · not a quote` }],
    payloads: [{ ref: "p", doc: card(estimate) }],
  });

  test("0.5 SOL at the saved $55.60 less the 2% fee is traced to the saved inputs", () => {
    const leaves = sampleEstimateLeaves(card("27.244"), "p");
    expect(leaves).toHaveLength(1);
    expect(leaves[0].value).toBeCloseTo(27.244, 9);
    const report = auditAnswer(answer("27.244"), base, sampleEstimateLeaves);
    expect(report.findings).toEqual([]);
    expect(report.figures.find((f) => f.raw === "27.244")?.class).toBe("saved_sample");
  });

  test("an estimate that does not follow from the saved inputs stays untraced", () => {
    const report = auditAnswer(answer("27.5"), base, sampleEstimateLeaves);
    expect(report.figures.find((f) => f.raw === "27.5")?.class).toBe("untraced");
  });

  test("a live Jupiter quote gets no derived leaf", () => {
    expect(sampleEstimateLeaves({ ...card("27.244"), estimatedOutUi: "27.244 USDC · Live Jupiter quote" }, "p")).toEqual([]);
  });
});

describe("chart identity", () => {
  const WSOL = "So11111111111111111111111111111111111111112";
  test("a chart carrying another coin's mint is a finding; its own mint or none is not", () => {
    expect(chartIdentityFindings({ coinId: "pyth-network", symbol: "PYTH", solanaMint: WSOL, title: "Solana (PYTH)" }, "card")).toHaveLength(1);
    expect(chartIdentityFindings({ coinId: "usd-coin", symbol: "USDC", solanaMint: WSOL }, "card")).toHaveLength(1);
    expect(chartIdentityFindings({ coinId: "solana", symbol: "SOL", solanaMint: WSOL }, "card")).toEqual([]);
    expect(chartIdentityFindings({ coinId: "pyth-network", symbol: "PYTH", title: "Pyth Network (PYTH)" }, "card")).toEqual([]);
  });
});
