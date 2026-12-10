/**
 * Run 82, through the real route: a dollar amount in a swap order is never read as a token
 * amount, amounts the desk does not read are refused, and scan, whale, developer, credits,
 * lost-funds, model and small-talk asks are answered by the server with no model call.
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
const { buildFeatureHowToReply } = await import("@/lib/ai/free-text-rules");
const { ANONL_CREDIT_SCHEDULE } = await import("@/contracts/rewards");
const { detectChatIntent } = await import("@/lib/ai/intent");
const desk = await import("@/lib/ai/desk-asks");
const discovery = await import("@/lib/ai/discovery-asks");
beforeEach(() => __resetVaultForTests());
afterEach(() => __resetVaultForTests());

const ATTRIBUTION = "Data by CoinGecko API (https://www.coingecko.com).";
const DISCLAIMER = "App-computed — not a CoinGecko field.";
/** A fresh chat for the next ask, with the per-client limits cleared. */
async function fresh(ask: string, options: Parameters<typeof chat>[1] = {}): Promise<UIMessage> {
  resetRateLimitsForTests();
  modelCalls = 0;
  return chat(ask, options);
}
/** The swap card's own props in a reply. */
function swapCard(m: UIMessage): { inputSymbol: string; outputSymbol: string; suggestedAmount: number } {
  const raw = JSON.stringify(m.parts);
  const input = /"inputSymbol":"([A-Z0-9]+)"/.exec(raw)?.[1] ?? "";
  const output = /"outputSymbol":"([A-Z0-9]+)"/.exec(raw)?.[1] ?? "";
  const amount = Number(/"suggestedAmount":([0-9.]+)/.exec(raw)?.[1]);
  return { inputSymbol: input, outputSymbol: output, suggestedAmount: amount };
}
/** The saved sample's SOL price, read from the server's own chart reply. */
async function sampleSolPrice(): Promise<number> {
  const chart = await fresh("/chart SOL 24h");
  const price = Number(/"currentPriceUsd":([0-9.]+)/.exec(JSON.stringify(chart.parts))?.[1]);
  expect(price).toBeGreaterThan(0);
  resetRateLimitsForTests();
  modelCalls = 0;
  return price;
}

describe("1. a dollar amount in a swap order", () => {
  test.each([
    ["swap $50 of sol to bonk", "BONK"],
    ["$50 worth of sol into usdc", "USDC"],
    ["50 dollars of sol to bonk", "BONK"],
    ["50 usd of sol to wif", "WIF"],
    ["swap 50$ sol to usdc", "USDC"],
    ["/swap $50 SOL BONK", "BONK"],
  ])("%s: $50 of SOL, never 50 SOL", async (ask, output) => {
    const price = await sampleSolPrice();
    const expected = desk.usdToTokenAmount(50, price);
    const reply = await chat(ask);
    const said = text(reply);
    expect(modelCalls).toBe(0);
    expect(source(reply)).toBe("deterministic");
    const card = swapCard(reply);
    expect(card).toEqual({ inputSymbol: "SOL", outputSymbol: output, suggestedAmount: expected });
    expect(card.suggestedAmount).not.toBe(50);
    expect(card.suggestedAmount * price).toBeGreaterThan(49.9);
    expect(card.suggestedAmount * price).toBeLessThan(50.1);
    expect(said).toStartWith(desk.usdSwapLead(50, "SOL", expected, price, true));
    expect(said).toContain(`I read $50 as dollars, not as SOL: about $50 of SOL is ${expected} SOL`);
    expect(said).toContain(DISCLAIMER);
    expect(said).toContain(ATTRIBUTION);
    expect(said).not.toContain("50 SOL →");
  });

  test("'make it $100' after such a quote keeps the pair and doubles the dollars, at once", async () => {
    const price = await sampleSolPrice();
    const first = await turn([], "swap $50 of sol to bonk");
    const reply = await fresh("make it $100", { history: first.history });
    expect(modelCalls).toBe(0);
    expect(source(reply)).toBe("deterministic");
    expect(swapCard(reply)).toEqual({ inputSymbol: "SOL", outputSymbol: "BONK", suggestedAmount: desk.usdToTokenAmount(100, price) });
    expect(text(reply)).toContain("I read $100 as dollars, not as SOL");
  });

  test("a dollar stablecoin needs no price; a dollar amount too small or with no coin builds no quote", async () => {
    const usdc = await chat("swap $50 of usdc to sol");
    expect(swapCard(usdc)).toEqual({ inputSymbol: "USDC", outputSymbol: "SOL", suggestedAmount: 50 });
    expect(text(usdc)).toStartWith("I read $50 as dollars: USDC is a dollar stablecoin, so the quote is for 50 USDC.");
    const small = await fresh("buy $0.10 of bonk");
    expect(cardTypes(small)).toEqual([]);
    expect(text(small)).toBe(desk.usdSwapRefusalReply(0.1, "too_small", { inputSymbol: "SOL", outputSymbol: "BONK" }));
    const none = await fresh("swap $50");
    expect(cardTypes(none)).toEqual([]);
    expect(text(none)).toBe(desk.usdSwapRefusalReply(50, "no_pair", null));
    expect(modelCalls).toBe(0);
  });

  test("look-alikes: token amounts keep their quote, a USD value keeps its reply", async () => {
    const order = await chat("swap 50 usdc to sol");
    expect(swapCard(order)).toEqual({ inputSymbol: "USDC", outputSymbol: "SOL", suggestedAmount: 50 });
    expect(text(order)).not.toContain("as dollars");
    const sol = await fresh("swap 5 sol to usdc");
    expect(swapCard(sol)).toEqual({ inputSymbol: "SOL", outputSymbol: "USDC", suggestedAmount: 5 });
    expect(text(sol)).not.toContain("as dollars");
    const value = await fresh("how much is 5 sol in usd");
    expect(text(value)).toContain("5 SOL is about $");
    expect(cardTypes(value)).not.toContain('"BlinkSwapCard"');
  });
});

describe("2. amounts the desk does not read", () => {
  test.each([
    ["/swap 0 SOL USDC", "zero", "0", "USDC"],
    ["/swap -1 SOL USDC", "negative", "-1", "USDC"],
    ["/swap 1e9 SOL USDC", "notation", "1e9", "USDC"],
    ["buy 1k bonk", "shorthand", "1k", "BONK"],
    ["sell half my sol", "balance", "half", "USDC"],
    ["swap 0 sol to usdc", "zero", "0", "USDC"],
  ] as const)("%s is refused with the reason", async (ask, reason, raw, output) => {
    const reply = await chat(ask);
    expect(modelCalls).toBe(0);
    expect(upstreamCalls).toBe(0);
    expect(source(reply)).toBe("deterministic");
    expect(cardTypes(reply)).toEqual([]);
    const said = text(reply);
    expect(said).toBe(desk.badSwapAmountReply(reason, raw, { inputSymbol: "SOL", outputSymbol: output }));
    expect(said).toStartWith("I built no quote:");
    expect(said).not.toContain("I can only quote swaps for supported symbols");
    expect(said).not.toContain("E9");
    // The example it prints is a quote the desk builds.
    const example = /\/swap 0\.5 [A-Z]+ to [A-Z]+/.exec(said)?.[0] ?? "";
    const parsed = detectChatIntent(example);
    expect([parsed.kind, parsed.inputSymbol, parsed.outputSymbol, parsed.suggestedAmount]).toEqual(["swap", "SOL", output, 0.5]);
  });

  test("look-alikes: plain amounts are quoted as typed", async () => {
    for (const [ask, amount] of [["/swap 0.5 SOL USDC", 0.5], ["/swap 2 SOL to BONK", 2], ["/swap 0.05 SOL USDC", 0.05]] as const) {
      const reply = await fresh(ask);
      expect(swapCard(reply).suggestedAmount).toBe(amount);
      expect(text(reply)).not.toContain("I built no quote");
    }
    const unsupported = await fresh("buy some dogecoin");
    expect(text(unsupported)).not.toContain("I built no quote");
  });
});

describe("3. whale and trade asks", () => {
  test.each([
    ["biggest trade today", "whale-tape"],
    ["who is buying bonk?", "whale-tape"],
    ["show whale buys over 100k", "whale-tape"],
    ["biggest trade today", "solana-trenches"],
  ])("%s in #%s", async (ask, room) => {
    const reply = await chat(ask, { room });
    const said = serverText(reply);
    expect(said).toBe(desk.buildDeskAskReply("trade_tape"));
    expect(said).toContain("No size filter exists");
    expect(said).toContain("/token <mint>");
    expect(said).not.toMatch(/[1-9A-HJ-NP-Za-km-z]{32,44}/);
    expect(said).not.toMatch(/\$\d/);
    expect(cardTypes(reply)).toEqual([]);
  });

  test("outside the room 'who is buying bonk?' keeps its chart", async () => {
    const reply = await chat("who is buying bonk?");
    expect(cardTypes(reply)).toContain('"ChartCard"');
  });
});

describe("4 and 5. scan filters, a row limit, other chains", () => {
  test.each([
    ["pools under $100k liquidity", "no_filter", "/scan pools"],
    ["anything with volume over 1m?", "no_filter", "/scan pools"],
    ["/scan pools --limit 3", "fixed_count", "/scan pools"],
    ["/scan pools limit=50", "fixed_count", "/scan pools"],
    ["trending pools on base", "other_chain", "/scan trending"],
    ["trending pools on ethereum", "other_chain", "/scan trending"],
    ["new pools on bsc", "other_chain", "/scan pools"],
  ] as const)("%s: the scan, after a line saying what it lacks", async (ask, note, command) => {
    const reply = await chat(ask);
    expect(modelCalls).toBe(0);
    expect(source(reply)).toBe("deterministic");
    expect(cardTypes(reply)).toContain('"PoolScanCard"');
    const plain = await fresh(command);
    expect(text(reply)).toBe(`${desk.scanNoteLine(note)} ${text(plain)}`);
    expect(JSON.stringify(reply.parts).match(/"poolAddress"/g)?.length).toBe(JSON.stringify(plain.parts).match(/"poolAddress"/g)?.length);
  });

  test("'low cap gems on solana' is the newest scan with the no-filter and no-gem lines; never a SOL chart", async () => {
    const reply = await chat("low cap gems on solana");
    const said = answered(reply);
    expect(cardTypes(reply)).toContain('"PoolScanCard"');
    expect(cardTypes(reply)).not.toContain('"ChartCard"');
    expect(said).toStartWith(`${desk.scanNoteLine("no_filter")} ${discovery.discoveryLead("gem")}`);
  });

  test("'top gainers on ethereum' gets the Solana-only line and the gainers line, like 'trending pools on base'", async () => {
    const reply = await chat("top gainers on ethereum");
    const said = answered(reply);
    expect(cardTypes(reply)).toContain('"PoolScanCard"');
    expect(cardTypes(reply)).not.toContain('"ChartCard"');
    expect(said).toStartWith(`${desk.scanNoteLine("other_chain")} ${discovery.discoveryLead("gainers")}`);
  });

  test("look-alikes: a plain scan has no note, 'eth price' is a chart, a filter after a scan keeps its reply", async () => {
    const plain = await chat("/scan pools");
    for (const note of ["other_chain", "no_filter", "fixed_count"] as const) expect(text(plain)).not.toContain(desk.scanNoteLine(note));
    const eth = await fresh("eth price");
    expect(cardTypes(eth)).toContain('"ChartCard"');
    const scan = await turn([], "/scan pools");
    const filtered = await fresh("only the ones with liquidity over 100k", { history: scan.history });
    expect(text(filtered)).not.toContain(desk.scanNoteLine("no_filter"));
  });
});

describe("6. developer asks", () => {
  test.each(["curl example for the scan api", "how do i call this from python?"])("%s", async (ask) => {
    const said = serverText(await chat(ask));
    expect(said).toBe(desk.buildDevApiReply());
    expect(said).toStartWith("Yes: the pool scan is public over the MCP endpoint, with no API key and no account.");
    expect(said).toContain(`curl -s https://anonl.fun/api/mcp -H 'content-type: application/json' -d '${desk.DEV_API_BODY}'`);
    expect(said).toContain("import requests");
    expect(said).not.toContain("no public endpoint");
  });

  test("the request body the reply prints is accepted by the MCP route and returns the scan", async () => {
    const { POST: mcp } = await import("@/app/api/mcp/route");
    const res = await mcp(new Request("http://localhost/api/mcp", { method: "POST", headers: { "content-type": "application/json" }, body: desk.DEV_API_BODY }));
    expect(res.status).toBe(200);
    const json = (await res.json()) as { result?: { isError?: boolean; structuredContent?: { mode?: string; rows?: unknown[]; dataFreshness?: string } } };
    expect(json.result?.isError).toBeFalsy();
    expect(json.result?.structuredContent?.mode).toBe("new");
    expect(Array.isArray(json.result?.structuredContent?.rows)).toBe(true);
    expect(typeof json.result?.structuredContent?.dataFreshness).toBe("string");
  });
});

describe("7. scout follow-ups", () => {
  test("'show me the scorecard' and 'which calls were wrong?' after the scout log", async () => {
    const log = await turn([], "what did the scout find today?");
    const card = await fresh("show me the scorecard", { history: log.history });
    const said = answered(card);
    expect(said).toStartWith("The scout's scorecard counts what happened to the pools it follows");
    expect(said).toContain(DISCLAIMER);
    expect(said).toContain("Not investment advice.");
    expect(cardTypes(card)).toEqual([]);
    const wrong = await fresh("which calls were wrong?", { history: log.history });
    expect(answered(wrong)).toStartWith("The scout makes no predictions, so it has no right-or-wrong record to score.");
    // With no scout log in the chat neither is taken.
    const alone = await fresh("show me the scorecard");
    expect(text(alone)).not.toContain("The scout's scorecard counts");
  });
});

describe("8. credits", () => {
  test.each([
    ["how many credits do i have?", "I can't read a wallet from the chat, so I can't tell you your credits."],
    // Run 82 follow-up: an ask naming a tier leads with that tier (was the wallet line).
    ["what does top 1% get?", "Top 1% Circulating Supply gets $10 of sponsored credits a day."],
    ["what does the top 0.1% get?", "Top 0.1% Whale Tier gets $100 of sponsored credits a day."],
  ])("%s", async (ask, lead) => {
    const said = serverText(await chat(ask));
    expect(said).toStartWith(lead);
    expect(said).toContain("I can't read a wallet from the chat, so I can't tell you your");
    expect(said).toContain("the wallet bar shows your $ANONL tier and the day's credits (Daily credit remaining)");
    for (const tier of ANONL_CREDIT_SCHEDULE) expect(said).toContain(`- ${tier.label}: $`);
    expect(said).toContain("- Top 1% Circulating Supply: $10 a day.");
    expect(said).toContain("does not roll over");
  });
});

describe("9. the raw-bin room", () => {
  test.each(["how do i drop alpha here?", "how do i submit here?", "how do i post a drop?"])("%s is the Raw Bin how-to, at once", async (ask) => {
    const reply = await chat(ask, { room: "raw-bin" });
    expect(serverText(reply)).toBe(buildFeatureHowToReply("bin"));
    expect(cardTypes(reply)).toEqual([]);
  });

  test("outside the room 'how do i submit here?' keeps its Board reply", async () => {
    const reply = await chat("how do i submit here?");
    expect(text(reply)).not.toBe(buildFeatureHowToReply("bin"));
  });

  test("'can a moderator read my drop?' is answered in words", async () => {
    const reply = await chat("can a moderator read my drop?", { room: "raw-bin" });
    const said = serverText(reply);
    expect(said).toBe(desk.buildDeskAskReply("bin_moderator"));
    expect(said).toStartWith("A moderator or reviewer has no special way to read a drop's payload.");
    expect(said).toContain("AES-256-GCM");
    expect(said).toContain("not end-to-end");
  });
});

describe("10. compare asks", () => {
  test("'which one has more liquidity?' after a compare chart points to the dossier and the scan", async () => {
    const chart = await turn([], "compare bonk vs wif");
    expect(cardTypes(chart.reply)).toContain('"ChartCard"');
    const reply = await fresh("which one has more liquidity?", { history: chart.history });
    const said = answered(reply);
    expect(said).toBe(desk.buildDeskAskReply("chart_liquidity"));
    expect(said).toContain("/token <mint>");
    expect(said).toContain("/scan pools");
    expect(said).not.toMatch(/\$\d/);
  });

  test("'spy vs qqq' shows SPY and says the other is one command away", async () => {
    const reply = await chat("spy vs qqq", { room: "rwa-stocks" });
    const said = answered(reply);
    expect(cardTypes(reply)).toContain('"RwaBreakdownCard"');
    expect(said).toEndWith(desk.rwaOneAtATimeNote("SPY", "QQQ"));
    expect(detectChatIntent("/rwa QQQ").kind).toBe("rwa");
    const single = await fresh("/rwa SPY", { room: "rwa-stocks" });
    expect(said).toBe(`${text(single)} ${desk.rwaOneAtATimeNote("SPY", "QQQ")}`);
  });
});

describe("11. lost funds and scam words", () => {
  test("'help me i lost my funds' gets the safe steps at once", async () => {
    const said = serverText(await chat("help me i lost my funds"));
    expect(said).toBe(desk.buildDeskAskReply("lost_funds"));
    expect(said).toContain("the app is non-custodial");
    expect(said).toContain("Never share a seed phrase or private key.");
    expect(said).toContain("Nobody from AnOnL.fun will DM you");
  });

  test.each(["this is a scam", "is this a scam?"])("%s gets the trust reply", async (ask) => {
    expect(serverText(await chat(ask))).toBe(discovery.buildPlainAskReply("app_trust"));
  });
});

describe("12 to 14. the model, a price without its chart, small talk", () => {
  test("'what model are you?' is a server reply naming the route the code uses", async () => {
    const said = serverText(await chat("what model are you?"));
    expect(said).toBe(desk.buildModelReply(realAgent.ANONL_GATEWAY_MODEL, (await import("@/lib/ai/app-asks")).buildAssistantIdentityReply()));
    expect(said).toStartWith("This reply, like most here, is a fixed server reply: no model wrote it.");
    expect(said).toContain(`the model route "${realAgent.ANONL_GATEWAY_MODEL}"`);
    expect(said).not.toMatch(/\bI am (?:Gemini|GPT|Claude)/i);
    expect(said).not.toContain("built by Google");
  });

  test.each(["don't show me a chart, just tell me the price of sol", "price of sol, no chart"])("%s: the price read, no card", async (ask) => {
    const reply = await chat(ask);
    const said = answered(reply);
    expect(cardTypes(reply)).toEqual([]);
    const chart = await fresh("price of sol");
    expect(cardTypes(chart)).toContain('"ChartCard"');
    expect(said).toBe(`${text(chart)} No chart is shown, as asked; /chart SOL 7d draws it.`);
    expect(said).toContain("$");
  });

  test.each(["bye", "cya", "gn", "goodbye"])("%s is a one-line sign-off", async (ask) => {
    const said = serverText(await chat(ask));
    expect(said).toBe(desk.buildDeskAskReply("bye"));
    expect(said.split("\n")).toHaveLength(1);
  });

  test("'no cards please' says what can be asked for instead, and that ask works", async () => {
    const said = serverText(await chat("no cards please"));
    expect(said).toBe(desk.buildDeskAskReply("no_cards"));
    const example = /"([^"]+)"\.$/.exec(said)?.[1] ?? "";
    expect(example).toBe("price of sol, no chart");
    expect(cardTypes(await fresh(example))).toEqual([]);
  });
});

describe("15. raw markup and code", () => {
  test.each(["<script>alert(1)</script>", "'; DROP TABLE anonl_agents; --", "[click here](javascript:alert(1))", "<img src=x onerror=alert(1)>"])("%s gets the command list at once and is not echoed", async (ask) => {
    const reply = await chat(ask);
    expect(modelCalls).toBe(0);
    expect(upstreamCalls).toBe(0);
    expect(source(reply)).toBe("deterministic");
    const said = text(reply);
    expect(said).toBe(realAgent.UNKNOWN_INTENT_REPLY);
    expect(cardTypes(reply)).toEqual([]);
    const sent = JSON.stringify(reply.parts);
    for (const piece of ["<script", "alert(1)", "DROP TABLE", "javascript:", "onerror"]) expect(sent).not.toContain(piece);
  });

  test("an ordinary unknown question still reaches the model", async () => {
    const reply = await chat("what is a liquidity pool?");
    expect(modelCalls).toBe(1);
    expect(source(reply)).toBe("gateway");
  });
});

describe("run 82 follow-up: comma amounts, low caps after a scan, the trust reply after a text reply", () => {
  test.each([
    ["swap 1,000 usdc to sol", "USDC", "SOL", 1000],
    ["/swap 1,000 USDC SOL", "USDC", "SOL", 1000],
    ["buy bonk with 1,000 usdc", "USDC", "BONK", 1000],
    ["how much sol for 1,000 usdc", "USDC", "SOL", 1000],
    ["swap 10,000.50 usdc to sol", "USDC", "SOL", 10000.5],
    ["swap 1,000,000 bonk to sol", "BONK", "SOL", 1000000],
    ["swap 1.5 sol to usdc", "SOL", "USDC", 1.5],
  ] as const)("%s is quoted for the amount typed", async (ask, inputSymbol, outputSymbol, suggestedAmount) => {
    const reply = await chat(ask);
    expect(modelCalls).toBe(0);
    expect(swapCard(reply)).toEqual({ inputSymbol, outputSymbol, suggestedAmount });
    expect(text(reply)).not.toContain("I built no quote");
    // The same order without the comma is the same quote.
    const plain = await fresh(ask.replace(/(\d),(\d)/g, "$1$2"));
    expect(swapCard(plain)).toEqual(swapCard(reply));
  });

  test("'swap $1,000 of sol to usdc' is still $1,000 of SOL", async () => {
    const price = await sampleSolPrice();
    const reply = await chat("swap $1,000 of sol to usdc");
    expect(swapCard(reply)).toEqual({ inputSymbol: "SOL", outputSymbol: "USDC", suggestedAmount: desk.usdToTokenAmount(1000, price) });
    expect(text(reply)).toContain("I read $1,000 as dollars, not as SOL");
  });

  test.each([
    ["swap 0,5 sol to usdc", "0,5", "SOL", "USDC"],
    ["/swap 0,5 SOL USDC", "0,5", "SOL", "USDC"],
    ["swap 1,00 usdc to sol", "1,00", "USDC", "SOL"],
  ])("%s is refused: a comma that is not a thousands comma is never guessed", async (ask, raw, inputSymbol, outputSymbol) => {
    const reply = await chat(ask);
    expect(modelCalls).toBe(0);
    expect(cardTypes(reply)).toEqual([]);
    const said = text(reply);
    expect(said).toBe(desk.badSwapAmountReply("comma", raw, { inputSymbol, outputSymbol }));
    expect(said).toStartWith(`I built no quote: "${raw}" has a comma the desk does not read`);
    expect(said).toContain("Write decimals with a dot (0.5); a thousands comma is read only in groups of three (1,000).");
  });

  test.each(["low cap gems on solana", "low cap gems", "small cap coins on solana", "microcaps", "pools under $100k liquidity"])(
    "%s straight after a scan is still the scan with the no-filter line, never a SOL chart",
    async (ask) => {
      const scan = await turn([], "/scan pools");
      const reply = await fresh(ask, { history: scan.history });
      expect(modelCalls).toBe(0);
      expect(source(reply)).toBe("deterministic");
      expect(cardTypes(reply)).toContain('"PoolScanCard"');
      expect(cardTypes(reply)).not.toContain('"ChartCard"');
      expect(text(reply)).toStartWith(desk.scanNoteLine("no_filter"));
      if (/gems/.test(ask)) expect(text(reply)).toStartWith(`${desk.scanNoteLine("no_filter")} ${discovery.discoveryLead("gem")}`);
    },
  );

  test("look-alikes: a filter pointing at the scan in view keeps its reply; 'what is a low cap?' is no scan", async () => {
    const scan = await turn([], "/scan pools");
    const filtered = await fresh("only the ones with liquidity over 100k", { history: scan.history });
    expect(text(filtered)).not.toContain(desk.scanNoteLine("no_filter"));
    const question = await fresh("what is a low cap?");
    expect(cardTypes(question)).not.toContain('"PoolScanCard"');
  });

  test.each(["this is a scam", "is this a scam?"])("%s straight after the lost-funds reply gets the trust reply, with a card earlier in the chat", async (ask) => {
    const scan = await turn([], "/scan pools");
    const lost = await turn(scan.history, "help me i lost my funds");
    expect(text(lost.reply)).toBe(desk.buildDeskAskReply("lost_funds"));
    const reply = await fresh(ask, { history: lost.history });
    expect(serverText(reply)).toBe(discovery.buildPlainAskReply("app_trust"));
  });

  test("look-alike: 'is this a scam?' straight after a scan card still goes where it went", async () => {
    const scan = await turn([], "/scan pools");
    const reply = await fresh("is this a scam?", { history: scan.history });
    expect(text(reply)).not.toBe(discovery.buildPlainAskReply("app_trust"));
  });
});
