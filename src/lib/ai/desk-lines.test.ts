import { afterEach, describe, expect, mock, test } from "bun:test";
import type { NewsTweetCardProps, TokenLaunchCardProps } from "@/contracts/cards";
import { SAMPLE_BIN_CARD } from "@/lib/bin/sample-card";

mock.module("server-only", () => ({}));

const { alphaDeskLine, binDeskLine, isSampleBinDrop, launchDeskLine } = await import("./desk-lines");
const { detectChatIntent } = await import("./intent");
const { generateDeterministicFallback, HELP_REPLY, UNKNOWN_INTENT_REPLY } = await import("./agent");

const savedKey = process.env.COINGECKO_API_KEY;
const savedProKey = process.env.COINGECKO_PRO_API_KEY;
afterEach(() => {
  if (savedKey === undefined) delete process.env.COINGECKO_API_KEY;
  else process.env.COINGECKO_API_KEY = savedKey;
  if (savedProKey === undefined) delete process.env.COINGECKO_PRO_API_KEY;
  else process.env.COINGECKO_PRO_API_KEY = savedProKey;
});

const firstSentence = (text: string) => text.split(/(?<=\.)\s/)[0];

describe("unrecognised requests", () => {
  test("nonsense and unknown slash commands have no intent in every room", () => {
    for (const room of ["solana-trenches", "rwa-stocks", "whale-tape", "alpha-desks", "raw-bin", "launchpad"]) {
      expect(detectChatIntent("asdfgh qwerty zxcvbn", room).kind).toBe("unknown");
      expect(detectChatIntent("hello there", room).kind).toBe("unknown");
    }
    expect(detectChatIntent("/frobnicate SOL").kind).toBe("unknown");
    expect(detectChatIntent("/help").kind).toBe("unknown");
  });

  test("real chart asks still chart", () => {
    for (const text of ["chart sol", "sol price 7d", "/chart SOL", "BONK 30d", "$wif"]) {
      expect(detectChatIntent(text).kind).toBe("chart");
    }
    expect(detectChatIntent("sol price 7d").timeframe).toBe("7d");
    expect(detectChatIntent("BONK 30d").symbol).toBe("BONK");
  });

  test("keyword routes are unchanged", () => {
    expect(detectChatIntent("show me tesla", "rwa-stocks").kind).toBe("rwa");
    expect(detectChatIntent("swap 1 SOL to BONK").kind).toBe("swap");
    expect(detectChatIntent("Build trade from this signal", "solana-trenches", [{ messageId: "m1" }]).kind).toBe("swap");
  });

  test("the fallback answers in text with the commands and no card", async () => {
    delete process.env.COINGECKO_API_KEY;
    delete process.env.COINGECKO_PRO_API_KEY;
    const result = await generateDeterministicFallback({ promptText: "asdfgh qwerty zxcvbn", room: "rwa-stocks" });
    expect(result.summaryText).toBe(UNKNOWN_INTENT_REPLY);
    expect(result.summaryText).toContain("didn't understand");
    expect(result.summaryText).toContain("/scan pools");
    expect(result.cards).toEqual([]);
    expect(result.spec.root).toBe("");

    const help = await generateDeterministicFallback({ promptText: "/help" });
    expect(help.summaryText).toBe(HELP_REPLY);
    expect(help.cards).toEqual([]);
  });
});

describe("desk lines name sample data first", () => {
  const news: NewsTweetCardProps = {
    itemId: "x", authorLabel: "Wire", handle: "anon#3133", headline: "Bitcoin is trending", body: "b",
    relatedCoinIds: [], publishedAt: "2026-12-05T00:00:00.000Z", symbol: "SOL",
    disclaimer: "Sentiment/conviction scores are app-computed, not CoinGecko fields.",
  };

  test("alpha follows the feed's dataFreshness", () => {
    expect(firstSentence(alphaDeskLine(news, "saved_sample"))).toBe("Saved sample, not live data.");
    expect(firstSentence(alphaDeskLine(news, "partly_saved"))).toBe("Partly saved sample data, not fully live.");
    const live = alphaDeskLine(news, "live");
    expect(live.startsWith("Surfaced the latest alpha signal")).toBe(true);
    expect(live).not.toMatch(/sample/i);
  });

  test("the sample Raw Bin drop is named as a sample; a real drop is not", () => {
    expect(isSampleBinDrop(SAMPLE_BIN_CARD)).toBe(true);
    expect(firstSentence(binDeskLine(SAMPLE_BIN_CARD))).toBe("Saved sample drop, not a live submission.");
    const real = binDeskLine({ ...SAMPLE_BIN_CARD, submissionId: "bin-123", title: "Agent drop" });
    expect(real.startsWith("Retrieved Raw Bin drop \"Agent drop\"")).toBe(true);
  });

  test("launch figures are an illustrative bonding-curve example, not a market value", () => {
    const launch: TokenLaunchCardProps = {
      launchId: "l", name: "HTTP402 Index", symbol: "X402", quoteAsset: "USDC", mintAddress: "m",
      bondingCurveProgressPct: 37.6, virtualMarketCapUsd: 146626.42, creatorHandle: "anon#1", blinkUrl: "",
    };
    const line = launchDeskLine(launch);
    expect(firstSentence(line)).toBe("Illustrative launch preview, not a live token.");
    expect(line).toContain("$146,626.42 virtual mcap is an illustrative curve figure, not a market value");
  });

  test("keyless deterministic replies name samples in their first sentence", async () => {
    delete process.env.COINGECKO_API_KEY;
    delete process.env.COINGECKO_PRO_API_KEY;
    for (const [prompt, pattern] of [
      ["/alpha", /sample/i],
      ["/bin", /sample/i],
      ["/launch", /illustrative/i],
      ["/vault", /sample/i],
      ["/recap", /illustrative sample/i],
      ["/chart SOL", /saved sample/i],
    ] as const) {
      const result = await generateDeterministicFallback({ promptText: prompt });
      expect(firstSentence(result.summaryText)).toMatch(pattern);
    }
  });
});
