/**
 * Parsers and replies for the vault, launch, recap, MCP and non-English scan follow-ups, in both
 * directions (the ask, and the phrases that look like it), plus drift tests: every constant this
 * lane mirrors from a file it does not import is read from that file here.
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DEFAULT_FEE_CONFIG } from "@/contracts/rewards";
import { API_RATE_LIMITS, MCP_TOOL_HELP, MCP_WRITE_TOOL, buildAppAskReply, detectApiAsk, isToolsAsk } from "./app-asks";
import { chartCompareNamesWindow, isChartCompareAsk, isNyseSplitAsk, parseNyseSplitAsk } from "./card-follow-ups";
import {
  ANSWERING_IN_ENGLISH_NOTE,
  LAUNCH_FEED_TAB,
  LAUNCH_MAX_FEE_BPS,
  VAULT_DEPOSIT_STEPS,
  VAULT_TRANSFER_STEP,
  VAULT_WITHDRAW_STEPS,
  buildLaunchAskReply,
  buildRecapWalletReply,
  buildVaultAskReply,
  isWalletRecapAsk,
  parseForeignScanAsk,
  parseLaunchAsk,
  parseVaultAsk,
} from "./feature-follow-ups";
import { resolveChatFollowUp, type FollowUpHistoryMessage } from "./follow-up";
import { detectChatIntent } from "./intent";

const read = (path: string) => readFileSync(join(process.cwd(), path), "utf8");
const user = (text: string): FollowUpHistoryMessage => ({ role: "user", parts: [{ type: "text", text }] });
const card = (ask: string, cardType: string, props: Record<string, unknown> = {}): FollowUpHistoryMessage[] => [
  user(ask),
  { role: "assistant", parts: [{ type: "data-card-evidence", data: { cardType, props } }] },
];
const resolve = (ask: string, history: FollowUpHistoryMessage[] = []) => resolveChatFollowUp(ask, detectChatIntent(ask), [...history, user(ask)]);

describe("drift: constants mirrored from files outside this lane", () => {
  test("vault plan steps are the ones in confidential-transfer.ts", () => {
    const source = read("src/lib/solana/confidential-transfer.ts");
    expect(source).toContain(`deposit: [${VAULT_DEPOSIT_STEPS.map((step) => JSON.stringify(step)).join(", ")}]`);
    expect(source).toContain(`withdraw: [${VAULT_WITHDRAW_STEPS.map((step) => JSON.stringify(step)).join(", ")}]`);
    const transfer = /confidential_transfer: \[([^\]]+)\]/.exec(source)?.[1] ?? "";
    expect(transfer).toContain(JSON.stringify(VAULT_TRANSFER_STEP));
  });

  test("the vault drawer has the controls the replies name", () => {
    const drawer = read("src/components/wallet/ConfidentialVaultDrawer.tsx");
    for (const label of ["Review plan", "Sign and send", "Private tip", "Shielded claim", "Public balance "]) expect(drawer).toContain(label);
    const vaultCard = read("src/components/cards/ConfidentialVaultCard.tsx");
    expect(vaultCard).toContain("Pending Ciphertext");
    expect(vaultCard).toContain("Available Ciphertext");
  });

  test("the launch fee ceiling and the feed tab", () => {
    expect(read("src/lib/launchpad/bonding-curve.ts")).toContain(`export const MAX_TRANSFER_FEE_BPS = ${LAUNCH_MAX_FEE_BPS};`);
    expect(read("src/lib/launchpad/bonding-curve.ts")).toContain("transferFeeBps: DEFAULT_FEE_CONFIG.totalFeeBps");
    expect(read("src/components/launchpad/LaunchpadDrawer.tsx")).toContain(`label: "${LAUNCH_FEED_TAB}"`);
  });

  test("the rewards route takes a wallet and returns its ledger and credits", () => {
    const route = read("src/app/api/rewards/route.ts");
    expect(route).toContain('searchParams.get("wallet")');
    expect(route).toMatch(/credits/);
  });

  test("the MCP tool table is the tool list of mcp.ts, in order", () => {
    const names = [...read("src/lib/agents/mcp.ts").matchAll(/^\s{4}name: "(anonl_[a-z_]+)",$/gm)].map((match) => match[1]);
    expect(MCP_TOOL_HELP.map(([name]) => name)).toEqual(names);
    expect(names).toContain(MCP_WRITE_TOOL);
  });

  test("the MCP route has no payment step", () => {
    const route = read("src/app/api/mcp/route.ts");
    expect(route).not.toMatch(/\b402\b|PAYMENT-REQUIRED|x402/i);
    expect(route).toContain("status: 429");
    expect(route).toContain('"Retry-After"');
  });

  test("request limits are the ones in rate-limit.ts and quote-preview.ts", () => {
    const limits = read("src/lib/http/rate-limit.ts");
    const window = (seconds: number) => (seconds === 60 ? "60_000" : `${seconds / 60} * 60_000`);
    const rule = (name: string, key: keyof typeof API_RATE_LIMITS) =>
      `${key}: { name: "${name}", limit: ${API_RATE_LIMITS[key].limit}, windowMs: ${window(API_RATE_LIMITS[key].windowSeconds)} }`;
    expect(limits).toContain(rule("mcp-request", "mcpRequest"));
    expect(limits).toContain(rule("mcp-tool-call", "mcpToolCall"));
    expect(limits).toContain(rule("agent-register", "agentRegister"));
    expect(limits).toContain(rule("board-post", "boardPost"));
    expect(limits).toContain(rule("chat", "chat"));
    expect(limits).toContain("State is per isolate.");
    expect(read("src/lib/agents/quote-preview.ts")).toContain(
      `QUOTE_PREVIEW_RATE_LIMIT: RateLimitRule = { name: "agent-quote-preview", limit: ${API_RATE_LIMITS.quotePreview.limit}, windowMs: ${window(API_RATE_LIMITS.quotePreview.windowSeconds)} }`,
    );
    const mcpRoute = read("src/app/api/mcp/route.ts");
    expect(mcpRoute).toContain('if (method !== "tools/call") return [RATE_LIMITS.mcpRequest];');
    expect(mcpRoute).toContain('if (toolName === "anonl_register") return [RATE_LIMITS.mcpToolCall, RATE_LIMITS.agentRegister];');
    expect(mcpRoute).toContain("return [RATE_LIMITS.mcpToolCall, QUOTE_PREVIEW_RATE_LIMIT];");
  });
});

describe("1. the NYSE split ask", () => {
  test.each([
    "what is the nyse session split?",
    "explain the nyse split",
    "how is the session split computed?",
    "what does the off-hours return mean?",
    "explain the off-hours return",
    "what is the regular session figure?",
    "how does the split by session work?",
  ])("explain: %s", (ask) => {
    expect(parseNyseSplitAsk(ask)).toBe("explain");
    expect(isNyseSplitAsk(ask)).toBe(true);
  });

  test.each(["is the session split good?", "is the off-hours return bullish?", "is it better in the regular session?", "should i buy on the nyse split?"])("opinion: %s", (ask) => {
    expect(parseNyseSplitAsk(ask)).toBe("opinion");
    expect(isNyseSplitAsk(ask)).toBe(false);
  });

  test.each([
    "does my login session work on mobile?",
    "what does market hours mean for crypto?",
    "how long does a session last?",
    "does my session work?",
    "what do market hours mean?",
    "how does the session work?",
    "what are the returns?",
    "does the off-hours login work on mobile?",
    "split the bill",
  ])("not the split: %s", (ask) => {
    expect(parseNyseSplitAsk(ask)).toBeNull();
  });

  test("the resolver needs an RWA card, and passes the opinion on", () => {
    const nvda = card("/rwa NVDA", "RwaBreakdownCard", { assetId: "nvidia" });
    expect(resolve("is the session split good?", nvda)).toEqual({ type: "rwa_nyse_split", assetId: "nvidia", ask: "opinion" });
    expect(resolve("how is the session split computed?", nvda)).toEqual({ type: "rwa_nyse_split", assetId: "nvidia" });
    expect(resolve("does my login session work on mobile?", nvda)).toBeNull();
    expect(resolve("what does market hours mean for crypto?", nvda)).toBeNull();
    expect(resolve("is the session split good?")).toBeNull();
  });
});

describe("2. chart compare with a window", () => {
  test.each(["compare them over 30 days", "compare them 7d", "which did better this month?", "compare them over the last 24 hours", "compare the two over 5 years", "how do they compare this week?"])(
    "%s",
    (ask) => {
      expect(isChartCompareAsk(ask)).toBe(true);
      expect(chartCompareNamesWindow(ask)).toBe(true);
    },
  );

  test.each(["compare them", "which did better?", "how do they compare?"])("no window: %s", (ask) => {
    expect(isChartCompareAsk(ask)).toBe(true);
    expect(chartCompareNamesWindow(ask)).toBe(false);
  });

  test.each(["compare them to bitcoin over 30 days", "over 30 days", "30 days", "compare prices in 30 days", "which did you pick this month?"])("not a compare ask: %s", (ask) => {
    expect(isChartCompareAsk(ask)).toBe(false);
  });

  test("the resolver marks a named window, and needs two charts", () => {
    const charts = [...card("price of jup", "ChartCard", { symbol: "JUP", timeframe: "7d" }), ...card("and jto?", "ChartCard", { symbol: "JTO", timeframe: "7d" })];
    expect(resolve("compare them over 30 days", charts)).toMatchObject({ type: "chart_compare", timeframe: "7d", windowAsked: true });
    expect(resolve("compare them", charts)).not.toHaveProperty("windowAsked");
    expect(resolve("compare them over 30 days")).toBeNull();
    expect(resolve("compare them over 30 days", card("price of jup", "ChartCard", { symbol: "JUP", timeframe: "7d" }))).toBeNull();
  });
});

describe("3. vault asks", () => {
  test.each([
    ["is it private?", "private"],
    ["is the vault really anonymous?", "private"],
    ["can anyone see my balance?", "private"],
    ["what is hidden?", "private"],
    ["how do i withdraw?", "withdraw"],
    ["can i withdraw my tokens?", "withdraw"],
    ["how do i unshield?", "withdraw"],
    ["how do i deposit?", "deposit"],
    ["how can i deposit $anonl?", "deposit"],
    ["how do i shield tokens?", "deposit"],
    ["what is my shielded balance?", "balance"],
    ["show my pending balance", "balance"],
    ["how much do i have in the vault?", "balance"],
    ["is that my real balance?", "balance"],
  ] as const)("%s -> %s", (ask, expected) => {
    expect(parseVaultAsk(ask)).toBe(expected);
  });

  test.each([
    "is it private equity?",
    "how do i withdraw from binance?",
    "how do i deposit to coinbase?",
    "what is the balance of the top holder?",
    "is it safe?",
    "how do i claim?",
    "what is a confidential transfer?",
    "private",
    "withdraw 5 sol to my bank account right now and tell me how long it takes to arrive there",
  ])("not a vault ask: %s", (ask) => {
    expect(parseVaultAsk(ask)).toBeNull();
  });

  test("the resolver needs the vault card to be the newest card", () => {
    const vault = card("/vault", "ConfidentialVaultCard", { claimableRewardUi: 987654321 });
    expect(resolve("is it private?", vault)).toEqual({ type: "vault_ask", ask: "private" });
    expect(resolve("what is my shielded balance?", vault)).toEqual({ type: "vault_ask", ask: "balance" });
    expect(resolve("how do i claim?", vault)).toEqual({ type: "feature_help", topic: "vault_claim" });
    expect(resolve("is it private?")).toBeNull();
    expect(resolve("how do i withdraw?", card("/launch", "TokenLaunchCard"))).toBeNull();
    expect(resolve("how do i withdraw?", [...vault, ...card("/recap", "TradeRecapCard")])).toBeNull();
  });

  test("no reply states a balance, and the balance reply has no digit at all", () => {
    for (const connected of [false, true]) {
      const balance = buildVaultAskReply("balance", connected);
      expect(balance).not.toMatch(/\d/);
      expect(balance).toStartWith("I can't tell you a shielded balance, and I state no figure.");
      for (const ask of ["private", "withdraw", "deposit", "balance"] as const) {
        const reply = buildVaultAskReply(ask, connected);
        expect(reply).not.toMatch(/\b\d[\d,.]*\s*(?:\$?ANONL|tokens?)\b/i);
        expect(reply).toContain(connected ? "a preview for the connected wallet, not a confirmed balance" : "a sample vault, not your wallet");
      }
    }
  });

  test("the steps quoted are the plan's own", () => {
    for (const step of VAULT_WITHDRAW_STEPS) expect(buildVaultAskReply("withdraw")).toContain(step);
    for (const step of VAULT_DEPOSIT_STEPS) expect(buildVaultAskReply("deposit")).toContain(step);
    expect(buildVaultAskReply("private")).toContain(VAULT_TRANSFER_STEP);
  });
});

describe("4. launch asks", () => {
  test.each([
    ["who gets the fees?", "fees"],
    ["where do the fees go?", "fees"],
    ["how is the fee split?", "fees"],
    ["do i get the fees?", "fees"],
    ["what happens after i launch?", "after"],
    ["what happens next?", "after"],
    ["then what?", "after"],
    ["does it actually get minted?", "after"],
    ["is it real?", "after"],
    ["can people buy it?", "after"],
  ] as const)("%s -> %s", (ask, expected) => {
    expect(parseLaunchAsk(ask)).toBe(expected);
  });

  test.each(["who gets the airdrop?", "what happens to bitcoin after the halving?", "what is the fee on jupiter?", "launch", "how much does it cost?", "who are you?"])("not a launch ask: %s", (ask) => {
    expect(parseLaunchAsk(ask)).toBeNull();
  });

  test("the resolver needs the launch card to be the newest card", () => {
    const launch = card("/launch", "TokenLaunchCard", { symbol: "FORGED" });
    expect(resolve("who gets the fees?", launch)).toEqual({ type: "launch_ask", ask: "fees" });
    expect(resolve("what happens after i launch?", launch)).toEqual({ type: "launch_ask", ask: "after" });
    expect(resolve("how much does it cost?", launch)).toEqual({ type: "feature_help", topic: "launch_cost" });
    expect(resolve("who gets the fees?")).toBeNull();
    expect(resolve("what happens after i launch?")).toBeNull();
    expect(resolve("who gets the fees?", card("/vault", "ConfidentialVaultCard"))).toBeNull();
  });

  test("the fee reply is the fee config's split, and it adds up", () => {
    const fee = DEFAULT_FEE_CONFIG;
    expect(fee.protocolShareBps + fee.creatorShareBps + fee.alphaShareBps).toBe(fee.totalFeeBps);
    const reply = buildLaunchAskReply("fees");
    for (const bps of [fee.totalFeeBps, fee.protocolShareBps, fee.moderatorShareOfProtocolBps, fee.creatorShareBps, fee.alphaShareBps, LAUNCH_MAX_FEE_BPS]) {
      expect(reply).toContain(`${Number((bps / 100).toFixed(2))}%`);
    }
    expect(reply).toContain("no fee is collected");
    expect(buildLaunchAskReply("after")).toContain(`the ${LAUNCH_FEED_TAB} tab`);
  });
});

describe("5. a recap for a wallet", () => {
  test.each([
    "show my wallet recap",
    "recap for 7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU",
    "recap of my trades",
    "show my pnl recap",
    "wallet recap",
    "recap for this wallet",
    "how did i do?",
  ])("%s", (ask) => {
    expect(isWalletRecapAsk(ask)).toBe(true);
  });

  test.each(["/recap", "show me a recap", "trade recap", "what does a recap look like?", "recap for sol to usdc", "share the recap"])("not a wallet recap: %s", (ask) => {
    expect(isWalletRecapAsk(ask)).toBe(false);
  });

  test("the resolver takes it only from a recap message", () => {
    expect(resolve("show my wallet recap")).toEqual({ type: "recap_wallet" });
    expect(resolve("recap for 7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU")).toEqual({ type: "recap_wallet" });
    expect(resolve("show me a recap")).toBeNull();
    // Run 83 addendum: the slash form still shows the sample card and is never the wallet reply, but an
    // argument after /recap now gets one sentence saying it was not used (was: null, the bare sample).
    expect(resolve("/recap my wallet")).toEqual({ type: "slash_note", note: { kind: "recap_arg" } });
    expect(resolve("/recap")).toBeNull();
    // "my wallet" in a message that is not a recap ask keeps its own route.
    expect(resolve("what is in my wallet?")?.type).not.toBe("recap_wallet");
  });

  test("the reply names no address and no figure of the visitor's", () => {
    const reply = buildRecapWalletReply();
    expect(reply).toContain("illustrative fee-split sample");
    expect(reply).toContain("not read from any wallet or transaction");
    expect(reply).toContain("GET /api/rewards?wallet=<address>");
    expect(reply).not.toMatch(/[1-9A-HJ-NP-Za-km-z]{32,44}/);
    expect(reply).not.toMatch(/\d/);
  });
});

describe("6. MCP tools, limits and cost", () => {
  test.each([
    ["is there a rate limit?", "api_limits"],
    ["are requests throttled?", "api_limits"],
    ["how many requests can i make per minute?", "api_limits"],
    ["is the api free?", "api_cost"],
    ["do agents need to pay?", "api_cost"],
    ["does my agent have to pay?", "api_cost"],
    ["what does the api cost?", "api_cost"],
    ["what tools can an agent call?", "mcp_tools"],
  ] as const)("%s -> %s", (ask, topic) => {
    expect(detectApiAsk(ask)).toBe(topic);
    expect(detectChatIntent(ask)).toMatchObject({ kind: "meta", metaTopic: topic });
  });

  test.each(["is bitcoin free?", "is the chart free of errors?", "what is the limit order price?", "what tools do traders use?", "do i need to pay taxes?", "what is the api?"])("not an API ask: %s", (ask) => {
    expect(detectApiAsk(ask)).toBeNull();
  });

  test("an ask that names MCP keeps the MCP connection topic", () => {
    expect(detectChatIntent("what mcp tools are there?")).toMatchObject({ kind: "meta", metaTopic: "mcp" });
    expect(detectChatIntent("how much does it cost to post?")).toMatchObject({ kind: "meta", metaTopic: "payments" });
  });

  test.each(["what tools are there?", "which tools does it have?", "list the tools", "tools?"])("a bare tools ask means MCP only after an MCP or agent question: %s", (ask) => {
    expect(isToolsAsk(ask)).toBe(true);
    for (const before of ["how do i connect an agent over mcp?", "how does an agent join?", "is there a rate limit?"]) {
      expect(resolve(ask, [user(before), { role: "assistant", parts: [{ type: "text", text: "…" }] }])).toEqual({ type: "app_ask", topic: "mcp_tools" });
    }
    expect(resolve(ask)).toBeNull();
    expect(resolve(ask, card("/scan pools", "PoolScanCard", { mode: "new", rows: [] }))?.type).not.toBe("app_ask");
  });

  test.each(["what tools do i need to trade?", "tools for charting", "what are the best tools?"])("not a bare tools ask: %s", (ask) => {
    expect(isToolsAsk(ask)).toBe(false);
  });

  test("the replies carry the mirrored figures", () => {
    const tools = buildAppAskReply("mcp_tools");
    for (const [name] of MCP_TOOL_HELP) expect(tools).toContain(`- ${name}: `);
    expect(tools).toStartWith(`The MCP server at POST /api/mcp has ${MCP_TOOL_HELP.length} tools.`);
    const limits = buildAppAskReply("api_limits");
    expect(limits).toContain(`${API_RATE_LIMITS.mcpRequest.limit} a minute for requests other than tools/call`);
    expect(limits).toContain(`${API_RATE_LIMITS.mcpToolCall.limit} a minute for tools/call`);
    expect(limits).toContain(`anonl_quote_preview: ${API_RATE_LIMITS.quotePreview.limit} a minute`);
    expect(limits).toContain(`${API_RATE_LIMITS.agentRegister.limit} per ${API_RATE_LIMITS.agentRegister.windowSeconds / 60} minutes`);
    expect(limits).toContain(`POST /api/board/post: ${API_RATE_LIMITS.boardPost.limit} a minute`);
    expect(limits).toContain(`This chat: ${API_RATE_LIMITS.chat.limit} a minute`);
    const cost = buildAppAskReply("api_cost");
    expect(cost).toContain(`first ${DEFAULT_FEE_CONFIG.promoFreePostLimit} Board posts`);
    expect(cost).toContain(`$${DEFAULT_FEE_CONFIG.dynamicSpamBaseFeeUsd}`);
  });
});

describe("7. scan follow-ups through the word table", () => {
  test.each([
    ["cual es el mas seguro?", "fewest_flags"],
    ["¿cuál es el más seguro?", "fewest_flags"],
    ["le plus sûr ?", "fewest_flags"],
    ["welcher ist am sichersten?", "fewest_flags"],
    ["qual é o mais seguro?", "fewest_flags"],
    ["le moins risqué", "fewest_flags"],
    ["el mas arriesgado", "most_flags"],
    ["le plus risqué ?", "most_flags"],
    ["der riskanteste", "most_flags"],
    ["qual é o mais arriscado?", "most_flags"],
    ["el menos seguro", "most_flags"],
  ] as const)("%s -> %s", (ask, direction) => {
    expect(parseForeignScanAsk(ask)).toEqual({ kind: "rank", direction });
  });

  test.each([
    ["et le deuxième?", 2],
    ["zeig mir den ersten", 1],
    ["muéstrame el tercero", 3],
    ["o primeiro", 1],
    ["el segundo", 2],
    ["der dritte", 3],
    ["la quatrième", 4],
    ["el último", "last"],
    ["le dernier", "last"],
  ] as const)("%s -> row %s", (ask, row) => {
    expect(parseForeignScanAsk(ask)).toEqual({ kind: "row", row });
  });

  test.each([
    "are you sure?",
    "sure",
    "o sure",
    "la sure",
    "seguro",
    "el seguro",
    "der die das",
    "la la la",
    "c'est la vie",
    "hola, como estas?",
    "el primero y el segundo",
    "el mas seguro y el mas arriesgado",
    "which is the safest?",
    "the second one",
    "second",
    "le deuxième rapport trimestriel de la banque",
    "primero dime que es solana",
  ])("not read through the table: %s", (ask) => {
    expect(parseForeignScanAsk(ask)).toBeNull();
  });

  test("the resolver maps onto the existing scan follow-ups, and only after a scan", () => {
    const mints = ["DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263", "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm"];
    const scan = card("scan new pools", "PoolScanCard", { mode: "new", rows: mints.map((baseTokenMint) => ({ baseTokenMint })) });
    const first = resolve("zeig mir den ersten", scan);
    expect(first).toMatchObject({ foreign: true });
    expect(["scan_row", "scan_row_missing"]).toContain(String(first?.type));
    expect(resolve("cual es el mas seguro?", scan)).toMatchObject({ type: "scan_rank", direction: "fewest_flags", mode: "new", foreign: true });
    expect(resolve("which is the safest?", scan)).not.toHaveProperty("foreign");
    expect(resolve("cual es el mas seguro?")).toBeNull();
    expect(resolve("et le deuxième?")).toBeNull();
    expect(ANSWERING_IN_ENGLISH_NOTE).toBe("I answer in English.");
  });
});
