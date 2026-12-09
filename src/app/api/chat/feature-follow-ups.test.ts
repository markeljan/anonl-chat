/**
 * Seven defects seen on anonl.fun on 2026-12-09 23:27 UTC, through the real chat route with model
 * credentials on: the server answers each one alone (no model call), and each look-alike keeps the
 * route it had. Keyless and offline, so every card is the saved sample; the history sent back is
 * the route's own earlier reply.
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
const { DEFAULT_FEE_CONFIG } = await import("@/contracts/rewards");
const { listMcpToolNames } = await import("@/lib/agents/mcp");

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


/** The earlier turns, each answered by the route, as the page would send them back. */
async function after(...asks: string[]): Promise<Turn[]> {
  let history: Turn[] = [];
  for (const ask of asks) history = (await turn(history, ask)).history;
  resetRateLimitsForTests();
  return history;
}
/** The server did not take the message: it went to the model. */
async function reachesModel(ask: string, history: Turn[]): Promise<void> {
  const reply = await chat(ask, { history });
  expect(source(reply)).toBe("gateway");
  expect(modelCalls).toBe(1);
}
const NYSE_EXPLAINER = "The NYSE session split on the NVDA card";
const WALLET = "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU";

describe("1. after /rwa NVDA: only the split itself gets the split reply", () => {
  test.each(["does my login session work on mobile?", "what does market hours mean for crypto?", "how long does a session last?", "does it work after hours?"])(
    "look-alike, not the split: %s",
    async (ask) => {
      const history = await after("/rwa NVDA");
      const reply = await chat(ask, { history });
      expect(text(reply)).not.toContain(NYSE_EXPLAINER);
      expect(text(reply)).not.toContain("regular session");
    },
  );

  test.each(["is the session split good?", "is the off-hours return bullish?", "is the nyse split a buy signal?"])("a judgement is declined first: %s", async (ask) => {
    const said = serverText(await chat(ask, { history: await after("/rwa NVDA") }));
    expect(said).toStartWith("I can't call a session split good or bad");
    expect(said).toContain(NYSE_EXPLAINER);
    expect(said).toContain("App-computed — not a CoinGecko field.");
    expect(said).toContain("Data by CoinGecko API");
    expect(said).toContain("not investment advice");
  });

  test.each(["what is the nyse session split?", "how is the session split computed?", "what does the off-hours return mean?", "explain the regular session figure"])(
    "the explain form still answers, with no verdict line: %s",
    async (ask) => {
      const said = serverText(await chat(ask, { history: await after("/rwa NVDA") }));
      expect(said).toContain(NYSE_EXPLAINER);
      expect(said).not.toContain("I can't call a session split good or bad");
      expect(said).toContain("App-computed — not a CoinGecko field.");
      expect(said).toContain("Data by CoinGecko API");
    },
  );

  test("with no RWA card in the chat a judgement ask is not answered as the split", async () => {
    const reply = await chat("is the session split good?");
    expect(text(reply)).not.toContain("The NYSE session split on the");
  });
});

describe("2. two charts in view: compare them over a named window", () => {
  test.each([
    ["compare them over 30 days", "30-day"],
    ["which did better this month?", "30-day"],
    ["compare them 7d", "7-day"],
    ["compare them over the last 24 hours", "24-hour"],
    ["how do they compare over 90 days?", "90-day"],
  ])("%s", async (ask, window) => {
    const reply = await chat(ask, { history: await after("price of jup", "and jto?") });
    const said = serverText(reply);
    expect(said).toContain(`JUP and JTO over the recorded ${window} window of their charts.`);
    expect(said).toContain("JUP: ");
    expect(said).toContain("JTO: ");
    expect(said).toContain("App-computed — not a CoinGecko field.");
    expect(said).toContain("Data by CoinGecko API");
    expect(said).not.toContain("Charts support");
    expect(cardTypes(reply)).toEqual([]);
  });

  test("an unsupported window: the nearest one, and the usual note", async () => {
    const said = serverText(await chat("compare them over 5 years", { history: await after("price of jup", "and jto?") }));
    expect(said).toContain("JUP and JTO over the recorded 90-day window of their charts.");
    expect(said).toEndWith("Charts support 24h, 7d, 30d, 90d, so showing 90d (nearest to 5 years).");
  });

  test("no window named: the window the charts show, as before", async () => {
    const said = serverText(await chat("compare them", { history: await after("price of jup", "and jto?") }));
    expect(said).toContain("JUP and JTO over the recorded 7-day window of their charts.");
  });

  test("look-alikes: no two charts in the chat, or another coin named", async () => {
    await reachesModel("compare them over 30 days", []);
    modelCalls = 0;
    resetRateLimitsForTests();
    const named = await chat("compare them to bitcoin over 30 days", { history: await after("price of jup", "and jto?") });
    expect(text(named)).not.toContain("JUP and JTO over the recorded");
  });
});

describe("3. after /vault", () => {
  test("is it private?", async () => {
    const said = serverText(await chat("is it private?", { history: await after("/vault") }));
    expect(said).toStartWith("Partly: the Shielded Vault uses Token-2022 Confidential Transfers for $ANONL");
    expect(said).toContain("what that hides is amounts, not activity");
    expect(said).toContain("The app holds no proof keys");
    expect(said).toContain("it is not a privacy guarantee or advice");
  });

  test("how do i withdraw?", async () => {
    const said = serverText(await chat("how do i withdraw?", { history: await after("/vault") }));
    expect(said).toStartWith("To withdraw from the Shielded Vault");
    expect(said).toContain("pick Withdraw, enter an amount and press Review plan");
    expect(said).toContain("(1) Generate equality and range proofs locally");
    expect(said).toContain("The app does not generate them");
    expect(said).toContain("token2022_plan_preview");
    expect(said).toContain("I name no amount you could withdraw");
  });

  test("how do i deposit?", async () => {
    const said = serverText(await chat("how do i deposit?", { history: await after("/vault") }));
    expect(said).toStartWith("To deposit into the Shielded Vault");
    expect(said).toContain("(2) Deposit public tokens into encrypted pending balance. A deposit needs no proof.");
    expect(said).toContain("Apply pending balance then moves it to the available balance");
    expect(said).toContain("token2022_mainnet");
  });

  test.each(["what is my shielded balance?", "how much do i have in the vault?", "is that my real balance?"])("no balance is stated for the visitor: %s", async (ask) => {
    const reply = await chat(ask, { history: await after("/vault") });
    const said = serverText(reply);
    expect(said).toStartWith("I can't tell you a shielded balance, and I state no figure.");
    expect(said).toContain("The card above is a sample vault, not your wallet");
    expect(said).toContain("Only your own client keys can decrypt it");
    // Not one digit: no balance, no claimable amount, no sample figure.
    expect(said).not.toMatch(/\d/);
    expect(cardTypes(reply)).toEqual([]);
  });

  test.each(["is it private?", "how do i withdraw?", "how do i deposit?", "what is my shielded balance?"])("every vault reply says the card is a sample: %s", async (ask) => {
    const said = serverText(await chat(ask, { history: await after("/vault") }));
    expect(said).toContain("The card above is a sample vault, not your wallet: no wallet is connected in this chat.");
  });

  test("with a wallet connected the card is called a preview, and still no balance is stated", async () => {
    const said = text(await chat("what is my shielded balance?", { history: await after("/vault"), activeWallet: WALLET }));
    expect(said).toContain("The card above is a preview for the connected wallet, not a confirmed balance.");
    expect(said).not.toContain(WALLET);
    expect(said).not.toMatch(/\d/);
  });

  test("the questions the vault already answered keep their replies", async () => {
    const history = await after("/vault");
    expect(serverText(await chat("how do i claim?", { history }))).toStartWith("To claim from the Shielded Vault:");
    resetRateLimitsForTests();
    expect(serverText(await chat("how much does it cost?", { history }))).toStartWith("The Shielded Vault charges no AnOnL fee.");
  });

  test.each(["is it private?", "how do i withdraw?", "how do i deposit?"])("look-alike: with no vault card the model is asked: %s", async (ask) => {
    await reachesModel(ask, []);
  });

  test("look-alike: after another card the vault reply is not given", async () => {
    const reply = await chat("how do i withdraw?", { history: await after("/launch") });
    expect(text(reply)).not.toContain("To withdraw from the Shielded Vault");
  });
});

describe("4. after /launch", () => {
  test.each(["who gets the fees?", "where do the fees go?", "how is the fee split?"])("%s", async (ask) => {
    const reply = await chat(ask, { history: await after("/launch") });
    const said = serverText(reply);
    const fee = DEFAULT_FEE_CONFIG;
    expect(said).toStartWith("Nobody, today: a launch here is a saved plan. Nothing is minted and nothing trades, so no fee is collected");
    expect(said).toContain(`${fee.totalFeeBps / 100}% by default, from the fee config`);
    expect(said).toContain(`${fee.protocolShareBps / 100}% to the protocol treasury`);
    expect(said).toContain(`${fee.creatorShareBps / 100}% to the creator`);
    expect(said).toContain(`${fee.alphaShareBps / 100}% shared among the alpha sources`);
    expect(said).toContain(`the referrer ${fee.referrerShareOfFeePct}% of the collected fee`);
    // The generic three-rails paragraph is not the answer.
    expect(said).not.toContain("x402");
    expect(cardTypes(reply)).toEqual([]);
  });

  test.each(["what happens after i launch?", "then what?", "does it actually get minted?"])("%s", async (ask) => {
    const reply = await chat(ask, { history: await after("/launch") });
    const said = serverText(reply);
    expect(said).toStartWith("After you press Save launch plan, the app saves a launch record and that is all: it does not create a token.");
    expect(said).toContain("nothing is minted on Solana, there is no pool and nothing trades");
    expect(said).toContain("its Blink is disabled");
    expect(said).toContain("No fee is charged");
    // The launch card is not just shown again.
    expect(cardTypes(reply)).toEqual([]);
  });

  test("look-alikes: without the launch card the asks keep their usual replies", async () => {
    const fees = await chat("who gets the fees?");
    expect(text(fees)).not.toContain("Nobody, today: a launch here is a saved plan");
    resetRateLimitsForTests();
    const launch = await chat("what happens after i launch?");
    expect(cardTypes(launch)).toContain('"TokenLaunchCard"');
    resetRateLimitsForTests();
    const afterVault = await chat("who gets the fees?", { history: await after("/vault") });
    expect(text(afterVault)).not.toContain("Nobody, today: a launch here is a saved plan");
  });

  test("the cost question after the launch card keeps its reply", async () => {
    expect(serverText(await chat("how much does it cost?", { history: await after("/launch") }))).toStartWith("Saving a launch plan costs nothing");
  });
});

describe("5. a recap for a wallet", () => {
  test.each(["show my wallet recap", `recap for ${WALLET}`, "recap of my trades", "show my pnl recap"])("%s", async (ask) => {
    const reply = await chat(ask, { history: await after("/recap") });
    const said = serverText(reply);
    expect(said).toStartWith("I can't make a recap for a wallet: the recap card is an illustrative fee-split sample");
    expect(said).toContain("not read from any wallet or transaction");
    expect(said).toContain("GET /api/rewards?wallet=<address>");
    expect(said).toContain("pick Shielded claim and press Review plan");
    // The address sent is never repeated, and the sample card is still the one shown.
    expect(said).not.toContain(WALLET);
    expect(cardTypes(reply)).toContain('"TradeRecapCard"');
  });

  test("the same without any earlier turn", async () => {
    expect(serverText(await chat("show my wallet recap"))).toStartWith("I can't make a recap for a wallet");
  });

  test("look-alikes: a plain recap ask keeps the sample's own summary", async () => {
    for (const ask of ["/recap", "show me a recap", "what does a trade recap look like?"]) {
      resetRateLimitsForTests();
      const said = text(await chat(ask));
      expect(said).not.toContain("I can't make a recap for a wallet");
      expect(said).toContain("Illustrative sample, not an executed trade");
    }
  });
});

describe("6. MCP tools, limits and what agents pay", () => {
  const MCP_ASK = "how do i connect an agent over mcp?";

  test("what tools are there? after the MCP question: every tool the server lists", async () => {
    const said = serverText(await chat("what tools are there?", { history: await after(MCP_ASK) }));
    const tools = listMcpToolNames();
    expect(said).toStartWith(`The MCP server at POST /api/mcp has ${tools.length} tools.`);
    for (const tool of tools) expect(said).toContain(`- ${tool}: `);
    expect(said.split("\n").filter((line) => line.startsWith("- anonl_"))).toHaveLength(tools.length);
  });

  test.each(["is there a rate limit?", "what are the rate limits?", "how many requests can i make per minute?"])("%s", async (ask) => {
    const said = serverText(await chat(ask, { history: await after(MCP_ASK) }));
    expect(said).toStartWith("Yes. Requests are limited per client address, in fixed windows:");
    expect(said).toContain("30 a minute for tools/call");
    expect(said).toContain("HTTP 429 with a Retry-After header");
    expect(said).toContain("not a global quota");
  });

  test.each(["do agents need to pay?", "is the api free?", "is the mcp free?"])("%s", async (ask) => {
    const said = serverText(await chat(ask, { history: await after(MCP_ASK) }));
    expect(said).toStartWith("Mostly free. What an agent pays for, and what it does not:");
    expect(said).toContain(`every MCP tool at POST /api/mcp (${listMcpToolNames().length} tools; the route has no payment step)`);
    expect(said).toContain(`an agent's first ${DEFAULT_FEE_CONFIG.promoFreePostLimit} Board posts`);
    expect(said).toContain(`an anti-spam fee from $${DEFAULT_FEE_CONFIG.dynamicSpamBaseFeeUsd}`);
    expect(said).toContain("HTTP 402");
  });

  test.each(["is the api free?", "is there a rate limit?", "what tools can an agent call?"])("standalone, with no earlier turn: %s", async (ask) => {
    serverText(await chat(ask));
  });

  test("what mcp tools are there? keeps the MCP reply, which names every tool", async () => {
    const said = serverText(await chat("what mcp tools are there?"));
    for (const tool of listMcpToolNames()) expect(said).toContain(tool);
    expect(said).toContain("POST /api/mcp");
  });

  test("is it free? after the MCP question", async () => {
    expect(serverText(await chat("is it free?", { history: await after(MCP_ASK) }))).toStartWith("Mostly free.");
  });

  test("look-alikes: a bare tools ask with no MCP question before it goes to the model", async () => {
    await reachesModel("what tools are there?", []);
    modelCalls = 0;
    resetRateLimitsForTests();
    const afterScan = await chat("what tools are there?", { history: await after("/scan pools") });
    expect(text(afterScan)).not.toContain("The MCP server at POST /api/mcp has");
  });
});

describe("7. scan follow-ups in Spanish, French, German and Portuguese", () => {
  test.each(["cual es el mas seguro?", "¿cuál es el más seguro?", "le plus sûr ?", "welcher ist am sichersten?", "qual é o mais seguro?"])("safest: %s", async (ask) => {
    const said = serverText(await chat(ask, { history: await after("/scan pools") }));
    expect(said).toStartWith("Fewest red flags in the scan above");
    expect(said).toEndWith(" I answer in English.");
    expect(said).toContain("App-computed — not a CoinGecko field.");
  });

  test.each(["el mas arriesgado", "le plus risqué ?", "qual é o mais arriscado?", "el menos seguro"])("riskiest: %s", async (ask) => {
    const said = serverText(await chat(ask, { history: await after("/scan pools") }));
    expect(said).toStartWith("Most red flags in the scan above");
    expect(said).toEndWith(" I answer in English.");
  });

  test.each([
    ["et le deuxième?", 2],
    ["zeig mir den ersten", 1],
    ["muéstrame el tercero", 3],
    ["o primeiro", 1],
  ])("%s is row %d", async (ask, row) => {
    const said = serverText(await chat(ask, { history: await after("/scan pools") }));
    expect(said).toStartWith(`Row ${row} of the most recent scan in this chat is mint `);
    expect(said).toEndWith(" I answer in English.");
  });

  test("the English follow-ups carry no such line", async () => {
    const said = serverText(await chat("which is the safest?", { history: await after("/scan pools") }));
    expect(said).not.toContain("I answer in English.");
    expect(said).toStartWith("Fewest red flags in the scan above");
  });

  test.each(["cual es el mas seguro?", "et le deuxième?", "zeig mir den ersten"])("look-alike: with no scan in the chat the model is asked: %s", async (ask) => {
    await reachesModel(ask, []);
  });

  test.each(["are you sure?", "sure", "der die das", "c'est la vie", "hola, como estas?"])("look-alike: other words are not read through the table: %s", async (ask) => {
    const reply = await chat(ask, { history: await after("/scan pools") });
    expect(text(reply)).not.toContain("I answer in English.");
  });
});
