/**
 * Run 80, through the real route: judge-style questions, the repository link, the swap quote's
 * cost, the vault in French, a pasted signature or wallet address, and the RWA card's questions.
 * Each is answered by the server with no model call; the look-alikes keep their earlier route.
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


/** The server answered alone (no model call, no unknown reply); upstream calls are checked by the caller. */
function answered(m: UIMessage): string {
  expect(modelCalls).toBe(0);
  expect(source(m)).toBe("deterministic");
  const said = text(m);
  expect(said).not.toContain("Sorry, I didn't understand that");
  expect(said).not.toContain(MODEL_TEXT);
  return said;
}


const { __resetVaultForTests } = await import("@/lib/bin/vault");
const { REPOSITORY_URL } = await import("@/lib/ai/app-asks");
const judge = await import("@/lib/ai/judge-asks");
beforeEach(() => __resetVaultForTests());
afterEach(() => __resetVaultForTests());

const WIF = "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm";
const WALLET = "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM";
const SIGNATURE = "5VERv8NMvzbJMEkV8xnrLkEaWRtSz9CosKDYjCJjBRnbJLgp8uirBgmQpjKhoR4tjF3ZpRzrFmBV6UjKdiSZkQUW";
const ATTRIBUTION = "Data by CoinGecko API (https://www.coingecko.com).";
const DISCLAIMER = "App-computed — not a CoinGecko field.";

describe("1. judge-style questions", () => {
  test("what it is, what it solves, and a named competitor", async () => {
    expect(serverText(await chat("what makes this different?"))).toBe(judge.buildDifferentReply());
    expect(serverText(await chat("what problem does this solve?"))).toBe(judge.buildProblemReply());
    const compare = serverText(await chat("how is this better than dexscreener?"));
    expect(compare).toBe(judge.buildCompareReply("DEX Screener"));
    expect(compare).toStartWith("I make no claim about DEX Screener");
    for (const said of [judge.buildDifferentReply(), judge.buildProblemReply(), compare]) {
      expect(said).toContain(DISCLAIMER);
      expect(said).toEndWith(ATTRIBUTION);
    }
  });

  test("why trust the flags, after a scan: the app's own rules", async () => {
    const scan = await turn([], "/scan");
    const rules = serverText(await chat("what do the flags mean?"));
    const said = serverText(await chat("why should i trust these flags?", { history: scan.history }));
    expect(said).toBe(judge.buildFlagsTrustReply(rules));
    expect(said).toContain(`- The rules: ${rules}`);
    expect(said).toContain("mint authority not reported revoked");
    expect(said).toEndWith(`${DISCLAIMER} ${ATTRIBUTION}`);
  });

  test("what to try, how to run it, and whether the data is live", async () => {
    for (const ask of ["show me something cool", "what should i try first?"]) expect(serverText(await chat(ask))).toBe(judge.buildTryFirstReply());
    const run = serverText(await chat("can i run it myself?"));
    expect(run).toBe(judge.buildRunLocalReply());
    expect(run).toContain("bun install && bun dev");
    expect(serverText(await chat("is the data live?"))).toBe(serverText(await chat("where does the data come from?")));
  });

  test("a token comparison and a start question keep their routes", async () => {
    expect(text(await chat("is wif better than bonk?"))).not.toContain("I make no claim about");
    expect(serverText(await chat("how do i start?"))).not.toBe(judge.buildTryFirstReply());
  });
});

describe("2. where the code is", () => {
  test("the repository link, and a license answer that does not start with Yes", async () => {
    const where = serverText(await chat("where is the code?"));
    expect(where).toStartWith(`The code is at ${REPOSITORY_URL}, released under the MIT License.`);
    const license = serverText(await chat("what license?"));
    expect(license).toStartWith("The code is released under the MIT License.");
    expect(license).toContain(`The repository is ${REPOSITORY_URL}.`);
    const open = serverText(await chat("is it open source?"));
    expect(open).toStartWith("Yes: the code is released under the MIT License.");
    for (const said of [where, license, open]) {
      expect(said).not.toContain("names no repository URL");
      expect(said.match(/https?:\/\/[^\s,]+[^\s,.]/g)).toEqual([REPOSITORY_URL]);
    }
  });
});

describe("3. after /swap 0.1 SOL to USDC", () => {
  test("what would i pay: the fee config's fee and the network fee, no new quote", async () => {
    const swap = await turn([], "/swap 0.1 SOL to USDC");
    expect(cardTypes(swap.reply)).toContain('"BlinkSwapCard"');
    modelCalls = 0;
    const reply = await chat("what would i pay on this swap?", { history: swap.history });
    const said = answered(reply);
    expect(said).toBe(judge.buildSwapCostReply({ inputSymbol: "SOL", outputSymbol: "USDC", source: "sample", hasAction: true }));
    expect(said).toStartWith("Two things, if you took the SOL → USDC quote above");
    expect(said).toContain("2% (200 bps) of the trade by default");
    expect(said).toContain("I quote no network fee figure");
    expect(cardTypes(reply)).toEqual([]);
    for (const ask of ["who gets the fee?", "can i lower the fee?"]) {
      modelCalls = 0;
      expect(answered(await chat(ask, { history: swap.history }))).not.toBe(said);
    }
  });

  test("with no quote above the question is not answered about one", async () => {
    expect(text(await chat("what would i pay on this swap?"))).not.toContain("Two things, if you took");
  });
});

describe("4. after /vault, in French, Spanish, German and Portuguese", () => {
  test("what it is, and whether the balance is private", async () => {
    const vault = await turn([], "/vault");
    const ask = async (words: string) => serverText(await chat(words, { history: vault.history }));
    const what = await ask("what is it exactly?");
    expect(what).toBe(judge.buildVaultWhatReply(false));
    for (const words of ["c'est quoi exactement?", "¿qué es esto?", "was ist das genau?", "o que é isso?"]) expect(await ask(words)).toBe(what);
    const hidden = await ask("is my balance private?");
    expect(hidden).toStartWith("Partly: the Shielded Vault uses Token-2022 Confidential Transfers");
    for (const words of ["est-ce que mon solde est privé?", "¿mi saldo es privado?", "ist mein guthaben privat?", "meu saldo é privado?"]) expect(await ask(words)).toBe(hidden);
    expect(await ask("combien ça coûte?")).toStartWith("The Shielded Vault charges no AnOnL fee.");
  });
});

describe("5. a pasted signature or wallet address", () => {
  test("nothing is fetched and nothing is looked up", async () => {
    const tx = await chat(`what happened in this transaction? ${SIGNATURE}`);
    expect(serverText(tx)).toBe(judge.buildChainLookupReply("transaction", null));
    expect(cardTypes(tx)).toEqual([]);
    expect(serverText(await chat(SIGNATURE))).toBe(judge.buildChainLookupReply("transaction", null));
    const wallet = await turn([], `what does this wallet hold? ${WALLET}`);
    expect(serverText(wallet.reply)).toBe(judge.buildChainLookupReply("wallet", WALLET));
    expect(cardTypes(wallet.reply)).toEqual([]);
    expect(serverText(await chat("is it a whale?", { history: wallet.history }))).toBe(judge.buildChainLookupReply("wallet", WALLET));
  });

  test("a mint with a token question still opens its dossier", async () => {
    const reply = await chat(`is this safe? ${WIF}`);
    expect(cardTypes(reply)).toContain('"TokenDossierCard"');
    expect(part<{ mint: string }>(reply, "data-token-dossier")?.mint).toBe(WIF);
    expect(text(reply)).not.toContain("I don't look up");
  });
});

describe("6. after /rwa", () => {
  test("real stock, the hours, and buying", async () => {
    const rwa = await turn([], "/rwa TSLA");
    expect(cardTypes(rwa.reply)).toContain('"RwaBreakdownCard"');
    const real = serverText(await chat("is this real stock?", { history: rwa.history }));
    expect(real).toStartWith("No: the TSLA card lists tokens, not shares.");
    expect(real).toContain("I make no claim about backing, redemption or shareholder rights");
    expect(real).toContain("CoinGecko API");
    const hours = serverText(await chat("what are the hours?", { history: rwa.history }));
    expect(hours).toBe(serverText(await chat("what is the nyse session split?", { history: rwa.history })));
    expect(hours).toContain("09:30–16:00 ET");
    expect(hours).toContain(DISCLAIMER);
    const buy = await chat("can i buy tesla here?", { history: rwa.history });
    expect(serverText(buy)).toBe(judge.buildBuyQuestionReply("SOL", "TSLA"));
    expect(cardTypes(buy)).toEqual([]);
  });

  test("an order with an amount still builds its quote", async () => {
    const reply = await chat("buy 1 sol of bonk");
    expect(cardTypes(reply)).toContain('"BlinkSwapCard"');
    expect(text(reply)).not.toContain("I assumed no amount");
  });
});
