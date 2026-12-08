import { describe, expect, mock, test } from "bun:test";

mock.module("server-only", () => ({}));
const FIXTURE = (await import("@/lib/coingecko/token-search-fixture.popcat.json")).default as { response: unknown };
const { getCoinGeckoClient } = await import("@/lib/coingecko/client");
const { lookupTokenSearchForAnswer } = await import("@/lib/ai/token-search-props");
const { tokenSearchSummary } = await import("@/lib/ai/token-search-card");
const { auditAnswer, countClasses } = await import("./audit");
const { collectLeaves } = await import("./trace");
const { AUDIT_CASES } = await import("./cases");
const { isRenderableCard, renderCardText } = await import("./render");
const { COMPUTED_COUNTS, COMPUTED_PATHS, RULE_CONSTANTS } = await import("./sources");

const NOW = Date.parse("2026-12-08T12:00:00Z");

describe("grounding: TokenSearchCard", () => {
  test("the audit has a chat and an MCP token-search case, and can render the card", () => {
    expect(isRenderableCard("TokenSearchCard")).toBe(true);
    const ids = AUDIT_CASES.map((c) => c.id);
    expect(ids).toContain("chat-token-search-popcat");
    expect(ids).toContain("mcp-token-search-popcat");
  });

  test("every figure on the card and in the reply traces to the CoinGecko search response, or is a labelled rule", async () => {
    const fetchImpl = async () => new Response(JSON.stringify(FIXTURE.response), { status: 200, headers: { "content-type": "application/json" } });
    const client = getCoinGeckoClient({ apiKey: "test-key", fetchImpl })!.withOptions({ maxRetries: 0 });
    const lookup = await lookupTokenSearchForAnswer("popcat", { client, now: () => NOW, bypassCache: true });
    if (!lookup.found) throw new Error("expected candidates");
    const report = auditAnswer(
      {
        caseId: "chat-token-search-popcat",
        note: "",
        request: "chat /token popcat",
        requestText: "/token popcat",
        surfaces: [
          { id: "text", text: tokenSearchSummary(lookup.props) },
          { id: "card:TokenSearchCard", text: renderCardText("TokenSearchCard", lookup.props) },
        ],
        payloads: [{ ref: "data-token-search", doc: lookup.props }],
      },
      {
        upstream: collectLeaves(FIXTURE.response, "upstream", "coingecko /onchain/search/pools", { lengths: true }),
        sample: [],
        constants: RULE_CONSTANTS,
        computedPaths: COMPUTED_PATHS,
        computedCounts: COMPUTED_COUNTS,
        nowMs: NOW,
      },
    );
    expect(report.findings).toEqual([]);
    const counts = countClasses([report]);
    expect(counts.untraced).toBe(0);
    // Liquidity and 24h volume of five candidates at least.
    expect(counts.traced).toBeGreaterThanOrEqual(10);
  });
});
