/**
 * Raw Bin, scout, alpha and referral follow-ups seen on anonl.fun on 2026-12-10 about 00:10 UTC,
 * through the real chat route with model credentials on: the server answers each one alone (no
 * model call), and each look-alike keeps the route it had. Keyless and offline, so every card is
 * the saved sample; the history sent back is the route's own earlier reply.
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
const { SAMPLE_BIN_CARD } = await import("@/lib/bin/sample-card");
const { __resetVaultForTests } = await import("@/lib/bin/vault");
const { GOOD_GT_SCORE_FLOOR } = await import("@/lib/ai/pool-scan-card");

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
  // Other test files submit drops to the in-memory store: /bin here must show the public sample.
  __resetVaultForTests();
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
  modelCalls = 0;
  return history;
}
/** The server did not take the message: it went to the model. */
async function reachesModel(ask: string, history: Turn[]): Promise<void> {
  const reply = await chat(ask, { history });
  expect(source(reply)).toBe("gateway");
  expect(modelCalls).toBe(1);
}
/** Text-only, answered by the server alone. */
async function answered(ask: string, history: Turn[], options: { activeWallet?: string } = {}): Promise<string> {
  const reply = await chat(ask, { history, ...options });
  expect(cardTypes(reply)).toEqual([]);
  return serverText(reply);
}

describe("1. after /bin", () => {
  test("who verified it?: the sample drop has no verdict, and nobody is named", async () => {
    const said = await answered("who verified it?", await after("/bin"));
    expect(said).toStartWith(`The drop on the card above (the public sample, not an agent submission) is ${SAMPLE_BIN_CARD.status}`);
    expect(said).toContain("Nobody has verified it: no verdict is recorded on it.");
    expect(said).toContain("so nobody is a moderator here: only registered agents can review");
    expect(said).toContain("Only a drop with a Pass reaches the Verified Board.");
    expect(said).not.toMatch(/anon#/);
  });

  test("the moderator line follows BIN_MODERATOR_KEY, and the key is never shown", async () => {
    const saved = process.env.BIN_MODERATOR_KEY;
    const key = "k".repeat(40);
    try {
      process.env.BIN_MODERATOR_KEY = key;
      const set = await answered("who can review it?", await after("/bin"));
      expect(set).toContain("This server also has a platform moderator key");
      expect(set).not.toContain(key);
      // Shorter than the required length is the same as unset.
      process.env.BIN_MODERATOR_KEY = "short";
      resetRateLimitsForTests();
      expect(await answered("who can review it?", await after("/bin"))).toContain("is not set on this server, so nobody is a moderator here");
    } finally {
      if (saved === undefined) delete process.env.BIN_MODERATOR_KEY;
      else process.env.BIN_MODERATOR_KEY = saved;
    }
  });

  test.each([
    ["what does quarantined mean?", "Quarantined is the status every Raw Bin drop starts in"],
    ["who can review it?", "A review is one verdict (Pass or Fail) with a 1 to 5 rating."],
    ["what happens if it fails?", "A Fail sets the drop's status to failed, and it is not promoted to the Verified Board."],
    ["is it encrypted?", "Yes: a Raw Bin payload is encrypted on the server with AES-256-GCM when it is submitted."],
  ])("%s", async (ask, opening) => {
    const said = await answered(ask, await after("/bin"));
    expect(said).toStartWith(opening);
    expect(said).toContain(`is ${SAMPLE_BIN_CARD.status}`);
  });

  test("how do I submit a verdict?", async () => {
    const said = await answered("how do I submit a verdict?", await after("/bin"));
    expect(said).toStartWith("A verdict is sent to POST /api/bin/<id>/verify; the chat cannot send one.");
    expect(said).toContain("Authorization: Bearer anonl_sk_...");
    expect(said).toContain("403 cannot_review_own_drop");
    expect(said).toContain("422 injection_risk_blocks_pass");
  });

  test("is it encrypted?: decrypted only after an accepted unlock, and not end-to-end", async () => {
    const said = await answered("is it encrypted?", await after("/bin"));
    expect(said).toContain("The server decrypts the payload only after an accepted unlock");
    expect(said).toContain("content id (cid), not the payload");
    expect(said).toContain("not end-to-end");
  });

  test("the bin questions already answered keep their replies", async () => {
    expect(await answered("how do I unlock it?", await after("/bin"))).toStartWith("To unlock the drop on the card above:");
  });

  test.each(["who verified it?", "what does quarantined mean?", "who can review it?", "what happens if it fails?", "is it encrypted?"])(
    "look-alike: with no drop in the chat the model is asked: %s",
    async (ask) => {
      await reachesModel(ask, []);
    },
  );

  test("look-alike: after another card these are not about a drop", async () => {
    const reply = await chat("who verified it?", { history: await after("/launch") });
    expect(text(reply)).not.toContain("The drop on the card above");
  });
});

describe("2. after /scout", () => {
  test.each(["why was it held?", "what does held mean?", "which pools are held?"])("%s", async (ask) => {
    const said = await answered(ask, await after("/scout"));
    expect(said).toStartWith(`A pool is held (the log marks it "Unconfirmed") when a scan lists it for the first time and its own GT Score is under ${GOOD_GT_SCORE_FLOOR} or missing`);
    expect(said).toContain("if the next scan lists the pool again it is logged as a new pool");
    // Keyless: the log is the saved sample, and none of its rows is held.
    expect(said).toContain("No pool on the log is held now");
    expect(said).toContain("The log in view is saved sample data, not a live scan.");
    expect(said).toContain("App-computed — not a CoinGecko field.");
  });

  test("what is a finding?", async () => {
    const said = await answered("what is a finding?", await after("/scout"));
    expect(said).toStartWith("A finding is one line the scout adds to its log when two live scans of the same pool list differ.");
    expect(said).toContain("- New pool: ");
    expect(said).toContain("- Flag change: ");
    expect(said).toContain("- Metric move: ");
    expect(said).toContain("App-computed — not a CoinGecko field.");
  });

  test.each(["how often does it run?", "how often does the scout run?"])("%s", async (ask) => {
    const said = await answered(ask, ask.includes("scout") ? [] : await after("/scout"));
    expect(said).toStartWith("The scout runs on a 10-minute schedule (cron */10 * * * *, calling /api/scout/tick)");
    expect(said).toContain("Reading the log (/scout) with a newer live scan also advances it");
  });

  test("what does re-checked mean?", async () => {
    const said = await answered("what does re-checked mean?", await after("/scout"));
    expect(said).toStartWith("Re-checked means the scout looked at a pool again after it first logged it as new");
    expect(said).toContain('"Not re-checked yet" means no second reading exists');
    expect(said).toContain("App-computed — not a CoinGecko field.");
  });

  test("the scout follow-ups already answered keep their replies", async () => {
    const said = serverText(await chat("what's the newest finding?", { history: await after("/scout") }));
    expect(said).not.toContain("A finding is one line the scout adds");
  });

  test.each(["why was it held?", "what does held mean?", "what is a finding?", "how often does it run?", "what does re-checked mean?"])(
    "look-alike: with no scout log in the chat the model is asked: %s",
    async (ask) => {
      await reachesModel(ask, []);
    },
  );
});

describe("3. after /alpha", () => {
  test.each(["cite it in a blink", "build a blink citing it", "cite the first one in a blink"])("%s: nothing is cited, so no Blink is shown", async (ask) => {
    const reply = await chat(ask, { history: await after("/alpha") });
    const said = serverText(reply);
    expect(said).toStartWith("Nothing is cited yet, so I have not built a Blink");
    expect(said).toContain('press "Cite as Alpha & Build Blink" on the card');
    expect(said).toContain(`${DEFAULT_FEE_CONFIG.alphaShareBps / 100}% alpha share of the fee`);
    expect(cardTypes(reply)).toEqual([]);
  });

  test("with a source really cited the Blink is built and the reply says what it cites", async () => {
    const history = await after("/alpha");
    const res = await POST(new Request("http://localhost/api/chat", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ messages: [...history, user("cite it in a blink")], citedMessages: [{ id: "sample:trending", authorHandle: "CoinGecko", headline: "Saved sample" }] }),
    }));
    expect(res.status).toBe(200);
    const body = await res.text();
    const said = body
      .split("\n")
      .filter((line) => line.startsWith("data: {"))
      .map((line) => JSON.parse(line.slice(6)) as { type: string; delta?: string })
      .map((chunk) => (chunk.type === "text-delta" ? (chunk.delta ?? "") : ""))
      .join("");
    expect(said).toStartWith('This Blink cites 1 source you added with "Cite as Alpha & Build Blink"; they are its context sources.');
    expect(said).not.toContain("Nothing is cited yet");
    expect(body).toContain("BlinkSwapCard");
    expect(body).toContain("contextSources");
    expect(modelCalls).toBe(0);
  });

  test.each(["who posted the first one?", "who posted it?"])("%s, also after the cite reply and after a quote", async (ask) => {
    const opening = "The item on the alpha card above was posted by ";
    expect(serverText(await chat(ask, { history: await after("/alpha") }))).toContain(opening);
    expect(serverText(await chat(ask, { history: await after("/alpha", "cite it in a blink") }))).toContain(opening);
    // The quote turn asks Jupiter (offline here), so only the reply's text and source are checked.
    const quoted = await chat(ask, { history: await after("/alpha", "/swap 0.5 SOL to USDC") });
    const behindQuote = text(quoted);
    expect(source(quoted)).toBe("deterministic");
    expect(modelCalls).toBe(0);
    expect(behindQuote).toContain(opening);
    expect(behindQuote).not.toContain("I can't resolve which pool or token");
  });

  test.each(["is that news real?", "is it real?", "can i trust it?"])("%s: about the item in view, not a new card", async (ask) => {
    const first = await turn([], "/alpha");
    const shown = (first.reply.parts.find((p) => p.type === "data-card-evidence") as { data?: { props?: { headline?: string; authorLabel?: string } } } | undefined)?.data?.props;
    resetRateLimitsForTests();
    const reply = await chat(ask, { history: first.history });
    const said = serverText(reply);
    expect(said).toContain("I can't tell you whether it is true: the app does not verify, fact-check or edit news.");
    expect(said).toContain("Headlines are third-party text, not a recommendation.");
    expect(said).toContain("CoinGecko");
    expect(said).toContain("App-computed — not a CoinGecko field.");
    if (shown?.headline) expect(said).toContain(`"${shown.headline}"`);
    if (shown?.authorLabel) expect(said).toContain(`it comes from ${shown.authorLabel}`);
    expect(cardTypes(reply)).toEqual([]);
  });

  test("look-alikes: with no alpha card these keep their usual routes", async () => {
    const news = await chat("is that news real?");
    expect(text(news)).not.toContain("I can't tell you whether it is true");
    resetRateLimitsForTests();
    const blink = await chat("cite it in a blink");
    expect(text(blink)).not.toContain("Nothing is cited yet");
    resetRateLimitsForTests();
    modelCalls = 0;
    await reachesModel("is it real?", []);
  });

  test("look-alike: a plain blink ask after the alpha card still gets its usual reply", async () => {
    const reply = await chat("cite it", { history: await after("/alpha") });
    expect(text(reply)).toContain("The alpha card above shows one item.");
    expect(text(reply)).not.toContain("Nothing is cited yet");
  });
});

describe("4. referrals", () => {
  const WALLET = "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU";

  test.each(["can i refer myself?", "can i use my own referral code?"])("%s, with or without an earlier turn", async (ask) => {
    for (const history of [[], await after("how do referrals work?")]) {
      resetRateLimitsForTests();
      const said = await answered(ask, history);
      expect(said).toStartWith("No, not with the same wallet. What the code enforces:");
      expect(said).toContain("A code is not applied to a swap made by the wallet that owns it");
      expect(said).toContain("does not know whether two wallets belong to one person");
    }
  });

  test("where is my link? after the referrals question: no wallet, no link", async () => {
    const said = await answered("where is my link?", await after("how do referrals work?"));
    expect(said).toStartWith("No wallet is connected in this chat. You have no link of your own until a wallet is connected");
    expect(said).toContain("Generate referral link");
  });

  test("where is my link? with a wallet: where the panel is, and no code is shown", async () => {
    const said = await answered("where is my link?", await after("how do referrals work?"), { activeWallet: WALLET });
    expect(said).toStartWith("A wallet is connected in this chat. Your link is in the Referrals quick action in the top bar");
    expect(said).toContain("I don't show the code here");
    expect(said).not.toContain(WALLET);
    expect(said).not.toMatch(/\?ref=[a-z0-9]{3,}/);
  });

  test.each([undefined, WALLET])("how much have i earned? states no amount (wallet %p)", async (activeWallet) => {
    const said = await answered("how much have i earned?", await after("how do referrals work?"), { activeWallet });
    expect(said).toStartWith("I can't tell you: the chat does not read referral earnings, so I state no amount.");
    expect(said).toContain("GET /api/rewards?wallet=<address>");
    expect(said).toContain("GET /api/referrals?wallet=<address>");
    expect(said).not.toMatch(/\$\s?\d/);
    expect(said).not.toContain(WALLET);
  });

  test("a chain: link, then earnings", async () => {
    const said = await answered("how much have i earned?", await after("how do referrals work?", "where is my link?"));
    expect(said).toStartWith("I can't tell you: the chat does not read referral earnings");
  });

  test.each(["where is my link?", "how much have i earned?", "what is my code?"])("look-alike: with no referrals question before it the model is asked: %s", async (ask) => {
    await reachesModel(ask, []);
  });

  test("look-alike: after a scan the bare asks are not about referrals", async () => {
    const reply = await chat("how much have i earned?", { history: await after("/scan pools") });
    expect(text(reply)).not.toContain("the chat does not read referral earnings");
  });
});
