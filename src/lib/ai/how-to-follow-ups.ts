/**
 * Asks and replies for how-to follow-ups the server answers alone: "how do I claim?" after the
 * vault card, "how do I unlock it?" after a Raw Bin drop, "share it" after the recap card,
 * "which is safer?" after a compare chart, referrals, a misspelt slash command.
 *
 * Pure and client-safe. Every figure comes from the fee config, the credit schedule or a constant
 * mirrored from the file that owns it (how-to-follow-ups.test.ts reads those files and fails if
 * one moves). Nothing is read from the conversation.
 */
import type { RwaBreakdownCardProps } from "@/contracts/cards";
import { ANONL_CREDIT_SCHEDULE, DEFAULT_FEE_CONFIG } from "@/contracts/rewards";
import { formatCompactUsd } from "@/lib/agents/scout-text";
import { ANONL_HAS_LIQUIDITY_POOL } from "@/lib/solana/anonl-token";
import { buildBinUnlockPriceReply } from "./free-text-rules";
import { POOL_SCAN_COMPUTED_DISCLAIMER } from "./pool-scan-card";
import { isLiveRwaAttribution } from "./rwa-card";
import { TRADERS_NOT_COVERED_TEXT, type TokenDossierCardProps } from "./token-dossier-card";

export type FeatureHelpTopic =
  | "vault_claim"
  | "vault_cost"
  | "launch_cost"
  | "anonl_get"
  | "bin_unlock"
  | "bin_cost"
  | "recap_share";

const LEAD = String.raw`(?:(?:and|ok|okay|so|then|now|please|pls|hmm|cool|nice|but|wait)[,\s]+)*`;
const TAIL = String.raw`(?:\s+(?:please|pls|then|instead|too|here|now))?\s*[?.!]*\s*$`;
const whole = (body: string) => new RegExp(String.raw`^\s*${LEAD}(?:${body})${TAIL}`, "i");
const IT = String.raw`(?:it|this|that|them|those|these|(?:this|that)\s+one)`;

/** "how do I claim?", "can I claim them?", "claim my rewards": an ask that names only claiming. */
const CLAIM_ASK = whole(
  [
    String.raw`(?:how|where|when)\s+(?:do|can|could|would|should)\s+(?:i|we|you)\s+claim(?:\s+(?:${IT}|(?:my|the|these|those)\s+(?:rewards?|tokens?|balance|credits?|fees?)))?`,
    String.raw`(?:can|could|may)\s+i\s+claim(?:\s+(?:${IT}|(?:my|the)\s+(?:rewards?|tokens?|balance)))?`,
    String.raw`how\s+(?:does|do)\s+(?:the\s+|a\s+)?(?:shielded\s+)?claim(?:s|ing)?\s+work`,
    String.raw`how\s+to\s+claim(?:\s+(?:${IT}|(?:my|the)\s+rewards?))?`,
    String.raw`claim(?:\s+(?:${IT}|(?:my|the)\s+(?:rewards?|tokens?|balance)))?`,
  ].join("|"),
);

export function isClaimAsk(text: string): boolean {
  return text.length <= 80 && CLAIM_ASK.test(text);
}

/** "what does it cost to launch?", "is the vault free?": a price word in a question. */
const COST_WORD_ASK =
  /\b(?:how\s+much|what(?:'s|’s|\s+(?:is|are|does|do|will|would))|is|are|does|do|will|any)\b[^?.!]{0,60}\b(?:cost|costs|price|priced|fee|fees|free|charge|charged|charges|pay)\b/i;

export function isCostWordAsk(text: string): boolean {
  return text.length <= 120 && COST_WORD_ASK.test(text);
}

/** "how do I unlock it?", "open it", "can I read it?": an ask to open the drop on the card above. */
const UNLOCK_ASK = whole(
  [
    String.raw`(?:how|where)\s+(?:do|can|could|would|should)\s+(?:i|we|you)\s+(?:unlock|open|read|decrypt|see|view|access)(?:\s+(?:${IT}|the\s+(?:drop|payload|content|file|bin)))?`,
    String.raw`(?:can|could|may)\s+i\s+(?:unlock|open|read|decrypt|see|view)(?:\s+(?:${IT}|the\s+(?:drop|payload|content)))?`,
    String.raw`how\s+to\s+(?:unlock|open|read|decrypt)(?:\s+(?:${IT}|the\s+drop))?`,
    String.raw`(?:unlock|decrypt)(?:\s+(?:${IT}|the\s+(?:drop|payload)))?`,
    String.raw`(?:open|read)\s+(?:${IT}|the\s+(?:drop|payload))`,
    String.raw`how\s+does\s+(?:the\s+)?unlock(?:ing)?\s+work`,
  ].join("|"),
);

export function isUnlockAsk(text: string): boolean {
  return text.length <= 80 && UNLOCK_ASK.test(text);
}

const SHARE_ASK = whole(
  [
    String.raw`(?:(?:how|where)\s+(?:do|can|could)\s+i\s+|(?:can|could)\s+(?:i|you)\s+)?(?:share|post|tweet|export|download|save|send|copy|screenshot)(?:\s+(?:${IT}|the\s+(?:recap|card|trade|receipt|link)))?(?:\s+(?:to|on|with)\s+[a-z ]{1,20})?`,
    String.raw`(?:is\s+there|where(?:'s|’s|\s+is))\s+(?:a\s+|the\s+)?share\s+(?:button|link)`,
  ].join("|"),
);

/** "share it", "can I post this?", "copy the link": an ask to pass the recap card on. */
export function isShareAsk(text: string): boolean {
  return text.length <= 80 && SHARE_ASK.test(text);
}

const GET_SOME_ASK = whole(
  [
    String.raw`(?:how|where)\s+(?:do|can|could|would|should)\s+(?:i|we|you|one)\s+(?:get|buy|acquire|earn|find|purchase|obtain)(?:\s+(?:some|any|more|${IT}))?(?:\s+of\s+${IT})?`,
    String.raw`(?:can|could|may)\s+i\s+(?:get|buy|purchase|earn)(?:\s+(?:some|any|${IT}))?`,
    String.raw`where\s+(?:is|does)\s+${IT}\s+(?:sold|trade[sd]?|listed)`,
    String.raw`how\s+to\s+(?:get|buy|earn)(?:\s+(?:some|${IT}))?`,
  ].join("|"),
);

/** "how do I get some?", "where can I buy it?": an ask to obtain the thing just talked about. */
export function isGetSomeAsk(text: string): boolean {
  return text.length <= 80 && GET_SOME_ASK.test(text);
}

/** A message that names the $ANONL token (not the site AnOnL.fun). */
export function namesAnonlToken(text: string): boolean {
  return /\$anonl\b|\banonl\b(?!\.fun)\s+(?:token|coin|holders?|credits?)|\b(?:hold(?:ing)?|own(?:ing)?|buy(?:ing)?|get(?:ting)?)\s+\$?anonl\b(?!\.fun)/i.test(text);
}

const SAFETY_COMPARE_ASK = new RegExp(
  [
    String.raw`\b(?:which|what)(?:\s+(?:one|coin|token|of\s+(?:them|these|those|the\s+two)))?(?:\s+of\s+(?:them|these|those|the\s+two))?\s+(?:is|are|looks?|seems?|would\s+be)\s+(?:the\s+)?(?:safer|safest|riskier|riskiest|less\s+risky|more\s+risky|more\s+legit|the\s+better\s+buy|better)\b`,
    String.raw`\bis\s+\$?[a-z][a-z0-9]{1,15}\s+(?:safer|riskier|less\s+risky|more\s+risky|better)\s+than\s+\$?[a-z][a-z0-9]{1,15}\b`,
    String.raw`^\s*(?:the\s+)?(?:safer|safest|riskier)(?:\s+one)?\s*\??\s*$`,
  ].join("|"),
  "i",
);

/** "which is safer?", "is wif safer than bonk?": a safety ranking between two coins. */
export function isSafetyCompareAsk(text: string): boolean {
  return text.length <= 100 && SAFETY_COMPARE_ASK.test(text);
}

const usd = (value: number): string => (value < 1 ? `$${value.toFixed(2)}` : `$${value.toLocaleString("en-US")}`);
const pct = (bps: number): string => `${Number((bps / 100).toFixed(2))}%`;

function creditTiers(): string {
  return ANONL_CREDIT_SCHEDULE.map((tier) => {
    const amount = usd(tier.dailyCreditUsd);
    if (tier.tier === "starter") return `${amount} for any wallet (starter)`;
    if (tier.tier === "holder") return `${amount} for holding ${tier.minAnonlBalance}+ $ANONL`;
    return `${amount} for the top ${tier.minSupplyPct}% of supply`;
  }).join(", ");
}

/**
 * `REFERRAL_SIGNUP_BONUS_MICRO_USD` in src/lib/rewards/referrals.ts (server-only store behind it):
 * extra daily credits for a wallet on the UTC day it registers with an invite code.
 */
export const REFERRAL_SIGNUP_BONUS_USD = 0.05;
/** Labels of the controls the referral reply names; each is read from its component by the drift test. */
export const REFERRALS_QUICK_ACTION_LABEL = "Referrals";
export const REFERRAL_GENERATE_LABEL = "Generate referral link";
export const REFERRAL_COPY_LABEL = "Copy Link";
export const REFERRAL_APPLY_LABEL = "Apply Code";

/** How referrals work, what each side gets, and where the link is. */
export function buildReferralsReply(): string {
  const fee = DEFAULT_FEE_CONFIG;
  return [
    `Referrals are in the ${REFERRALS_QUICK_ACTION_LABEL} quick action in the top bar. How they work:`,
    `- Your link: open ${REFERRALS_QUICK_ACTION_LABEL} with a wallet connected and press ${REFERRAL_GENERATE_LABEL}. It creates your code and an invite link of the form /?ref=<code>; ${REFERRAL_COPY_LABEL} copies it. Without a connected wallet there is no link of your own yet.`,
    `- What the referrer gets: ${fee.referrerShareOfFeePct}% of the trade fee collected on a swap made through the link. The panel shows your invites, volume and earnings.`,
    `- What the invitee gets: ${fee.inviteeDiscountPct}% off trade fees, and a wallet that registers with an invite code gets ${usd(REFERRAL_SIGNUP_BONUS_USD)} of extra daily credits on the UTC day it registers.`,
    `- Using someone's code: open a link with ?ref=<code>, or enter the code in the same panel and press ${REFERRAL_APPLY_LABEL}. As a guest it only discounts trade quotes in that session; the sign-up credits need a connected wallet.`,
    `These are the defaults in the fee config (default swap fee ${pct(fee.totalFeeBps)}). Try /recap for a fee-split sample that includes a referrer.`,
  ].join("\n");
}

/** What a Shielded claim does, step by step, and what stays a preview. */
export function buildVaultClaimReply(): string {
  return [
    "To claim from the Shielded Vault:",
    "- Open the Shielded Vault button in the top bar and connect a wallet. A claim needs one; without it the card above is a sample, not your balance.",
    "- Pick Shielded claim and press Review plan. The server looks up fee-share payouts recorded for your wallet in $ANONL that have not been claimed yet.",
    "- If there are any, and this server has a protocol keeper and the $ANONL mint configured, the claim is reserved (status awaiting_keeper) and the keeper sends it to your wallet as a Token-2022 confidential transfer carrying the claim's memo. You are never given a transaction to sign for a claim.",
    "- Otherwise the answer is a preview (status preview): the list of Token-2022 steps, with nothing reserved, signed or sent.",
    "Either way the plan is labelled token2022_plan_preview. A claim counts as token2022_mainnet only after the keeper's transfer is finalized on Solana and verified. I can't see your wallet's rewards from the chat, so I state no amount.",
  ].join("\n");
}

/** What the vault costs: only what the code does. */
export function buildVaultCostReply(): string {
  return [
    "The Shielded Vault charges no AnOnL fee. What each step costs:",
    "- Review plan (mode token2022_plan_preview): nothing. It lists the Token-2022 steps and nothing is signed or sent.",
    "- A transaction you sign and send (mode token2022_mainnet): your wallet is the fee payer, so you pay Solana's network fee for it. The transaction holds the one Token-2022 instruction (plus a memo on a reward transfer) and no payment to the protocol.",
    "- Private tip on a mint that has Token-2022's transfer-fee extension uses the with-fee transfer instruction; that fee is set by the mint, not by this app.",
    "- Shielded claim: sent by the protocol keeper when one is configured, so it gives you nothing to sign or pay.",
    "I quote no network fee figure: it depends on the transaction and the network at the time.",
  ].join("\n");
}

/** What saving a launch plan costs. */
export function buildLaunchCostReply(): string {
  return `Saving a launch plan costs nothing: no fee is charged and no payment is asked for (POST /api/launchpad has no payment step). Nothing is minted on Solana and no pool is created, so there is no mint or liquidity cost either: a launch here is a saved plan with an app-computed bonding-curve preview. The fee shown on a launch (default ${pct(DEFAULT_FEE_CONFIG.totalFeeBps)}, from the fee config) is a setting of that preview, not something you pay to save it.`;
}

/** "how do I get some?" after an $ANONL question: no pool, and what holding gives. */
export function buildAnonlGetReply(): string {
  const holding = `Holding it sets a wallet's daily credits for the paid endpoints: ${creditTiers()}. Credits are per wallet per UTC day and do not roll over.`;
  if (ANONL_HAS_LIQUIDITY_POOL) {
    return `$ANONL is a Solana mainnet Token-2022 mint. Send /swap 0.5 SOL to ANONL for a quote. ${holding}`;
  }
  return `$ANONL can't be bought here yet: it is a real Solana mainnet Token-2022 mint, but it has no liquidity pool, so this app shows no price, quote or swap for it and I won't point you to a market that does not exist. The launchpad does not sell it either (a launch there is a saved plan). ${holding} Any wallet gets the starter tier without holding any.`;
}

/** How to unlock the Raw Bin drop on the card above. */
export function buildBinUnlockHowToReply(): string {
  return [
    "To unlock the drop on the card above:",
    "- Pick how to pay on the card: x402, $ANONL Credits or SOL/USDC.",
    "- Press Unlock (3-Way Pay); on the public sample drop the button reads Unlock sample (3-Way Pay). If the server answers that payment is required, the page's pay step runs for the rail you picked.",
    "- Once the payment is accepted the server decrypts the payload and shows it on the card with its review record.",
    buildBinUnlockPriceReply(),
    "Depending on how this server is configured, x402 settles on mainnet or on a test network, and the receipt says which.",
  ].join("\n");
}

/** "share it" after the recap card: what the card can and cannot do. */
export function buildRecapShareReply(illustrative: boolean): string {
  return illustrative
    ? 'There is nothing to share from the recap card above: it is an illustrative fee-split sample, not an executed trade, so it has no transaction signature, no explorer link and no share button. A recap of a real trade carries two controls, Copy Signature and View on Solana Explorer, and that explorer link is what you would pass on. To show someone the fee split, have them send /recap, or ask "what are the fees?" for the split in words.'
    : "The recap card has no share button. It has Copy Signature, which copies the transaction signature, and View on Solana Explorer, which opens the transaction: that explorer link is what to pass on.";
}

/** "which is safer?" between two listed coins: no ranking, and where the facts are. */
export function buildSafetyCompareReply(symbols: readonly string[], dossierSymbols: readonly string[]): string {
  const [a, b] = symbols;
  const pair = b ? `${a} and ${b}` : a;
  const commands = dossierSymbols.map((symbol) => `/token ${symbol.toLowerCase()}`);
  const noDossier = symbols.filter((symbol) => !dossierSymbols.includes(symbol));
  const where =
    commands.length > 0
      ? ` For the facts on each, send ${commands.join(" and ")}: a dossier shows holders, the top-10 share, mint and freeze authority and a red-flag count.`
      : "";
  const charts = noDossier.length > 0 ? ` ${noDossier.join(" and ")} ${noDossier.length === 1 ? "has" : "have"} no token dossier here; /chart ${noDossier[0]} 7d shows the price.` : "";
  return `I don't rank safety between ${pair}: the app has no safety score, and a price chart says nothing about risk.${where}${charts} The red-flag count is a checklist, not a verdict, and zero flags is not a safety rating. ${POOL_SCAN_COMPUTED_DISCLAIMER} Dossier inputs are CoinGecko onchain data (Data by CoinGecko API). Not investment advice.`;
}

export type RwaCardAsk = "holders" | "trades";

const RWA_HOLDERS_ASK = whole(
  [
    String.raw`(?:which|what|who)\s+(?:issuer|one|token)(?:\s+token)?\s+has\s+(?:the\s+)?(?:most|more|fewest|least)\s+holders`,
    String.raw`how\s+many\s+holders(?:\s+(?:does|do)\s+(?:${IT}|each(?:\s+issuer)?|they)\s+have)?`,
    String.raw`(?:who\s+holds\s+${IT}|(?:show(?:\s+me)?\s+)?(?:the\s+|its\s+)?(?:top\s+)?holders(?:\s+(?:by|per|for\s+each)\s+issuer)?)`,
  ].join("|"),
);
const RWA_TRADES_ASK = whole(
  [
    String.raw`(?:show|list|see|give)(?:\s+me)?\s+(?:the\s+|its\s+|some\s+)?(?:(?:recent|latest|live|last)\s+)?trades`,
    String.raw`(?:(?:any|what|the|its)\s+)?(?:(?:recent|latest|live|last)\s+)?trades`,
    String.raw`who(?:'s|’s|\s+is)\s+trading\s+${IT}`,
    String.raw`what(?:'s|’s|\s+is)\s+trading`,
  ].join("|"),
);

/** "which issuer has the most holders?" or "show me the trades" after an RWA card. */
export function parseRwaCardAsk(text: string): RwaCardAsk | null {
  if (text.length > 80) return null;
  if (RWA_HOLDERS_ASK.test(text)) return "holders";
  return RWA_TRADES_ASK.test(text) ? "trades" : null;
}

/** What the RWA snapshot does and does not hold for a holders or trades ask. */
export function rwaCardAskReply(props: RwaBreakdownCardProps, ask: RwaCardAsk): string {
  const lead = isLiveRwaAttribution(props.attribution)
    ? ""
    : props.attribution.toLowerCase().includes("partly saved")
      ? "Partly saved sample data, not fully live. "
      : "Saved sample, not live data. ";
  const solana = `${props.solanaIssuerCount} of its ${props.issuerCount} issuer ${props.issuerCount === 1 ? "token has" : "tokens have"} a Solana mint`;
  if (ask === "holders") {
    return `${lead}I can't rank ${props.symbol} issuers by holders: the RWA snapshot this chat reads holds each issuer token's market cap and whether it has a Solana mint (${solana}), not holder counts. Ask "which issuer is biggest?" for the market-cap order. Holders are listed per token on a dossier: send /token with the mint of one Solana issuer token. ${props.attribution}.`;
  }
  const tape =
    props.solanaIssuerCount > 0
      ? "Recent trades are on the RWA card itself: for an asset with a Solana issuer token the card carries a live trade tape that the page polls from CoinGecko and pauses when the tab is hidden or idle."
      : "This asset has no Solana issuer token in the snapshot, so the RWA card shows no trade tape for it.";
  return `${lead}I have no trade list to show in chat: the RWA snapshot this chat reads holds issuers and market caps for ${props.symbol} (${solana}), not trades. ${tape} One token's recent trades are also on its dossier: send /token with its mint. ${props.attribution}.`;
}

export type DossierFactAspect = "traders" | "age";

const PRON = String.raw`(?:it|this|that|(?:this|that)\s+one|(?:this|that|the)\s+(?:token|coin|mint|pool))`;
const DOSSIER_TRADERS_ASK = whole(
  [
    String.raw`(?:who\s+(?:are|were)\s+)?(?:(?:show|list|see|give)(?:\s+me)?\s+|(?:what|how)\s+about\s+)?(?:(?:its|the|their)\s+)?(?:(?:top|biggest|best|largest|main)\s+)?traders(?:\s+(?:of|for|on)\s+${PRON})?`,
    String.raw`who(?:'s|’s|\s+is|\s+are)?\s+(?:trading|trades|traded|buying|selling)\s+${PRON}`,
  ].join("|"),
);
const DOSSIER_AGE_ASK = whole(
  [
    String.raw`how\s+old\s+is\s+${PRON}`,
    String.raw`when\s+(?:was|did)\s+${PRON}\s+(?:created|launched|made|deployed|minted|listed|launch|start(?:ed)?)`,
    String.raw`how\s+long\s+has\s+${PRON}\s+(?:been\s+)?(?:around|trading|live|out|existed)`,
    String.raw`(?:what(?:'s|’s|\s+is)\s+)?(?:its|the)\s+age`,
    String.raw`how\s+new\s+is\s+${PRON}`,
  ].join("|"),
);

/** "and its top traders?" or "how old is it?" after a token dossier. */
export function parseDossierFactAsk(text: string): DossierFactAspect | null {
  if (text.length > 80) return null;
  if (DOSSIER_TRADERS_ASK.test(text)) return "traders";
  return DOSSIER_AGE_ASK.test(text) ? "age" : null;
}

const short = (address: string): string => `${address.slice(0, 4)}…${address.slice(-4)}`;
const subject = (props: TokenDossierCardProps): string => `${props.symbol} (mint ${short(props.mint)})`;
const sampleLead = (props: TokenDossierCardProps): string => (props.dataFreshness === "saved_sample" ? "Saved sample, not live data. " : "");
const signedUsd = (value: number): string => `${value < 0 ? "−" : ""}${formatCompactUsd(Math.abs(value))}`;

/** "and its top traders?": CoinGecko's top traders from the dossier, or why there are none. */
export function dossierTradersReply(props: TokenDossierCardProps): string {
  const tail = `Trader figures are CoinGecko onchain data (${props.attribution}). Data only — not investment advice.`;
  const live = props.holdersTraders;
  if (!live) {
    return `${sampleLead(props)}The dossier for ${subject(props)} holds no top-traders list: live CoinGecko data is unavailable, and the saved sample carries none. ${tail}`;
  }
  if (live.status.topTraders === "not_covered") return `${sampleLead(props)}No top traders for ${subject(props)}: ${TRADERS_NOT_COVERED_TEXT} ${tail}`;
  if (live.status.topTraders === "not_on_plan") return `${sampleLead(props)}Top traders for ${subject(props)} are not available on this server, so none are shown. ${tail}`;
  if (live.status.topTraders !== "ok" || live.traders.length === 0) {
    return `${sampleLead(props)}CoinGecko returned no top traders for ${subject(props)} this time, so none are shown. ${tail}`;
  }
  const rows = live.traders.slice(0, 3).map((trader, index) => {
    const pnl = trader.realizedPnlUsd !== null ? ` realized PnL ${signedUsd(trader.realizedPnlUsd)}` : " realized PnL n/a";
    const counts = trader.buyCount !== null && trader.sellCount !== null ? `, ${trader.buyCount} buys and ${trader.sellCount} sells` : "";
    return `#${index + 1} ${short(trader.address)}${pnl}${counts}`;
  });
  return `${sampleLead(props)}Top traders of ${subject(props)}, in CoinGecko's order (realized PnL, highest first): ${rows.join("; ")}. The full list of ${live.traders.length} is on the dossier card. ${tail}`;
}

/** "how old is it?": the top pool's creation time when the dossier holds one. */
export function dossierAgeReply(props: TokenDossierCardProps, now = Date.now()): string {
  const tail = `${props.attribution}.`;
  const createdMs = props.pool?.createdAt ? Date.parse(props.pool.createdAt) : Number.NaN;
  if (!Number.isFinite(createdMs)) {
    return `${sampleLead(props)}The dossier for ${subject(props)} holds no creation time for the token or its top pool, so I can't say how old it is. ${tail}`;
  }
  const created = `${new Date(createdMs).toISOString().slice(0, 16).replace("T", " ")} UTC`;
  // Measured against the dossier's own fetch time for a sample, so a saved sample never reads as "now".
  const reference = props.dataFreshness === "saved_sample" && props.asOf && Number.isFinite(Date.parse(props.asOf)) ? Date.parse(props.asOf) : now;
  const days = Math.max(0, Math.floor((reference - createdMs) / 86_400_000));
  const age = days >= 1 ? `${days} ${days === 1 ? "day" : "days"}` : `${Math.max(0, Math.floor((reference - createdMs) / 3_600_000))} hours`;
  const asOf = props.dataFreshness === "saved_sample" ? " when the sample was saved" : "";
  return `${sampleLead(props)}The dossier holds no creation time for the ${props.symbol} token itself. Its top pool was created ${created}, ${age} ago${asOf}; a token can be older than its top pool. The pool time is a CoinGecko field and the age is counted here from it (${POOL_SCAN_COMPUTED_DISCLAIMER}) ${tail}`;
}

/** "cite the second one" after the alpha card: it shows one item, and what its button does. */
export function alphaCiteReply(row: number | "last" | null): string {
  const alphaPct = pct(DEFAULT_FEE_CONFIG.alphaShareBps);
  const which = row !== null && row !== 1 && row !== "last" ? "The alpha card above shows one item, so there is no other one to cite. " : "The alpha card above shows one item. ";
  return `${which}To cite it, press "Cite as Alpha & Build Blink" on the card: that adds the item to your cited sources and fills the message box with /swap 0.5 SOL to USDC citing the source. Change the pair if you want and send it; the Blink then credits the source from the ${alphaPct} alpha share of the fee. I can't press the button from the chat, and nothing is cited until you do. Send /alpha for the current item.`;
}

/** The slash commands the router knows, most used first (see detectChatIntent). */
export const KNOWN_SLASH_COMMANDS: readonly string[] = [
  "scan", "token", "swap", "chart", "scout", "rwa", "alpha", "bin", "vault", "launch", "recap", "help", "board", "commands",
  "price", "pools", "trenches", "dossier", "inspect", "blink", "trade", "stocks", "crcl", "news", "tweet", "drop", "verify",
  "shield", "confidential", "stonkfun", "pnl", "ct",
];

/** Edit distance where a swap of two neighbouring letters counts once ("scna" to "scan" is 1). */
export function typoDistance(a: string, b: string): number {
  const rows = a.length + 1;
  const cols = b.length + 1;
  const d: number[][] = Array.from({ length: rows }, (_, i) => Array.from({ length: cols }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)));
  for (let i = 1; i < rows; i += 1) {
    for (let j = 1; j < cols; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[rows - 1][cols - 1];
}

/**
 * The known command nearest to a misspelt one ("/scna" gives "scan"), or null. One edit for a
 * command of up to four letters, two for a longer one; a tie goes to the more used command.
 */
export function nearestSlashCommand(typed: string): string | null {
  const word = typed.replace(/^\//, "").toLowerCase();
  if (word.length < 3 || word.length > 16 || KNOWN_SLASH_COMMANDS.includes(word)) return null;
  let best: { command: string; distance: number } | null = null;
  for (const command of KNOWN_SLASH_COMMANDS) {
    if (command.length < 3) continue;
    const distance = typoDistance(word, command);
    if (distance > (command.length <= 4 ? 1 : 2)) continue;
    if (!best || distance < best.distance) best = { command, distance };
  }
  return best?.command ?? null;
}

/** "Did you mean /scan?": a suggestion only; the command is never run from a misspelling. */
export function slashTypoReply(promptText: string, commandList: string): string | null {
  const match = promptText.trim().match(/^\/([a-z0-9_-]+)(.*)$/i);
  if (!match) return null;
  const command = nearestSlashCommand(match[1]);
  if (!command) return null;
  // Only the visitor's own argument text is echoed, cut short and stripped of control characters.
  const args = match[2].replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 80);
  const suggestion = args ? `/${command} ${args}` : `/${command}`;
  return `Did you mean ${suggestion}? /${match[1].toLowerCase()} is not a command, and I did not run anything from it: send ${suggestion} to run it. Commands: ${commandList}.`;
}
