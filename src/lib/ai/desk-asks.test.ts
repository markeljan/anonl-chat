/**
 * Run 82: the pure parsers and reply builders behind dollar-amount swaps, refused amounts, scan
 * notes, and the text-only desk asks. Both directions: what each rule takes and the look-alikes
 * it leaves alone, plus drift tests tying each stated fact to the source that holds it.
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ANONL_CREDIT_SCHEDULE } from "@/contracts/rewards";
import { POOL_SCAN_MAX_ROWS } from "@/lib/ai/pool-scan-card";
import { detectChatIntent } from "@/lib/ai/intent";
import { resolveChatFollowUp } from "@/lib/ai/follow-up";
import * as desk from "@/lib/ai/desk-asks";
import { stripThousandsCommas } from "@/lib/ai/number-text";

const source = (path: string): string => readFileSync(join(process.cwd(), path), "utf8");
const followUp = (text: string, room?: string) => resolveChatFollowUp(text, detectChatIntent(text, room as never), [], room as never);

describe("dollar amounts in a swap order", () => {
  test.each([
    ["swap $50 of sol to bonk", 50, "SOL", "BONK"],
    ["$50 worth of sol into usdc", 50, "SOL", "USDC"],
    ["50 dollars of sol to bonk", 50, "SOL", "BONK"],
    ["50 usd of sol to wif", 50, "SOL", "WIF"],
    ["swap 50$ sol to usdc", 50, "SOL", "USDC"],
    ["/swap $50 SOL BONK", 50, "SOL", "BONK"],
    ["buy $20 of bonk", 20, "SOL", "BONK"],
    ["buy $1,000 of jup with usdc", 1000, "USDC", "JUP"],
    ["sell $25 of wif", 25, "WIF", "USDC"],
    ["swap $12.50 of solana to usdc", 12.5, "SOL", "USDC"],
  ])("%s", (ask, usd, inputSymbol, outputSymbol) => {
    expect(desk.parseUsdSwapAsk(ask)).toEqual({ usd, pair: { inputSymbol, outputSymbol } });
    expect(followUp(ask)).toEqual({ type: "usd_swap", inputSymbol, outputSymbol, usd });
  });

  test("a dollar amount with no supported coin is refused, not guessed", () => {
    expect(desk.parseUsdSwapAsk("swap $50")).toEqual({ usd: 50, pair: null });
    expect(followUp("swap $50")).toEqual({ type: "usd_swap_refused", usd: 50 });
  });

  test.each(["swap 50 usdc to sol", "swap 5 sol to usdc", "/swap 0.5 SOL USDC", "how much is 5 sol in usd", "sol is $50", "pools under $100k liquidity", "what is $ANONL?"])(
    "look-alike: %s is not a dollar swap",
    (ask) => {
      const taken = followUp(ask);
      expect(taken?.type === "usd_swap" || taken?.type === "usd_swap_refused").toBe(false);
    },
  );

  test("the amount is six significant digits of dollars over price", () => {
    expect(desk.usdToTokenAmount(50, 60.785)).toBe(0.822571);
    expect(desk.usdToTokenAmount(50, 0.00001234)).toBe(4051860);
    expect(desk.usdToTokenAmount(100, 200)).toBe(0.5);
  });

  test("the lead says dollars were converted, at whose price, and carries both lines", () => {
    const live = desk.usdSwapLead(50, "SOL", 0.25, 200, false);
    expect(live).toBe("I read $50 as dollars, not as SOL: about $50 of SOL is 0.25 SOL at CoinGecko's price of $200. App-computed — not a CoinGecko field. Data by CoinGecko API (https://www.coingecko.com).");
    const sample = desk.usdSwapLead(50, "SOL", 0.25, 200, true);
    expect(sample).toContain("at the saved sample price of $200. That price is a saved sample, so the dollar value may be off.");
    expect(desk.usdSwapLead(50, "USDC", 50, null, false)).toBe("I read $50 as dollars: USDC is a dollar stablecoin, so the quote is for 50 USDC.");
  });

  test.each(["no_pair", "no_price", "too_small"] as const)("the %s refusal builds no quote and prints an example the desk quotes", (reason) => {
    const pair = reason === "no_pair" ? null : { inputSymbol: "SOL", outputSymbol: "BONK" };
    const reply = desk.usdSwapRefusalReply(50, reason, pair);
    expect(reply).toContain("$50");
    const example = /\/swap 0\.5 [A-Z]+ to [A-Z]+/.exec(reply)?.[0] ?? "";
    const parsed = detectChatIntent(example);
    expect([parsed.kind, parsed.suggestedAmount]).toEqual(["swap", 0.5]);
    expect(followUp(example)).toBeNull();
  });

  test.each([
    ["make it $100", 100],
    ["what about $20?", 20],
    ["$100 instead", 100],
    ["make it 75 dollars", 75],
  ])("amount change: %s", (ask, usd) => expect(desk.parseUsdAmountChange(ask)).toBe(usd));

  test.each(["make it 100", "make it 2 sol", "what about bonk?", "$ANONL"])("not an amount change: %s", (ask) => expect(desk.parseUsdAmountChange(ask)).toBeNull());

  test("'make it $100' with no swap card in the chat is not a swap", () => {
    expect(followUp("make it $100")?.type === "usd_swap").toBe(false);
  });
});

describe("amounts the desk does not read", () => {
  test.each([
    ["/swap 0 SOL USDC", "zero", "0"],
    ["/swap 0.0 SOL USDC", "zero", "0.0"],
    ["/swap -1 SOL USDC", "negative", "-1"],
    ["/swap 1e9 SOL USDC", "notation", "1e9"],
    ["buy 1k bonk", "shorthand", "1k"],
    ["swap 2 million bonk to sol", "shorthand", "2 million"],
    ["sell half my sol", "balance", "half"],
    ["sell all my bonk", "balance", "all"],
    ["swap 50% of my sol to usdc", "balance", "50%"],
  ] as const)("%s: %s", (ask, reason, raw) => {
    expect(desk.parseBadSwapAmount(ask)).toEqual({ reason, raw });
    expect(followUp(ask)).toMatchObject({ type: "swap_amount_refused", reason, raw });
  });

  test.each(["/swap 0.5 SOL USDC", "/swap 0.05 SOL USDC", "/swap 10 SOL to BONK", "swap 5 sol to usdc", "buy bonk", "/swap 100 USDC SOL"])("look-alike: %s is quoted as typed", (ask) => {
    expect(desk.parseBadSwapAmount(ask)).toBeNull();
    expect(followUp(ask)?.type === "swap_amount_refused").toBe(false);
  });

  test.each(["zero", "negative", "notation", "shorthand", "balance"] as const)("the %s reply gives the true reason and a working example", (reason) => {
    const reply = desk.badSwapAmountReply(reason, "x1", { inputSymbol: "SOL", outputSymbol: "BONK" });
    expect(reply).toStartWith("I built no quote:");
    expect(reply).toContain("/swap 0.5 SOL to BONK");
    const parsed = detectChatIntent("/swap 0.5 SOL to BONK");
    expect([parsed.kind, parsed.inputSymbol, parsed.outputSymbol, parsed.suggestedAmount]).toEqual(["swap", "SOL", "BONK", 0.5]);
    expect(desk.badSwapAmountReply(reason, "x1", null)).toContain("/swap 0.5 SOL to USDC");
  });

  test("the balance reply says the chat reads no wallet; the shorthand reply says how to write it", () => {
    expect(desk.badSwapAmountReply("balance", "half", null)).toMatch(/can(?:'|no)t (?:read|see) (?:a|your) wallet|wallet balance/i);
    expect(desk.badSwapAmountReply("shorthand", "1k", null)).toContain("1k");
  });
});

describe("scan notes", () => {
  test.each([
    ["pools under $100k liquidity", ["no_filter"]],
    ["anything with volume over 1m?", ["no_filter"]],
    ["low cap gems on solana", ["no_filter"]],
    ["/scan pools --limit 3", ["fixed_count"]],
    ["/scan pools limit=50", ["fixed_count"]],
    ["trending pools on base", ["other_chain"]],
    ["trending pools on ethereum", ["other_chain"]],
    ["new pools on bsc", ["other_chain"]],
    ["top gainers on ethereum", ["other_chain"]],
  ] as const)("%s → %j", (ask, notes) => {
    const taken = followUp(ask);
    expect(taken?.type).toBe("discovery_scan");
    expect(taken && "notes" in taken ? taken.notes : null).toEqual([...notes]);
  });

  test.each(["/scan pools", "/scan trending", "trending pools", "trending pools on solana", "eth price", "base fee on solana", "/chart SOL 7d"])("look-alike: %s gets no note", (ask) => {
    const taken = followUp(ask);
    expect(taken && "notes" in taken && taken.notes?.length ? taken.notes : null).toBeNull();
  });

  test("stripOtherChain removes only a trailing chain phrase", () => {
    expect(desk.stripOtherChain("trending pools on base")).toBe("trending pools");
    expect(desk.stripOtherChain("top gainers on ethereum today")).toBe("top gainers today");
    expect(desk.stripOtherChain("trending pools on solana")).toBeNull();
    expect(desk.stripOtherChain("is base better than solana?")).toBeNull();
  });

  test("the fixed-count line names the scan's own row cap", () => {
    expect(desk.scanNoteLine("fixed_count")).toContain(`up to ${POOL_SCAN_MAX_ROWS}`);
    expect(desk.scanNoteLine("other_chain")).toStartWith("Scans cover Solana only");
    expect(desk.scanNoteLine("no_filter")).toContain("no liquidity, volume or market-cap filter");
  });

  test("drift: the scan route takes only a mode, so no filter, limit or chain exists to offer", () => {
    const tool = source("src/lib/agents/mcp.ts");
    const scan = tool.slice(tool.indexOf("anonl_scan_pools"));
    expect(scan).toContain("mode");
    for (const word of ["minLiquidity", "min_liquidity", "limit:", "network:"]) expect(scan.slice(0, 900)).not.toContain(word);
  });
});

describe("text-only desk asks", () => {
  const none = { room: null, newestCardType: null };
  test.each([
    ["curl example for the scan api", "dev_api"],
    ["how do i call this from python?", "dev_api"],
    ["how many credits do i have?", "credits"],
    ["what does top 1% get?", "credits"],
    ["help me i lost my funds", "lost_funds"],
    ["my wallet was drained", "lost_funds"],
    ["can you recover my funds?", "lost_funds"],
    ["what model are you?", "model"],
    ["which llm do you use?", "model"],
    ["are you chatgpt?", "model"],
    ["bye", "bye"],
    ["cya", "bye"],
    ["gn", "bye"],
    ["no cards please", "no_cards"],
    ["can a moderator read my drop?", "bin_moderator"],
    ["biggest trade today", "trade_tape"],
    ["show whale buys over 100k", "trade_tape"],
  ] as const)("%s → %s", (ask, topic) => {
    expect(followUp(ask)).toEqual({ type: "desk_ask", topic });
  });

  test("room and card gates", () => {
    expect(desk.parseDeskAsk("who is buying bonk?", { room: "whale-tape", newestCardType: null })).toBe("trade_tape");
    expect(desk.parseDeskAsk("who is buying bonk?", none)).toBeNull();
    expect(desk.parseDeskAsk("which one has more liquidity?", { room: null, newestCardType: "ChartCard" })).toBe("chart_liquidity");
    expect(desk.parseDeskAsk("which one has more liquidity?", none)).toBeNull();
    expect(followUp("how do i drop alpha here?", "raw-bin")).not.toBeNull();
    expect(desk.isBinDropHereAsk("how do i submit here?")).toBe(true);
    expect(desk.isBinDropHereAsk("how do i unlock a drop?")).toBe(false);
  });

  test.each(["what is a model portfolio?", "buy", "credit card payments?", "i lost the link", "see the chart", "night trading volume", "biggest pool today", "what is the best model for trading?", "tldr"])(
    "look-alike: %s is not a desk ask",
    (ask) => expect(desk.parseDeskAsk(ask, none)).toBeNull(),
  );

  test("every command a reply prints is one the desk reads", () => {
    const replies = [
      desk.buildDeskAskReply("bye"),
      desk.buildDeskAskReply("chart_liquidity"),
      desk.buildDeskAskReply("trade_tape"),
      desk.buildDeskAskReply("lost_funds"),
      desk.buildDeskAskReply("no_cards"),
      desk.buildDeskAskReply("bin_moderator"),
      desk.rwaOneAtATimeNote("SPY", "QQQ"),
    ].join("\n");
    const commands = new Set(replies.match(/\/(?:scan|token|chart|rwa|help|scout|swap|vault|launch|bin)\b(?: (?:pools|trending|[A-Z]{2,5}|\d+[dh]))*/g) ?? []);
    expect(commands.size).toBeGreaterThan(3);
    // "/help" is the one command the router leaves as kind "unknown": the agent answers it by its slash command.
    for (const command of commands) {
      const parsed = detectChatIntent(command);
      if (command === "/help") expect(parsed.slashCommand).toBe("/help");
      else expect([command, parsed.kind]).not.toEqual([command, "unknown"]);
    }
    expect(detectChatIntent("/token BONK").kind).toBe("token");
    expect(detectChatIntent("/scan trending").kind).toBe("scan");
    expect(detectChatIntent("/rwa QQQ").kind).toBe("rwa");
    expect(followUp("price of sol, no chart")).toEqual({ type: "price_only", coinId: "solana", symbol: "SOL" });
  });

  test("lost funds: non-custodial, no recovery, no seed phrase, no DMs", () => {
    const reply = desk.buildDeskAskReply("lost_funds");
    for (const fact of ["non-custodial", "Never share a seed phrase or private key.", "Nobody from AnOnL.fun will DM you"]) expect(reply).toContain(fact);
    expect(reply).not.toContain("anonl.chat");
  });

  test("credits: every tier and amount comes from ANONL_CREDIT_SCHEDULE", () => {
    const reply = desk.buildCreditsReply("TAIL");
    expect(ANONL_CREDIT_SCHEDULE.length).toBeGreaterThan(0);
    for (const tier of ANONL_CREDIT_SCHEDULE) expect(reply).toContain(`- ${tier.label}: $${tier.dailyCreditUsd.toLocaleString("en-US", { maximumFractionDigits: 2 })}`.replace(/\$0\.(\d)$/, "$0.$10"));
    expect(reply.split("\n").filter((line) => line.startsWith("- "))).toHaveLength(ANONL_CREDIT_SCHEDULE.length);
    expect(reply).toEndWith("TAIL");
  });

  test("drift: the wallet bar really shows the label the credits reply quotes", () => {
    const label = /\(([^)]+)\)\.\n/.exec(desk.buildCreditsReply(""))?.[1] ?? "";
    expect(label.length).toBeGreaterThan(5);
    const wallet = ["src/components/wallet", "src/components/shell", "src/components/payments"].some((dir) => {
      try {
        return [...new Bun.Glob("**/*.tsx").scanSync({ cwd: join(process.cwd(), dir) })].some((file) => source(join(dir, file)).includes(label));
      } catch {
        return false;
      }
    });
    expect(wallet).toBe(true);
  });

  test("the model reply names the route it is handed and claims no maker", () => {
    const reply = desk.buildModelReply("vendor/route-x", "Yes, I'm an AI assistant. Tail.");
    expect(reply).toContain('the model route "vendor/route-x"');
    expect(reply).toEndWith("I'm an AI assistant. Tail.");
    expect(reply).not.toContain("Yes, I'm");
  });

  test("drift: the developer example names a tool and arguments the MCP server defines", () => {
    const body = JSON.parse(desk.DEV_API_BODY) as { jsonrpc: string; method: string; params: { name: string; arguments: { mode: string } } };
    expect([body.jsonrpc, body.method, body.params.name, body.params.arguments.mode]).toEqual(["2.0", "tools/call", "anonl_scan_pools", "new"]);
    const mcp = source("src/lib/agents/mcp.ts");
    expect(mcp).toContain('"anonl_scan_pools"');
    expect(mcp).toContain("structuredContent");
    expect(mcp).toMatch(/"new",\s*"trending"|"trending",\s*"new"/);
    const reply = desk.buildDevApiReply();
    expect(reply).toContain(`curl -s ${desk.DEV_API_ORIGIN}/api/mcp`);
    expect(desk.DEV_API_ORIGIN).toBe("https://anonl.fun");
    expect(source("src/app/api/mcp/route.ts")).toContain("export async function POST");
  });

  test("drift: the moderator reply matches the review and unlock routes", () => {
    const verify = source("src/app/api/bin/[id]/verify/route.ts");
    expect(verify).not.toMatch(/decrypt/i);
    const unlock = source("src/app/api/bin/[id]/unlock/route.ts");
    expect(unlock).not.toMatch(/moderator/i);
    expect(source("src/lib/bin/vault.ts")).toMatch(/aes-256-gcm/i);
  });

  test("scout asks", () => {
    for (const ask of ["show me the scorecard", "the scorecard", "what does the scorecard say?"]) expect(desk.isScoutScorecardAsk(ask)).toBe(true);
    for (const ask of ["show me the scan", "score", "what's the score?"]) expect(desk.isScoutScorecardAsk(ask)).toBe(false);
    for (const ask of ["which calls were wrong?", "what did it get wrong?"]) expect(desk.isScoutWrongCallsAsk(ask)).toBe(true);
    expect(desk.isScoutWrongCallsAsk("which pools are new?")).toBe(false);
    expect(desk.buildScoutScorecardReply(null)).toContain("/scout");
    expect(detectChatIntent("/scout").kind).not.toBe("unknown");
  });

  test("rwa pairs", () => {
    expect(desk.rwaPairNamed("spy vs qqq")).toEqual(["SPY", "QQQ"]);
    expect(desk.rwaPairNamed("compare nvidia and tesla")).toEqual(["NVDA", "TSLA"]);
    expect(desk.rwaPairNamed("gold or qqq?")).toEqual(["XAU", "QQQ"]);
    expect(desk.rwaPairNamed("spy")).toEqual([]);
    expect(desk.rwaPairNamed("bonk vs wif")).toEqual([]);
  });

  test.each(["don't show me a chart, just tell me the price of sol", "price of sol, no chart", "sol price without a chart"])("price without chart: %s", (ask) => {
    expect(desk.isPriceWithoutChartAsk(ask)).toBe(true);
    expect(followUp(ask)).toEqual({ type: "price_only", coinId: "solana", symbol: "SOL" });
  });
  test.each(["price of sol", "/chart SOL 7d", "no charts today?"])("look-alike: %s keeps its route", (ask) => expect(followUp(ask)?.type === "price_only").toBe(false));
});

describe("raw markup and code", () => {
  test.each(["<script>alert(1)</script>", "'; DROP TABLE anonl_agents; --", "[click here](javascript:alert(1))", "<img src=x onerror=alert(1)>", "1 UNION SELECT * FROM users"])("%s", (ask) =>
    expect(desk.isRawMarkupOrCode(ask)).toBe(true),
  );
  test.each(["what is a liquidity pool?", "is sol > eth?", "drop me the table of fees", "i <3 bonk", "select a token for me"])("ordinary: %s", (ask) => expect(desk.isRawMarkupOrCode(ask)).toBe(false));
});

describe("run 82 follow-up: commas in amounts, low caps, a named tier", () => {
  test.each([
    ["swap 1,000 usdc to sol", "swap 1000 usdc to sol"],
    ["10,000.50", "10000.50"],
    ["1,000,000 bonk", "1000000 bonk"],
    ["swap 0,5 sol", "swap 0,5 sol"],
    ["1,00 usdc", "1,00 usdc"],
    ["1,0000", "1,0000"],
    ["sol, bonk, wif", "sol, bonk, wif"],
    ["in 2,3 days", "in 2,3 days"],
  ])("stripThousandsCommas(%s)", (typed, read) => expect(stripThousandsCommas(typed)).toBe(read));

  test.each([
    ["swap 1,000 usdc to sol", 1000],
    ["/swap 1,000 USDC SOL", 1000],
    ["buy bonk with 1,000 usdc", 1000],
    ["how much sol for 1,000 usdc", 1000],
    ["swap 10,000.50 usdc to sol", 10000.5],
    ["swap 1,000,000 bonk to sol", 1000000],
    ["swap 1.5 sol to usdc", 1.5],
  ])("%s reads %d, as it does without the comma", (ask, amount) => {
    const parsed = detectChatIntent(ask);
    expect([parsed.kind, parsed.suggestedAmount]).toEqual(["swap", amount]);
    const plain = detectChatIntent(ask.replace(/(\d),(\d)/g, "$1$2"));
    expect([plain.kind, plain.inputSymbol, plain.outputSymbol, plain.suggestedAmount]).toEqual([parsed.kind, parsed.inputSymbol, parsed.outputSymbol, parsed.suggestedAmount]);
    expect(desk.parseBadSwapAmount(ask)).toBeNull();
    expect(followUp(ask)).toBeNull();
  });

  test.each(["swap 0,5 sol to usdc", "/swap 0,5 SOL USDC", "swap 1,00 usdc to sol", "swap 1,0000 bonk to sol"])("%s is refused as a comma the desk does not read", (ask) => {
    expect(desk.parseBadSwapAmount(ask)?.reason).toBe("comma");
    expect(followUp(ask)).toMatchObject({ type: "swap_amount_refused", reason: "comma" });
  });

  test("the comma reply names both readings and guesses neither", () => {
    const reply = desk.badSwapAmountReply("comma", "0,5", null);
    // Run 84: the second reading drops the leading zero (was "0.5 and 05").
    expect(reply).toContain("I won't guess between 0.5 and 5");
    expect(reply).toContain("/swap 0.5 SOL to USDC");
  });

  test.each(["low cap gems", "small cap coins on solana", "microcaps", "show me low caps", "nano caps on solana"])("%s is a scan with the no-filter line", (ask) => {
    expect(desk.isScanFilterAsk(ask)).toBe(true);
    expect(followUp(ask)).toMatchObject({ type: "discovery_scan", notes: ["no_filter"] });
  });
  test.each(["what is a low cap?", "microcaps are risky, right?", "market cap of sol"])("look-alike: %s is no scan-filter ask", (ask) => expect(desk.isScanFilterAsk(ask)).toBe(false));

  test("a named tier leads the credits reply; with none named the wallet line leads", () => {
    expect(desk.creditTierNamed("what does top 1% get?")?.tier).toBe("top_1pct");
    expect(desk.creditTierNamed("what does the top 0.1% get?")?.tier).toBe("top_0_1pct");
    expect(desk.creditTierNamed("what do whales get?")?.tier).toBe("top_0_1pct");
    expect(desk.creditTierNamed("what do holders get?")?.tier).toBe("holder");
    expect(desk.creditTierNamed("how many credits do i have?")).toBeNull();
    for (const tier of ANONL_CREDIT_SCHEDULE) {
      const reply = desk.buildCreditsReply("TAIL", tier);
      expect(reply).toStartWith(`${tier.label} gets $`);
      expect(reply).toContain("I can't read a wallet from the chat, so I can't tell you your tier or credits.");
      expect(reply.split("\n").filter((line) => line.startsWith("- "))).toHaveLength(ANONL_CREDIT_SCHEDULE.length);
    }
    expect(desk.buildCreditsReply("TAIL")).toStartWith("I can't read a wallet from the chat, so I can't tell you your credits.");
  });
});
