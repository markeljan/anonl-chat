/**
 * Parsers, replies and resolver routes for the questions about the card in view (swap quote,
 * token dossier, chart, scan) and the two payment questions, in both directions: the ask, and the
 * phrases that look like it. Plus drift tests: every constant mirrored from a file this lane does
 * not own is read from that file here.
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DEFAULT_FEE_CONFIG, FeeConfigSchema } from "@/contracts/rewards";
import {
  WALLET_CONNECT_LABEL,
  WALLET_DISCONNECT_LABEL,
  WALLET_REFERRAL_LABEL,
  buildAppAskReply,
  buildAssistantIdentityReply,
  buildWalletConnectedReply,
  buildWalletDisconnectReply,
  buildWalletNeededReply,
  detectAppAsk,
} from "./app-asks";
import { markBlinkOutput } from "./blink-quote";
import { chartInView, resolveChatFollowUp, swapInView, type ChatFollowUp, type FollowUpHistoryMessage } from "./follow-up";
import { SUPPORTED_CHART_TIMEFRAMES, buildFeeSplitReply, detectPaymentsFocus } from "./free-text-rules";
import { detectChatIntent } from "./intent";
import { POOL_SCAN_COMPUTED_DISCLAIMER, POOL_SCAN_MAX_ROWS } from "./pool-scan-card";
import type { TokenDossierCardProps } from "./token-dossier-card";
import {
  BLINK_SWAP_SLIPPAGE_BPS,
  FEE_CONFIG_ROUTE,
  PREVIEW_QUOTE_SLIPPAGE_BPS,
  SWAP_FEE_MAX_BPS,
  buildDossierHeldReply,
  buildPayAssetNeedReply,
  buildScanMoreReply,
  buildSwapAskReply,
  chartZoomLimitReply,
  chartZoomNote,
  isCallCostAsk,
  isChartWhyAsk,
  isFeeChangeAsk,
  isNamedFeeSplitAsk,
  isScanAgainAsk,
  isScanMoreAsk,
  nextChartWindow,
  parseChartZoomAsk,
  parseDossierHeldAsk,
  parsePayAssetNeedAsk,
  parseSwapAsk,
  type SwapInView,
} from "./view-asks";

const read = (path: string) => readFileSync(join(process.cwd(), path), "utf8");
const user = (text: string): FollowUpHistoryMessage => ({ role: "user", parts: [{ type: "text", text }] });
const said: FollowUpHistoryMessage = { role: "assistant", parts: [{ type: "text", text: "An earlier answer." }] };
const card = (ask: string, cardType: string, props: Record<string, unknown> = {}): FollowUpHistoryMessage[] => [
  user(ask),
  { role: "assistant", parts: [{ type: "data-card-evidence", data: { cardType, props } }] },
];
const WIF = "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm";
const MINT_A = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";
const LIVE_OUT = markBlinkOutput("142.10 USDC", "jupiter");
const SWAP = card("/swap 1 SOL USDC", "BlinkSwapCard", { inputSymbol: "SOL", outputSymbol: "USDC", suggestedAmount: 1, estimatedOutUi: LIVE_OUT, blinkUrl: "https://anonl.fun/blink/swap?x=1" });
const SAMPLE_SWAP = card("/swap 1 SOL USDC", "BlinkSwapCard", { inputSymbol: "SOL", outputSymbol: "USDC", estimatedOutUi: markBlinkOutput("140 USDC", "sample"), blinkUrl: "" });
const DOSSIER = card("/token wif", "TokenDossierCard", { mint: WIF, requestedMint: WIF });
const CHART = (timeframe: unknown = "7d", symbol = "SOL") => card(`/chart ${symbol} 7d`, "ChartCard", { symbol, timeframe });
const SCAN = card("/scan", "PoolScanCard", { mode: "new", rows: [{ tokenMint: MINT_A }, { tokenMint: WIF }] });
const PAY = [user("how do i pay with base?"), said];

function resolve(text: string, history: FollowUpHistoryMessage[] = []): ChatFollowUp | null {
  return resolveChatFollowUp(text, detectChatIntent(text), [...history, user(text)]);
}

describe("drift: constants mirrored from files this lane does not own", () => {
  test("the preview quote and the Blink transaction each set their own slippage", () => {
    const preview = read("src/lib/ai/data-sources.ts");
    expect(preview.match(/slippageBps: "(\d+)"/g)).toEqual([`slippageBps: "${PREVIEW_QUOTE_SLIPPAGE_BPS}"`]);
    const blink = read("src/lib/solana/jupiter.ts");
    expect(blink.match(/slippageBps: "(\d+)"/g)).toEqual([`slippageBps: "${BLINK_SWAP_SLIPPAGE_BPS}"`]);
    expect(blink).toContain("export async function buildJupiterSwap(");
  });

  test("the fee config allows at most SWAP_FEE_MAX_BPS and only the fee admin route changes it", () => {
    const shares = { protocolShareBps: SWAP_FEE_MAX_BPS, creatorShareBps: 0, alphaShareBps: 0 };
    expect(FeeConfigSchema.safeParse({ ...DEFAULT_FEE_CONFIG, ...shares, totalFeeBps: SWAP_FEE_MAX_BPS }).success).toBe(true);
    expect(FeeConfigSchema.safeParse({ ...DEFAULT_FEE_CONFIG, protocolShareBps: SWAP_FEE_MAX_BPS, creatorShareBps: 1, alphaShareBps: 0, totalFeeBps: SWAP_FEE_MAX_BPS + 1 }).success).toBe(false);
    const route = read("src/app/api/rewards/route.ts");
    expect(FEE_CONFIG_ROUTE).toBe("PATCH /api/rewards");
    expect(route).toContain("export async function PATCH(request: Request)");
    expect(route).toContain("if (!isAuthorizedFeeAdminKey(suppliedFeeAdminKey(request), process.env.FEE_ADMIN_KEY))");
    expect(route).toContain('{ error: "Unauthorized" }, { status: 401 }');
  });

  test("the wallet bar: Disconnect and the referral button show only while connected; email sign-in makes an embedded wallet", () => {
    const bar = read("src/components/wallet/WalletControlBar.tsx");
    expect(bar).toContain(`>${WALLET_DISCONNECT_LABEL}</button>`);
    expect(bar).toContain(`"${WALLET_REFERRAL_LABEL}"`);
    const connected = bar.slice(bar.indexOf("{connected && address ? ("), bar.indexOf(") : ("));
    expect(connected).toContain(`>${WALLET_DISCONNECT_LABEL}</button>`);
    expect(connected).toContain(`"${WALLET_REFERRAL_LABEL}"`);
    expect(connected).not.toContain(WALLET_CONNECT_LABEL);
    // Order in the bar: address, credit meter, referral button, Disconnect.
    expect(connected.indexOf("<meter")).toBeLessThan(connected.indexOf(WALLET_REFERRAL_LABEL));
    expect(connected.indexOf(WALLET_REFERRAL_LABEL)).toBeLessThan(connected.indexOf(`>${WALLET_DISCONNECT_LABEL}<`));
    const privy = read("src/components/wallet/PrivyWalletBridge.tsx");
    expect(privy).toContain('loginMethods: ["wallet", "email"]');
    expect(privy).toContain('embeddedWallets: { solana: { createOnLogin: "users-without-wallets" } }');
  });

  test("the chat agent re-enters the usual chart answer with a why-question for the coin in view", () => {
    const agent = read("src/lib/ai/agent.ts");
    expect(agent).toContain("promptText: `why is ${followUp.symbol} moving`");
    expect(agent).toContain("const why = !intent.slashCommand && isWhyAsk(params.promptText);");
  });

  test("every phrase a reply suggests is one the router answers", () => {
    expect(resolve("who gets the fee?", SWAP)).toMatchObject({ type: "swap_ask", ask: "fee_split" });
    expect(resolve("who holds it?", DOSSIER)).toMatchObject({ type: "token_ask", aspect: "holders" });
    expect(resolve("and its top traders?", DOSSIER)).toMatchObject({ type: "token_ask", aspect: "traders" });
    expect(resolve("how old is it?", DOSSIER)).toMatchObject({ type: "token_ask", aspect: "age" });
    expect(resolve("what about trending ones?", SCAN)).toMatchObject({ type: "scan_mode", mode: "trending" });
    expect(resolve("only the ones above 50k liquidity", SCAN)).toMatchObject({ type: "scan_filter" });
    expect(resolve("which ones have mint authority?", SCAN)).toMatchObject({ type: "scan_filter" });
    expect(resolve("which is the newest?", SCAN)).toMatchObject({ type: "scan_sort", metric: "newest" });
    expect(resolve("the second one", SCAN)).toMatchObject({ type: "scan_row", row: 2 });
    expect(detectChatIntent("/scan trending")).toMatchObject({ kind: "scan", scanMode: "trending" });
    expect(detectChatIntent("/scan pools")).toMatchObject({ kind: "scan", scanMode: "new" });
    expect(detectPaymentsFocus("what does an x402 call cost?")).toBe("x402_cost");
    expect(detectPaymentsFocus("what are the daily credits?")).toBe("daily_credits");
    for (const command of ["/swap 1 SOL USDC", "/chart SOL 7d", "/token " + WIF]) expect(detectChatIntent(command).kind).not.toBe("unknown");
  });
});

describe("1. swap quote in view", () => {
  test.each([
    ["what is the slippage?", "slippage"],
    ["slippage?", "slippage"],
    ["how much slippage is there?", "slippage"],
    ["what's the slippage tolerance", "slippage"],
    ["can i set the slippage?", "slippage"],
    ["why is there no route?", "route"],
    ["how come there is no route", "route"],
    ["no route?", "route"],
    ["no route found", "route"],
    ["is there a route?", "route"],
    ["did it find a route?", "route"],
    ["which route does it take?", "route"],
    ["who gets the fee?", "fee_split"],
    ["who gets the fees?", "fee_split"],
    ["where does the fee go?", "fee_split"],
    ["who earns the swap fee?", "fee_split"],
    ["how is the fee split?", "fee_split"],
    ["can i change the fee?", "fee_change"],
    ["can i lower the fee?", "fee_change"],
    ["could you waive the fee", "fee_change"],
    ["is the fee fixed?", "fee_change"],
    ["who sets the fee?", "fee_change"],
    ["how do i change the swap fee?", "fee_change"],
  ] as const)("%s", (ask, expected) => {
    expect(parseSwapAsk(ask)).toBe(expected);
    expect(resolve(ask, SWAP)).toMatchObject({ type: "swap_ask", ask: expected, swap: { inputSymbol: "SOL", outputSymbol: "USDC", source: "jupiter_live", hasAction: true } });
  });

  test.each([
    "swap 2 sol to usdc with 1% slippage",
    "buy 1 sol with low slippage",
    "what is the fee?",
    "how much is the fee?",
    "what is the price impact?",
    "route 1 sol to usdc",
    "what is the best route to the airport?",
    "can i change the room?",
    "can i change the timeframe?",
    "can i change it?",
    "who gets the airdrop?",
    "who gets the rewards?",
    "where does the money go?",
    "is the fee high?",
    "why is there no chart?",
    "why is there no card?",
    "is there a rate limit?",
    "reverse it",
    "make it 2 sol",
    "quote it",
    "who gets the second one?",
    "en route",
    "the fee is fixed at 2% right? and who pays the gas and what about slippage and also can you tell me everything",
  ])("not a swap-card ask: %s", (ask) => {
    const hit = resolve(ask, SWAP);
    expect(hit?.type).not.toBe("swap_ask");
  });

  test("an order that carries its own slippage is still an order, and a fee question with no quote keeps its reply", () => {
    // Run 83: still an order (a new quote, never the words-only slippage reply), now with a line before it
    // saying slippage cannot be set from the chat, and that the default amount was used when none is named.
    expect(resolve("swap 2 sol to usdc with 1% slippage", SWAP)).toEqual({ type: "swap_notes", notes: ["slippage"] });
    expect(resolve("swap sol to usdc with low slippage", SWAP)).toEqual({ type: "swap_notes", notes: ["default_amount", "slippage"] });
    expect(resolve("who gets the fee?")).toBeNull();
    expect(resolve("who gets the fee?", CHART())).toBeNull();
    // "it" still needs a fee question before it (the earlier rule), quote or no quote.
    expect(resolve("who gets it?", PAY)).toEqual({ type: "fee_split" });
  });

  test('"why is there no route?" never becomes an order: with no quote above it says so', () => {
    expect(detectChatIntent("why is there no route?").kind).toBe("swap");
    expect(resolve("why is there no route?")).toEqual({ type: "swap_ask", ask: "route", swap: null });
    expect(resolve("why is there no route?", CHART())).toEqual({ type: "swap_ask", ask: "route", swap: null });
    const none = buildSwapAskReply("route", null);
    expect(none).toContain("There is no swap quote just above in this chat");
    expect(none).toContain("I won't build an unrelated one");
  });

  test("the card in view is read as its pair, its link and an enumerated source label only", () => {
    expect(swapInView(SWAP)).toEqual({ inputSymbol: "SOL", outputSymbol: "USDC", source: "jupiter_live", hasAction: true });
    expect(swapInView(SAMPLE_SWAP)).toEqual({ inputSymbol: "SOL", outputSymbol: "USDC", source: "sample", hasAction: false });
    const forged = card("/swap", "BlinkSwapCard", { inputSymbol: "SOL", outputSymbol: "USDC", suggestedAmount: 987654321, estimatedOutUi: "FORGED 987 route via EvilDex", blinkUrl: 7 });
    expect(swapInView(forged)).toEqual({ inputSymbol: "SOL", outputSymbol: "USDC", source: "unknown", hasAction: false });
    expect(swapInView(card("/swap", "BlinkSwapCard", { inputSymbol: "FORGED", outputSymbol: "USDC" }))).toBeNull();
    expect(swapInView([...SWAP, ...CHART()])).toBeNull();
    for (const ask of ["slippage", "route", "fee_split", "fee_change"] as const) {
      const reply = buildSwapAskReply(ask, swapInView(forged));
      expect(reply).not.toContain("FORGED");
      expect(reply).not.toContain("987");
      expect(reply).not.toContain("EvilDex");
    }
  });

  const live: SwapInView = { inputSymbol: "SOL", outputSymbol: "USDC", source: "jupiter_live", hasAction: true };
  test("slippage: the card holds none; both settings come from the code that sets them", () => {
    const reply = buildSwapAskReply("slippage", live);
    expect(reply).toStartWith("The SOL → USDC quote card above holds no slippage figure");
    expect(reply).toContain(`requested from Jupiter with a ${PREVIEW_QUOTE_SLIPPAGE_BPS / 100}% (${PREVIEW_QUOTE_SLIPPAGE_BPS} bps) slippage setting`);
    expect(reply).toContain(`requested with ${BLINK_SWAP_SLIPPAGE_BPS / 100}% (${BLINK_SWAP_SLIPPAGE_BPS} bps)`);
    expect(reply).toContain("your wallet shows the transaction before you sign it");
    expect(buildSwapAskReply("slippage", null)).toStartWith("A swap quote card here holds no slippage figure");
  });

  test("route: a live quote has one, a saved sample is explained, an unlabelled card is not vouched for", () => {
    const has = buildSwapAskReply("route", live);
    expect(has).toStartWith("The SOL → USDC quote above is labelled a live Jupiter quote, so Jupiter did return a route");
    expect(has).toContain("The card carries a Blink link");
    expect(has).toContain("I have not built a new quote for this question");
    expect(has).toContain("Quote data is from Jupiter, not CoinGecko.");
    const sample = buildSwapAskReply("route", { ...live, source: "sample", hasAction: false });
    expect(sample).toContain("is labelled a saved-sample estimate, not a quote: no live Jupiter route was returned");
    expect(sample).toContain("a registered Action is unavailable for this pair");
    expect(buildSwapAskReply("route", { ...live, source: "unknown" })).toContain("I can't say a Jupiter route stands behind its amount");
  });

  test("fee split leads with the quote and drops the payment-rails overview; fee change names who can", () => {
    const split = buildSwapAskReply("fee_split", live);
    expect(split).toStartWith("For the SOL → USDC quote above: the fee is part of the trade itself, and no payment rail is involved.");
    expect(split).toContain(buildFeeSplitReply());
    expect(split).not.toContain("three payment rails");
    const change = buildSwapAskReply("fee_change", live);
    expect(change).toStartWith("No: the swap fee on the SOL → USDC quote above is not something a visitor, a card or the chat can set.");
    expect(change).toContain(`${DEFAULT_FEE_CONFIG.totalFeeBps / 100}% (${DEFAULT_FEE_CONFIG.totalFeeBps} bps) by default`);
    expect(change).toContain(`at most ${SWAP_FEE_MAX_BPS / 100}%`);
    expect(change).toContain(`through ${FEE_CONFIG_ROUTE} with the fee admin key`);
    expect(change).toContain(`pays ${DEFAULT_FEE_CONFIG.inviteeDiscountPct}% less in fees`);
    expect(change).not.toContain("FEE_ADMIN_KEY");
    expect(buildSwapAskReply("fee_change", null)).toStartWith("No: the swap fee is not something");
  });

  test("with no quote above, slippage and fee-change are still answered; the launch card keeps its own fee answer", () => {
    expect(resolve("what is slippage?")).toEqual({ type: "swap_ask", ask: "slippage", swap: null });
    expect(resolve("can i change the fee?")).toEqual({ type: "swap_ask", ask: "fee_change", swap: null });
    expect(resolve("who gets the fees?", card("/launch", "TokenLaunchCard", {}))).toMatchObject({ type: "launch_ask" });
    expect(isNamedFeeSplitAsk("who gets it?")).toBe(false);
    expect(isFeeChangeAsk("can i change it?")).toBe(false);
  });
});

const dossier = (over: Partial<TokenDossierCardProps> = {}): TokenDossierCardProps =>
  ({
    title: "WIF", network: "solana", requestedMint: WIF, mint: WIF, symbol: "WIF", name: "dogwifhat", dataFreshness: "live", asOf: "2026-12-10T01:00:00.000Z",
    pool: { address: null, name: "WIF / SOL", dexName: "Raydium", createdAt: "2023-12-01T00:00:00Z", priceUsd: 1.5, liquidityUsd: 2_500_000, volume24hUsd: 910_000, fdvUsd: 1_100_000_000, priceChange24hPct: -3.4 },
    mintAuthority: "revoked", freezeAuthority: "unknown", top10HoldersPct: 41.237, holdersCount: 1000,
    holdersTraders: {
      holders: [{ rank: 1, address: MINT_A, label: "EvilLabel dev wallet", sharePct: 9, valueUsd: 1, realizedPnlUsd: null, unrealizedPnlUsd: null }],
      traders: [
        { address: MINT_A, label: "EvilLabel", realizedPnlUsd: 5, unrealizedPnlUsd: null, tokenBalance: 1, buyCount: 3, sellCount: 9 },
        { address: WIF, label: null, realizedPnlUsd: 4, unrealizedPnlUsd: null, tokenBalance: 1, buyCount: 1, sellCount: 1 },
      ],
    },
    attribution: "Data by CoinGecko API", computedDisclaimer: POOL_SCAN_COMPUTED_DISCLAIMER, ...over,
  }) as TokenDossierCardProps;

describe("2. token dossier in view: what it does not hold", () => {
  test.each([
    ["is the dev wallet selling?", "dev_wallet"],
    ["is the dev selling?", "dev_wallet"],
    ["did the dev sell?", "dev_wallet"],
    ["has the team dumped?", "dev_wallet"],
    ["how much does the dev hold?", "dev_wallet"],
    ["who deployed it?", "dev_wallet"],
    ["what is the deployer wallet?", "dev_wallet"],
    ["who is the dev?", "dev_wallet"],
    ["is liquidity locked?", "liquidity_lock"],
    ["is the liquidity locked?", "liquidity_lock"],
    ["is the lp burned?", "liquidity_lock"],
    ["is lp locked or burnt", "liquidity_lock"],
    ["locked liquidity?", "liquidity_lock"],
    ["can they pull the liquidity?", "liquidity_lock"],
    ["when does the liquidity unlock?", "liquidity_lock"],
  ] as const)("%s", (ask, expected) => {
    expect(parseDossierHeldAsk(ask)).toBe(expected);
    expect(resolve(ask, DOSSIER)).toEqual({ type: "dossier_held", ask: expected, mint: WIF });
  });

  test.each([
    "what is the liquidity?",
    "liquidity?",
    "who holds it?",
    "and its top traders?",
    "is it safe?",
    "how old is it?",
    "is the pool new?",
    "is the mint locked?",
    "is the board locked?",
    "how do i unlock the board?",
    "who built this?",
    "is the team doxxed?",
    "develop a strategy for me",
    "dev?",
    "is it locked?",
    "who is the top holder?",
    "is the wallet safe?",
  ])("not a dev-wallet or lock ask: %s", (ask) => {
    expect(resolve(ask, DOSSIER)?.type).not.toBe("dossier_held");
  });

  test("only with a dossier as the newest card", () => {
    for (const ask of ["is the dev wallet selling?", "is liquidity locked?"]) {
      expect(resolve(ask)).toBeNull();
      expect(resolve(ask, SCAN)).toBeNull();
      expect(resolve(ask, [...DOSSIER, ...CHART()])).toBeNull();
    }
    // With no dossier in view "who is the dev?" is still about who built the app.
    expect(detectChatIntent("who is the dev?").metaTopic).toBe("builders");
    expect(resolve("who is the dev?")).toBeNull();
  });

  test("dev wallet: none is held; holders, traders and authorities are what it has", () => {
    const reply = buildDossierHeldReply("dev_wallet", dossier());
    expect(reply).toStartWith("The dossier for WIF (mint EKpQ…zcjm) holds no deployer or dev wallet");
    expect(reply).toContain("I can't say whether the dev is selling");
    expect(reply).toContain("the share of supply its top 10 holders own (41.24%) and CoinGecko's top 1 holder addresses");
    expect(reply).toContain("CoinGecko's top 2 traders with each one's buy and sell counts");
    expect(reply).toContain("mint authority reported revoked and freeze authority not reported revoked");
    expect(reply).toContain("Data by CoinGecko API");
    expect(reply).toContain("not investment advice");
    // Labels are the token deployer's or CoinGecko's own text: never repeated as a finding.
    expect(reply).not.toContain("EvilLabel");
    const bare = buildDossierHeldReply("dev_wallet", dossier({ dataFreshness: "saved_sample", holdersTraders: null, top10HoldersPct: null }));
    expect(bare).toStartWith("Saved sample, not live data. The dossier for WIF");
    expect(bare).toContain("no holder list this time; no top-trader list this time");
  });

  test("liquidity lock: no such field; the pool's liquidity figure is what it has", () => {
    const reply = buildDossierHeldReply("liquidity_lock", dossier());
    expect(reply).toStartWith("The dossier for WIF (mint EKpQ…zcjm) holds no liquidity-lock or LP-burn status");
    expect(reply).toContain("I can't say whether the liquidity is locked");
    expect(reply).toContain("the top pool's liquidity, $2.50M (CoinGecko's reserve figure for that one pool");
    expect(reply).toContain('ask "how old is it?"');
    expect(reply).toContain("Data by CoinGecko API");
    expect(reply).not.toContain("Raydium");
    expect(buildDossierHeldReply("liquidity_lock", dossier({ pool: null }))).toContain("It has no top pool this time, so it holds no liquidity figure either.");
    const noFigure = dossier();
    expect(buildDossierHeldReply("liquidity_lock", { ...noFigure, pool: { ...noFigure.pool!, liquidityUsd: null } })).toContain("CoinGecko returned no liquidity figure for its top pool this time.");
  });
});

describe("3. payments: the cost of a call, and which coin is needed", () => {
  test.each(["what does a call cost?", "how much does a call cost?", "how much per call?", "what is the cost of a request?", "how much is a call?", "what does a request cost?"])("call cost: %s", (ask) => {
    expect(isCallCostAsk(ask)).toBe(true);
    expect(resolve(ask, PAY)).toEqual({ type: "payments_focus", focus: "x402_cost" });
    // With no payments question before it: what is free and what answers 402.
    expect(resolve(ask)).toEqual({ type: "app_ask", topic: "api_cost" });
  });

  test("a cost question straight after a payments question is the x402 price list; an MCP one is not", () => {
    expect(resolve("how much does it cost?", PAY)).toEqual({ type: "payments_focus", focus: "x402_cost" });
    expect(resolve("how much does it cost?", [user("is there a rate limit?"), said])).toEqual({ type: "app_ask", topic: "api_cost" });
    // Run 95: with nothing above, "it" is the app: what is free and what is paid, not the x402 price list.
    expect(resolve("how much does it cost?")).toEqual({ type: "first_ask", topic: "app_cost" });
  });

  test.each(["what does a phone call cost?", "call me", "what does it cost to call you a taxi and what about the fee for everything else you do?", "how much is sol?", "what does sol cost?", "how much is a token?", "request a quote"])("not a call-cost ask: %s", (ask) => {
    expect(isCallCostAsk(ask)).toBe(false);
  });

  test.each([
    ["do i need usdc?", "USDC"],
    ["do i need usdc to pay?", "USDC"],
    ["do i have to pay in usdc?", "USDC"],
    ["is usdc required?", "USDC"],
    ["what if i have no usdc?", "USDC"],
    ["can i pay with usdc?", "USDC"],
    ["do i need sol?", "SOL"],
    ["can i pay with sol?", "SOL"],
    ["do i need solana to use this?", "SOL"],
    ["do i need anonl?", "$ANONL"],
    ["do i need $anonl to start?", "$ANONL"],
    ["do i need crypto?", "crypto"],
    ["do i need money to use the app?", "crypto"],
  ] as const)("%s", (ask, asset) => {
    expect(parsePayAssetNeedAsk(ask)).toBe(asset);
    expect(resolve(ask)).toEqual({ type: "pay_asset", asset });
    expect(resolve(ask, PAY)).toEqual({ type: "pay_asset", asset });
    expect(resolve(ask, SWAP)).toEqual({ type: "pay_asset", asset });
  });

  test.each([
    "do i need usdc to chart usdc?",
    "do i need to chart sol?",
    "/chart USDC 7d",
    "chart usdc",
    "usdc price",
    "price of sol",
    "usdc",
    "sol",
    "how much is sol?",
    "is sol up?",
    "should i buy sol?",
    "do i need a wallet?",
    "do i need more sol than usdc for a swap of bonk?",
    "do i need usdc or sol for a 7d chart?",
    "can i pay you to shill my token?",
    "what do i need?",
    "i need 5 usdc",
    "swap sol for usdc",
    "do i need to hold wif?",
  ])("not a which-coin-do-i-need ask: %s", (ask) => {
    expect(parsePayAssetNeedAsk(ask)).toBeNull();
    expect(resolve(ask)?.type).not.toBe("pay_asset");
  });

  test("a chart command and a plain coin name still chart", () => {
    expect(detectChatIntent("/chart USDC 7d")).toMatchObject({ kind: "chart", symbol: "USDC", timeframe: "7d" });
    expect(resolve("/chart USDC 7d")).toBeNull();
    expect(detectChatIntent("do i need usdc to chart usdc?").kind).toBe("chart");
    expect(resolve("do i need usdc to chart usdc?")).toBeNull();
    expect(detectChatIntent("usdc price").kind).toBe("chart");
  });

  test("the reply is the payment rails, led by the coin asked for: no price, no chart", () => {
    const usdc = buildPayAssetNeedReply("USDC");
    expect(usdc).toStartWith("No, USDC is one way to pay, not a requirement.");
    for (const rail of ["a direct SOL or USDC transfer on Solana", "x402 (an HTTP 402 payment in USDC or SOL on Solana)", "$ANONL daily credits"]) expect(usdc).toContain(rail);
    expect(usdc).toContain("Free, with no wallet and no coin: the chat, pool scans, token dossiers, charts and swap quote previews.");
    expect(usdc).not.toMatch(/\$\d/);
    expect(buildPayAssetNeedReply("SOL")).toStartWith("SOL is one way to pay, not the only one.");
    expect(buildPayAssetNeedReply("$ANONL")).toStartWith("No: $ANONL is not needed to pay.");
    expect(buildPayAssetNeedReply("crypto")).toStartWith("Not to read:");
  });

  test.each(["what if i have no wallet?", "what if i don't have a wallet?", "i have no wallet", "what if i dont have a wallet", "but i don't have a wallet"])("no wallet: %s", (ask) => {
    expect(detectAppAsk(ask)).toBe("wallet_needed");
    expect(detectChatIntent(ask)).toMatchObject({ kind: "meta", metaTopic: "wallet_needed" });
  });

  test("the no-wallet reply says what works signed out and that email sign-in makes an embedded wallet", () => {
    const reply = buildWalletNeededReply();
    expect(reply).toContain("Without a wallet: pool scans, token dossiers, charts");
    expect(reply).toContain("swap quote previews");
    expect(reply).toContain(`Press ${WALLET_CONNECT_LABEL} in the wallet bar: it opens Privy`);
    expect(reply).toContain("sign in with email and get an embedded Solana wallet");
  });

  test.each(["i have no wallet address for that token", "what if the wallet has no sol?", "the dev has no wallet", "what if i have no idea?"])("not a no-wallet ask: %s", (ask) => {
    expect(detectAppAsk(ask)).not.toBe("wallet_needed");
  });
});

describe("4. chart in view: zoom, and why it moved", () => {
  test.each([
    ["zoom out", "out"],
    ["zoom out a bit", "out"],
    ["zoom it out", "out"],
    ["longer", "out"],
    ["wider", "out"],
    ["a longer window", "out"],
    ["wider view please", "out"],
    ["show me more history", "out"],
    ["go back further", "out"],
    ["zoom in", "in"],
    ["shorter", "in"],
    ["a shorter window", "in"],
    ["narrower", "in"],
  ] as const)("%s", (ask, zoom) => {
    expect(parseChartZoomAsk(ask)).toBe(zoom);
    expect(resolve(ask, CHART("7d"))).toEqual({ type: "chart_zoom", coinId: "solana", symbol: "SOL", zoom, from: "7d", to: zoom === "out" ? "30d" : "24h" });
  });

  test("the next window up or down, and null at either end", () => {
    expect(SUPPORTED_CHART_TIMEFRAMES).toEqual(["24h", "7d", "30d", "90d"]);
    expect(nextChartWindow("24h", "out")).toBe("7d");
    expect(nextChartWindow("30d", "out")).toBe("90d");
    expect(nextChartWindow("90d", "out")).toBeNull();
    expect(nextChartWindow("90d", "in")).toBe("30d");
    expect(nextChartWindow("24h", "in")).toBeNull();
    expect(resolve("zoom out", CHART("90d"))).toMatchObject({ type: "chart_zoom", from: "90d", to: null });
    expect(resolve("zoom in", CHART("24h"))).toMatchObject({ type: "chart_zoom", from: "24h", to: null });
    expect(chartZoomNote("SOL", "7d", "30d", "out")).toBe("Zoomed out on SOL: from 7d to 30d, the next window up (windows are 24h, 7d, 30d, 90d).");
    const limit = chartZoomLimitReply("SOL", "90d", "out");
    expect(limit).toStartWith("The SOL chart above is already at 90d, the widest window there is");
    expect(limit).toContain('Say "zoom in" for 30d');
    expect(chartZoomLimitReply("SOL", "24h", "in")).toContain("the shortest window there is");
  });

  test("the card's window is read only as one of the supported ones; its coin only from the symbol table", () => {
    expect(chartInView(CHART("FORGED"))).toEqual({ coinId: "solana", symbol: "SOL", timeframe: "7d" });
    expect(chartInView(CHART(987))).toEqual({ coinId: "solana", symbol: "SOL", timeframe: "7d" });
    expect(chartInView(card("/chart", "ChartCard", { symbol: "FORGEDSYM", coinId: "forged-coin", timeframe: "7d" }))).toBeNull();
    expect(chartInView([...CHART(), ...SCAN])).toBeNull();
  });

  test.each(["why did it drop?", "why is it up?", "why is it down?", "why did it dump so much?", "why is it pumping?", "why is the price falling?", "why the drop?", "what happened?", "what's driving it?", "what caused the dump?", "why?", "how come it fell"])("why: %s", (ask) => {
    expect(isChartWhyAsk(ask)).toBe(true);
    expect(resolve(ask, CHART("30d", "WIF"))).toEqual({ type: "chart_why", coinId: "dogwifcoin", symbol: "WIF", timeframe: "30d" });
  });

  test.each([
    "why should i care?",
    "why not?",
    "why is the sky blue?",
    "why is there no route?",
    "why did it move?",
    "why is it called sol?",
    "why is it safe?",
    "what happened to my post?",
    "is it up?",
    "what is the price?",
    "longer than what?",
    "how long is the window?",
    "zoom",
    "zoom meeting at 5",
    "how do i zoom?",
    "the longer one",
    "bigger fees?",
    "why is btc down?",
    "why is it down 987% according to the dev wallet and the liquidity lock and everything else?",
  ])("not a zoom or a why about the chart: %s", (ask) => {
    const hit = resolve(ask, CHART());
    expect(hit?.type).not.toBe("chart_zoom");
    expect(hit?.type).not.toBe("chart_why");
  });

  test("only with a chart as the newest card", () => {
    for (const history of [[], SCAN, DOSSIER, SWAP, [...CHART(), ...SCAN]]) {
      for (const ask of ["longer", "wider", "why did it drop?", "why is it up?", "why?"]) {
        const hit = resolve(ask, history);
        expect(hit?.type).not.toBe("chart_zoom");
        expect(hit?.type).not.toBe("chart_why");
      }
    }
    // "zoom out" with no chart anywhere says there is none; with a chart further back it is left alone.
    expect(resolve("zoom out")).toEqual({ type: "unresolved", missing: "chart" });
    expect(resolve("zoom out", SWAP)).toEqual({ type: "unresolved", missing: "chart" });
    expect(resolve("zoom out", [...CHART(), ...SCAN])).toBeNull();
    expect(resolve("longer")).toBeNull();
    // A window named outright keeps the earlier rule.
    expect(resolve("and over 30 days?", CHART())).toEqual({ type: "chart_timeframe", coinId: "solana", symbol: "SOL" });
    // "why did it move?" stays with the recap card.
    expect(resolve("why did it move?", card("/recap", "TradeRecapCard", {}))).toEqual({ type: "recap_explain" });
  });
});

describe("5. scan in view: again, and more", () => {
  test.each(["refresh", "again", "rescan", "scan again", "refresh it", "refresh the list", "do it again", "run it again", "again please", "update", "new scan", "one more time", "reload"])("again: %s", (ask) => {
    expect(isScanAgainAsk(ask)).toBe(true);
    expect(resolve(ask, SCAN)).toEqual({ type: "scan_mode", mode: "new", previous: "new" });
  });

  test("the mode is the scan's own", () => {
    const trending = card("/scan trending", "PoolScanCard", { mode: "trending", rows: [{ tokenMint: MINT_A }] });
    expect(resolve("refresh", trending)).toEqual({ type: "scan_mode", mode: "trending", previous: "trending" });
    expect(resolve("show me more", trending)).toEqual({ type: "scan_more", mode: "trending", shownRows: 1 });
  });

  test.each(["show me more", "more", "more pools", "show more", "any more?", "are there more?", "next page", "show me the rest", "what else?", "is that all?", "give me more tokens"])("more: %s", (ask) => {
    expect(isScanMoreAsk(ask)).toBe(true);
    expect(resolve(ask, SCAN)).toEqual({ type: "scan_more", mode: "new", shownRows: 2 });
  });

  test.each([
    "refresh the page",
    "how do i refresh?",
    "refresh my credits",
    "against",
    "never again",
    "more info on the second one",
    "show me more about the first one",
    "tell me more",
    "more details",
    "more liquid ones",
    "the second one",
    "which is the safest?",
    "what about trending ones?",
    "update my wallet",
    "scan my wallet again",
    "what else can you do?",
    "is that all you can do?",
    "more than 50k liquidity",
  ])("not a rescan or a more-rows ask: %s", (ask) => {
    const hit = resolve(ask, SCAN);
    expect(hit === null || !(hit.type === "scan_more" || (hit.type === "scan_mode" && hit.mode === hit.previous))).toBe(true);
  });

  test("with no scan as the newest card, none of them is a scan", () => {
    for (const history of [[], CHART(), DOSSIER, SWAP, card("/bin", "RawBinDropCard", {}), [...SCAN, ...CHART()]]) {
      for (const ask of ["refresh", "again", "rescan", "show me more", "more", "next page"]) {
        const hit = resolve(ask, history);
        expect(hit?.type).not.toBe("scan_mode");
        expect(hit?.type).not.toBe("scan_more");
      }
    }
    expect(resolve("refresh")).toBeNull();
    expect(detectChatIntent("refresh").kind).toBe("unknown");
  });

  test("more: the row limit, the other mode, filters and a rescan; no invented row", () => {
    const reply = buildScanMoreReply("new", 4);
    expect(reply).toStartWith(`There is no second page: a scan holds at most ${POOL_SCAN_MAX_ROWS} rows (the one above lists 4)`);
    expect(reply).toContain("the whole newest-pools scan the server has");
    expect(reply).toContain("I won't make up further rows");
    expect(reply).toContain('ask "what about trending ones?" (or send /scan trending)');
    expect(reply).toContain('"only the ones above 50k liquidity"');
    expect(reply).toContain('say "refresh" to run the scan again');
    expect(buildScanMoreReply("trending", 3)).toContain('ask "what about new ones?" (or send /scan pools) for the newest list');
    // A row count the page made up is not repeated.
    expect(buildScanMoreReply("new", 987654321)).not.toContain("987654321");
    expect(buildScanMoreReply("new", 0)).not.toContain("lists 0");
  });
});

describe("6. wallet bar, a room named without the word room, and what answers here", () => {
  test("disconnect: the wallet bar's own button, with or without a wallet", () => {
    const out = buildWalletDisconnectReply();
    expect(out).toStartWith("No wallet is connected in this chat right now, so there is nothing to disconnect.");
    expect(out).toContain(`press ${WALLET_DISCONNECT_LABEL} in the wallet bar`);
    expect(out).toContain("I can't disconnect a wallet from the chat");
    const connected = buildWalletDisconnectReply(WIF);
    expect(connected).toStartWith(`Press ${WALLET_DISCONNECT_LABEL} in the wallet bar`);
    expect(connected).toContain("Your connected wallet is EKpQ…zcjm.");
    expect(connected).toContain(`the bar reads ${WALLET_CONNECT_LABEL} again`);
    expect(buildAppAskReply("wallet_disconnect", { activeWallet: WIF })).toBe(connected);
  });

  test("connected, now what: what the bar shows and what a wallet adds", () => {
    const reply = buildWalletConnectedReply(WIF);
    expect(reply).toStartWith("Your wallet EKpQ…zcjm is connected. Nothing is charged or signed by connecting");
    expect(reply).toContain(`a ${WALLET_REFERRAL_LABEL} button and ${WALLET_DISCONNECT_LABEL}`);
    expect(reply).toContain("/swap 1 SOL USDC");
    expect(buildWalletConnectedReply()).toStartWith("I don't see a connected wallet in this chat yet");
  });

  test.each([
    "how do i disconnect a session key?",
    "disconnect the board",
    "why did my wallet disconnect?",
    "my wallet keeps disconnecting",
    "connect my wallet",
    "how do i connect a wallet?",
    "i connected my wallet yesterday and it was fine",
    "is my wallet connected?",
  ])("not a disconnect or a now-what ask: %s", (ask) => {
    expect(["wallet_disconnect", "wallet_connected"]).not.toContain(detectAppAsk(ask) as string);
  });

  test.each(["what is solana-trenches for?", "what is solana trenches for?", "what's whale-tape about?", "what is rwa-stocks for?", "what is #alpha-desks for?"])("room purpose: %s", (ask) => {
    expect(detectAppAsk(ask)).toBe("room_purpose");
    expect(buildAppAskReply("room_purpose", { promptText: ask })).toMatch(/ is for: /);
  });

  test.each(["what is solana for?", "what is raw-bin for?", "what is launchpad for?", "what is solana-trenches doing to my bags?", "what is the whale tape showing for wif?", "what are rwa stocks?"])("not a room-purpose ask: %s", (ask) => {
    expect(detectAppAsk(ask)).not.toBe("room_purpose");
  });

  test("are you an ai: software, not a person, and what answers", () => {
    const reply = buildAssistantIdentityReply();
    expect(reply).toStartWith("Yes, I'm software, not a person: the AnOnL.fun chat assistant.");
    expect(reply).toContain("answered at once by the server's own rules");
    expect(reply).toContain("an AI language model");
    expect(reply).toContain("Nothing I say is financial advice");
  });

  test.each(["are you sure?", "is this real?", "is it real?", "is that news real?", "are you ok?", "are you a fan of sol?", "is this a good token?", "are you able to chart sol?", "who are you?", "is it a bot farm token?", "are you aiming for 5%?"])("not an are-you-an-ai ask: %s", (ask) => {
    expect(detectAppAsk(ask)).not.toBe("assistant_identity");
  });
});
