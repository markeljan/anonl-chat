/**
 * First questions a visitor types with no card in view, through the real chat route with model
 * credentials on. Measured on anonl.fun on 2026-12-11 18:10 UTC: "what does unconfirmed mean"
 * reached the model and was answered about Solana transaction confirmation, "is wif a scam" got a
 * 7d price chart read, "what is a blink" got a swap card with no definition, and "what agents are
 * online" was told there is no roster. Each is now answered by the server, with no model call.
 * Keyless and offline, so cards are the saved samples and say so.
 */
import { afterAll, afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import { isStepCount, readUIMessageStream, ToolLoopAgent, type UIMessage, type UIMessageChunk } from "ai";
import { MockLanguageModelV4, simulateReadableStream } from "ai/test";

mock.module("server-only", () => ({}));

let modelCalls = 0;
const modelChunks = [
  { type: "stream-start", warnings: [] },
  { type: "text-start", id: "t1" },
  { type: "text-delta", id: "t1", delta: "A short plain answer from the model." },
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
const { resetRateLimitsForTests } = await import("@/lib/http/rate-limit");
const { getCoinGeckoCache } = await import("@/lib/coingecko/cache");
const { buildMetaReply } = await import("@/lib/ai/free-text-rules");
const { buildBlinkWhatLead, buildLabelAskReply } = await import("@/lib/ai/glossary-asks");
const { SWAP_ASSETS } = await import("@/lib/ai/swap-assets");

const savedFetch = globalThis.fetch;
const savedKey = process.env.COINGECKO_API_KEY;
afterAll(() => {
  mock.module("@/lib/ai/agent", () => realAgent);
  resetRateLimitsForTests();
});
beforeEach(() => {
  resetRateLimitsForTests();
  getCoinGeckoCache().invalidate();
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
/** The card types in the reply, from the data parts the server writes beside each card. */
const DATA_PART_CARDS: Record<string, string> = {
  "data-blink-quote": "BlinkSwapCard",
  "data-pool-scan": "PoolScanCard",
  "data-token-dossier": "TokenDossierCard",
  "data-scout-log": "ScoutLogCard",
  "data-token-search": "TokenSearchCard",
};
const cards = (m: UIMessage): string[] =>
  m.parts.flatMap((p) =>
    p.type === "data-card-evidence" ? [String((p as { data?: { cardType?: unknown } }).data?.cardType)] : DATA_PART_CARDS[p.type] ? [DATA_PART_CARDS[p.type]] : [],
  );
const blinkQuote = (m: UIMessage) => (m.parts.find((p) => p.type === "data-blink-quote") as { data?: Record<string, unknown> } | undefined)?.data;
const WIF = SWAP_ASSETS.WIF.mint;

describe("a card label asked about with no card in view is explained at once", () => {
  test.each([
    ["what does unconfirmed mean", "unconfirmed"],
    ["what does app-computed mean", "app_computed"],
    ["what does mint authority mean", "mint_authority"],
    ["what does freeze authority mean", "freeze_authority"],
    ["what does top 10 hold mean", "top10"],
    ["what does fdv mean", "fdv"],
    ["what is liquidity", "liquidity"],
    ["what is price impact", "price_impact"],
    ["what is a honeypot", "honeypot"],
    ["what does saved sample mean", "saved_sample"],
    ["what does live mean", "live"],
  ] as const)("'%s': the %s reply, no card, no model call", async (ask, term) => {
    const reply = await chat(ask);
    expect(modelCalls).toBe(0);
    expect(source(reply)).toBe("deterministic");
    expect(text(reply)).toBe(buildLabelAskReply(term));
    expect(cards(reply)).toEqual([]);
    expect(text(reply)).not.toContain("Sorry, I didn't understand");
  });

  test("'what does unconfirmed mean' is the scout's label, not transaction confirmation", async () => {
    const said = text(await chat("what does unconfirmed mean"));
    expect(said).toContain('"Unconfirmed" is a label on the scout log here, not a transaction status.');
    expect(said).toContain("GT Score is under 75 or missing");
    expect(said).toContain("App-computed — not a CoinGecko field.");
    expect(said).toContain("Data by CoinGecko API");
    expect(said).toContain("/scout");
  });

  test("'what is a honeypot' says the megafilter has no honeypot check on Solana and what is checked instead", async () => {
    const said = text(await chat("what is a honeypot"));
    expect(said).toContain("megafilter) has no honeypot check on Solana");
    expect(said).toContain("mint authority not reported revoked, freeze authority not reported revoked");
    expect(said).toContain("holder concentration");
  });

  test("'what does 1 of 6 flags mean' keeps the red-flag reply it had", async () => {
    const reply = await chat("what does 1 of 6 flags mean");
    expect(modelCalls).toBe(0);
    expect(text(reply)).toBe(buildMetaReply("risk_flags", { commandList: "" }));
  });

  test("'unconfirmed transaction' and 'what does it mean' still go to the model", async () => {
    for (const ask of ["unconfirmed transaction", "what does it mean"]) {
      modelCalls = 0;
      const reply = await chat(ask);
      expect(modelCalls).toBe(1);
      expect(text(reply)).not.toContain("not a transaction status");
    }
  });
});

describe("is X a scam goes where is X safe goes", () => {
  test.each(["is wif a scam", "is wif safe", "can i trust wif", "wif scam?", "is wif rugged", "is wif fake"])("'%s': the WIF dossier and the advice line, never a price read", async (ask) => {
    const reply = await chat(ask);
    expect(modelCalls).toBe(0);
    expect(source(reply)).toBe("deterministic");
    expect(reply.parts.some((p) => p.type === "data-token-dossier")).toBe(true);
    expect(text(reply)).toContain("saved WIF sample");
    expect(text(reply)).toMatch(/not investment advice/i);
    expect(cards(reply)).not.toContain("ChartCard");
    expect(text(reply)).not.toMatch(/\b(?:is safe|is a scam|is legit|is not a scam)\b/i);
  });

  test("'is wif a scam' and 'is wif safe' get the same reply", async () => {
    expect(text(await chat("is wif a scam"))).toBe(text(await chat("is wif safe")));
  });

  test("'is moodeng fake' is a name search with the advice line", async () => {
    const reply = await chat("is moodeng fake");
    expect(modelCalls).toBe(0);
    expect(text(reply)).toContain("Live token search is unavailable");
    expect(text(reply)).toContain("Not investment advice.");
  });

  test("'is this token a rug' with nothing in view says what to send", async () => {
    const reply = await chat("is this token a rug");
    expect(modelCalls).toBe(0);
    expect(text(reply)).toBe(buildLabelAskReply("token_unnamed"));
    expect(text(reply)).toContain("Send /token <mint>");
    expect(cards(reply)).toEqual([]);
  });

  test("'is this token a rug' after a dossier is that token's red-flag read", async () => {
    const history: Turn[] = [user(`/token ${WIF}`), { role: "assistant", parts: [{ type: "data-token-dossier", data: { requestedMint: WIF, mint: WIF, symbol: "WIF" } }] }];
    const reply = await chat("is this token a rug", history);
    expect(modelCalls).toBe(0);
    expect(text(reply)).toContain("Red flags for WIF");
    expect(text(reply)).not.toContain("I can't tell which token you mean");
  });

  test("'is wif a good buy' and 'is jup real time' keep the chart", async () => {
    for (const ask of ["is wif a good buy", "is jup real time"]) {
      const reply = await chat(ask);
      expect(cards(reply)).toContain("ChartCard");
      expect(reply.parts.some((p) => p.type === "data-token-dossier")).toBe(false);
    }
  });
});

describe("what is a blink: the explanation, then the card", () => {
  test.each(["what is a blink", "what are blinks", "how do blinks work", "what is a solana action"])("'%s'", async (ask) => {
    const reply = await chat(ask);
    expect(modelCalls).toBe(0);
    expect(source(reply)).toBe("deterministic");
    expect(text(reply)).toStartWith(`${buildBlinkWhatLead()}\n`);
    expect(text(reply)).toStartWith("A Blink is a shareable link to a Solana Action.");
    expect(cards(reply)).toEqual(["BlinkSwapCard"]);
    expect(blinkQuote(reply)).toMatchObject({ inputSymbol: "SOL", outputSymbol: "USDC", suggestedAmount: 0.5 });
  });

  test("the card's own line still follows the explanation", async () => {
    const explained = text(await chat("what is a blink"));
    const plain = text(await chat("/swap 0.5 SOL to USDC"));
    expect(explained).toBe(`${buildBlinkWhatLead()}\n${plain}`);
  });

  test("'/blink', '/swap' and 'what is a blink fee' carry no explanation", async () => {
    for (const ask of ["/blink", "/swap 0.5 SOL to USDC", "what is a blink fee"]) {
      const reply = await chat(ask);
      expect(text(reply)).not.toContain("A Blink is a shareable link");
      expect(cards(reply)).toEqual(["BlinkSwapCard"]);
    }
  });
});

describe("the $ANONL token and the roster, in words", () => {
  test.each(["what is the $ANONL token", "what does holding $ANONL give me"])("'%s': no swap card", async (ask) => {
    const reply = await chat(ask);
    expect(modelCalls).toBe(0);
    expect(text(reply)).toBe(buildLabelAskReply("anonl_token"));
    expect(cards(reply)).toEqual([]);
    expect(text(reply)).toContain("Token-2022 mint on Solana mainnet");
    expect(text(reply)).toContain("it has no liquidity pool");
  });

  test("'buy anonl' keeps the no-pool card it had", async () => {
    const reply = await chat("buy anonl");
    expect(cards(reply)).toEqual(["BlinkSwapCard"]);
    expect(text(reply)).toContain("$ANONL has no liquidity pool yet");
  });

  test.each(["what agents are online", "who is here"])("'%s' points at the People Here panel and names no one", async (ask) => {
    const reply = await chat(ask);
    expect(modelCalls).toBe(0);
    expect(text(reply)).toBe(buildLabelAskReply("roster"));
    expect(text(reply)).toContain("The People Here panel");
    expect(text(reply)).not.toMatch(/anon#\d/);
  });
});
