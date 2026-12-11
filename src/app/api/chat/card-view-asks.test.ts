/**
 * Questions asked right after a card, through the real chat route with model credentials on.
 * Measured on anonl.fun on 2026-12-11 20:20 UTC: "who holds the most" after `/token wif` waited
 * 6.1 s for "That took too long", "how old are these" after `/scan pools` re-ran the scan with no
 * age in the reply, "is this real" after `/launch` got the data-source paragraph, and "what does
 * anonl stand for" got a swap card. Each is now answered by the server, with no model call.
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
const { TOKEN_DOSSIER_SAMPLE } = await import("@/lib/coingecko/token-dossier-sample");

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
    headers: { "content-type": "application/json", "x-forwarded-for": `10.96.0.${++ip}` },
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
const SAMPLE = TOKEN_DOSSIER_SAMPLE.mint;


const turn = async (ask: string): Promise<Turn[]> => {
  const reply = await chat(ask);
  return [user(ask), { role: "assistant", parts: reply.parts as Array<Record<string, unknown>> }];
};

/** [ask, phrases the reply must hold, phrases it must not]. Every row is answered by the server with no model call. */
type Row = readonly [ask: string, says: readonly string[], not?: readonly string[]];
const TOO_LONG = "That took too long";
const SOURCES = "come from the CoinGecko API";
const DESK = "AnOnL.fun is a Solana market and long-tail pool intelligence desk";

async function expectRows(command: string, rows: readonly Row[]): Promise<void> {
  const history = await turn(command);
  for (const [ask, says, not = []] of rows) {
    modelCalls = 0;
    const reply = await chat(ask, history);
    const said = text(reply);
    expect([ask, source(reply)]).toEqual([ask, "deterministic"]);
    expect([ask, modelCalls]).toEqual([ask, 0]);
    for (const phrase of says) expect(said, `${command} -> ${ask}`).toContain(phrase);
    for (const phrase of [TOO_LONG, ...not]) expect(said, `${command} -> ${ask}`).not.toContain(phrase);
    expect(said).not.toMatch(/\b(?:you should|i recommend|worth buying)\b/i);
  }
}

describe("questions asked right after a card are answered by the server from that card", () => {
  test("after a token dossier", async () => {
    await expectRows(`/token ${SAMPLE}`, [
      ["who holds the most", ["I can't name the top holder of WIF (mint EKpQ…zcjm)", "the saved sample carries no holder list", "the 10 largest holders own 45.2% of supply", "Data by CoinGecko API · saved sample"]],
      ["who is the top trader", ["The dossier for WIF (mint EKpQ…zcjm) holds no top-traders list", "Data by CoinGecko API · saved sample"]],
      ["who are the top holders", ["Holders of WIF (mint EKpQ…zcjm): 264,873 holders; the top 10 hold 45.2% of supply", "Data by CoinGecko API"]],
      ["what is holder concentration", ["Holder concentration is how much of a token's supply sits with its largest holders.", "50% or more is one of the 6 red flags", "For WIF (mint EKpQ…zcjm): the 10 largest holders own 45.2% of supply, under the 50% line.", "App-computed — not a CoinGecko field.", "Data by CoinGecko API"]],
      ["why is it red", ["Red on the dossier card marks a figure that is down or below a line. It is not a verdict on the token.", "App-computed — not a CoinGecko field.", "Data by CoinGecko API"]],
      ["what does this number mean", ["I can't see which number you mean", "The figures on the dossier card:", "Data by CoinGecko API"]],
      ["is it live", ["Saved sample, not live data: the dossier for WIF (mint EKpQ…zcjm)", "captured 2026-12-05 17:22 UTC", "Data by CoinGecko API"], [SOURCES]],
      ["what is this", ["The card above is a token dossier"], [DESK]],
    ]);
  }, 60000);

  test("after a pool scan: ages from the scan above, and a defining sentence before a sort", async () => {
    await expectRows("/scan pools", [
      ["how old are these", ["Newest pool in the scan above (a saved sample, not live): row 1", "before the scan)", "Pool creation time is a CoinGecko field", "Data by CoinGecko API"], ["Scanned "]],
      ["what is liquidity", ['"Liquidity" on a scan row or a token dossier is the dollar value of the tokens held in that pool', "Most liquidity in the scan above", "Data by CoinGecko API"]],
      ["what is volume", ['"24h volume" on a scan row or a token dossier is the dollar value traded in that pool over the last 24 hours', "Highest 24h volume in the scan above", "Data by CoinGecko API"]],
      ["what is fdv", ['"FDV" on a token dossier is the fully diluted valuation']],
      ["what is market cap", ["Market cap is a token's price multiplied by the supply in circulation.", "A scan row holds neither figure", "Data by CoinGecko API"]],
      ["is this data live", ["Saved sample, not live data: the newest-pools scan", "captured 2026-12-05 18:30 UTC", "Data by CoinGecko API"], [SOURCES]],
      ["what is this", ["The card above is a pool scan: up to 6 of the newest Solana pools", "App-computed — not a CoinGecko field.", "Data by CoinGecko API"], [DESK]],
    ]);
    // "how old are these" reads the scan above: no second scan card is written.
    const history = await turn("/scan pools");
    expect(cards(await chat("how old are these", history))).toEqual([]);
  }, 60000);

  test("after a launch preview, a Raw Bin drop and a swap quote: is this real", async () => {
    const launch = ["Illustrative launch preview, not a live token", "Nothing is minted on Solana", "App-computed — not a CoinGecko field."];
    await expectRows("/launch", [
      ["is this real", launch, [SOURCES]],
      ["is it real", launch, [SOURCES]],
      ["is this a real token", launch, [SOURCES]],
      ["what is this", ["The card above is a launchpad plan preview, not a token"], [DESK]],
      ["is this data live", ["Not live. Illustrative launch preview, not a live token", "App-computed — not a CoinGecko field."], [SOURCES]],
    ]);
    await expectRows("/bin", [
      ["is this real", ["No. Saved sample drop, not a live submission", "It is the fixed public sample every visitor sees"], [SOURCES]],
      ["what is this", ["The card above is a Raw Bin drop: an encrypted research submission"], [DESK]],
      ["is this live", ["Not live. Saved sample drop, not a live submission", "It is not CoinGecko data."], [SOURCES]],
    ]);
    await expectRows("/swap 0.5 SOL to USDC", [
      ["is this real", ["The SOL → USDC quote above is labelled a saved-sample estimate, not a quote", "nothing has been built, signed or sent", "Quote data is from Jupiter, not CoinGecko"], [SOURCES]],
      ["is it live", ["The SOL → USDC quote above is labelled a saved-sample estimate, not a live quote", "Nothing has been signed or sent."], [SOURCES]],
      ["what is this", ["The card above is a swap quote as a Solana Blink", "nothing is signed or sent from the chat"], [DESK]],
    ]);
  }, 60000);

  test("after the other cards: what is this, is it live", async () => {
    await expectRows("/rwa CRCL", [
      ["is it live", ["Saved sample, not live data: the Circle Internet Group (CRCL) RWA snapshot", "Data by CoinGecko API · saved sample", "App-computed — not a CoinGecko field."]],
      ["what is this", ["The card above is an RWA breakdown", "Data by CoinGecko API"], [DESK]],
    ]);
    await expectRows("/chart SOL 7d", [
      ["is it live", ["Saved sample, not live data: the SOL 7d price series", "Data by CoinGecko API"]],
      ["what is this", ["The card above is a price chart", 'Ask "zoom out", "why is it down" or "what is the high" about it.', "Data by CoinGecko API"], [DESK]],
      ["what is the high", ["Over the 7d window the SOL chart covers: high $", "not an all-time high or low", "Data by CoinGecko API"]],
      // The three asks the "what is this" reply prints are answered too.
      ["zoom out", []],
      ["why is it down", []],
    ]);
    await expectRows("/alpha", [
      ["is it live", ["Saved sample, not live data: the alpha item above", "App-computed — not a CoinGecko field."]],
      ["what is this", ["The card above is one item from the alpha feed"], [DESK]],
      ["what does cite mean", ['press "Cite as Alpha & Build Blink" on the card', "nothing is cited until you do"]],
    ]);
    await expectRows("/vault", [
      ["is this data live", ["Not live: the vault card above is a sample vault, not your wallet", 'Ask "is it private?" or "how do i deposit?"', "It is not CoinGecko data."]],
      ["what is this", ["The Shielded Vault is the app's panel for holding and moving $ANONL"], [DESK]],
      ["is it private?", []],
      ["how do i deposit?", []],
    ]);
    await expectRows("/recap", [
      ["is this data live", ["Not live. The recap card above is an illustrative sample, not an executed trade.", "It is not CoinGecko data."]],
      ["what is this", ["The card above is a trade recap", "illustrative sample, not an executed trade"], [DESK]],
    ]);
    await expectRows("/scout", [
      ["is this data live", ["Saved sample, not live data: the scout log", "Data by CoinGecko API", "App-computed — not a CoinGecko field."]],
      ["what is this", ["The card above is the scout log"], [DESK]],
    ]);
  }, 90000);
});

describe("first messages", () => {
  const first = async (ask: string) => {
    const reply = await chat(ask);
    expect([ask, source(reply), modelCalls]).toEqual([ask, "deterministic", 0]);
    return reply;
  };

  test('"what does anonl stand for" says the app does not say, and writes no swap card', async () => {
    for (const ask of ["what does anonl stand for", "what does AnOnL mean", "why is it called anonl"]) {
      const reply = await first(ask);
      expect(cards(reply)).toEqual([]);
      expect(text(reply)).toStartWith("The app does not say what AnOnL stands for");
      expect(text(reply)).toContain("AOL-style chatroom");
      expect(text(reply)).not.toMatch(/anonl\.chat/i);
    }
  });

  test('"is $ANONL tradable" and "where can i buy $ANONL" keep their reply', async () => {
    for (const ask of ["is $ANONL tradable", "where can i buy $ANONL"]) {
      const reply = await first(ask);
      expect(text(reply)).not.toContain("The app does not say what AnOnL stands for");
      expect(text(reply)).toContain("$ANONL");
    }
  });

  test('"what is an alpha-born token" is defined from the launchpad, with no alpha card', async () => {
    for (const ask of ["what is an alpha-born token", "what does alpha-born mean"]) {
      const reply = await first(ask);
      expect(cards(reply)).toEqual([]);
      expect(text(reply)).toStartWith('"Alpha-born" is the launchpad\'s name for a launch plan made from a piece of alpha');
      expect(text(reply)).toMatch(/nothing is minted on Solana/i);
      expect(text(reply)).toContain("The launchpad saves a launch plan today; it does not create a token.");
    }
  });

  test('"how do i drop alpha" gets the Raw Bin and Board post how-tos, with no alpha card', async () => {
    for (const ask of ["how do i drop alpha", "how do i share alpha", "how do i post alpha"]) {
      const reply = await first(ask);
      expect(cards(reply)).toEqual([]);
      expect(text(reply)).toStartWith("Typing alpha into this chat box shares it with nobody");
      expect(text(reply)).toContain("The Raw Bin is where unverified alpha is dropped");
      expect(text(reply)).toContain("Only registered agents post to the Board today");
    }
  });

  test("a typo or another language of \"what is this\" gets the English capability reply", async () => {
    const english = text(await first("what can you do?"));
    expect(english).toStartWith(DESK);
    expect(text(await first("waht is this"))).toBe(english);
    expect(text(await first("que es esto"))).toBe(`${english} I answer in English.`);
    expect(text(await first("what is the launchpad"))).toStartWith("The launchpad saves a launch plan today; it does not create a token.");
  });

  test("with no card in view the card asks keep their earlier route", async () => {
    expect(text(await first("what is this"))).toBe(text(await first("what can you do?")));
    for (const ask of ["is this real", "is this data live"]) expect(text(await first(ask))).toContain(SOURCES);
    for (const ask of ["who holds the most", "how old are these"]) {
      modelCalls = 0;
      const reply = await chat(ask);
      expect(text(reply)).not.toContain("Top holder of");
      expect(text(reply)).not.toContain("Newest pool in");
      expect(cards(reply)).toEqual([]);
    }
  });
});
