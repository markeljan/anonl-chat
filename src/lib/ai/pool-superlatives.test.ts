/**
 * Superlatives asked of the pool list with no scan in the chat. Seen on anonl.fun on 2026-12-11:
 * "which pool is newest right now" missed the router, waited 6.2 s for the model and got "That took
 * too long to answer just now". The scan rule needed the superlative before the noun.
 */
import { describe, expect, it, test } from "bun:test";
import { detectChatIntent } from "./intent";
import { resolveChatFollowUp } from "./follow-up";
import { isServerAnsweredFreeText } from "./free-text-path";
import { POOL_SCAN_COMPUTED_DISCLAIMER, type PoolScanCardProps, type PoolScanRow } from "./pool-scan-card";
import { parsePoolSuperlativeAsk } from "./pool-superlatives";
import { poolScanSuperlativeReply } from "./scan-ranking";

describe("parsePoolSuperlativeAsk", () => {
  test.each([
    // The superlative after the noun, the gap seen in production.
    ["which pool is newest right now", "newest"],
    ["which pool is newest", "newest"],
    ["which pools are the newest", "newest"],
    ["which pool is the newest on solana", "newest"],
    // Before the noun, and synonyms.
    ["what is the newest pool", "newest"],
    ["newest pool?", "newest"],
    ["show the newest pools", "newest"],
    ["what are the freshest pools", "newest"],
    ["what's the youngest pool", "newest"],
    ["latest pools", "newest"],
    ["what is the most recent pool", "newest"],
    ["which pool is the most recently created", "newest"],
    ["brand new pools", "newest"],
    // "new" after the noun, and launch verbs.
    ["what pools are new today", "newest"],
    ["which tokens are new", "newest"],
    ["what just launched", "newest"],
    ["which token launched most recently", "newest"],
    ["which pools just launched", "newest"],
    ["any pools launched today", "newest"],
    ["what pools were just created", "newest"],
    // Tokens, coins, pairs and launches as well as pools.
    ["which token is newest", "newest"],
    ["which coin is the newest", "newest"],
    ["newest pair", "newest"],
    ["latest launches", "newest"],
    ["which memecoin is newest", "newest"],
    // Liquidity.
    ["which pool has the most liquidity", "most_liquid"],
    ["which pool is the biggest", "most_liquid"],
    ["biggest pool", "most_liquid"],
    ["what is the largest pool", "most_liquid"],
    ["deepest pools", "most_liquid"],
    ["which pool is most liquid", "most_liquid"],
    ["the pool with the most liquidity on solana", "most_liquid"],
    ["highest liquidity pool", "most_liquid"],
    ["sort pools by liquidity", "most_liquid"],
    ["which pool has the least liquidity", "least_liquid"],
    ["thinnest pool", "least_liquid"],
    // 24h volume.
    ["what is the most traded pool", "most_volume"],
    ["which pool is the most traded today", "most_volume"],
    ["which pool has the highest 24h volume", "most_volume"],
    ["which pair has the most trading volume", "most_volume"],
    ["which pool traded the most today", "most_volume"],
    ["busiest pool", "most_volume"],
    ["pools by volume", "most_volume"],
    ["least traded pool", "least_volume"],
    // Age the other way, and holders.
    ["which pool is the oldest", "oldest"],
    ["which pool has the most holders", "most_holders"],
    ["which pool has the fewest holders", "fewest_holders"],
    // Words around the ask.
    ["can you tell me which pool is newest", "newest"],
    ["do you know which pool is newest?", "newest"],
    ["show me which pool is the most traded", "most_volume"],
    ["ok so which pool is the biggest right now?", "most_liquid"],
  ] as const)("'%s' asks for %s", (ask, metric) => {
    expect(parsePoolSuperlativeAsk(ask)).toBe(metric);
  });

  test.each([
    // A named token, venue or chain.
    "which pool is newest for BONK",
    "biggest pool for WIF",
    "newest BONK pool",
    "deepest pool for $popcat",
    "which pool is the deepest for moodeng",
    "biggest pool on raydium",
    "newest pools on base",
    "which pool has the most liquidity for EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm",
    // Size and volume of a coin are market questions; six scanned pools cannot answer them.
    "what's the biggest coin",
    "most traded coin today",
    "what is the most traded token",
    "biggest token",
    "what is the oldest coin",
    "which token has the most holders",
    // Other things that can be newest or biggest.
    "what is the newest tokenized stock",
    "which room is newest",
    "what is the newest post on the board",
    "who is the biggest holder",
    "biggest gainers",
    "newest launch",
    "what's the latest",
    "latest news",
    // A follow-up about a list already in the chat: follow-up.ts reads those.
    "which one is newest",
    "which is the most liquid",
    "the biggest one",
    // Questions about the superlative, not for it.
    "how old is the newest pool",
    "is the newest pool safe",
    "should i buy the newest pool",
    "buy the newest token",
    "why is the newest pool so risky",
    "which pool is the best",
    "which pool is the safest",
    "which pool lost the most liquidity",
    // Plain lists and commands.
    "new pools",
    "pools",
    "newest",
    "/scan newest pool",
  ])("'%s' is not one", (ask) => {
    expect(parsePoolSuperlativeAsk(ask)).toBeNull();
  });
});

describe("detectChatIntent: a superlative about the pool list is the scan", () => {
  test.each([
    "which pool is newest right now",
    "which pool is newest",
    "what are the freshest pools",
    "what's the youngest pool",
    "what pools are new today",
    "which token launched most recently",
    "which pool has the most liquidity",
    "which pool is the biggest",
    "what is the most traded pool",
    "which solana token is newest",
  ])("'%s' is a scan of the newest pools, answered by the server", (ask) => {
    const intent = detectChatIntent(ask);
    expect(intent).toMatchObject({ kind: "scan", scanMode: "new", unknownStyle: null });
    expect(isServerAnsweredFreeText(intent, ask, resolveChatFollowUp(ask, intent, []))).toBe(true);
  });

  it("'what just launched' keeps the discovery reply, which is the scan too", () => {
    const intent = detectChatIntent("what just launched");
    expect(intent.kind).toBe("unknown");
    const followUp = resolveChatFollowUp("what just launched", intent, []);
    expect(followUp).toMatchObject({ type: "discovery_scan", ask: "new", mode: "new" });
    expect(isServerAnsweredFreeText(intent, "what just launched", followUp)).toBe(true);
  });

  test.each([
    ["what is the newest pool", "new"],
    ["newest pool?", "new"],
    ["show the newest pools", "new"],
    ["any new pools", "new"],
    ["which pool is the newest on solana", "new"],
    ["which pool is trending right now", "trending"],
  ] as const)("'%s' is still a scan (%s)", (ask, scanMode) => {
    expect(detectChatIntent(ask)).toMatchObject({ kind: "scan", scanMode });
  });

  test.each([
    ["which pool is newest for BONK", "chart"],
    ["biggest pool for WIF", "chart"],
    ["what is the newest tokenized stock", "rwa"],
    ["what's the biggest coin", "unknown"],
    ["most traded coin today", "unknown"],
    ["which room is newest", "unknown"],
    ["what is the newest post on the board", "unknown"],
    ["which one is newest", "unknown"],
    ["newest launch", "launch"],
    ["latest news", "alpha"],
    ["which pools lost liquidity", "scout"],
    ["buy the newest token", "unknown"],
  ] as const)("'%s' keeps its route (%s)", (ask, kind) => {
    expect(detectChatIntent(ask).kind).toBe(kind);
  });

  it("after a scan card, 'which pool is newest' orders the scan in the chat", () => {
    const mint = "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm";
    const history = [
      { role: "user" as const, parts: [{ type: "text", text: "/scan" }] },
      { role: "assistant" as const, parts: [{ type: "data-pool-scan", data: { mode: "new", rows: [{ tokenMint: mint }] } }] },
    ];
    for (const ask of ["which one is newest", "which pool is newest", "which pool has the most liquidity"]) {
      expect(resolveChatFollowUp(ask, detectChatIntent(ask), history)).toMatchObject({ type: "scan_sort", mode: "new", shownMints: [mint] });
    }
  });
});

describe("detectChatIntent: how agents pay is the payments answer", () => {
  test.each(["how do agents pay", "how do agents pay here", "how does an agent pay?", "how would my agent pay", "how do bots pay"])("'%s'", (ask) => {
    expect(detectChatIntent(ask)).toMatchObject({ kind: "meta", metaTopic: "payments" });
  });

  test.each([
    ["how do agents get paid", "unknown"],
    ["how do agents pay taxes", "unknown"],
    ["how do agents pay each other", "unknown"],
    ["how do agents pay for gas", "unknown"],
    ["how do agents trade", "unknown"],
    ["how do agents join", "meta"],
  ] as const)("'%s' keeps its route (%s)", (ask, kind) => {
    const intent = detectChatIntent(ask);
    expect(intent.kind).toBe(kind);
    expect(intent.metaTopic).not.toBe("payments");
  });

  it("'what do agents pay for' keeps the API cost answer", () => {
    expect(detectChatIntent("what do agents pay for")).toMatchObject({ kind: "meta", metaTopic: "api_cost" });
  });
});

describe("poolScanSuperlativeReply", () => {
  const row = (pair: string, createdAt: string | null, liquidityUsd: number | null, volume24hUsd: number | null): PoolScanRow => ({
    pair,
    dexName: "Raydium",
    poolAddress: null,
    tokenSymbol: pair.split(" ")[0],
    tokenMint: null,
    poolCreatedAt: createdAt,
    liquidityUsd,
    volume24hUsd,
    mintAuthority: "revoked",
    freezeAuthority: "revoked",
    top10HoldersPct: 20,
    holdersCount: 500,
    gtScore: 80,
    riskTag: "no_flags",
    flags: [],
    swapSymbol: null,
  });
  const live: PoolScanCardProps = {
    title: "Newest Solana pools",
    mode: "new",
    network: "solana",
    checksUsed: "good_gt_score",
    dataFreshness: "live",
    asOf: "2026-12-11T17:10:00.000Z",
    rows: [
      row("AAA / SOL", "2026-12-11T17:06:00.000Z", 12_000, 90_000),
      row("BBB / SOL", "2026-12-11T16:10:00.000Z", 250_000, 40_000),
      row("CCC / SOL", null, null, 1_200_000),
    ],
    attribution: "Data by CoinGecko API",
    computedDisclaimer: POOL_SCAN_COMPUTED_DISCLAIMER,
  };

  it("names the newest pool with its creation time and age, then the rest in order", () => {
    const reply = poolScanSuperlativeReply(live, "newest");
    expect(reply).toStartWith("Newest pool in the 3 newest Solana pools on the card: row 1 AAA / SOL, created 2026-12-11 17:06 UTC (4m before the scan). Then: row 2 BBB / SOL, created 2026-12-11 16:10 UTC (1h before the scan).");
    expect(reply).toContain("Left out (no creation time from CoinGecko): row 3.");
    expect(reply).toEndWith("Pool creation time is a CoinGecko field; the ordering is app-side sorting, not a rating. Data by CoinGecko API. Data only — not investment advice.");
  });

  it("names the deepest pool with its liquidity; row numbers are the card's own", () => {
    const reply = poolScanSuperlativeReply(live, "most_liquid");
    expect(reply).toStartWith("Most liquidity in the 3 newest Solana pools on the card: row 2 BBB / SOL, $250.0K. Then: row 1 AAA / SOL, $12.0K. Left out (no liquidity figure from CoinGecko): row 3.");
  });

  it("names the most traded pool with its 24h volume", () => {
    expect(poolScanSuperlativeReply(live, "most_volume")).toStartWith("Highest 24h volume in the 3 newest Solana pools on the card: row 3 CCC / SOL, $1.20M. Then: row 1 AAA / SOL, $90.0K; row 2 BBB / SOL, $40.0K.");
  });

  it("says a trending scan is the trending list, and one pool is one pool", () => {
    expect(poolScanSuperlativeReply({ ...live, mode: "trending", rows: live.rows.slice(0, 1) }, "most_liquid")).toStartWith("Most liquidity in the 1 trending Solana pool on the card: row 1 AAA / SOL");
  });

  it("never calls a saved sample live", () => {
    const reply = poolScanSuperlativeReply({ ...live, dataFreshness: "saved_sample", attribution: "Data by CoinGecko API · saved sample" }, "newest");
    expect(reply).toStartWith("Newest pool in the saved sample scan on the card (a recorded scan, not live pools): row 1 AAA / SOL");
    expect(reply).toContain("Data by CoinGecko API · saved sample.");
  });

  it("says so when no row has the figure", () => {
    expect(poolScanSuperlativeReply({ ...live, rows: [live.rows[2]] }, "most_liquid")).toStartWith("No row in the 1 newest Solana pool on the card has a liquidity figure from CoinGecko, so there is nothing to order.");
  });
});
