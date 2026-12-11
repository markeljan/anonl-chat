/**
 * Card-label questions, "what is a blink", the $ANONL token, the roster and an unnamed token: the
 * parsers in both directions (the ask, and the phrases that look like it), the replies, and drift
 * tests. Every threshold a reply prints is compared with the constant that owns it, and every label
 * or name mirrored from a file this lane does not own is read from that file here.
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ANONL_CREDIT_SCHEDULE, DEFAULT_FEE_CONFIG } from "@/contracts/rewards";
import { ANONL_MAINNET_MINT } from "@/lib/solana/anonl-token";
import { buildScoutAskReply } from "./context-asks";
import { resolveChatFollowUp, type FollowUpHistoryMessage } from "./follow-up";
import { isServerAnsweredFreeText } from "./free-text-path";
import { buildFeeSplitReply, tokenTrustAsk } from "./free-text-rules";
import {
  BLINK_EXAMPLE,
  BLINK_EXAMPLE_COMMAND,
  CARD_LABELS,
  FRESHNESS_LABELS,
  MEGAFILTER_CHECK_UNSUPPORTED,
  MEGAFILTER_CHECK_USED,
  POOL_FIELDS,
  PRICE_IMPACT_CARD_LABEL,
  ROSTER_BUILT_IN_HANDLES,
  ROSTER_ENDPOINT,
  ROSTER_PANEL_TITLE,
  ROSTER_SELF_HANDLE,
  TOKEN_EXAMPLE_COMMAND,
  TOKEN_INFO_FIELDS,
  buildAnonlTokenReply,
  buildBlinkWhatLead,
  buildGlossaryReply,
  buildLabelAskReply,
  buildRosterReply,
  buildUnnamedTokenTrustReply,
  isAnonlTokenAsk,
  isBlinkWhatAsk,
  isRosterAsk,
  isUnnamedTokenTrustAsk,
  parseGlossaryAsk,
  type GlossaryTerm,
} from "./glossary-asks";
import { detectChatIntent } from "./intent";
import {
  CONCENTRATED_TOP10_PCT,
  GOOD_GT_SCORE_FLOOR,
  LOW_HOLDER_COUNT,
  LOW_LIQUIDITY_USD,
  POOL_FLAG_CHECKS,
  POOL_SCAN_COMPUTED_DISCLAIMER,
} from "./pool-scan-card";
import { SWAP_ASSETS } from "./swap-assets";
import { TOKEN_SEARCH_INSPECT_NOTE } from "./token-search-card";
import { BLINK_SWAP_SLIPPAGE_BPS, PRICE_IMPACT_MEANING, buildSwapAskReply } from "./view-asks";

const read = (path: string) => readFileSync(join(process.cwd(), path), "utf8");
const user = (text: string): FollowUpHistoryMessage => ({ role: "user", parts: [{ type: "text", text }] });
const ROOM = "solana-trenches";
const WIF = SWAP_ASSETS.WIF.mint;
const BONK = SWAP_ASSETS.BONK.mint;
const JUP = SWAP_ASSETS.JUP.mint;

/** The router's reading of a message, as the chat route makes it. */
function route(text: string, history: FollowUpHistoryMessage[] = []) {
  const intent = detectChatIntent(text, ROOM);
  const followUp = resolveChatFollowUp(text, intent, [...history, user(text)], ROOM);
  return { intent, followUp, server: isServerAnsweredFreeText(intent, text, followUp) };
}
const card = (ask: string, cardType: string, props: Record<string, unknown>): FollowUpHistoryMessage[] => [
  user(ask),
  { role: "assistant", parts: [{ type: "data-card-evidence", data: { cardType, props } }] },
];
const SCOUT_HISTORY: FollowUpHistoryMessage[] = [user("/scout"), { role: "assistant", parts: [{ type: "data-scout-log", data: { mode: "new", watched: [], events: [] } }] }];
const DOSSIER_HISTORY: FollowUpHistoryMessage[] = [user(`/token ${WIF}`), { role: "assistant", parts: [{ type: "data-token-dossier", data: { requestedMint: WIF, mint: WIF, symbol: "WIF" } }] }];
const TEXT_HISTORY: FollowUpHistoryMessage[] = [user("what can you do"), { role: "assistant", parts: [{ type: "text", text: "Things." }] }];

const GLOSSARY_ASKS: ReadonlyArray<readonly [string, GlossaryTerm]> = [
  ["what does unconfirmed mean", "unconfirmed"],
  ["what does unconfirmed mean?", "unconfirmed"],
  ['what does "Unconfirmed" mean', "unconfirmed"],
  ["what is unconfirmed", "unconfirmed"],
  ["what does app-computed mean", "app_computed"],
  ["what does app computed mean", "app_computed"],
  ["what does mint authority mean", "mint_authority"],
  ["what is mint authority", "mint_authority"],
  ["what does mint auth mean", "mint_authority"],
  ["what does freeze authority mean", "freeze_authority"],
  ["what does top 10 hold mean", "top10"],
  ["what does top-10 share mean", "top10"],
  ["what does fdv mean", "fdv"],
  ["what is fdv", "fdv"],
  ["what is liquidity", "liquidity"],
  ["what does liquidity mean", "liquidity"],
  ["what is price impact", "price_impact"],
  ["what is a honeypot", "honeypot"],
  ["is there a honeypot check", "honeypot"],
  ["do you check for honeypots", "honeypot"],
  ["what does saved sample mean", "saved_sample"],
  ["what does partly saved mean", "saved_sample"],
  ["what does live mean", "live"],
  ["what does live mean on a card", "live"],
];

describe("a card label asked about with no card in view", () => {
  test.each(GLOSSARY_ASKS)("'%s' is the %s label", (ask, term) => {
    expect(parseGlossaryAsk(ask)).toBe(term);
    const { intent, followUp, server } = route(ask);
    expect(followUp).toEqual({ type: "label_ask", topic: term });
    expect(server).toBe(true);
    // The router's own reading is unchanged: these were, and are, not a card ask.
    expect(intent.kind).toBe("unknown");
  });

  test.each([
    "unconfirmed transaction",
    "my transaction is unconfirmed",
    "unconfirmed",
    "held",
    "live",
    // A bare field word, and "the" before it, ask about the card in view: both keep their route.
    "fdv?",
    "liquidity?",
    "liquidity",
    "mint authority",
    "honeypot",
    "price impact",
    "what is the mint authority?",
    "what is the liquidity",
    "what is the fdv?",
    "what does it mean",
    "what does this mean",
    "what does bonk mean",
    "what is sol",
    "what is liquidity on wif",
    "what is the liquidity of wif",
    "what is the fdv of wif",
    "what is the mint authority of wif",
    "what is the price impact of swapping 100 sol to usdc",
    "what does live data mean",
    "is this live",
    "what is a rug pull",
    "what is the top 10",
    "top 10 pools",
    "what does flagged mean",
    "what does quarantined mean",
    "what is a long tail token",
    "what does the liquidity of this pool tell me about whether i can sell later without moving the price too much",
  ])("'%s' is not a label question", (ask) => {
    expect(parseGlossaryAsk(ask)).toBeNull();
    expect(route(ask).followUp?.type).not.toBe("label_ask");
  });

  test("a coin named beside the term keeps its own route", () => {
    expect(route("what is liquidity on wif").intent.kind).toBe("chart");
    expect(route("what is the mint authority of wif").intent).toMatchObject({ kind: "token", tokenMint: WIF });
    expect(route("what does bonk mean").intent.kind).toBe("chart");
  });

  test("a card in view keeps the answer it already had", () => {
    expect(route("what does unconfirmed mean", SCOUT_HISTORY).followUp).toMatchObject({ type: "scout_ask", ask: "held" });
    expect(route("what is fdv", DOSSIER_HISTORY).followUp?.type).toBe("dossier_field");
    expect(route("what is liquidity", DOSSIER_HISTORY).followUp?.type).toBe("dossier_field");
    expect(route("what is fdv", card("/chart SOL", "ChartCard", { symbol: "SOL", coinId: "solana", timeframe: "7d" })).followUp?.type).toBe("chart_field_missing");
    expect(route("what is slippage", card("/swap 0.5 SOL to USDC", "BlinkSwapCard", { inputSymbol: "SOL", outputSymbol: "USDC" })).followUp).toMatchObject({ type: "swap_ask", ask: "slippage" });
    // A card that says nothing about the label: the label's own answer.
    expect(route("what does unconfirmed mean", DOSSIER_HISTORY).followUp).toEqual({ type: "label_ask", topic: "unconfirmed" });
    expect(route("what is a honeypot", DOSSIER_HISTORY).followUp).toEqual({ type: "label_ask", topic: "honeypot" });
  });

  test("red flags, the flag count, GT Score and slippage keep the replies they had", () => {
    for (const ask of ["what does 1 of 6 flags mean", "what does 0 of 6 flags mean", "what is gt score", "what does red flags mean"]) {
      expect(parseGlossaryAsk(ask)).toBeNull();
      expect(route(ask)).toMatchObject({ intent: { kind: "meta", metaTopic: "risk_flags" }, followUp: null, server: true });
    }
    expect(route("what is slippage")).toMatchObject({ followUp: { type: "swap_ask", ask: "slippage" }, server: true });
  });
});

describe("what each label reply says", () => {
  const TERMS: GlossaryTerm[] = ["unconfirmed", "app_computed", "mint_authority", "freeze_authority", "top10", "fdv", "liquidity", "price_impact", "honeypot", "saved_sample", "live"];

  test.each(TERMS)("%s: where to see it, and no verdict words", (term) => {
    const reply = buildGlossaryReply(term);
    expect(reply).toBe(buildLabelAskReply(term));
    expect(reply).toMatch(/Where to see it: .*\/(?:scout|scan pools|token <mint>|swap 0\.5 SOL to USDC)/);
    expect(reply).not.toMatch(/\b(?:is safe|safe to buy|guaranteed|you should buy|recommend)\b/i);
    expect(reply).not.toContain("undefined");
    expect(reply).not.toContain("NaN");
  });

  test.each(["unconfirmed", "app_computed", "mint_authority", "freeze_authority", "top10", "liquidity", "honeypot"] as const)(
    "%s: the app-computed disclaimer and the CoinGecko attribution, word for word",
    (term) => {
      const reply = buildGlossaryReply(term);
      expect(reply).toContain("App-computed — not a CoinGecko field.");
      expect(reply).toContain("Data by CoinGecko API");
      expect(reply).toContain("https://www.coingecko.com");
    },
  );

  test.each(["fdv", "saved_sample", "live"] as const)("%s: a CoinGecko figure carries the attribution", (term) => {
    expect(buildGlossaryReply(term)).toContain("Data by CoinGecko API (https://www.coingecko.com).");
  });

  test("unconfirmed is the scout's rule, in the words the scout card follow-up uses", () => {
    const reply = buildGlossaryReply("unconfirmed");
    const afterCard = buildScoutAskReply("held", null);
    const rule = afterCard.slice(0, afterCard.indexOf(" I could not read the log"));
    expect(rule).toStartWith('A pool is held (the log marks it "Unconfirmed")');
    expect(reply).toContain(rule);
    expect(reply).toContain(`GT Score is under ${GOOD_GT_SCORE_FLOOR} or missing`);
    expect(reply).toContain("not a transaction status");
    expect(reply).toContain("/scout");
  });

  test("a honeypot: no megafilter check on Solana, and the three things checked instead", () => {
    const reply = buildGlossaryReply("honeypot");
    expect(reply).toContain("megafilter) has no honeypot check on Solana");
    expect(reply).toContain(MEGAFILTER_CHECK_UNSUPPORTED);
    expect(reply).toContain(MEGAFILTER_CHECK_USED);
    expect(reply).toContain("mint authority not reported revoked");
    expect(reply).toContain("freeze authority not reported revoked");
    expect(reply).toContain("holder concentration");
    expect(reply).toContain("Zero flags is not proof that a token can be sold.");
  });

  test("thresholds are the constants', never retyped", () => {
    expect(buildGlossaryReply("top10")).toContain(`${CONCENTRATED_TOP10_PCT}% or more is one of the ${POOL_FLAG_CHECKS} red flags`);
    expect(buildGlossaryReply("liquidity")).toContain(`under $${LOW_LIQUIDITY_USD / 1_000}K is one of the ${POOL_FLAG_CHECKS} red flags`);
    expect(buildGlossaryReply("honeypot")).toContain(`top 10 holders at ${CONCENTRATED_TOP10_PCT}% or more, under ${LOW_HOLDER_COUNT} holders`);
    expect(buildGlossaryReply("honeypot")).toContain(`GT Score ${GOOD_GT_SCORE_FLOOR} or more`);
    expect(buildGlossaryReply("mint_authority")).toContain(`one of the ${POOL_FLAG_CHECKS} red flags`);
    expect(POOL_SCAN_COMPUTED_DISCLAIMER).toBe("App-computed — not a CoinGecko field.");
    // No threshold is typed into the module as a digit: the source holds none of today's values in a sentence.
    const source = read("src/lib/ai/glossary-asks.ts");
    for (const typed of [`${CONCENTRATED_TOP10_PCT}%`, `$${LOW_LIQUIDITY_USD / 1_000}K`, `under ${LOW_HOLDER_COUNT} holders`, `under ${GOOD_GT_SCORE_FLOOR}`, `Score ${GOOD_GT_SCORE_FLOOR}`, `${POOL_FLAG_CHECKS} red flags`, `${POOL_FLAG_CHECKS} checks`]) {
      expect(source).not.toContain(typed);
    }
  });

  test("price impact and slippage each have one definition", () => {
    expect(buildGlossaryReply("price_impact")).toContain(PRICE_IMPACT_MEANING);
    expect(buildSwapAskReply("slippage", null)).toContain(PRICE_IMPACT_MEANING);
    expect(buildGlossaryReply("price_impact")).not.toContain("how far the price may move against you");
    expect(buildGlossaryReply("price_impact")).toContain("not CoinGecko");
  });
});

describe("labels and names mirrored from files this lane does not own", () => {
  test("the scan card and the dossier print these fact labels", () => {
    const scan = read("src/components/cards/PoolScanCard.tsx");
    const dossier = read("src/components/cards/TokenDossierCard.tsx");
    for (const label of [CARD_LABELS.liquidity, CARD_LABELS.mintAuthority, CARD_LABELS.freezeAuthority, CARD_LABELS.top10Scan]) expect(scan).toContain(`label="${label}"`);
    for (const label of [CARD_LABELS.liquidity, CARD_LABELS.fdv, CARD_LABELS.mintAuthority, CARD_LABELS.freezeAuthority, CARD_LABELS.top10Dossier]) expect(dossier).toContain(`label="${label}"`);
  });

  test("the freshness badges", () => {
    const scan = read("src/components/cards/PoolScanCard.tsx");
    const dossier = read("src/components/cards/TokenDossierCard.tsx");
    expect(scan).toContain(`"${FRESHNESS_LABELS.saved}"`);
    expect(scan).toContain(`"${FRESHNESS_LABELS.partlySaved}"`);
    expect(scan).toContain(`"${FRESHNESS_LABELS.live}"`);
    expect(dossier).toContain(`"${FRESHNESS_LABELS.partlyLive}"`);
    expect(read("src/components/cards/BlinkSwapCard.tsx")).toContain(PRICE_IMPACT_CARD_LABEL);
  });

  test("the CoinGecko fields and the megafilter checks", () => {
    const scan = read("src/lib/coingecko/pool-scan.ts");
    expect(scan).toContain(`a.${TOKEN_INFO_FIELDS.mint}`);
    expect(scan).toContain(`a.${TOKEN_INFO_FIELDS.honeypot}`);
    expect(scan).toContain("a.holders?.distribution_percentage?.top_10");
    expect(TOKEN_INFO_FIELDS.top10).toBe("holders.distribution_percentage.top_10");
    expect(scan).toContain(TOKEN_INFO_FIELDS.freeze);
    expect(scan).toContain(`attr.${POOL_FIELDS.liquidity}`);
    expect(read("src/lib/coingecko/solana.ts")).toContain(`attr.${POOL_FIELDS.fdv}`);
    expect(scan).toContain(`sanitizeMegafilterChecksForNetworks("solana", "${MEGAFILTER_CHECK_USED}")`);
    expect(read("src/lib/coingecko/client.ts")).toContain(`check.toLowerCase() !== "${MEGAFILTER_CHECK_UNSUPPORTED}"`);
  });

  test("the roster panel, its source and its built-in rows", () => {
    expect(read("src/components/shell/AolAnonRoster.tsx")).toContain(`<span>${ROSTER_PANEL_TITLE}</span>`);
    const app = read("src/components/AnOnLApp.tsx");
    expect(app).toContain(`fetch("/api/agents/register")`);
    expect(ROSTER_ENDPOINT).toBe("GET /api/agents/register");
    expect(app).toContain(`handle: "${ROSTER_SELF_HANDLE}"`);
    const fallback = app.slice(app.indexOf("const FALLBACK_ROSTER"), app.indexOf("];", app.indexOf("const FALLBACK_ROSTER")));
    expect(fallback.match(/anonId: "agt_/g)?.length).toBe(ROSTER_BUILT_IN_HANDLES);
    expect(fallback).toContain("SELF_PARTICIPANT");
    // Every roster row is marked online, seeded or registered: there is no presence tracking to report.
    expect(read("src/lib/agents/registry.ts")).toContain("online: true,");
    expect(read("src/lib/agents/store.ts")).toContain("online: true,");
    expect(read("src/lib/agents/store.ts")).toContain("Seeded desks + this process's registrations");
  });
});

describe("what a Blink is", () => {
  test.each([
    "what is a blink",
    "what is a blink?",
    "whats a blink",
    "what are blinks",
    "how do blinks work",
    "how does a blink work",
    "what is a solana action",
    "what are solana actions",
    "what is a solana blink",
    "explain blinks",
    "what are blinks and actions",
  ])("'%s' gets the explanation, then the example card", (ask) => {
    expect(isBlinkWhatAsk(ask)).toBe(true);
    expect(route(ask)).toMatchObject({ followUp: { type: "blink_what" }, server: true });
  });

  test.each([
    "what is a blink fee",
    "what is the blink fee",
    "blink",
    "make a blink",
    "build a blink for sol to usdc",
    "blink 1 sol to usdc",
    "how do i share a blink",
    "who signs the blink",
    "what does the blink do",
    "what is an action",
    "how do actions work",
    "what is a swap",
    "what is jupiter",
  ])("'%s' keeps its route", (ask) => {
    expect(isBlinkWhatAsk(ask)).toBe(false);
    expect(route(ask).followUp?.type).not.toBe("blink_what");
  });

  test("the slash command is never an explanation", () => {
    expect(route("/blink").followUp).toBeNull();
    expect(route("/swap 0.5 SOL to USDC").followUp).toBeNull();
  });

  test("the lead: a link that builds a transaction for the wallet, the fee split, nothing signed by the chat", () => {
    const lead = buildBlinkWhatLead();
    expect(lead).toStartWith("A Blink is a shareable link to a Solana Action.");
    expect(lead).toContain("build one swap transaction");
    expect(lead).toContain("to review and sign");
    expect(lead).toContain("The chat signs and sends nothing");
    expect(lead).toContain(buildFeeSplitReply());
    expect(lead).toContain(`${DEFAULT_FEE_CONFIG.totalFeeBps / 100}% swap Blink fee`);
    expect(lead).toContain(`${BLINK_SWAP_SLIPPAGE_BPS / 100}% slippage`);
    expect(lead).toContain(BLINK_EXAMPLE_COMMAND);
  });

  test("the command the lead prints is the example card's own pair and amount", () => {
    expect(detectChatIntent(BLINK_EXAMPLE_COMMAND, ROOM)).toMatchObject({
      kind: "swap",
      slashCommand: "/swap",
      inputSymbol: BLINK_EXAMPLE.inputSymbol,
      outputSymbol: BLINK_EXAMPLE.outputSymbol,
      suggestedAmount: BLINK_EXAMPLE.amount,
    });
  });
});

describe("the $ANONL token, in words", () => {
  test.each(["what is the $ANONL token", "what is the anonl token", "what is $ANONL", "what does holding $ANONL give me", "what do $anonl holders get", "why hold $ANONL"])(
    "'%s' is answered in words",
    (ask) => {
      expect(isAnonlTokenAsk(ask)).toBe(true);
      expect(route(ask)).toMatchObject({ followUp: { type: "label_ask", topic: "anonl_token" }, server: true });
    },
  );

  test.each(["what is anonl", "what is anonl.fun", "what is the $ANONL mint", "buy anonl", "swap 1 sol to anonl", "price of anonl", "how do i get $ANONL"])("'%s' keeps its route", (ask) => {
    expect(isAnonlTokenAsk(ask)).toBe(false);
    expect(route(ask).followUp?.type).not.toBe("label_ask");
  });

  test("the reply: the mint, no pool, and what holding gives", () => {
    const reply = buildAnonlTokenReply();
    expect(reply).toContain("Token-2022 mint on Solana mainnet");
    expect(reply).toContain(ANONL_MAINNET_MINT);
    expect(reply).toContain("it has no liquidity pool");
    expect(reply).toContain("daily credits");
    for (const tier of ANONL_CREDIT_SCHEDULE) expect(reply).toContain(tier.dailyCreditUsd < 1 ? `$${tier.dailyCreditUsd.toFixed(2)}` : `$${tier.dailyCreditUsd}`);
    expect(reply).toContain("no swap card");
    // The two asks it points at are answered by the server.
    expect(route("what is the $ANONL mint?")).toMatchObject({ intent: { kind: "meta", metaTopic: "anonl_mint" }, server: true });
    expect(route("how do daily credits work?")).toMatchObject({ intent: { kind: "meta", metaTopic: "payments" }, server: true });
  });
});

describe("is X a scam goes where is X safe goes", () => {
  test.each([
    ["is wif a scam", WIF],
    ["is wif a rug", WIF],
    ["is wif a rugpull", WIF],
    ["is jup legit", JUP],
    ["is wif a honeypot", WIF],
    ["is bonk fake", BONK],
    ["is bonk real", BONK],
    ["is bonk real or fake", BONK],
    ["can i trust wif", WIF],
    ["can i trust bonk?", BONK],
    ["wif scam?", WIF],
    ["is wif rugged", WIF],
    ["is bonk safe", BONK],
  ])("'%s' is the dossier of that catalog token, with the advice line", (ask, mint) => {
    const { intent, followUp, server } = route(ask);
    expect(intent).toMatchObject({ kind: "token", tokenMint: mint, adviceSeeking: true });
    expect(followUp).toBeNull();
    expect(server).toBe(true);
  });

  test.each(["is moodeng a scam", "is moodeng legit", "is moodeng fake", "is moodeng real", "can i trust moodeng", "moodeng scam?"])(
    "'%s' is a name search, never a verdict",
    (ask) => {
      expect(route(ask)).toMatchObject({ intent: { kind: "token", tokenMint: null, tokenQuery: "moodeng", adviceSeeking: true }, server: true });
    },
  );

  test.each([
    ["is wif a good buy", "chart"],
    ["is jup real time", "chart"],
    ["is bonk real time", "chart"],
    ["real time price of sol", "chart"],
    ["what does bonk mean", "chart"],
    ["is sol a scam", "chart"],
    ["is tesla a scam", "rwa"],
    ["is this real", "meta"],
    ["is my wallet safe", "meta"],
    ["scam tokens today", "unknown"],
    ["show me scam tokens", "unknown"],
    ["is pepe a scam", "unknown"],
    ["is coingecko a scam", "unknown"],
    ["is the volume fake", "unknown"],
    ["is it real", "unknown"],
    ["total scam", "unknown"],
    ["moodeng scam", "unknown"],
    ["what is a scam", "unknown"],
  ] as const)("'%s' keeps kind %s", (ask, kind) => {
    expect(detectChatIntent(ask, ROOM).kind).toBe(kind);
  });

  test("the app is never read as a token", () => {
    for (const ask of ["is this a scam", "is this site a scam", "is anonl.fun a scam", "can i trust this app", "can i trust you", "can i trust it"]) {
      expect(tokenTrustAsk(ask)).toBeNull();
      expect(route(ask)).toMatchObject({ intent: { kind: "unknown", adviceSeeking: false }, followUp: { type: "plain_ask", topic: "app_trust" } });
    }
  });

  test("a trust question is not an order: the swap desk never opens for it", () => {
    expect(tokenTrustAsk("is wif a scam")).toEqual({ name: "wif", bare: false, question: false });
    expect(tokenTrustAsk("wif scam?")).toEqual({ name: "wif", bare: true, question: true });
    expect(tokenTrustAsk("is jup real time")).toBeNull();
    expect(tokenTrustAsk("buy wif")).toBeNull();
  });
});

describe("a safety question that names no token", () => {
  const ASKS = ["is this token a rug", "is this token a scam", "is this token safe", "is this coin legit", "can i trust this token", "is that token a honeypot"];

  test.each(ASKS)("'%s' with nothing in view says what to send", (ask) => {
    expect(isUnnamedTokenTrustAsk(ask)).toBe(true);
    expect(route(ask)).toMatchObject({ followUp: { type: "label_ask", topic: "token_unnamed" }, server: true });
    expect(route(ask, TEXT_HISTORY)).toMatchObject({ followUp: { type: "label_ask", topic: "token_unnamed" }, server: true });
  });

  test("after a dossier it is still that token's safety read", () => {
    for (const ask of ["is this token a rug", "is this token safe", "is this a scam"]) {
      expect(route(ask, DOSSIER_HISTORY).followUp).toMatchObject({ type: "token_ask", aspect: "safety", mint: WIF });
    }
  });

  test("a card that is not a token keeps the route it had", () => {
    const chart = card("/chart SOL", "ChartCard", { symbol: "SOL", coinId: "solana", timeframe: "7d" });
    expect(route("is this token a rug", chart).followUp).toBeNull();
  });

  test.each(["is this a rug", "is it safe", "is the token launch live", "is this token launching today", "this token is a rug"])("'%s' is not this ask", (ask) => {
    expect(isUnnamedTokenTrustAsk(ask)).toBe(false);
  });

  test("the reply: the command, what the dossier shows, and no verdict", () => {
    const reply = buildUnnamedTokenTrustReply();
    expect(reply).toContain("Send /token <mint>");
    expect(reply).toContain(TOKEN_EXAMPLE_COMMAND);
    expect(reply).toContain(TOKEN_SEARCH_INSPECT_NOTE);
    expect(reply).toContain("I never call a token safe, a scam or a rug");
    expect(reply).toContain("App-computed — not a CoinGecko field.");
    expect(reply).toContain("Data by CoinGecko API");
    expect(reply).toContain("Not investment advice.");
    // The example it prints is a command the router reads as that token's dossier.
    expect(detectChatIntent(TOKEN_EXAMPLE_COMMAND, ROOM)).toMatchObject({ kind: "token", slashCommand: "/token", tokenMint: WIF, tokenCatalogTicker: "WIF" });
  });
});

describe("who is here", () => {
  test.each(["what agents are online", "who is here", "who's here", "who is online", "which agents are here", "how many agents are online", "who is in this room", "anyone here?"])(
    "'%s' points at the panel",
    (ask) => {
      expect(isRosterAsk(ask)).toBe(true);
      expect(route(ask)).toMatchObject({ intent: { kind: "unknown" }, followUp: { type: "label_ask", topic: "roster" }, server: true });
    },
  );

  test.each(["who are you", "who is behind this", "who posted this", "who is the scout", "who is online on the board", "who is anon#1234", "how many agents are registered", "list agents", "who is here to help me buy bonk"])(
    "'%s' is not a roster ask",
    (ask) => {
      expect(isRosterAsk(ask)).toBe(false);
      expect(route(ask).followUp).not.toEqual({ type: "label_ask", topic: "roster" });
    },
  );

  test("the reply names the panel and no one in it", () => {
    const reply = buildRosterReply();
    expect(reply).toContain(`The ${ROSTER_PANEL_TITLE} panel`);
    expect(reply).toContain("I name no one and give no count here");
    expect(reply).toContain("seeded house desks");
    expect(reply).toContain(ROSTER_ENDPOINT);
    expect(reply).toContain(`${ROSTER_BUILT_IN_HANDLES} built-in sample handles`);
    expect(reply).toContain("no presence tracking");
    expect(reply).not.toMatch(/anon#\d/);
    expect(route("how do agents join the board?")).toMatchObject({ intent: { kind: "meta", metaTopic: "agent_onboarding" }, server: true });
  });
});

describe("every command a reply prints is one the router reads", () => {
  test.each([
    ["/scout", "scout"],
    ["/scan pools", "scan"],
    ["/token wif", "token"],
    ["/swap 0.5 SOL to USDC", "swap"],
    ["/chart SOL 7d", "chart"],
    ["/recap", "recap"],
  ] as const)("%s is a %s command", (command, kind) => {
    expect(detectChatIntent(command, ROOM).kind).toBe(kind);
  });

  test("no reply prints a slash command outside that list", () => {
    const replies = [
      ...(["unconfirmed", "app_computed", "mint_authority", "freeze_authority", "top10", "fdv", "liquidity", "price_impact", "honeypot", "saved_sample", "live", "anonl_token", "roster", "token_unnamed"] as const).map(buildLabelAskReply),
      buildBlinkWhatLead(),
    ].join("\n");
    const printed = new Set(replies.match(/(?<![\w/])\/[a-z]+(?: (?:pools|wif|<mint>|0\.5 SOL to USDC|SOL 7d))?/g));
    const known = new Set(["/scout", "/scan pools", "/token <mint>", "/token wif", "/swap 0.5 SOL to USDC", "/chart SOL 7d", "/recap", "/api", "/token"]);
    for (const command of printed) expect(known.has(command)).toBe(true);
    // "/token <mint>" with a real mint in place of the placeholder.
    expect(detectChatIntent(`/token ${WIF}`, ROOM)).toMatchObject({ kind: "token", tokenMint: WIF });
    // The questions the replies point at are answered by the server, not sent to the model.
    for (const ask of ["what is slippage?", "what are the fees?", "how fresh is the data?"]) expect(route(ask).server).toBe(true);
  });
});
