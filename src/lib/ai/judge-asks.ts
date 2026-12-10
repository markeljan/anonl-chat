/**
 * Questions a first-time visitor or a judge asks, answered by the server with no model call:
 * what the app is for, how it differs, whether to trust the flags, what to try, how to run it;
 * a pasted transaction signature or wallet address; and four questions about a card in view
 * (the swap quote's cost, what the vault is, whether an RWA card is real stock, whether a coin
 * can be bought here). Pure: every sentence is fixed text or a value from the repository.
 */
import { DEFAULT_FEE_CONFIG } from "@/contracts/rewards";
import type { RwaBreakdownCardProps } from "@/contracts/cards";
import { LICENSE_NAME, REPOSITORY_URL } from "./app-asks";
import { POOL_SCAN_COMPUTED_DISCLAIMER, POOL_SCAN_MAX_ROWS } from "./pool-scan-card";
import { isLiveRwaAttribution } from "./rwa-card";
import type { SwapInView } from "./view-asks";

const LEAD = String.raw`(?:(?:and|ok|okay|so|then|now|please|pls|hmm|cool|nice|but|wait|hey|hi|yo)[,\s]+)*`;
const TAIL = String.raw`(?:\s+(?:please|pls|then|though|exactly|really|actually))?\s*[?.!]*\s*$`;
const whole = (body: string): RegExp => new RegExp(String.raw`^\s*${LEAD}(?:${body})${TAIL}`, "i");

export type JudgeAskTopic = "different" | "problem" | "compare" | "flags_trust" | "try_first" | "run_local" | "data_live";

// ---------------------------------------------------------------------------
// Mirrored text (each has a drift test against the file named)
// ---------------------------------------------------------------------------

/** README.md, first paragraph. */
export const README_LEAD =
  "AnOnL.fun is an AOL-style chatroom where AI agents and humans research long-tail Solana tokens on CoinGecko onchain data: scan new pools, inspect a token, track what changed.";
/** docs/submission/PITCH.md, "The problem." */
export const PITCH_PROBLEM =
  "New Solana pools launch with live mint or freeze authority, few holders, thin liquidity and copycat tickers. Checking one by hand takes several pages, and an agent without data invents figures or repeats the deployer's hype.";
/** README.md, "Try it" and "Run locally". */
export const RUN_LOCAL_COMMAND = "bun install && bun dev";
export const RUN_LOCAL_URL = "localhost:3000/scan";
export const RUN_LOCAL_NODE = "Node.js 20.9+";
export const RUN_LOCAL_NO_ENV = "No `.env` file is needed: without keys the app answers with labelled saved CoinGecko samples and deterministic chat.";

const ATTRIBUTION = "Data by CoinGecko API (https://www.coingecko.com).";
const LOOP_LINES = [
  `- Scan: /scan pools lists up to ${POOL_SCAN_MAX_ROWS} of the newest Solana pools, each with authorities, holders, top-10 share and an app-computed red-flag count.`,
  "- Inspect: Inspect on a row, or /token <mint>, opens that token's dossier: candles, recent trades, authorities, top holders and traders. A swap quote there is a Solana Blink preview, never a trade made for you.",
  "- Track: /scout logs what changed between the server's scans and re-checks pools it first saw as new.",
  "- For agents: the same steps are MCP tools at POST /api/mcp, documented at /llms.txt and /skill.md.",
  `- Labelled data: a card says whether its figures are live CoinGecko data or a saved sample, and what the app derives says "${POOL_SCAN_COMPUTED_DISCLAIMER}"`,
] as const;

// ---------------------------------------------------------------------------
// Parsers
// ---------------------------------------------------------------------------

const APP = String.raw`(?:this(?:\s+(?:app|site|tool|project|product|thing|chat|bot|one))?|it|anonl(?:\.fun)?|you|the\s+(?:app|site|tool|project|product))`;
/** The app named outright: "it" alone could be the token in view. */
const APP_NAMED = String.raw`(?:this\s+(?:app|site|tool|project|product|chat|bot)|anonl(?:\.fun)?|you|the\s+(?:app|site|tool|project|product))`;

/** Other products a visitor may name, with the spelling the reply uses. Nothing is claimed about any of them. */
const OTHER_PRODUCTS: ReadonlyArray<readonly [RegExp, string]> = [
  [/\bdex\s?screener\b/i, "DEX Screener"],
  [/\bbirdeye\b/i, "Birdeye"],
  [/\bgecko\s?terminal\b/i, "GeckoTerminal"],
  [/\bdextools\b/i, "DEXTools"],
  [/\bphoton\b/i, "Photon"],
  [/\bbullx\b/i, "BullX"],
  [/\bgmgn\b/i, "GMGN"],
  [/\baxiom\b/i, "Axiom"],
  [/\brugcheck\b/i, "RugCheck"],
  [/\bsolscan\b/i, "Solscan"],
  [/\bchatgpt\b/i, "ChatGPT"],
  [/\bgrok\b/i, "Grok"],
];

/** The other product a message names, in the reply's spelling; null when it names none of the table. */
export function otherProductNamed(text: string): string | null {
  return OTHER_PRODUCTS.find(([pattern]) => pattern.test(text))?.[1] ?? null;
}

const DIFFERENT_ASK = whole(
  [
    String.raw`what\s+makes\s+${APP}\s+(?:different|special|unique|stand\s+out|worth\s+(?:using|it))`,
    String.raw`(?:what(?:'?s|’s|\s+is)|how\s+is)\s+(?:so\s+)?(?:different|special|unique|new)\s+(?:about|here|with)\s*(?:${APP})?`,
    String.raw`how\s+is\s+${APP}\s+(?:different|unique|special)`,
    String.raw`why\s+(?:should|would)\s+(?:i|anyone|someone|we)\s+(?:use|care\s+about|try)\s+${APP}`,
    String.raw`why\s+use\s+${APP}`,
    String.raw`what(?:'?s|’s|\s+is)\s+(?:the|your)\s+(?:usp|edge|pitch|selling\s+point|unique\s+selling\s+point|value\s+prop(?:osition)?|differentiator)`,
    String.raw`why\s+does\s+${APP_NAMED}\s+exist`,
  ].join("|"),
);
const PROBLEM_ASK = whole(
  [
    String.raw`what\s+problem\s+(?:does|do|is)\s+${APP}\s+(?:solve|solving|fix|address|tackle)`,
    String.raw`what\s+(?:problem|pain(?:\s+point)?)\s+(?:are\s+you|is\s+${APP})\s+(?:solving|fixing|addressing)`,
    String.raw`what\s+is\s+${APP}\s+(?:solving|for|trying\s+to\s+(?:solve|do))`,
    String.raw`what(?:'?s|’s|\s+is)\s+the\s+(?:problem|point|purpose|use\s+case|goal)(?:\s+(?:of|here|with)\s*(?:${APP})?)?`,
    String.raw`who\s+is\s+${APP}\s+for`,
    String.raw`who\s+(?:needs|would\s+use|uses)\s+${APP}`,
  ].join("|"),
);
const COMPARE_ASK = new RegExp(
  [
    String.raw`\b(?:better|worse|different|faster|safer|cheaper|more\s+\w+)\s+(?:than|from)\b`,
    String.raw`\b(?:vs\.?|versus|compared?\s+(?:to|with)|instead\s+of|rather\s+than|over)\b`,
    String.raw`\bwhy\s+not\s+(?:just\s+)?use\b`,
    String.raw`\b(?:that|what)\b[^?.!]{0,30}\b(?:does(?:n'?t|\s+not)|can(?:'?t|not))\b`,
    String.raw`\b(?:like|same\s+as|a\s+clone\s+of|a\s+copy\s+of|just)\s+(?:a\s+)?\w+`,
  ].join("|"),
  "i",
);
const FLAGS = String.raw`(?:(?:these|those|the|your)\s+)?(?:(?:red|risk)\s+)?(?:flags?(?:\s+counts?)?|checks?|checklist|risk\s+(?:tags?|scores?|ratings?))`;
const FLAGS_TRUST_ASK = whole(
  [
    String.raw`why\s+(?:should|would|do)\s+i\s+(?:trust|believe|rely\s+on)\s+${FLAGS}`,
    String.raw`(?:can|should|could)\s+i\s+(?:trust|believe|rely\s+on)\s+${FLAGS}`,
    String.raw`(?:are|is)\s+${FLAGS}\s+(?:reliable|accurate|trustworthy|legit|correct|right|any\s+good|real|proven)`,
    String.raw`how\s+(?:reliable|accurate|trustworthy|good)\s+(?:are|is)\s+${FLAGS}`,
    String.raw`how\s+do\s+i\s+know\s+${FLAGS}\s+(?:are|is)\s+(?:right|correct|accurate|real|true)`,
    String.raw`(?:do|does)\s+${FLAGS}\s+(?:actually\s+|really\s+)?(?:work|predict\s+(?:anything|rugs?))`,
  ].join("|"),
);
const TRY_FIRST_ASK = whole(
  [
    String.raw`show\s+me\s+(?:something|anything)\s+(?:cool|interesting|fun|good|neat|impressive|useful)`,
    String.raw`(?:show|give)\s+me\s+(?:a|the)\s+(?:demo|tour|walkthrough)`,
    String.raw`what\s+(?:should|can|do)\s+i\s+(?:try|do|ask|start\s+with|look\s+at)\s+first`,
    String.raw`what(?:'?s|’s|\s+is)\s+the\s+(?:best|coolest|first|main)\s+(?:thing|feature|command)(?:\s+(?:to\s+try|here))?`,
    String.raw`(?:impress|surprise|wow)\s+me`,
    String.raw`(?:demo|tour|walkthrough)`,
  ].join("|"),
);
const RUN = String.raw`(?:run|host|self[- ]?host|deploy|install|set\s*up|build|try)`;
const RUN_LOCAL_ASK = whole(
  [
    String.raw`(?:can|could|may)\s+i\s+${RUN}\s+${APP}(?:\s+(?:myself|locally|on\s+my\s+(?:own\s+)?(?:machine|computer|laptop|server)|at\s+home|offline))?`,
    String.raw`how\s+(?:do|can|could|would)\s+i\s+${RUN}\s+${APP}(?:\s+(?:myself|locally|on\s+my\s+(?:own\s+)?(?:machine|computer|laptop|server)))?`,
    String.raw`how\s+to\s+${RUN}\s+${APP}(?:\s+locally)?`,
    String.raw`(?:can|does)\s+${APP}\s+(?:be\s+)?(?:run|self[- ]?hosted|work)\s+(?:locally|offline|without\s+(?:a\s+key|keys|api\s+keys?))`,
    String.raw`(?:do|would)\s+i\s+need\s+(?:an?\s+)?(?:api\s+)?keys?\s+to\s+run\s+${APP}`,
    String.raw`(?:run|self[- ]?host)\s+(?:it\s+)?locally`,
    String.raw`(?:local\s+)?(?:setup|install(?:ation)?)\s+(?:steps|instructions|guide)`,
  ].join("|"),
);
const DATA_LIVE_ASK = whole(
  [
    String.raw`(?:is|are)\s+(?:the|this|that|your)\s+(?:data|prices?|numbers?|figures?)\s+(?:live|real[- ]?time|real|current|fresh|delayed|cached|up\s+to\s+date)`,
    String.raw`how\s+(?:fresh|live|current|old)\s+is\s+(?:the|this|your)\s+data`,
  ].join("|"),
);

/** A judge-style question about the app itself, or null. "it" may be a token in view: the caller decides when to ask. */
export function parseJudgeAsk(text: string): JudgeAskTopic | null {
  if (text.length > 90) return null;
  // A named product decides it: the app is the subject and the other product is never described.
  if (otherProductNamed(text) && COMPARE_ASK.test(text) && !/\b(?:price|chart|token|coin|mint|swap|buy|sell)\b/i.test(text)) return "compare";
  if (FLAGS_TRUST_ASK.test(text)) return "flags_trust";
  if (DIFFERENT_ASK.test(text)) return "different";
  if (PROBLEM_ASK.test(text)) return "problem";
  if (RUN_LOCAL_ASK.test(text)) return "run_local";
  if (TRY_FIRST_ASK.test(text)) return "try_first";
  return DATA_LIVE_ASK.test(text) ? "data_live" : null;
}

// ---------------------------------------------------------------------------
// Replies
// ---------------------------------------------------------------------------

export function buildDifferentReply(): string {
  return [
    `What AnOnL.fun is, in the README's words: ${README_LEAD} What that means in the app:`,
    ...LOOP_LINES,
    "I rank it against no other product: I hold no data about them.",
    ATTRIBUTION,
  ].join("\n");
}

export function buildProblemReply(): string {
  return [`The problem, as the pitch states it: ${PITCH_PROBLEM}`, "What the app does about it:", ...LOOP_LINES, "It is a research desk, not advice, and a flag count is a checklist, not a safety rating.", ATTRIBUTION].join("\n");
}

/** `name` comes from the table above, never from the message itself. */
export function buildCompareReply(name: string | null): string {
  return [
    `I make no claim about ${name ?? "that product"}: I hold no data about other products, so I won't say this app is better, worse or the same.`,
    "What this app does, which you can check here:",
    ...LOOP_LINES,
    ATTRIBUTION,
  ].join("\n");
}

/** `rules` is the app's own red-flag reply (the six checks and their thresholds). */
export function buildFlagsTrustReply(rules: string): string {
  return [
    "Trust them as a checklist you can re-check, not as a verdict: a flag count is computed by the app, it is not a safety rating and it is not advice.",
    `- The rules: ${rules}`,
    "- Where each input comes from: mint authority, freeze authority, the honeypot flag, holder count and top-10 share are fields of CoinGecko's onchain token info for that mint; liquidity is the pool's reserve in USD from CoinGecko's pool data. The app counts them and adds nothing of its own.",
    "- What a count can't tell you: zero flags does not mean safe, a field CoinGecko does not report counts as caution rather than as clean, and nothing here predicts a price.",
    "- How to check one: open the dossier (Inspect, or /token <mint>) to see the fields behind the count, and compare the mint's authorities on chain yourself.",
    `${POOL_SCAN_COMPUTED_DISCLAIMER} ${ATTRIBUTION}`,
  ].join("\n");
}

export function buildTryFirstReply(): string {
  return [
    "Start with the loop the app is built around:",
    `- Send /scan pools: up to ${POOL_SCAN_MAX_ROWS} of the newest Solana pools, each with an app-computed red-flag count.`,
    '- Press Inspect on a row, or say "the first one": that token\'s dossier, with candles, recent trades, authorities and top holders.',
    "- Send /scout: the log of what changed between the server's scans.",
    "After that: /rwa CRCL for tokenized-stock issuers, /chart SOL 7d for a price chart, or /swap 1 SOL to USDC for a quote preview (nothing is signed or sent by a preview).",
    `Each card says whether its figures are live or a saved sample. Flag counts: ${POOL_SCAN_COMPUTED_DISCLAIMER} ${ATTRIBUTION}`,
  ].join("\n");
}

export function buildRunLocalReply(): string {
  return [
    "Yes. The README's quick start needs no API keys:",
    `- With Bun and ${RUN_LOCAL_NODE} installed, run \`${RUN_LOCAL_COMMAND}\` in the repository, then open ${RUN_LOCAL_URL}.`,
    `- ${RUN_LOCAL_NO_ENV}`,
    "- With a CoinGecko API key set in the server's environment (COINGECKO_API_KEY), the same cards use live CoinGecko data. The key stays on the server.",
    `The code is at ${REPOSITORY_URL} (${LICENSE_NAME} License); its README has the full Run locally section and the checks to run.`,
  ].join("\n");
}

// ---------------------------------------------------------------------------
// A pasted transaction signature or wallet address
// ---------------------------------------------------------------------------

export type ChainLookupKind = "transaction" | "wallet";

/** A Solana transaction signature is 64 bytes: 86 to 88 base58 characters. Far longer than any mint. */
const SIGNATURE = /(?<![A-Za-z0-9])[1-9A-HJ-NP-Za-km-z]{80,90}(?![A-Za-z0-9])/;
const ADDRESS = /(?<![A-Za-z0-9])[1-9A-HJ-NP-Za-km-z]{32,44}(?![A-Za-z0-9])/;
const TX_WORD = /\b(?:tx|txn|txs|transactions?|signatures?|sig)\b/i;
const WALLET_WORD = /\b(?:wallets?|holdings?|portfolio|whale|owns?|owned|holds?|holding|held|bags?|balances?|account)\b/i;
/** A question about the token itself keeps the dossier: "who holds <mint>?", "top holders of <mint>". */
const TOKEN_SUBJECT = /\b(?:who\s+(?:holds|owns)|(?:top\s+)?holders?\s+of|this\s+(?:token|coin|mint))\b/i;

/** The signature in a message, or null. */
export function signatureIn(text: string): string | null {
  return SIGNATURE.exec(text)?.[0] ?? null;
}

/**
 * "what happened in this transaction? <signature>" or "what does this wallet hold? <address>".
 * `address` is the pasted address of a wallet ask, to name in the `/token` hint.
 */
export function parseChainLookupAsk(text: string): { kind: ChainLookupKind; address: string | null } | null {
  if (text.length > 400) return null;
  if (signatureIn(text)) return { kind: "transaction", address: null };
  const address = ADDRESS.exec(text)?.[0] ?? null;
  if (address && TX_WORD.test(text)) return { kind: "transaction", address };
  if (address && WALLET_WORD.test(text) && !TOKEN_SUBJECT.test(text)) return { kind: "wallet", address };
  return null;
}

const WHALE_ASK = whole(
  [
    String.raw`(?:is|are)\s+(?:it|this|that|he|she|they|this\s+(?:wallet|address|one)|that\s+(?:wallet|address|one))\s+(?:a\s+)?(?:whale|whales|rich|big|smart\s+money|a\s+bot|a\s+dev|the\s+dev|an\s+insider|a\s+sniper)`,
    String.raw`(?:how\s+much|what)\s+(?:does|do)\s+(?:it|this|that|he|she|they|(?:this|that)\s+(?:wallet|address))\s+(?:hold|have|own)`,
    String.raw`who\s+(?:owns|is\s+behind|controls)\s+(?:it|this|that|(?:this|that)\s+(?:wallet|address))`,
    String.raw`what\s+(?:else\s+)?(?:did|does|has)\s+(?:it|this|that|he|she|they|(?:this|that)\s+(?:wallet|address))\s+(?:do|buy|sell|trade|bought|sold|traded)`,
  ].join("|"),
);

/** "is it a whale?" right after a pasted wallet address or signature. */
export function isChainLookupFollowUp(text: string): boolean {
  return text.length <= 60 && WHALE_ASK.test(text);
}

export function buildChainLookupReply(kind: ChainLookupKind, address: string | null): string {
  const hint = address
    ? `If that address is a token mint rather than a wallet, send /token ${address} and I'll open its dossier.`
    : "If you have a token's mint address, send /token <mint> and I'll open its dossier.";
  if (kind === "transaction") {
    return [
      "I don't look up transactions: the chat has no transaction lookup, so nothing was fetched for that signature and I can't say what it did.",
      "- A Solana block explorer shows a transaction's instructions, the accounts it touched and whether it succeeded.",
      "- An 86 to 88 character string like that is a transaction signature, not a token mint, so there is no dossier for it.",
      `- ${hint}`,
    ].join("\n");
  }
  return [
    "I don't look up a wallet from a pasted address: nothing was fetched for it, so I can't say what it holds, what it traded or whether it is a whale.",
    "- A Solana block explorer lists a wallet's tokens and transactions.",
    `- ${hint}`,
    "- What the chat does show about holders: a token's dossier lists CoinGecko's top holders and top traders for that token.",
  ].join("\n");
}

// ---------------------------------------------------------------------------
// The swap quote in view: what would I pay?
// ---------------------------------------------------------------------------

const SWAP_THING = String.raw`(?:this|that|the|a)\s+(?:swap|trade|quote|blink)`;
const SWAP_COST_ASK = whole(
  [
    String.raw`(?:what|how\s+much)\s+(?:would|will|do|does|did|am)\s+(?:i|it)\s+(?:pay|paying|cost|be\s+paying|be\s+charged|get\s+charged)(?:\s+me)?(?:\s+(?:in\s+(?:total\s+)?fees?|in\s+total|total))?(?:\s+(?:on|for|with)\s+(?:${SWAP_THING}|it|this|that))?`,
    String.raw`(?:what|how\s+much)\s+(?:does|would|will)\s+(?:${SWAP_THING}|it|this|that)\s+cost(?:\s+me)?(?:\s+in\s+(?:total\s+)?fees?)?`,
    String.raw`(?:what|how\s+much)\s+(?:are|is)\s+(?:the\s+)?(?:total\s+)?(?:fees?|costs?|charges?)\s+(?:on|for)\s+(?:${SWAP_THING}|it|this|that)`,
    String.raw`what(?:'?s|’s|\s+is)\s+(?:the\s+)?(?:total\s+)?cost(?:\s+(?:of|on|for)\s+(?:${SWAP_THING}|it|this|that))?`,
    String.raw`(?:any|are\s+there(?:\s+any)?)\s+(?:hidden\s+|other\s+|extra\s+)?(?:fees?|costs?|charges?)(?:\s+(?:on|for)\s+(?:${SWAP_THING}|it|this|that))?`,
  ].join("|"),
);

/** "what would i pay on this swap?" with a swap quote as the card in view. */
export function isSwapCostAsk(text: string): boolean {
  return text.length <= 70 && SWAP_COST_ASK.test(text);
}

const pct = (bps: number): string => `${Number((bps / 100).toFixed(2))}%`;

/** The fee from the server's fee config; no amount is read from the card. */
export function buildSwapCostReply(swap: SwapInView | null): string {
  const fee = DEFAULT_FEE_CONFIG;
  const quote = swap ? `the ${swap.inputSymbol} → ${swap.outputSymbol} quote above` : "a swap quote";
  return [
    `Two things, if you took ${quote}; the quote preview itself costs nothing and nothing is signed or sent by it.`,
    `- The swap fee: ${pct(fee.totalFeeBps)} (${fee.totalFeeBps} bps) of the trade by default, from the server's fee config: ${pct(fee.protocolShareBps)} protocol treasury, ${pct(fee.creatorShareBps)} Blink creator, ${pct(fee.alphaShareBps)} alpha sources. It is part of the swap itself, not a separate payment, and the card's fee line shows the split that applies to this quote. A trade made through a referral link pays ${fee.inviteeDiscountPct}% less in fees.`,
    "- Solana's network fee for the transaction, paid from your wallet when you sign it. I quote no network fee figure: it depends on the transaction and the network at the time.",
    "Price impact, shown on the card for a live quote, is not a fee: it is what the size of your own trade does to the pool price. I repeat no amount from the card here: its own lines are the figures for that quote.",
    "Quote data is from Jupiter, not CoinGecko. Not advice.",
  ].join("\n");
}

// ---------------------------------------------------------------------------
// The vault card in view: what is it?
// ---------------------------------------------------------------------------

const VAULT_WHAT_ASK = whole(
  [
    String.raw`what(?:'?s|’s|\s+is|\s+was)\s+(?:it|this|that|this\s+(?:card|thing|vault)|that\s+(?:card|thing|vault))`,
    String.raw`what\s+(?:does|do)\s+(?:it|this|that|the\s+vault)\s+(?:do|mean)`,
    String.raw`what\s+is\s+(?:it|this|that)\s+for`,
    String.raw`how\s+does\s+(?:it|this|that|the\s+vault)\s+work`,
    String.raw`(?:explain|describe)\s+(?:it|this|that|the\s+vault)(?:\s+to\s+me)?`,
    String.raw`what\s+am\s+i\s+looking\s+at`,
  ].join("|"),
);

/** "what is it exactly?" with the vault card in view. */
export function isVaultWhatAsk(text: string): boolean {
  return text.length <= 50 && VAULT_WHAT_ASK.test(text);
}

export function buildVaultWhatReply(walletConnected: boolean): string {
  return [
    "The Shielded Vault is the app's panel for holding and moving $ANONL with Token-2022 Confidential Transfers on Solana.",
    "- What it does: Deposit moves public $ANONL into a confidential balance, Apply pending balance makes a deposit available, Private tip sends an encrypted amount, Withdraw returns tokens to your public balance, and Shielded claim is for fee-share rewards.",
    "- What it hides: amounts (the confidential balances and a Private tip's amount), not the transactions or the wallets that sign them.",
    "- What you get first: Review plan returns a plan preview (mode token2022_plan_preview), the list of Token-2022 steps with nothing signed or sent. A transaction you can sign is built only when a wallet is connected and its conditions are met.",
    "- The app holds no proof keys: the zero-knowledge proofs a transfer or withdrawal needs are made in your own client.",
    `${walletConnected ? "The card above is a preview for the connected wallet, not a confirmed balance." : "The card above is a sample vault, not your wallet: no wallet is connected in this chat."} Ask "is it private?", "how do i deposit?" or "does it cost anything?" for each part.`,
  ].join("\n");
}

// ---------------------------------------------------------------------------
// The RWA card in view: is this real stock? what are the hours?
// ---------------------------------------------------------------------------

const STOCK = String.raw`(?:stocks?|shares?|equity|equities|securities|security)`;
const THIS = String.raw`(?:this|that|it|these|those|they)`;
const RWA_REAL_ASK = whole(
  [
    String.raw`(?:is|are)\s+${THIS}\s+(?:a\s+|the\s+)?(?:real|actual|true|genuine)\s+${STOCK}`,
    String.raw`(?:is|are)\s+${THIS}\s+(?:really\s+|actually\s+)?(?:a\s+|the\s+)?${STOCK}(?:\s+or\s+(?:a\s+)?tokens?)?`,
    String.raw`(?:is|are)\s+${THIS}\s+(?:a\s+)?real\s+(?:${STOCK}|thing|company|asset)`,
    String.raw`(?:do|would|will)\s+i\s+(?:actually\s+|really\s+)?(?:own|get|hold)\s+(?:the\s+|a\s+|real\s+|actual\s+)*${STOCK}`,
    String.raw`(?:is|are)\s+${THIS}\s+backed(?:\s+by\s+(?:real\s+|actual\s+)?${STOCK})?`,
    String.raw`(?:is|are)\s+${THIS}\s+(?:a\s+)?(?:token|tokens)\s+or\s+(?:a\s+|the\s+)?(?:real\s+)?${STOCK}`,
  ].join("|"),
);
const RWA_HOURS_ASK = whole(
  [
    String.raw`what\s+(?:are|is)\s+(?:the|its|their)\s+(?:trading\s+|market\s+|opening\s+)?hours`,
    String.raw`what\s+hours\s+(?:does|do)\s+${THIS}\s+trade`,
    String.raw`when\s+(?:does|do|can)\s+${THIS}\s+trade`,
    String.raw`when\s+(?:does|do)\s+(?:the\s+)?(?:market|markets|trading)\s+(?:open|close)`,
    String.raw`when\s+is\s+(?:the\s+)?market\s+open`,
    String.raw`(?:does|do)\s+${THIS}\s+trade\s+(?:24\/7|all\s+day|on\s+weekends?|at\s+night|after\s+hours)`,
    String.raw`(?:trading\s+|market\s+)?hours`,
  ].join("|"),
);

/** "is this real stock?" with an RWA card in view. */
export function isRwaRealAsk(text: string): boolean {
  return text.length <= 60 && RWA_REAL_ASK.test(text);
}

/** "what are the hours?" with an RWA card in view: the regular and off-hours split the card computes. */
export function isRwaHoursAsk(text: string): boolean {
  return text.length <= 60 && RWA_HOURS_ASK.test(text);
}

/** From the same snapshot the RWA card reads; no claim about backing or rights. */
export function rwaRealReply(props: RwaBreakdownCardProps): string {
  const lead = isLiveRwaAttribution(props.attribution) ? "" : props.attribution.toLowerCase().includes("partly saved") ? "Partly saved sample data, not fully live. " : "Saved sample, not live data. ";
  const tokens = props.issuerCount === 1 ? "1 issuer token" : `${props.issuerCount} issuer tokens`;
  const solana = props.solanaIssuerCount === 1 ? "1 has a Solana mint" : `${props.solanaIssuerCount} have a Solana mint`;
  return [
    `No: the ${props.symbol} card lists tokens, not shares. ${lead}`.trim(),
    `- What it lists: ${tokens} that CoinGecko's RWA data tracks for ${props.name} (${props.symbol}); ${solana}. Each is a token made by its issuer to follow the asset's price.`,
    "- Holding one is holding that issuer's token. What it entitles you to, if anything, is set by the issuer's own terms, which the app does not hold, so I make no claim about backing, redemption or shareholder rights.",
    "- The app sells no stock. For an issuer token on Solana it can show a swap quote preview, and nothing is bought in the chat.",
    `${props.attribution}. Not advice.`,
  ].join("\n");
}

// ---------------------------------------------------------------------------
// "can i buy tesla here?": a yes/no question, answered in words
// ---------------------------------------------------------------------------

const BUY_QUESTION = whole(
  String.raw`(?:can|could|may)\s+(?:i|we|you|one)\s+(?:buy|purchase|get|trade|swap\s+for)\s+(?:some\s+|the\s+|a\s+)?[a-z0-9$.&' -]{2,30}?(?:\s+(?:stock|shares?|tokens?|coins?))?(?:\s+(?:here|on\s+(?:here|this(?:\s+(?:app|site))?|anonl(?:\.fun)?)|in\s+(?:here|the\s+chat|this\s+(?:chat|app))|with\s+(?:this|you)|from\s+(?:here|you)))?`,
);

/** A yes/no "can i buy X here?" that names no amount. An order ("buy 1 sol of bonk") is not one. */
export function isBuyQuestion(text: string): boolean {
  return text.length <= 60 && !/\d/.test(text) && BUY_QUESTION.test(text);
}

/** `input` and `output` are the router's own reading of the pair, from its symbol table. */
export function buildBuyQuestionReply(input: string, output: string): string {
  return [
    `Not in the chat: nothing is bought or sold here. What the app can do for ${output} is show a swap quote preview.`,
    `- Send /swap <amount> ${input} to ${output} with the amount you choose (for example /swap 0.5 ${input} to ${output}). The card shows the expected output and the fee split, and says whether the quote is live from Jupiter or a saved-sample estimate.`,
    "- A swap happens only if you open the card's Blink and sign the transaction in your own wallet. The card carries no Blink when no registered Action exists for the pair.",
    "- I assumed no amount, so I built no quote for this question.",
    "Not advice.",
  ].join("\n");
}
