/**
 * Questions about the app itself through the real chat route, with model credentials on: the
 * server answers each one alone (no model call), with no card. On anonl.fun on 2026-12-09
 * 22:05 UTC these waited about 6 s for the model and mostly ended in the unknown reply.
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
const { buildAppAskReply, REPOSITORY_URL, buildCommandsReply } = await import("@/lib/ai/app-asks");
const { buildMetaReply } = await import("@/lib/ai/free-text-rules");
const { ROOM_DEFINITIONS } = await import("@/contracts/rooms");
const { ANONL_MAINNET_MINT } = await import("@/lib/solana/anonl-token");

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

/** The server answered alone: no model call, no CoinGecko call, no card, no unknown reply. */
function expectServerText(m: UIMessage): string {
  expect(modelCalls).toBe(0);
  expect(upstreamCalls).toBe(0);
  expect(source(m)).toBe("deterministic");
  expect(cardTypes(m)).toEqual([]);
  const said = text(m);
  expect(said).not.toContain("Sorry, I didn't understand that");
  expect(said).not.toContain(MODEL_TEXT);
  return said;
}

describe("2. the Board", () => {
  test.each([
    ["what is verified vs unranked?", "board_tags"],
    ["what does flagged mean?", "board_tags"],
    ["show me the verified posts", "board_filter"],
    ["hide unranked", "board_filter"],
    ["only show verified", "board_filter"],
    ["/board", "board_how_to"],
    ["how does the board work?", "board_how_to"],
    ["how do I post to the board?", "board_post"],
    ["can I post here?", "board_post"],
    ["who are the moderators?", "moderators"],
    ["who verifies the posts?", "moderators"],
    ["how do I become a moderator?", "moderator_join"],
  ] as const)("%s", async (ask, topic) => {
    expect(expectServerText(await chat(ask))).toBe(buildAppAskReply(topic));
  });

  test("'who are the moderators?' then 'how do I become one?'", async () => {
    const first = await chat("who are the moderators?");
    const history: Turn[] = [user("who are the moderators?"), { role: "assistant", parts: first.parts as Turn["parts"] }];
    for (const ask of ["how do I become one?", "can I be one?"]) {
      const said = expectServerText(await chat(ask, { history }));
      expect(said).toBe(buildAppAskReply("moderator_join"));
      expect(said).toContain("You can't become a moderator in the app today");
    }
  });
});

describe("3. about the app", () => {
  test.each([
    ["who built this?", "builders"],
    ["who made anonl.fun?", "builders"],
    ["is it open source?", "open_source"],
    ["where can I see the source code?", "open_source"],
    ["what is the token address?", "anonl_mint"],
    ["what is the $ANONL mint?", "anonl_mint"],
    ["whats the anonl contract address", "anonl_mint"],
  ] as const)("%s", async (ask, topic) => {
    const said = expectServerText(await chat(ask));
    expect(said).toBe(buildAppAskReply(topic, { promptText: ask }));
    if (topic === "anonl_mint") expect(said.match(/\b[1-9A-HJ-NP-Za-km-z]{32,44}\b/g)).toEqual([ANONL_MAINNET_MINT]);
    // The one link the app gives is the submission's repository, and only when the code is asked about.
    else if (topic === "open_source") expect(said.match(/https?:\/\/[^\s,]+[^\s,.]/g)).toEqual([REPOSITORY_URL]);
    else expect(said).not.toMatch(/https?:\/\//);
  });
});

describe("4. rooms", () => {
  test.each(["what rooms are there?", "list the rooms", "which channels can I join?"])("%s", async (ask) => {
    const said = expectServerText(await chat(ask, { room: "whale-tape" }));
    expect(said).toBe(buildAppAskReply("rooms", { room: "whale-tape" }));
    for (const room of ROOM_DEFINITIONS) expect(said).toContain(room.label);
  });

  test.each(["what is the solana trenches room for?", "what's the solana room about?", "tell me about the solana-trenches channel"])(
    "%s: the room's topic, never a SOL chart",
    async (ask) => {
      const said = expectServerText(await chat(ask, { room: "solana-trenches" }));
      expect(said).toStartWith("#solana-trenches is for: ");
      expect(said).not.toMatch(/\$\d/);
    },
  );

  test.each(["switch to the rwa room", "take me to the rwa-stocks room", "go to #rwa-stocks"])("%s: how to switch, then /rwa CRCL", async (ask) => {
    const said = expectServerText(await chat(ask, { room: "solana-trenches" }));
    expect(said).toStartWith("I can't switch rooms from the chat.");
    expect(said).toContain("pick #rwa-stocks in the Room Directory");
    expect(said).toContain("send /rwa CRCL here");
  });
});

describe("5. the command list", () => {
  test.each(["what commands are there?", "list commands", "commands", "/commands", "/help", "which commands do you support?"])("%s: one line per command", async (ask) => {
    const said = expectServerText(await chat(ask));
    expect(said).toBe(buildCommandsReply());
    expect(said.split("\n").filter((line) => line.startsWith("- /")).length).toBeGreaterThan(10);
  });
});

describe("6. asks the model used to answer slowly", () => {
  test.each(["is this coingecko data?", "does this use coingecko?", "where do the prices come from?"])("%s", async (ask) => {
    const said = expectServerText(await chat(ask));
    expect(said).toBe(buildMetaReply("data_source", ""));
    expect(said).toContain("CoinGecko API (https://www.coingecko.com)");
  });

  test.each(["how fresh is it?", "how often is the data updated?", "is this real-time?"])("%s", async (ask) => {
    const said = expectServerText(await chat(ask));
    expect(said).toBe(buildAppAskReply("data_freshness"));
    expect(said).toContain("Data by CoinGecko API (https://www.coingecko.com).");
  });

  test.each([
    ["do I need a wallet to use this?", "wallet_needed"],
    ["can I use this without a wallet?", "wallet_needed"],
    ["is a wallet required?", "wallet_needed"],
    ["is my wallet safe?", "wallet_safety"],
    ["can you access my funds?", "wallet_safety"],
    ["is it safe to connect my phantom wallet?", "wallet_safety"],
  ] as const)("%s", async (ask, topic) => {
    expect(expectServerText(await chat(ask))).toBe(buildAppAskReply(topic));
  });

  test.each(["what is my balance?", "show my wallet balance", "how much SOL do I have?"])("%s, signed out: no wallet connected, and where balances show", async (ask) => {
    const said = expectServerText(await chat(ask));
    expect(said).toBe(buildAppAskReply("wallet_balance"));
    expect(said).toStartWith("No wallet is connected in this chat");
    expect(said).toContain("Connect Solana wallet");
  });

  test("what is my balance?, signed in: the short address and no figure", async () => {
    const wallet = "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU";
    const said = expectServerText(await chat("what is my balance?", { activeWallet: wallet }));
    expect(said).toStartWith("Your connected wallet is 7xKX…gAsU.");
    expect(said).not.toMatch(/\d[\d,.]*\s*(?:SOL|USDC|ANONL)\b/);
    // A value that is not a Solana address is dropped, not echoed.
    const bad = expectServerText(await chat("what is my balance?", { activeWallet: "<script>alert(1)</script>" }));
    expect(bad).toBe(buildAppAskReply("wallet_balance"));
  });
});

describe("controls: asks that keep their route", () => {
  test("'what is the mint authority?' still goes to the model", async () => {
    const reply = await chat("what is the mint authority?");
    expect(modelCalls).toBe(1);
    expect(text(reply)).toContain(MODEL_TEXT);
  });

  test("'how do I connect my wallet' keeps the wallet-connect reply", async () => {
    expect(expectServerText(await chat("how do I connect my wallet"))).toBe(buildMetaReply("wallet_connect", ""));
  });

  test("'how do I become one?' with nothing before it is not answered as a moderator ask", async () => {
    const reply = await chat("how do I become one?");
    expect(text(reply)).not.toContain("moderator");
  });
});
