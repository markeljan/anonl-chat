/**
 * Run 79, through the real route: the CoinGecko endpoints and the hackathon entry, a pasted link,
 * vault / launch / Raw Bin follow-ups (typos and five languages), a named room, a token question
 * under a chart of the same coin, alerts, a personal watchlist and wallets. Each is answered by
 * the server with no model call; the look-alikes keep their earlier route.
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
const evidence = (m: UIMessage) => part<{ cardType: string; props: Record<string, unknown> }>(m, "data-card-evidence");

const { __resetVaultForTests } = await import("@/lib/bin/vault");
const { buildAlertsReply, buildEndpointsReply, buildEntryReply, buildLinkReply, buildScoutFollowReply, buildWalletsReply, linkMintNote } = await import("@/lib/ai/entry-asks");
// The Raw Bin store is one in-memory object for the whole process: start and leave it empty.
beforeEach(() => __resetVaultForTests());
afterEach(() => __resetVaultForTests());

const WIF = "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm";
const ATTRIBUTION = "Data by CoinGecko API (https://www.coingecko.com).";

describe("1. the CoinGecko endpoints and the entry", () => {
  test.each(["which coingecko endpoints do you use?", "what coingecko apis do you call?", "list the coingecko endpoints"])("%s", async (ask) => {
    const said = serverText(await chat(ask));
    expect(said).toBe(buildEndpointsReply());
    expect(said).toContain("/onchain/pools/megafilter");
    expect(said).toContain("App-computed — not a CoinGecko field.");
    expect(said).toEndWith(ATTRIBUTION);
  });

  test.each(["what is this hackathon?", "when is the deadline?", "are you part of the coingecko track?", "what is the prize?"])("%s", async (ask) => {
    const said = serverText(await chat(ask));
    expect(said).toBe(buildEntryReply());
    expect(said).toContain("the AI Agents track of Long Tail: a Coingecko API Hackathon on Solana (Superteam Earn)");
    expect(said).toContain("I hold no deadline, prize amount or judging detail, so I state none");
    expect(said).toEndWith(ATTRIBUTION);
  });

  test("the same answers with a card in view", async () => {
    const scan = await turn([], "/scan");
    expect(serverText(await chat("which coingecko endpoints do you use?", { history: scan.history }))).toBe(buildEndpointsReply());
    expect(serverText(await chat("what is this hackathon?", { history: scan.history }))).toBe(buildEntryReply());
  });

  test("a deadline for something else is not the entry", async () => {
    const said = text(await chat("when is the deadline for taxes?"));
    expect(said).not.toContain("Superteam Earn");
  });
});

describe("2. a pasted link", () => {
  test.each([`what do you think of https://dexscreener.com/solana/${WIF}`, `is this safe https://pump.fun/coin/${WIF}`, `https://birdeye.so/token/${WIF}?chain=solana`])("the mint in %s is looked up", async (ask) => {
    const reply = await chat(ask);
    const said = serverText(reply);
    expect(said).toStartWith(linkMintNote(WIF));
    expect(said).toContain("I did not open that link");
    expect(cardTypes(reply)).toContain('"TokenDossierCard"');
    expect(part<{ mint: string }>(reply, "data-token-dossier")?.mint).toBe(WIF);
  });

  test.each(["check https://example.com/airdrop for me", "what is on http://foo.bar/claim?"])("%s is not opened", async (ask) => {
    const reply = await chat(ask);
    expect(serverText(reply)).toBe(buildLinkReply());
    expect(cardTypes(reply)).toEqual([]);
  });

  test("a bare mint with a question keeps its dossier, with no link note", async () => {
    const reply = await chat(`is this safe? ${WIF}`);
    expect(cardTypes(reply)).toContain('"TokenDossierCard"');
    expect(text(reply)).not.toContain("I did not open that link");
  });
});

describe("3. after /vault", () => {
  test("paying is the vault's cost, and the balance question is what the vault hides", async () => {
    const vault = await turn([], "/vault");
    expect(cardTypes(vault.reply)).toContain('"ConfidentialVaultCard"');
    const cost = serverText(await chat("does it cost anything?", { history: vault.history }));
    expect(cost).toStartWith("The Shielded Vault charges no AnOnL fee.");
    expect(serverText(await chat("how do i pay for it?", { history: vault.history }))).toBe(cost);
    const hidden = serverText(await chat("is my balance hidden from you?", { history: vault.history }));
    expect(hidden).toStartWith("Partly: the Shielded Vault uses Token-2022 Confidential Transfers");
    expect(hidden).toContain("The app holds no proof keys");
    for (const ask of ["can you see my balance?", "who can see it?"]) expect(serverText(await chat(ask, { history: vault.history }))).toBe(hidden);
  });

  test("with no vault card the same words are not about the vault", async () => {
    for (const ask of ["how do i pay for it?", "can you see my balance?"]) {
      expect(text(await chat(ask))).not.toContain("Shielded Vault charges no AnOnL fee");
      expect(text(await chat(ask))).not.toContain("Partly: the Shielded Vault");
    }
  });
});

describe("4. after /launch", () => {
  test("typos reach the launch replies, and your own token and pump.fun are answered", async () => {
    const launch = await turn([], "/launch");
    expect(cardTypes(launch.reply)).toContain('"TokenLaunchCard"');
    const cost = serverText(await chat("how much does it cost?", { history: launch.history }));
    expect(cost).toStartWith("Saving a launch plan costs nothing");
    expect(serverText(await chat("hw much does it cst?", { history: launch.history }))).toBe(cost);
    const after = serverText(await chat("what happens after i launch?", { history: launch.history }));
    expect(after).toContain("it does not create a token");
    expect(serverText(await chat("wat hapens after i lanch?", { history: launch.history }))).toBe(after);
    const own = serverText(await chat("can i lauch my own tokn?", { history: launch.history }));
    expect(own).toStartWith("You can save your own launch plan here, and a plan is all it is");
    expect(own).toContain("App-computed — not a CoinGecko field.");
    const venue = serverText(await chat("is it on pump.fun?", { history: launch.history }));
    expect(venue).toStartWith("No: it is not on pump.fun, and not on any other launchpad or exchange.");
    expect(venue).not.toContain("StonkFun");
    expect(venue).toContain("App-computed — not a CoinGecko field.");
  });
});

describe("5. after /bin, in five languages", () => {
  test("price, unlock and who verified", async () => {
    const bin = await turn([], "/bin");
    expect(cardTypes(bin.reply)).toContain('"RawBinDropCard"');
    const ask = async (words: string) => serverText(await chat(words, { history: bin.history }));
    const price = await ask("how much is it?");
    expect(price).toStartWith("A Raw Bin unlock costs the price on that drop");
    for (const words of ["cuanto cuesta?", "combien ça coûte ?", "wie viel kostet es?", "quanto custa?", "quanto costa?"]) expect(await ask(words)).toBe(price);
    const unlock = await ask("how do i unlock it?");
    for (const words of ["como lo desbloqueo?", "comment le débloquer ?", "wie entsperre ich es?", "como desbloquear?", "come lo sblocco?"]) expect(await ask(words)).toBe(unlock);
    const verified = await ask("who verified it?");
    for (const words of ["quien lo verifico?", "qui l'a vérifié ?", "wer hat es verifiziert?", "quem verificou?", "chi l'ha verificato?", "es seguro?"]) expect(await ask(words)).toBe(verified);
    expect(new Set([price, unlock, verified]).size).toBe(3);
  });
});

describe("6. a room named in a switch request", () => {
  test.each(["switch to solana trenches", "go to rwa stocks", "change room"])("%s is the how-to-switch reply, with no card", async (ask) => {
    const reply = await chat(ask);
    const said = serverText(reply);
    expect(said).toStartWith("I can't switch rooms from the chat.");
    expect(said).toContain("Room Directory");
    expect(cardTypes(reply)).toEqual([]);
  });

  test('"switch to sol" is not a room', async () => {
    expect(text(await chat("switch to sol"))).not.toContain("I can't switch rooms from the chat.");
  });
});

describe("7. a safety question under a chart of the dossier's own coin", () => {
  test("/token wif, its price chart, then the question in Turkish and English", async () => {
    const dossier = await turn([], "/token wif");
    expect(cardTypes(dossier.reply)).toContain('"TokenDossierCard"');
    const chart = await turn(dossier.history, "fiyat nedir?");
    expect(evidence(chart.reply)).toMatchObject({ cardType: "ChartCard", props: { symbol: "WIF" } });
    const direct = serverText(await chat("is it safe?", { history: dossier.history }));
    for (const ask of ["güvenli mi?", "is it safe?"]) {
      modelCalls = 0;
      const reply = await chat(ask, { history: chart.history });
      expect(answered(reply)).toBe(direct);
    }
    expect(direct).toContain("App-computed — not a CoinGecko field.");
  });

  test("under a chart of another coin the question is not about the dossier", async () => {
    const dossier = await turn([], "/token wif");
    const direct = text(await chat("is it safe?", { history: dossier.history }));
    const chart = await turn(dossier.history, "/chart sol 7d");
    expect(text(await chat("is it safe?", { history: chart.history }))).not.toBe(direct);
  });
});

describe("8. alerts and a personal watchlist", () => {
  test("after /chart sol 7d an alert request draws no chart", async () => {
    const chart = await turn([], "/chart sol 7d");
    for (const ask of ["set an alert at 200", "notify me when sol hits 200"]) {
      const reply = await chat(ask, { history: chart.history });
      expect(serverText(reply)).toBe(buildAlertsReply());
      expect(cardTypes(reply)).toEqual([]);
    }
  });

  test("after /scout, following and unfollowing get one reply", async () => {
    const scout = await turn([], "/scout");
    for (const ask of ["can i follow a pool myself?", "stop following the first one"]) {
      expect(answered(await chat(ask, { history: scout.history }))).toBe(buildScoutFollowReply());
    }
    expect(text(await chat("how often does it run?", { history: scout.history }))).not.toBe(buildScoutFollowReply());
  });
});

describe("9. wallets", () => {
  test("no wallet is recommended and none is vouched for", async () => {
    const general = serverText(await chat("which wallet should i use?"));
    expect(general).toBe(buildWalletsReply(null));
    for (const word of ["Phantom", "Solflare", "Backpack", "security features"]) expect(general).not.toContain(word);
    const named = serverText(await chat("is phantom supported?"));
    expect(named).toBe(buildWalletsReply("phantom"));
    expect(named).toStartWith("I can't confirm phantom from here");
  });

  test('"is phantom safe?" is not the wallets reply', async () => {
    expect(text(await chat("is phantom safe?"))).not.toContain("the app keeps no list of wallet brands");
  });
});
