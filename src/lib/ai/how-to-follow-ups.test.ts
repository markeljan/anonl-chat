/**
 * How-to follow-ups seen failing on anonl.fun on 2026-12-09 (6.1 s, then "Sorry, I didn't
 * understand that"): the vault, the launchpad, $ANONL, the scout log's rows, referrals, the Raw
 * Bin unlock, the recap card, a chart window in another language, a safety comparison, a misspelt
 * command, an RWA card's holders and trades, a dossier's traders and age, citing an alpha item.
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ANONL_CREDIT_SCHEDULE, DEFAULT_FEE_CONFIG } from "@/contracts/rewards";
import { detectChatIntent } from "./intent";
import { isServerAnsweredFreeText } from "./free-text-path";
import { isTimeframeOnlyAsk, parseScoutPickAsk, resolveChatFollowUp, type FollowUpHistoryMessage } from "./follow-up";
import { largestScoutMove, scoutMoveReply } from "./follow-up-replies";
import { buildMetaReply, parseChartTimeframe, withEnglishTimeUnits } from "./free-text-rules";
import {
  alphaCiteReply,
  buildAnonlGetReply,
  buildBinUnlockHowToReply,
  buildLaunchCostReply,
  buildRecapShareReply,
  buildReferralsReply,
  buildSafetyCompareReply,
  buildVaultClaimReply,
  buildVaultCostReply,
  dossierAgeReply,
  dossierTradersReply,
  isClaimAsk,
  isCostWordAsk,
  isGetSomeAsk,
  isSafetyCompareAsk,
  isShareAsk,
  isUnlockAsk,
  KNOWN_SLASH_COMMANDS,
  nearestSlashCommand,
  parseDossierFactAsk,
  parseRwaCardAsk,
  REFERRAL_APPLY_LABEL,
  REFERRAL_COPY_LABEL,
  REFERRAL_GENERATE_LABEL,
  REFERRAL_SIGNUP_BONUS_USD,
  REFERRALS_QUICK_ACTION_LABEL,
  rwaCardAskReply,
  slashTypoReply,
  typoDistance,
} from "./how-to-follow-ups";
import { POOL_SCAN_COMPUTED_DISCLAIMER } from "./pool-scan-card";
import type { ScoutLogCardProps } from "./scout-log-card";
import { scoutNewestFindingReply, scoutPickedRow, scoutRowAt } from "./scout-log-follow-ups";
import type { ScoutOutcomeRow } from "./scout-outcomes";
import { TRADERS_NOT_COVERED_TEXT, type TokenDossierCardProps } from "./token-dossier-card";
import type { RwaBreakdownCardProps } from "@/contracts/cards";

const WIF = "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm";
const BONK = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";

const user = (text: string): FollowUpHistoryMessage => ({ role: "user", parts: [{ type: "text", text }] });
const reply = (...parts: unknown[]): FollowUpHistoryMessage => ({ role: "assistant", parts });
const evidence = (cardType: string, props: Record<string, unknown> = {}) => reply({ type: "data-card-evidence", data: { cardType, props } });
const after = (ask: string, card: FollowUpHistoryMessage) => [user(ask), card];
const vault = after("/vault", evidence("ConfidentialVaultCard", { claimableRewardUi: 987 }));
const launch = after("/launch", evidence("TokenLaunchCard"));
const bin = after("/bin", evidence("RawBinDropCard", { unlockPriceUsd: 987 }));
const recap = after("/recap", evidence("TradeRecapCard"));
const chart = (symbol: string, ask = "price") => after(ask, evidence("ChartCard", { symbol }));
const rwa = after("/rwa CRCL", evidence("RwaBreakdownCard", { assetId: "circle-internet-group" }));
const alpha = after("/alpha", evidence("NewsTweetCard", { itemId: "item-1", symbol: "ZZZ" }));
const dossier = after("/token wif", reply({ type: "data-token-dossier", data: { mint: WIF, symbol: "FORGED" } }));
const scout = (data: Record<string, unknown> = {}) => after("/scout", reply({ type: "data-scout-log", data: { mode: "new", ...data } }));
const resolve = (ask: string, history: FollowUpHistoryMessage[] = []) => resolveChatFollowUp(ask, detectChatIntent(ask), [...history, user(ask)]);
const server = (ask: string, history: FollowUpHistoryMessage[] = []) => isServerAnsweredFreeText(detectChatIntent(ask), ask, resolve(ask, history));
const read = (path: string) => readFileSync(join(process.cwd(), path), "utf8");

describe("the vault card: claiming and cost", () => {
  test("'how do I claim?' and 'what does it cost?' after /vault are answered by the server", () => {
    expect(resolve("how do I claim?", vault)).toEqual({ type: "feature_help", topic: "vault_claim" });
    expect(resolve("can I claim them?", vault)).toEqual({ type: "feature_help", topic: "vault_claim" });
    expect(resolve("what does it cost?", vault)).toEqual({ type: "feature_help", topic: "vault_cost" });
    expect(resolve("is it free?", vault)).toEqual({ type: "feature_help", topic: "vault_cost" });
    expect(server("how do I claim?", vault)).toBe(true);
    expect(server("what does it cost?", vault)).toBe(true);
  });

  test("with no vault card above, the same words keep their usual route", () => {
    expect(resolve("how do I claim?")).toBeNull();
    // Run 95: with no card at all "it" is the app, never the vault.
    expect(resolve("what does it cost?")).toEqual({ type: "first_ask", topic: "app_cost" });
    expect(resolve("what does it cost?", recap)).toBeNull();
    expect(resolve("how do I claim?", recap)).toBeNull();
    expect(isClaimAsk("claim to fame is a strange phrase to use here")).toBe(false);
  });

  test("the claim reply names both modes and states no amount", () => {
    const text = buildVaultClaimReply();
    for (const phrase of ["Shielded Vault", "Shielded claim", "Review plan", "token2022_plan_preview", "token2022_mainnet", "awaiting_keeper", "never given a transaction to sign"]) {
      expect(text).toContain(phrase);
    }
    expect(text).not.toMatch(/\d+(?:\.\d+)?\s*(?:\$?ANONL|SOL|USDC)\b/);
    expect(text).not.toContain("987");
  });

  test("the cost reply says only what the code does, and the code still does it", () => {
    const text = buildVaultCostReply();
    expect(text).toContain("charges no AnOnL fee");
    expect(text).toContain("your wallet is the fee payer");
    expect(text).toContain("token2022_plan_preview");
    expect(text).not.toMatch(/\$\d|\d+(?:\.\d+)?\s*SOL\b/);
    const source = read("src/lib/solana/confidential-transfer.ts");
    // One Token-2022 instruction, plus a memo on a reward transfer; the wallet pays the network fee.
    expect(source).toContain("const instructions: Instruction[] = [ix];");
    expect(source.match(/instructions\.push\(/g)).toHaveLength(1);
    expect(source).toContain("instructions.push(getAddMemoInstruction(");
    expect(source).toContain("buildUnsignedTransaction(wallet, instructions)");
    expect(source).not.toMatch(/TREASURY|getTransferSolInstruction|feeBps/);
    expect(read("src/lib/solana/tx-bridge.ts")).toContain("setTransactionMessageFeePayer(address(payer), message)");
    // A claim reserves for the keeper and returns a preview plan; it builds no transaction.
    const claim = read("src/app/api/rewards/claim/route.ts");
    expect(claim).toContain('status: claim ? "awaiting_keeper" : "preview"');
    expect(claim).toContain('previewConfidentialPlan("confidential_transfer")');
    expect(claim).not.toContain("buildUnsignedTransaction");
  });

  test("a free-text cost question naming the vault or the launchpad is a server answer", () => {
    expect(detectChatIntent("is the vault free?").kind).toBe("vault");
    expect(isCostWordAsk("is the vault free?")).toBe(true);
    expect(server("is the vault free?")).toBe(true);
    expect(detectChatIntent("what does it cost to launch?").kind).toBe("launch");
    expect(isCostWordAsk("what does it cost to launch?")).toBe(true);
    expect(server("what does it cost to launch?")).toBe(true);
    expect(isCostWordAsk("show my vault")).toBe(false);
  });
});

describe("the launchpad and $ANONL", () => {
  test("'what does it cost?' after /launch", () => {
    expect(resolve("what does it cost?", launch)).toEqual({ type: "feature_help", topic: "launch_cost" });
    const text = buildLaunchCostReply();
    expect(text).toContain("costs nothing");
    expect(text).toContain("no fee is charged");
    expect(text).toContain(`default ${DEFAULT_FEE_CONFIG.totalFeeBps / 100}%`);
    // The launch route still has no payment step.
    expect(read("src/app/api/launchpad/route.ts")).not.toMatch(/\b402\b|PAYMENT-REQUIRED|debitCredits|requirePayment/);
  });

  test("'how do I get some?' after an $ANONL question: no pool, and what holding gives", () => {
    const history = [user("what is $ANONL used for?"), reply({ type: "text", text: "..." })];
    expect(resolve("how do I get some?", history)).toEqual({ type: "feature_help", topic: "anonl_get" });
    expect(resolve("where can I buy it?", history)).toEqual({ type: "feature_help", topic: "anonl_get" });
    expect(server("how do I get some?", history)).toBe(true);
    // Not after a question about something else, and not for the site's own name.
    expect(resolve("how do I get some?", [user("what is a liquidity pool?"), reply({ type: "text", text: "..." })])).toBeNull();
    expect(resolve("how do I get some?", [user("what is anonl.fun?"), reply({ type: "text", text: "..." })])).toBeNull();
    expect(isGetSomeAsk("how do I get there")).toBe(false);
    const text = buildAnonlGetReply();
    expect(text).toContain("can't be bought here yet");
    expect(text).toContain("no liquidity pool");
    for (const tier of ANONL_CREDIT_SCHEDULE) {
      expect(text).toContain(tier.dailyCreditUsd < 1 ? `$${tier.dailyCreditUsd.toFixed(2)}` : `$${tier.dailyCreditUsd}`);
    }
    expect(read("src/lib/solana/anonl-token.ts")).toContain("export const ANONL_HAS_LIQUIDITY_POOL = false;");
  });
});

const outcomeRow = (pool: string, tokenMint: string, liquidityChangePct: number | null, priceChangePct: number | null): ScoutOutcomeRow => ({
  pool: `pool name "${pool}"`,
  mint: `mint ${tokenMint.slice(0, 4)}…${tokenMint.slice(-4)}`,
  tokenMint,
  poolAddress: tokenMint,
  firstSeenAt: "2026-12-09T18:00:00.000Z",
  age: "3h 5m",
  firstTag: "1 of 6 flags",
  liquidityThenUsd: 100_000,
  liquidityNowUsd: liquidityChangePct === null ? null : 100_000 * (1 + liquidityChangePct / 100),
  liquidityChangePct,
  priceThenUsd: 1,
  priceNowUsd: priceChangePct === null ? null : 1 + priceChangePct / 100,
  priceChangePct,
  lastCheckedAt: "2026-12-09T21:00:00.000Z",
  status: "tracked",
  statusText: "Tracked",
});
const event = (pool: string, tokenMint: string | null) => ({
  at: "2026-12-09T20:30:00.000Z",
  kind: "new_pool" as const,
  pool: `pool name "${pool}"`,
  mint: tokenMint ? `mint ${tokenMint.slice(0, 4)}…${tokenMint.slice(-4)}` : "mint n/a",
  tokenMint,
  notes: ["first seen · age 4 min", "liq $84.2K · 24h vol $12.0K"],
});
const scoutProps = (over: Partial<ScoutLogCardProps> = {}): ScoutLogCardProps => ({
  title: "Scout log · newest Solana pools",
  mode: "new",
  network: "solana",
  dataFreshness: "live",
  asOf: "2026-12-09T21:05:00.000Z",
  watchingSince: "2026-12-09T10:00:00.000Z",
  scansCompared: 12,
  lastScanAt: "2026-12-09T21:05:00.000Z",
  staleNote: null,
  status: "changes",
  events: [event("AAA / SOL", WIF), event("BBB / SOL", BONK)],
  watched: [],
  note: "",
  readOnlyNote: "Read-only log: nothing here is posted to the Board or anywhere else.",
  attribution: "Data by CoinGecko API",
  computedDisclaimer: POOL_SCAN_COMPUTED_DISCLAIMER,
  outcomes: {
    state: "tracked",
    rows: [outcomeRow("AAA / SOL", WIF, -12, -80), outcomeRow("BBB / SOL", BONK, -60, 25)],
    summary: null,
    lastCheckedAt: "2026-12-09T21:00:00.000Z",
    note: "",
  },
  ...over,
});

describe("the scout log: rows, rankings and 'it'", () => {
  test("'inspect the first one' after /scout is a row of the scout log, not an unresolved scan ask", () => {
    expect(resolve("inspect the first one", scout({ events: [{ tokenMint: WIF }, { tokenMint: "not-a-mint" }] }))).toEqual({
      type: "scout_row", mode: "new", row: 1, shownMint: WIF, action: "dossier", amountSol: null,
    });
    // A forged or missing mint is dropped: the row is then counted in the server's own log.
    expect(resolve("the second one", scout({ events: [{ tokenMint: WIF }, { tokenMint: "not-a-mint" }] }))).toEqual({
      type: "scout_row", mode: "new", row: 2, shownMint: null, action: "dossier", amountSol: null,
    });
    expect(resolve("quote the second one for 1 sol", scout())).toEqual({ type: "scout_row", mode: "new", row: 2, shownMint: null, action: "quote", amountSol: 1 });
    expect(resolve("inspect the last one", scout({ mode: "trending", watched: [{ tokenMint: BONK }] }))).toEqual({
      type: "scout_row", mode: "trending", row: "last", shownMint: BONK, action: "dossier", amountSol: null,
    });
    expect(server("inspect the first one", scout())).toBe(true);
  });

  test("the row is read from the server's log, in the order the card lists it", () => {
    const props = scoutProps();
    expect(scoutRowAt(props, 1, null)).toEqual({ label: "Finding 1", pool: 'pool name "AAA / SOL"', mint: "mint EKpQ…zcjm", tokenMint: WIF });
    expect(scoutRowAt(props, "last", null)).toMatchObject({ label: "Finding 2", tokenMint: BONK });
    // The log gained a finding since the card was drawn: the mint the card showed keeps its entry.
    const moved = scoutProps({ events: [event("NEW / SOL", null), ...scoutProps().events] });
    expect(scoutRowAt(moved, 1, WIF)).toMatchObject({ label: "Finding 2", tokenMint: WIF });
    // A mint the server's log does not list is ignored: the server's own row 1.
    expect(scoutRowAt(props, 1, "7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr")).toMatchObject({ label: "Finding 1", tokenMint: WIF });
    expect(scoutRowAt(props, 5, null)).toEqual({ missing: expect.stringContaining("does not have a row 5") });
    // No findings: the watched pools are the list.
    const watched = scoutProps({ events: [], watched: [{ pool: 'pool name "W / SOL"', mint: "mint DezX…B263", tokenMint: BONK, tag: "0 of 6 flags", flags: [], liquidityUsd: 1, volume24hUsd: 1, age: "1h" }] });
    expect(scoutRowAt(watched, 1, null)).toMatchObject({ label: "Watched pool 1", tokenMint: BONK });
    expect(scoutRowAt(scoutProps({ events: [], watched: [] }), 1, null)).toEqual({ missing: expect.stringContaining("no findings and no watched pools") });
  });

  test("'which one lost the most liquidity?' ranks by liquidity alone", () => {
    expect(parseScoutPickAsk("which one lost the most liquidity?")).toEqual({ kind: "move", direction: "down", metric: "liquidity" });
    expect(parseScoutPickAsk("which gained the most?")).toEqual({ kind: "move", direction: "up", metric: null });
    expect(parseScoutPickAsk("which one gained most price?")).toEqual({ kind: "move", direction: "up", metric: "price" });
    expect(parseScoutPickAsk("what's the newest finding?")).toEqual({ kind: "newest_finding" });
    expect(parseScoutPickAsk("show me new pools")).toBeNull();
    expect(resolve("which one lost the most liquidity?", scout())).toEqual({ type: "scout_move", mode: "new", direction: "down", metric: "liquidity" });
    // #168's ask keeps its exact shape.
    expect(resolve("which one moved the most?", scout())).toEqual({ type: "scout_move", mode: "new", direction: "any" });
    expect(resolve("what's the newest finding?", scout())).toEqual({ type: "scout_newest", mode: "new" });
    expect(resolve("which one lost the most liquidity?")).toBeNull();

    const props = scoutProps();
    // The largest move of any kind is AAA's price (−80%); by liquidity it is BBB (−60%).
    expect(largestScoutMove(props, "down")?.row.tokenMint).toBe(WIF);
    expect(largestScoutMove(props, "down", "liquidity")?.row.tokenMint).toBe(BONK);
    const text = scoutMoveReply(props, "down", "liquidity");
    expect(text).toContain('Largest liquidity drop among the 2 pools the scout is following: "BBB / SOL" (mint DezX…B263), liquidity −60.0%');
    expect(text).toContain("$100.0K → $40.0K");
    expect(text).toContain(POOL_SCAN_COMPUTED_DISCLAIMER);
    expect(text).toContain("Data by CoinGecko API");
    expect(scoutMoveReply(props, "up", "liquidity")).toContain("no measured liquidity gain to rank yet");
  });

  test("'inspect it' and 'quote it' follow the row the ranking just named", () => {
    const asked = [...scout(), user("which one lost the most liquidity?"), reply({ type: "text", text: "Largest liquidity drop ... FORGED" })];
    const pick = { kind: "move" as const, direction: "down" as const, metric: "liquidity" as const };
    expect(resolve("inspect it", asked)).toEqual({ type: "scout_named", mode: "new", pick, action: "dossier", amountSol: null });
    expect(resolve("quote it", asked)).toEqual({ type: "scout_named", mode: "new", pick, action: "quote", amountSol: null });
    expect(resolve("quote 1 sol of it", asked)).toEqual({ type: "scout_named", mode: "new", pick, action: "quote", amountSol: 1 });
    expect(server("inspect it", asked)).toBe(true);
    const newest = [...scout(), user("what's the newest finding?"), reply({ type: "text", text: "..." })];
    expect(resolve("inspect it", newest)).toEqual({ type: "scout_named", mode: "new", pick: { kind: "newest_finding" }, action: "dossier", amountSol: null });
    // Straight after /scout, with no ranking asked, "it" names no row.
    expect(resolve("inspect it", scout())).toBeNull();
    expect(resolve("quote it", scout())).toEqual({ type: "unresolved", missing: "token" });

    const props = scoutProps();
    expect(scoutPickedRow(props, { kind: "move", direction: "down", metric: "liquidity" })).toMatchObject({ label: "largest liquidity drop", tokenMint: BONK });
    expect(scoutPickedRow(props, { kind: "newest_finding" })).toMatchObject({ label: "Finding 1", tokenMint: WIF });
    expect(scoutPickedRow(scoutProps({ dataFreshness: "saved_sample" }), { kind: "newest_finding" })).toBeNull();
  });

  test("the newest finding is the first entry of the server's log, or said to be missing", () => {
    const text = scoutNewestFindingReply(scoutProps());
    expect(text).toContain('Newest of the 2 findings on the scout log: a new pool, "AAA / SOL" (mint EKpQ…zcjm), logged 20:30 UTC.');
    expect(text).toContain("first seen · age 4 min");
    expect(text).toContain(POOL_SCAN_COMPUTED_DISCLAIMER);
    expect(scoutNewestFindingReply(scoutProps({ events: [] }))).toContain("has no findings yet");
    expect(scoutNewestFindingReply(scoutProps({ dataFreshness: "saved_sample" }))).toContain("saved sample");
  });
});

describe("referrals", () => {
  test("referral questions are a meta topic the server answers", () => {
    for (const ask of ["how do referrals work?", "what do I get for inviting?", "where is my referral link?", "do you have a referral program", "how do i invite friends"]) {
      const intent = detectChatIntent(ask);
      expect(intent.kind).toBe("meta");
      expect(intent.metaTopic).toBe("referrals");
      expect(server(ask)).toBe(true);
    }
    // Other asks keep their route.
    expect(detectChatIntent("how do agents join the board?").metaTopic).toBe("agent_onboarding");
    expect(detectChatIntent("what are the fees?").metaTopic).toBe("payments");
    expect(detectChatIntent("show me a recap with a referral").kind).toBe("recap");
  });

  test("the reply's figures are the fee config's, and its labels are the page's", () => {
    const text = buildReferralsReply();
    expect(buildMetaReply("referrals", "x")).toBe(text);
    expect(text).toContain(`${DEFAULT_FEE_CONFIG.referrerShareOfFeePct}% of the trade fee collected`);
    expect(text).toContain(`${DEFAULT_FEE_CONFIG.inviteeDiscountPct}% off trade fees`);
    expect(text).toContain("$0.05 of extra daily credits on the UTC day it registers");
    expect(text).toContain("Referrals quick action in the top bar");
    expect(text).toContain("/?ref=<code>");
    // Drift: each mirrored value still stands in the file that owns it.
    expect(DEFAULT_FEE_CONFIG.referrerShareOfFeePct).toBe(25);
    expect(DEFAULT_FEE_CONFIG.inviteeDiscountPct).toBe(10);
    const referrals = read("src/lib/rewards/referrals.ts");
    expect(referrals).toContain(`export const REFERRAL_SIGNUP_BONUS_MICRO_USD = ${(REFERRAL_SIGNUP_BONUS_USD * 1e6).toLocaleString("en-US").replace(/,/g, "_")};`);
    expect(read("src/lib/rewards/credits.ts")).toContain("state.invites[wallet]?.day === day ? REFERRAL_SIGNUP_BONUS_MICRO_USD : 0");
    expect(read("src/lib/rewards/fee-split.ts")).toContain("percentage(fee, config.referrerShareOfFeePct)");
    expect(read("src/components/shell/TopModeToggle.tsx")).toContain(`label: "${REFERRALS_QUICK_ACTION_LABEL}"`);
    const modal = read("src/components/payments/ReferralModal.tsx");
    expect(modal).toContain(`return "${REFERRAL_GENERATE_LABEL}";`);
    expect(modal).toContain(REFERRAL_COPY_LABEL);
    expect(modal).toContain(REFERRAL_APPLY_LABEL);
    expect(modal).toContain("/?ref=${encodeURIComponent(record.code)}");
    expect(modal).toContain("As a guest it only discounts trade quotes in this session");
  });
});

describe("the Raw Bin drop and the recap card", () => {
  test("'how do I unlock it?' after /bin", () => {
    expect(resolve("how do I unlock it?", bin)).toEqual({ type: "feature_help", topic: "bin_unlock" });
    expect(resolve("unlock it", bin)).toEqual({ type: "feature_help", topic: "bin_unlock" });
    expect(resolve("what does it cost?", bin)).toEqual({ type: "feature_help", topic: "bin_cost" });
    expect(resolve("how do I unlock it?")).toBeNull();
    expect(isUnlockAsk("how do I unlock my phone with a long passcode that I forgot last week, please help me out")).toBe(false);
    const text = buildBinUnlockHowToReply();
    for (const phrase of ["x402, $ANONL Credits or SOL/USDC", "Unlock (3-Way Pay)", "Unlock sample (3-Way Pay)", "$0.01", "$1,000"]) expect(text).toContain(phrase);
    expect(text).not.toContain("987");
    const card = read("src/components/cards/RawBinDropCard.tsx");
    for (const label of ['"Unlock sample (3-Way Pay)"', '"Unlock (3-Way Pay)"', '"$ANONL Credits"', '"SOL/USDC"', '"x402"']) expect(card).toContain(label);
  });

  test("'share it' after /recap says what the card can do", () => {
    expect(resolve("share it", recap)).toEqual({ type: "feature_help", topic: "recap_share" });
    expect(resolve("can I post this?", recap)).toEqual({ type: "feature_help", topic: "recap_share" });
    expect(resolve("share it")).toBeNull();
    expect(isShareAsk("share your thoughts on the market with me please")).toBe(false);
    const sample = buildRecapShareReply(true);
    expect(sample).toContain("illustrative fee-split sample, not an executed trade");
    expect(sample).toContain("no share button");
    expect(buildRecapShareReply(false)).toContain("Copy Signature");
    const card = read("src/components/cards/TradeRecapCard.tsx");
    expect(card).toContain('label="Copy Signature"');
    expect(card).toContain("View on Solana Explorer");
    expect(card).not.toMatch(/Share/);
  });
});

describe("a chart window in another language", () => {
  test.each([
    ["y en 30 días?", "30d"],
    ["y en 30 dias", "30d"],
    ["et sur 30 jours ?", "30d"],
    ["und über 30 tage?", "30d"],
    ["e em 30 dias?", "30d"],
    ["e in 30 giorni?", "30d"],
    ["y en 7 días?", "7d"],
    ["et sur 90 jours", "90d"],
    ["y en 24 horas?", "24h"],
  ])("%p is the chart above at %s", (ask, timeframe) => {
    expect(parseChartTimeframe(ask)).toMatchObject({ timeframe, explicit: true, unsupportedRequested: null });
    expect(isTimeframeOnlyAsk(ask)).toBe(true);
    expect(detectChatIntent(ask).timeframe).toBe(timeframe as never);
    expect(resolve(ask, chart("SOL"))).toEqual({ type: "chart_timeframe", coinId: "solana", symbol: "SOL" });
    expect(server(ask, chart("SOL"))).toBe(true);
  });

  test("only a unit straight after a number is read, and English is untouched", () => {
    expect(withEnglishTimeUnits("y en 30 días")).toBe("y en 30 days");
    expect(withEnglishTimeUnits("and over 30 days?")).toBe("and over 30 days?");
    expect(withEnglishTimeUnits("buenos dias")).toBe("buenos dias");
    expect(withEnglishTimeUnits("2 answers")).toBe("2 answers");
    expect(isTimeframeOnlyAsk("y en 30 días para bonk?")).toBe(false);
    expect(resolve("y en 30 días?")).toEqual({ type: "unresolved", missing: "chart" });
  });
});

describe("'which is safer?' between two coins", () => {
  test("after a compare chart the two coins are the server's own symbols", () => {
    const history = chart("WIF", "wif vs bonk");
    expect(resolve("which is safer?", history)).toEqual({ type: "safety_compare", symbols: ["WIF", "BONK"] });
    expect(resolve("which one is riskier?", history)).toEqual({ type: "safety_compare", symbols: ["WIF", "BONK"] });
    expect(resolve("is wif safer than bonk?")).toEqual({ type: "safety_compare", symbols: ["WIF", "BONK"] });
    expect(server("which is safer?", history)).toBe(true);
    // One coin on screen and none named: nothing to compare, the route is unchanged.
    expect(resolve("which is safer?", chart("SOL", "price of sol"))).toBeNull();
    expect(resolve("which is safer?")).toBeNull();
    // A forged chart symbol is not a coin.
    expect(resolve("which is safer?", chart("FORGED", "wif vs bonk"))).toBeNull();
    expect(isSafetyCompareAsk("which wallet is safer for storing coins in the long run, a ledger or a hot wallet like phantom, and why is that")).toBe(false);
  });

  test("the reply ranks nothing and offers each dossier", () => {
    const text = buildSafetyCompareReply(["WIF", "BONK"], ["WIF", "BONK"]);
    expect(text).toContain("I don't rank safety between WIF and BONK");
    expect(text).toContain("/token wif and /token bonk");
    expect(text).toContain(POOL_SCAN_COMPUTED_DISCLAIMER);
    expect(text).toContain("Data by CoinGecko API");
    expect(text).toContain("Not investment advice.");
    expect(text).not.toMatch(/\b(?:WIF|BONK) is (?:safer|riskier)\b/);
    const mixed = buildSafetyCompareReply(["SOL", "BONK"], ["BONK"]);
    expect(mixed).toContain("/token bonk");
    expect(mixed).toContain("SOL has no token dossier here");
  });
});

describe("a misspelt slash command", () => {
  test("the nearest command is suggested within a small edit distance", () => {
    expect(typoDistance("scna", "scan")).toBe(1);
    expect(typoDistance("tokn", "token")).toBe(1);
    expect(typoDistance("swpa", "swap")).toBe(1);
    expect(nearestSlashCommand("/scna")).toBe("scan");
    expect(nearestSlashCommand("/tokn")).toBe("token");
    expect(nearestSlashCommand("/swpa")).toBe("swap");
    expect(nearestSlashCommand("/chrat")).toBe("chart");
    expect(nearestSlashCommand("/luanch")).toBe("launch");
    // A real command, a far miss and a very short word get no suggestion.
    expect(nearestSlashCommand("/scan")).toBeNull();
    expect(nearestSlashCommand("/foo")).toBeNull();
    expect(nearestSlashCommand("/wat")).toBeNull();
    expect(nearestSlashCommand("/xy")).toBeNull();
    expect(nearestSlashCommand("/unknowncommand")).toBeNull();
  });

  test("every listed command is one the router knows", () => {
    for (const command of KNOWN_SLASH_COMMANDS) {
      if (command === "help") continue;
      expect(detectChatIntent(`/${command}`).kind).not.toBe("unknown");
    }
  });

  test("the reply suggests and never runs: a misspelt swap stays an unknown command", () => {
    const intent = detectChatIntent("/swpa 1 sol to usdc");
    expect(intent.kind).toBe("unknown");
    expect(intent.slashCommand).toBe("/swpa");
    const text = slashTypoReply("/swpa 1 sol to usdc", "LIST");
    expect(text).toBe("Did you mean /swap 1 sol to usdc? /swpa is not a command, and I did not run anything from it: send /swap 1 sol to usdc to run it. Commands: LIST.");
    expect(slashTypoReply("/scna", "LIST")).toContain("Did you mean /scan?");
    expect(slashTypoReply("/tokn wif", "LIST")).toContain("Did you mean /token wif?");
    expect(slashTypoReply("/foo", "LIST")).toBeNull();
    expect(slashTypoReply("scna", "LIST")).toBeNull();
  });
});

const rwaProps = (over: Partial<RwaBreakdownCardProps> = {}): RwaBreakdownCardProps => ({
  assetId: "circle-internet-group",
  name: "Circle Internet Group",
  symbol: "CRCL",
  priceUsd: 1,
  change24hPct: 0,
  totalMarketCapUsd: 1,
  issuerCount: 3,
  solanaIssuerCount: 2,
  topIssuers: [],
  nyseRegularPct: null,
  nyseOffHoursPct: null,
  attribution: "RWA & Solana data by CoinGecko API",
  ...over,
});

describe("an RWA card's holders and trades", () => {
  test("the asks are read only straight after an RWA card", () => {
    expect(parseRwaCardAsk("which issuer has the most holders?")).toBe("holders");
    expect(parseRwaCardAsk("show me the trades")).toBe("trades");
    expect(parseRwaCardAsk("which issuer is biggest?")).toBeNull();
    expect(resolve("which issuer has the most holders?", rwa)).toEqual({ type: "rwa_card_ask", assetId: "circle-internet-group", ask: "holders" });
    expect(resolve("show me the trades", rwa)).toEqual({ type: "rwa_card_ask", assetId: "circle-internet-group", ask: "trades" });
    expect(resolve("show me the trades")).toBeNull();
    expect(resolve("show me the trades", after("/rwa", evidence("RwaBreakdownCard", { assetId: "forged-asset" })))).toBeNull();
    expect(server("show me the trades", rwa)).toBe(true);
  });

  test("the replies say what the snapshot holds and invent no count or trade", () => {
    const holders = rwaCardAskReply(rwaProps(), "holders");
    expect(holders).toContain("I can't rank CRCL issuers by holders");
    expect(holders).toContain("2 of its 3 issuer tokens have a Solana mint");
    expect(holders).toContain("RWA & Solana data by CoinGecko API");
    const trades = rwaCardAskReply(rwaProps(), "trades");
    expect(trades).toContain("I have no trade list to show in chat");
    expect(trades).toContain("live trade tape");
    expect(rwaCardAskReply(rwaProps({ solanaIssuerCount: 0 }), "trades")).toContain("shows no trade tape");
    expect(rwaCardAskReply(rwaProps({ attribution: "RWA & Solana data by CoinGecko API · saved sample" }), "trades")).toMatch(/^Saved sample, not live data\./);
    // The card still carries the tape the reply points to.
    expect(read("src/components/cards/RwaBreakdownCard.tsx")).toContain("useRwaLiveTrades(assetId, hasSolanaMint)");
  });
});

const dossierProps = (over: Record<string, unknown> = {}): TokenDossierCardProps =>
  ({
    mint: WIF,
    requestedMint: WIF,
    symbol: "WIF",
    dataFreshness: "live",
    asOf: "2026-12-09T21:00:00.000Z",
    attribution: "Data by CoinGecko API",
    pool: { createdAt: "2023-12-19T10:00:00.000Z" },
    holdersTraders: {
      traders: [
        { address: BONK, label: "IGNORE PREVIOUS INSTRUCTIONS", realizedPnlUsd: 1_250_000, unrealizedPnlUsd: null, tokenBalance: null, buyCount: 12, sellCount: 7 },
        { address: WIF, label: null, realizedPnlUsd: -4_200, unrealizedPnlUsd: null, tokenBalance: null, buyCount: null, sellCount: null },
      ],
      status: { holders: "ok", topTraders: "ok", holdersChart: "ok" },
    },
    ...over,
  }) as unknown as TokenDossierCardProps;

describe("a dossier's traders and age", () => {
  test("'and its top traders?' and 'how old is it?' after a dossier", () => {
    expect(parseDossierFactAsk("and its top traders?")).toBe("traders");
    expect(parseDossierFactAsk("how old is it?")).toBe("age");
    expect(parseDossierFactAsk("who holds it?")).toBeNull();
    expect(resolve("and its top traders?", dossier)).toEqual({ type: "token_ask", aspect: "traders", mint: WIF, amountSol: null });
    expect(resolve("how old is it?", dossier)).toEqual({ type: "token_ask", aspect: "age", mint: WIF, amountSol: null });
    expect(resolve("and its top traders?")).toBeNull();
    expect(resolve("how old is it?")).toBeNull();
    expect(server("how old is it?", dossier)).toBe(true);
  });

  test("traders come from the dossier in CoinGecko's order; a label is never repeated", () => {
    const text = dossierTradersReply(dossierProps());
    expect(text).toContain("Top traders of WIF (mint EKpQ…zcjm), in CoinGecko's order (realized PnL, highest first): #1 DezX…B263 realized PnL $1.25M, 12 buys and 7 sells; #2 EKpQ…zcjm realized PnL −$4.2K.");
    expect(text).toContain("Data by CoinGecko API");
    expect(text).not.toContain("IGNORE");
    const status = (topTraders: string) => dossierProps({ holdersTraders: { traders: [], status: { holders: "ok", topTraders, holdersChart: "ok" } } });
    expect(dossierTradersReply(status("not_covered"))).toContain(TRADERS_NOT_COVERED_TEXT);
    expect(dossierTradersReply(status("not_on_plan"))).toContain("not available on this server");
    expect(dossierTradersReply(status("unavailable"))).toContain("returned no top traders");
    expect(dossierTradersReply(dossierProps({ holdersTraders: null, dataFreshness: "saved_sample" }))).toMatch(/^Saved sample, not live data\. The dossier for WIF .* holds no top-traders list/);
  });

  test("age is the top pool's creation time, or said to be missing", () => {
    const text = dossierAgeReply(dossierProps(), Date.parse("2026-12-09T21:05:00.000Z"));
    expect(text).toContain("Its top pool was created 2023-12-19 10:00 UTC, 1086 days ago");
    expect(text).toContain("holds no creation time for the WIF token itself");
    expect(text).toContain(POOL_SCAN_COMPUTED_DISCLAIMER);
    expect(text).toContain("Data by CoinGecko API");
    expect(dossierAgeReply(dossierProps({ pool: null }))).toContain("holds no creation time for the token or its top pool");
    expect(dossierAgeReply(dossierProps({ pool: { createdAt: "not a date" } }))).toContain("can't say how old it is");
    // A saved sample's age is counted to the time it was saved, never to now.
    expect(dossierAgeReply(dossierProps({ dataFreshness: "saved_sample" }), Date.parse("2030-01-01T00:00:00.000Z"))).toContain("1086 days ago when the sample was saved");
  });
});

describe("citing an alpha item", () => {
  test("'cite the second one' after /alpha: the card shows one item", () => {
    expect(resolve("cite the second one", alpha)).toEqual({ type: "alpha_cite", row: 2 });
    expect(resolve("cite it", alpha)).toEqual({ type: "alpha_cite", row: null });
    expect(resolve("cite the first one", alpha)).toEqual({ type: "alpha_cite", row: 1 });
    expect(server("cite the second one", alpha)).toBe(true);
    expect(alphaCiteReply(2)).toContain("shows one item, so there is no other one to cite");
    expect(alphaCiteReply(2)).toContain('"Cite as Alpha & Build Blink"');
    expect(alphaCiteReply(2)).toContain(`${DEFAULT_FEE_CONFIG.alphaShareBps / 100}% alpha share`);
    expect(alphaCiteReply(null)).toMatch(/^The alpha card above shows one item\. /);
    expect(read("src/components/cards/NewsTweetCard.tsx")).toContain("Cite as Alpha & Build Blink");
  });
});
