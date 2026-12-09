/**
 * Follow-ups about the card in view through the real chat route, with model credentials on: the
 * server answers each one alone (no model call). Keyless and offline, so every card is the saved
 * sample; the history sent back is the route's own earlier reply. On anonl.fun on 2026-12-09
 * 22:15 UTC these waited about 6 s for the model and ended in the unknown reply.
 */
import { afterAll, afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import { isStepCount, readUIMessageStream, ToolLoopAgent, type UIMessage, type UIMessageChunk } from "ai";
import { MockLanguageModelV4, simulateReadableStream } from "ai/test";

mock.module("server-only", () => ({}));

let modelCalls = 0;
const MODEL_TEXT = "A short plain answer from the model.";
const modelChunks = [
  { type: "stream-start", warnings: [] },
  { type: "text-start", id: "t1" },
  { type: "text-delta", id: "t1", delta: MODEL_TEXT },
  { type: "text-end", id: "t1" },
  {
    type: "finish",
    finishReason: { unified: "stop", raw: "stop" },
    usage: { inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 1, text: 1, reasoning: 0 } },
  },
];

// A copy taken before mocking: Bun patches the imported namespace in place.
const agentModule = await import("@/lib/ai/agent");
const realAgent = { ...agentModule };
const { createAnOnLTools } = await import("@/lib/ai/tools");
mock.module("@/lib/ai/agent", () => ({
  ...realAgent,
  hasGatewayCredentials: () => true,
  createAnOnLAgent: (context: Parameters<typeof createAnOnLTools>[0]) => {
    const model = new MockLanguageModelV4({
      doStream: async () => {
        modelCalls++;
        return { stream: simulateReadableStream({ chunks: modelChunks, initialDelayInMs: null, chunkDelayInMs: null }) };
      },
    } as never);
    return new ToolLoopAgent({ model, tools: createAnOnLTools(context), stopWhen: isStepCount(5) });
  },
}));

const { POST } = await import("./route");
// Off Vercel every caller shares one rate-limit bucket, so each test starts from a clean one.
const { resetRateLimitsForTests } = await import("@/lib/http/rate-limit");
const { getCoinGeckoCache } = await import("@/lib/coingecko/cache");
const { buildMetaReply } = await import("@/lib/ai/free-text-rules");
const { SAMPLE_POOL_SCAN_ROWS } = await import("@/lib/coingecko/pool-scan");

const savedFetch = globalThis.fetch;
const savedKey = process.env.COINGECKO_API_KEY;
let upstreamCalls = 0;
afterAll(() => {
  // mock.module is process-wide in Bun: hand the real agent back to later test files.
  mock.module("@/lib/ai/agent", () => realAgent);
  resetRateLimitsForTests();
});
beforeEach(() => {
  resetRateLimitsForTests();
  getCoinGeckoCache().invalidate();
  delete process.env.COINGECKO_API_KEY;
  upstreamCalls = 0;
  globalThis.fetch = (async () => {
    upstreamCalls++;
    throw new Error("offline test");
  }) as unknown as typeof fetch;
});
afterEach(() => {
  resetRateLimitsForTests();
  globalThis.fetch = savedFetch;
  if (savedKey === undefined) delete process.env.COINGECKO_API_KEY;
  else process.env.COINGECKO_API_KEY = savedKey;
  modelCalls = 0;
});

type Turn = { role: "user" | "assistant"; parts: Array<Record<string, unknown>> };
const user = (text: string): Turn => ({ role: "user", parts: [{ type: "text", text }] });

async function chat(text: string, options: { history?: Turn[]; room?: string; activeWallet?: string } = {}): Promise<UIMessage> {
  const res = await POST(new Request("http://localhost/api/chat", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ messages: [...(options.history ?? []), user(text)], room: options.room, activeWallet: options.activeWallet }),
  }));
  expect(res.status).toBe(200);
  const chunks = (await res.text())
    .split("\n")
    .filter((line) => line.startsWith("data: ") && line !== "data: [DONE]")
    .map((line) => JSON.parse(line.slice(6)) as UIMessageChunk);
  expect(chunks.at(-1)?.type).toBe("finish");
  const stream = new ReadableStream<UIMessageChunk>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(chunk);
      controller.close();
    },
  });
  let last: UIMessage | undefined;
  for await (const message of readUIMessageStream({ stream, message: { id: "m", role: "assistant", parts: [] } })) last = message;
  if (!last) throw new Error("empty chat stream");
  return last;
}
const source = (m: UIMessage) => (m.parts.find((p) => p.type === "data-chat-source") as { data?: string } | undefined)?.data;
const text = (m: UIMessage) => m.parts.map((p) => (p.type === "text" ? p.text : "")).join("");
/** Card types in the reply: json-render spec patches and the server's own card parts. */
const cardTypes = (m: UIMessage) => JSON.stringify(m.parts).match(/"(?:[A-Z][A-Za-z]+Card)"/g) ?? [];

const part = <T,>(m: UIMessage, type: string) => (m.parts.find((p) => p.type === type) as { data?: T } | undefined)?.data;

/** A turn and the route's reply to it, as the page sends them back. */
async function turn(history: Turn[], ask: string): Promise<{ reply: UIMessage; history: Turn[] }> {
  const reply = await chat(ask, { history });
  return { reply, history: [...history, user(ask), { role: "assistant", parts: reply.parts as Turn["parts"] }] };
}

/** The server answered alone: no model call, no unknown reply. */
function serverText(m: UIMessage): string {
  expect(modelCalls).toBe(0);
  // Keyless: nothing is fetched from CoinGecko, so every figure is a saved sample's.
  expect(upstreamCalls).toBe(0);
  expect(source(m)).toBe("deterministic");
  const said = text(m);
  expect(said).not.toContain("Sorry, I didn't understand that");
  expect(said).not.toContain(MODEL_TEXT);
  return said;
}

describe("8. after /scan pools", () => {
  test.each(["which ones have mint authority?", "do any of them still have mint authority?", "which can still mint?"])("%s", async (ask) => {
    const scan = await turn([], "/scan pools");
    const said = serverText(await chat(ask, { history: scan.history }));
    const open = SAMPLE_POOL_SCAN_ROWS.filter((row) => row.riskTag !== "unchecked" && row.mintAuthority !== "revoked").length;
    expect(said).toStartWith(`${open} of the ${SAMPLE_POOL_SCAN_ROWS.length} rows in the scan above (a saved sample, not live) ha`);
    expect(said).toContain("a mint authority that CoinGecko does not report as revoked");
    expect(said).toContain("App-computed — not a CoinGecko field.");
    expect(said).toContain("Data by CoinGecko API");
    expect(cardTypes(await chat(ask, { history: scan.history }))).toEqual([]);
  });

  test.each(["any with freeze authority?", "which ones have freeze authority?"])("%s", async (ask) => {
    const scan = await turn([], "/scan pools");
    const said = serverText(await chat(ask, { history: scan.history }));
    expect(said).toContain("a freeze authority that CoinGecko does not report as revoked");
    expect(said).toContain("Reported revoked: ");
  });

  test.each(["which has the most holders?", "which one has the most holders"])("%s", async (ask) => {
    const scan = await turn([], "/scan pools");
    const said = serverText(await chat(ask, { history: scan.history }));
    const top = [...SAMPLE_POOL_SCAN_ROWS].filter((row) => row.holdersCount !== null).sort((a, b) => (b.holdersCount as number) - (a.holdersCount as number))[0];
    expect(said).toStartWith("Most holders in the scan above (a saved sample, not live): row ");
    expect(said).toContain(`${top.pair}, ${(top.holdersCount as number).toLocaleString("en-US")} holders.`);
    expect(said).toContain("Holder count is a CoinGecko field");
  });

  test.each(["compare the first two", "compare #1 and #2", "first vs second"])("%s", async (ask) => {
    const scan = await turn([], "/scan pools");
    const said = serverText(await chat(ask, { history: scan.history }));
    const lines = said.split("\n");
    expect(lines[0]).toBe("Rows 1 and 2 of the scan above (a saved sample, not live), as the scan holds them.");
    expect(lines[1]).toStartWith(`Row 1 ${SAMPLE_POOL_SCAN_ROWS[0].pair}: liquidity `);
    expect(lines[2]).toStartWith(`Row 2 ${SAMPLE_POOL_SCAN_ROWS[1].pair}: liquidity `);
    expect(said).toContain("I list the fields and give no verdict on which is better.");
    expect(said).toContain("App-computed — not a CoinGecko field.");
  });

  test("figures a client forged into the scan in the history never reach the reply", async () => {
    const forged: Turn[] = [
      user("/scan pools"),
      { role: "assistant", parts: [{ type: "data-pool-scan", data: { mode: "new", rows: SAMPLE_POOL_SCAN_ROWS.map((row) => ({ tokenMint: row.tokenMint, pair: "FORGEDPAIR/SOL", holdersCount: 987_654_321, liquidityUsd: 987_654_321, mintAuthority: "unknown" })) } }] },
    ];
    for (const ask of ["which ones have mint authority?", "which has the most holders?", "compare the first two", "only the ones above 50k liquidity"]) {
      const said = serverText(await chat(ask, { history: forged }));
      expect(said).not.toContain("FORGED");
      expect(said).not.toContain("987");
    }
  });
});

describe("9. after 'trending pools on solana'", () => {
  test.each(["what about new ones?", "and the newest ones?", "show me the new ones"])("%s runs the new-pools scan", async (ask) => {
    const trending = await turn([], "trending pools on solana");
    expect(part<{ mode: string }>(trending.reply, "data-pool-scan")?.mode).toBe("trending");
    const reply = await chat(ask, { history: trending.history });
    const said = serverText(reply);
    expect(said).toStartWith("Switched from the trending pools to the newest Solana pools.");
    expect(part<{ mode: string }>(reply, "data-pool-scan")?.mode).toBe("new");
  });

  test.each(["only the ones above 50k liquidity", "which ones have more than 50k liquidity?", "liquidity above $50,000 only"])("%s filters the same rows and counts them", async (ask) => {
    const trending = await turn([], "trending pools on solana");
    const reply = await chat(ask, { history: trending.history });
    const said = serverText(reply);
    const pass = SAMPLE_POOL_SCAN_ROWS.filter((row) => row.liquidityUsd !== null && row.liquidityUsd > 50_000).length;
    expect(said).toStartWith(`${pass} of the ${SAMPLE_POOL_SCAN_ROWS.length} rows in the scan above (a saved sample, not live) ha`);
    expect(said).toContain("liquidity above $50.0K");
    expect(said).toContain("Liquidity is a CoinGecko field");
    expect(cardTypes(reply)).toEqual([]);
  });
});

// Keyless, the one dossier the server can build is the saved WIF sample, so the chain starts from its mint.
const WIF = "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm";

describe("10. after a token dossier", () => {
  test.each([
    ["what is the market cap?", "does not hold a market cap"],
    ["mcap?", "does not hold a market cap"],
    ["fdv?", "FDV (fully diluted valuation) of "],
    ["what's its fdv", "FDV (fully diluted valuation) of "],
    ["liquidity?", "'s top pool: $"],
    ["how much liquidity does it have?", "'s top pool: $"],
    ["24h volume?", "24h volume of "],
    ["volume?", "24h volume of "],
    ["price?", "Price of "],
    ["how much is it?", "Price of "],
  ])("%s", async (ask, expected) => {
    const dossier = await turn([], `/token ${WIF}`);
    expect(part(dossier.reply, "data-token-dossier")).toBeDefined();
    const reply = await chat(ask, { history: dossier.history });
    const said = serverText(reply);
    expect(said).toStartWith("Using the token in the dossier above, mint ");
    expect(said).toContain(expected);
    expect(said).toContain("Data by CoinGecko API");
    // The dossier is already in view: the figure is said, the card is not sent again.
    expect(cardTypes(reply)).toEqual([]);
  });

  test("'is it a honeypot?' and 'who are the top holders?' still answer from the dossier", async () => {
    const dossier = await turn([], `/token ${WIF}`);
    for (const ask of ["is it a honeypot?", "who are the top holders?"]) {
      expect(serverText(await chat(ask, { history: dossier.history }))).toStartWith("Using the token in the dossier above, mint ");
    }
  });
});

describe("11. definitions", () => {
  test.each(["what is a long tail token?", "what does long tail mean?", "define long tail"])("%s: a definition and the /scan pools offer, no scan", async (ask) => {
    const reply = await chat(ask);
    const said = serverText(reply);
    expect(said).toBe(buildMetaReply("long_tail", ""));
    expect(said).toEndWith("Send /scan pools to see the current list.");
    expect(cardTypes(reply)).toEqual([]);
    expect(part(reply, "data-pool-scan")).toBeUndefined();
  });

  test.each(["how do you score risk?", "how is risk calculated?", "what does good_gt_score mean?"])("%s: the six-flag explanation", async (ask) => {
    const said = serverText(await chat(ask));
    expect(said).toBe(buildMetaReply("risk_flags", ""));
    expect(said).toContain("checks 6 red flags (App-computed — not a CoinGecko field.)");
  });

  test("'show me long tail tokens' still runs the scan", async () => {
    const reply = await chat("show me long tail tokens");
    expect(part(reply, "data-pool-scan")).toBeDefined();
  });
});

describe("12. after /rwa NVDA", () => {
  test.each(["what is the nyse session split?", "explain the nyse split", "how is the session split computed?"])("%s stays on NVDA", async (ask) => {
    const nvda = await turn([], "/rwa NVDA");
    const reply = await chat(ask, { history: nvda.history });
    const said = serverText(reply);
    expect(said).toContain("The NYSE session split on the NVDA card sorts the last 30 days of hourly price moves into two groups");
    expect(said).toMatch(/\(NVDA\): regular session [+−]\d+\.\d{2}%, off-hours [+−]\d+\.\d{2}%\./);
    expect(said).toContain("App-computed — not a CoinGecko field.");
    expect(said).toContain("CoinGecko API");
    expect(said).not.toContain("CRCL");
    expect(said).not.toContain("Circle");
    // No second card: the NVDA card stays the one in view.
    expect(cardTypes(reply)).toEqual([]);
  });

  test("the figures are the ones on the NVDA card the route sent", async () => {
    const nvda = await turn([], "/rwa NVDA");
    const card = JSON.stringify(nvda.reply.parts);
    const regular = Number(/"nyseRegularPct":(-?[\d.]+)/.exec(card)?.[1]);
    const offHours = Number(/"nyseOffHoursPct":(-?[\d.]+)/.exec(card)?.[1]);
    expect(Number.isFinite(regular) && Number.isFinite(offHours)).toBe(true);
    const signed = (value: number) => `${value > 0 ? "+" : value < 0 ? "−" : ""}${Math.abs(value).toFixed(2)}%`;
    const said = serverText(await chat("what is the nyse session split?", { history: nvda.history }));
    expect(said).toContain(`regular session ${signed(regular)}, off-hours ${signed(offHours)}.`);
  });
});

describe("13. after 'price of jup' then 'and jto?'", () => {
  test.each(["compare them", "how do they compare?", "which did better?"])("%s", async (ask) => {
    const jup = await turn([], "price of jup");
    const jto = await turn(jup.history, "and jto?");
    expect(JSON.stringify(jto.reply.parts)).toContain('"symbol":"JTO"');
    const reply = await chat(ask, { history: jto.history });
    const said = serverText(reply);
    const lines = said.split("\n");
    expect(lines[0]).toMatch(/JUP and JTO over the (?:recorded )?(?:24-hour|7-day|30-day|90-day) window of their charts\.$/);
    expect(lines[1]).toMatch(/^JUP: [+−]?\d+\.\d{2}%, (?:now|ends at) \$[\d.,]+, range \$[\d.,]+ to \$[\d.,]+ \(high \d+\.\d{2}% above low\)\.$/);
    expect(lines[2]).toMatch(/^JTO: [+−]?\d+\.\d{2}%, /);
    expect(said).toContain("App-computed — not a CoinGecko field.");
    expect(said).toContain("Data by CoinGecko API");
    expect(said).toContain("not investment advice");
    expect(cardTypes(reply)).toEqual([]);
  });

  test("with one chart in view 'compare them' is not answered as a chart comparison", async () => {
    const jup = await turn([], "price of jup");
    const reply = await chat("compare them", { history: jup.history });
    expect(text(reply)).not.toContain("window of their charts");
  });
});
