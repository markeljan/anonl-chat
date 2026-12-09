/**
 * How-to follow-ups seen failing on anonl.fun on 2026-12-09 (21:05 and 21:15 UTC), through the
 * real chat route with model credentials on. Each waited 6.1 s for the model and then got
 * "Sorry, I didn't understand that" (or a reply about pools). Each is now answered by the server
 * with no model call. Keyless, so dossiers, scans, RWA data and the scout log are labelled saved samples.
 */
import { afterAll, afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import { isStepCount, readUIMessageStream, ToolLoopAgent, type UIMessage, type UIMessageChunk } from "ai";
import { MockLanguageModelV4, simulateReadableStream } from "ai/test";

mock.module("server-only", () => ({}));

let gatewayOn = true;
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

const realAgent = await import("@/lib/ai/agent");
const { createAnOnLTools } = await import("@/lib/ai/tools");
mock.module("@/lib/ai/agent", () => ({
  ...realAgent,
  hasGatewayCredentials: () => gatewayOn,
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
const { getCoinGeckoCache } = await import("@/lib/coingecko/cache");
const { buildMetaReply } = await import("@/lib/ai/free-text-rules");
const { unresolvedFollowUpReply } = await import("@/lib/ai/follow-up");
const {
  alphaCiteReply,
  buildAnonlGetReply,
  buildBinUnlockHowToReply,
  buildLaunchCostReply,
  buildRecapShareReply,
  buildReferralsReply,
  buildSafetyCompareReply,
  buildVaultClaimReply,
  buildVaultCostReply,
} = await import("@/lib/ai/how-to-follow-ups");
const { resetQuotePreviewForTests } = await import("@/lib/agents/quote-preview");
const { resetRateLimitsForTests } = await import("@/lib/http/rate-limit");

const savedFetch = globalThis.fetch;
const savedKey = process.env.COINGECKO_API_KEY;
afterAll(() => {
  mock.module("@/lib/ai/agent", () => realAgent);
  resetRateLimitsForTests();
});
beforeEach(() => {
  // Off Vercel every caller shares the "direct" rate-limit bucket (the forwarding header is ignored),
  // so this file's sends would otherwise spend the chat limit of the route tests that run after it.
  resetRateLimitsForTests();
  getCoinGeckoCache().invalidate();
  resetQuotePreviewForTests();
  delete process.env.COINGECKO_API_KEY;
  globalThis.fetch = (async () => {
    throw new Error("offline test");
  }) as unknown as typeof fetch;
});
afterEach(() => {
  resetRateLimitsForTests();
  globalThis.fetch = savedFetch;
  if (savedKey === undefined) delete process.env.COINGECKO_API_KEY;
  else process.env.COINGECKO_API_KEY = savedKey;
  gatewayOn = true;
  modelCalls = 0;
});

type Turn = { role: "user" | "assistant"; parts: Array<Record<string, unknown>> };
const user = (text: string): Turn => ({ role: "user", parts: [{ type: "text", text }] });

let ip = 0;
async function chat(text: string, history: Turn[] = []): Promise<UIMessage> {
  const res = await POST(new Request("http://localhost/api/chat", {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": `10.86.0.${++ip}` },
    body: JSON.stringify({ messages: [...history, user(text)] }),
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
const cards = (m: UIMessage) => m.parts.filter((p) => p.type.startsWith("data-") && !["data-chat-source", "data-spec"].includes(p.type)).map((p) => p.type);

/** One turn as the page sends it back: the ask and the server's own reply parts. */
async function turn(ask: string, history: Turn[] = []): Promise<Turn[]> {
  gatewayOn = false;
  const reply = await chat(ask, history);
  gatewayOn = true;
  modelCalls = 0;
  return [...history, user(ask), { role: "assistant", parts: reply.parts as Array<Record<string, unknown>> }];
}

/** Asked with model credentials on: the server answers, the model is never called. */
async function serverAnswer(ask: string, history: Turn[] = []): Promise<UIMessage> {
  const reply = await chat(ask, history);
  expect(source(reply)).toBe("deterministic");
  expect(modelCalls).toBe(0);
  expect(text(reply)).not.toContain("Sorry, I didn't understand that");
  expect(text(reply)).not.toContain(MODEL_TEXT);
  return reply;
}

const UNKNOWN = realAgent.UNKNOWN_INTENT_REPLY;

describe("after /vault", () => {
  test("'how do I claim?' and 'what does it cost?' get the vault answers at once", async () => {
    const history = await turn("/vault");
    const claim = await serverAnswer("how do I claim?", history);
    expect(text(claim)).toBe(buildVaultClaimReply());
    expect(cards(claim)).toEqual([]);
    const cost = await serverAnswer("what does it cost?", history);
    expect(text(cost)).toBe(buildVaultCostReply());
    expect(cards(cost)).toEqual([]);
  });
});

describe("after /launch", () => {
  test("'what does it cost to launch?' answers the cost before the card line", async () => {
    const history = await turn("/launch");
    const reply = await serverAnswer("what does it cost to launch?", history);
    expect(text(reply).startsWith(`${buildLaunchCostReply()}\n`)).toBe(true);
    expect(cards(reply)).toEqual(["data-card-evidence"]);
    const it = await serverAnswer("what does it cost?", history);
    expect(text(it)).toBe(buildLaunchCostReply());
  });

  test("'how do I get some?' after an $ANONL question says there is no pool", async () => {
    const history = await turn("what is $ANONL used for?", await turn("/launch"));
    const reply = await serverAnswer("how do I get some?", history);
    expect(text(reply)).toBe(buildAnonlGetReply());
    expect(cards(reply)).toEqual([]);
  });
});

describe("after /scout", () => {
  test("'inspect the first one' reads a row of the server's scout log", async () => {
    const history = await turn("/scout");
    const reply = await serverAnswer("inspect the first one", history);
    expect(text(reply)).toMatch(/^Sample pool 1 on the scout log is pool name ".*" \(mint .{4}….{4}\)\. /);
    expect(text(reply)).not.toContain("without a pool scan");
    // A row the log does not have is said so, with no card.
    const missing = await serverAnswer("inspect #9", history);
    expect(text(missing)).toContain("The scout log does not have a row 9");
    expect(cards(missing)).toEqual([]);
  });

  test("'which one lost the most liquidity?' then 'inspect it' and 'quote it'", async () => {
    const history = await turn("/scout");
    const ranked = await serverAnswer("which one lost the most liquidity?", history);
    // Keyless: the log is a saved sample that measured nothing, and the reply says so.
    expect(text(ranked)).toContain("I can't rank moves right now");
    expect(text(ranked)).toContain("App-computed — not a CoinGecko field.");
    expect(text(ranked)).toContain("Data by CoinGecko API");
    const asked: Turn[] = [...history, user("which one lost the most liquidity?"), { role: "assistant", parts: ranked.parts as Array<Record<string, unknown>> }];
    for (const ask of ["inspect it", "quote it"]) {
      const reply = await serverAnswer(ask, asked);
      expect(text(reply)).toContain("I can't rank moves right now");
      expect(cards(reply)).toEqual([]);
    }
    const newest = await serverAnswer("what's the newest finding?", history);
    expect(text(newest)).toContain("There is no newest finding");
  });
});

describe("referrals", () => {
  test.each(["how do referrals work?", "what do I get for inviting?", "where is my referral link?"])("%p gets the referral rules", async (ask) => {
    const reply = await serverAnswer(ask);
    expect(text(reply)).toBe(buildReferralsReply());
    expect(text(reply)).toBe(buildMetaReply("referrals", "x"));
    expect(text(reply)).toContain("25% of the trade fee collected");
    expect(text(reply)).toContain("10% off trade fees");
    expect(text(reply)).toContain("Referrals quick action");
    expect(cards(reply)).toEqual([]);
  });
});

describe("after /bin and /recap", () => {
  test("'how do I unlock it?' gives the unlock steps and the price rule", async () => {
    const reply = await serverAnswer("how do I unlock it?", await turn("/bin"));
    expect(text(reply)).toBe(buildBinUnlockHowToReply());
    expect(text(reply)).toContain("$0.01 unless its author set another");
  });

  test("'share it' says the recap is an illustrative sample and what its buttons do", async () => {
    const reply = await serverAnswer("share it", await turn("/recap"));
    expect(text(reply)).toBe(buildRecapShareReply(true));
  });
});

describe("after a chart", () => {
  test.each(["y en 30 días?", "et sur 30 jours ?", "und über 30 tage?", "e em 30 dias?", "e in 30 giorni?"])("%p is the same coin at 30d", async (ask) => {
    const reply = await serverAnswer(ask, await turn("/chart sol 7d"));
    const card = (reply.parts.find((p) => p.type === "data-card-evidence") as { data?: { cardType: string; props: { symbol: string; timeframe: string } } } | undefined)?.data;
    expect(card?.cardType).toBe("ChartCard");
    expect(card?.props.symbol).toBe("SOL");
    // Keyless the saved sample may cover another window; the reply then says which one it shows.
    if (card?.props.timeframe !== "30d") expect(text(reply)).toContain("instead of 30d");
  });

  test("with no chart above, the foreign window is told so", async () => {
    const reply = await serverAnswer("y en 30 días?");
    expect(text(reply)).toBe(unresolvedFollowUpReply("chart", "30d"));
  });

  test("'which is safer?' after 'wif vs bonk' ranks nothing and offers both dossiers", async () => {
    const reply = await serverAnswer("which is safer?", await turn("wif vs bonk"));
    expect(text(reply)).toBe(buildSafetyCompareReply(["WIF", "BONK"], ["WIF", "BONK"]));
    expect(cards(reply)).toEqual([]);
  });
});

describe("a misspelt slash command", () => {
  test.each([
    ["/scna", "Did you mean /scan?"],
    ["/tokn wif", "Did you mean /token wif?"],
    ["/swpa 1 sol to usdc", "Did you mean /swap 1 sol to usdc?"],
  ])("%p suggests the command and runs nothing", async (ask, suggestion) => {
    const reply = await serverAnswer(ask);
    expect(text(reply).startsWith(suggestion)).toBe(true);
    expect(text(reply)).toContain("I did not run anything from it");
    // Suggest only: no quote, scan or dossier is built from a misspelling.
    expect(cards(reply)).toEqual([]);
  });

  test("a far miss keeps the plain unknown reply, byte for byte", async () => {
    const reply = await chat("/foo");
    expect(source(reply)).toBe("deterministic");
    expect(text(reply)).toBe(UNKNOWN);
    expect(text(await chat("/zzzzzz 1 sol"))).toBe(UNKNOWN);
  });
});

describe("after /rwa, /token and /alpha", () => {
  test("'which issuer has the most holders?' and 'show me the trades' say what the snapshot holds", async () => {
    const history = await turn("/rwa CRCL");
    const holders = await serverAnswer("which issuer has the most holders?", history);
    expect(text(holders)).toContain("I can't rank CRCL issuers by holders");
    expect(text(holders)).toContain("CoinGecko API");
    const trades = await serverAnswer("show me the trades", history);
    expect(text(trades)).toContain("I have no trade list to show in chat");
    expect(cards(trades)).toEqual([]);
  });

  test("'and its top traders?' and 'how old is it?' are answered from the server's dossier lookup", async () => {
    const history = await turn("/token wif");
    for (const ask of ["and its top traders?", "how old is it?"]) {
      const reply = await serverAnswer(ask, history);
      expect(text(reply)).toContain("Using the token in the dossier above, mint EKpQ…zcjm.");
    }
  });

  test("'cite the second one' explains the one item and its cite button", async () => {
    const reply = await serverAnswer("cite the second one", await turn("/alpha"));
    expect(text(reply)).toBe(alphaCiteReply(2));
    expect(text(reply)).not.toContain("pool scan");
  });
});
