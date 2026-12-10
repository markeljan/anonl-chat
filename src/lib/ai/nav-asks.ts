/**
 * Run 78: paying for the Raw Bin drop in view ("how do i pay for it?", "pay with credits", "what
 * do i get after paying?", "can i get a refund?"), which issuers of the RWA card in view are on
 * Solana, the previous alpha item, a few Turkish dossier phrases read as their English follow-up,
 * and a message with nothing to route ("👍", "1", "/").
 *
 * Pure and client-safe. Every figure comes from props the server fetched itself; statements about
 * what the app can do are drift-tested against the routes in nav-asks.test.ts.
 */
import type { RawBinDropCardProps, RwaBreakdownCardProps } from "@/contracts/cards";
import { formatCompactUsd } from "@/lib/agents/scout-text";
import { isLiveRwaAttribution } from "./rwa-card";

const LEAD = String.raw`(?:(?:and|ok|okay|so|then|now|please|pls|hmm|cool|nice|wait|but|hey)[,\s]+)*`;
const TAIL = String.raw`(?:\s+(?:please|pls|then|instead|too|though|now|here))?\s*[?.!]*\s*$`;
const whole = (body: string): RegExp => new RegExp(String.raw`^\s*${LEAD}(?:${body})${TAIL}`, "i");

// ---------------------------------------------------------------------------
// Raw Bin card: paying, what the payment gives, refunds
// ---------------------------------------------------------------------------

export type BinPayRail = "credits" | "transfer" | "x402";
export type BinPayAsk = { kind: "pay"; rail: BinPayRail | null } | { kind: "after" } | { kind: "refund" };

const DROP = String.raw`(?:it|this|that|(?:this|that|the)\s+(?:drop|one|bin|payload|file))`;
const RAIL = String.raw`(?:(?:my\s+|the\s+|daily\s+|\$?anonl\s+)*credits?|\$?anonl|usdc|sol|solana|crypto|x402|a\s+transfer)`;
const BIN_PAY_ASK = whole(
  [
    String.raw`how\s+(?:do|can|would|should)\s+(?:i|we|you)\s+pay(?:\s+for\s+${DROP})?`,
    String.raw`how\s+to\s+pay(?:\s+for\s+${DROP})?`,
    String.raw`(?:(?:can|could|may)\s+i\s+|i\s+(?:want|would\s+like|'d\s+like)\s+to\s+|let\s+me\s+)?(?:pay|unlock)(?:\s+(?:for\s+)?${DROP})?\s+(?:with|by|in|using|via|from)\s+(${RAIL})`,
    String.raw`(?:(?:can|could|may)\s+i\s+)?us(?:e|ing)\s+(${RAIL})(?:\s+(?:for|on)\s+${DROP})?`,
    String.raw`(?:does|do|will)\s+(?:${DROP}|you)\s+(?:take|accept)\s+(${RAIL})`,
    String.raw`what\s+can\s+i\s+pay\s+with`,
  ].join("|"),
);
const BIN_AFTER_ASK = whole(
  [
    String.raw`what\s+(?:do|will|would|does)\s+(?:i|we|one|a\s+buyer)\s+(?:get|receive|see|unlock)(?:\s+(?:after|when|if|once|for|by)\s+(?:paying|i\s+pay|i\s+unlock(?:\s+${DROP})?|unlocking(?:\s+${DROP})?|the\s+payment|${DROP}|the\s+price|my\s+money))?`,
    String.raw`what\s+happens\s+(?:after|when|once|if)\s+i\s+(?:pay|unlock)(?:\s+(?:for\s+)?${DROP})?`,
    String.raw`what\s+happens\s+after\s+(?:paying|the\s+payment|unlocking(?:\s+${DROP})?)`,
    String.raw`what\s+does\s+(?:unlocking(?:\s+${DROP})?|paying|the\s+payment|the\s+unlock)\s+(?:give|get|show)\s+(?:me|you)`,
    String.raw`what\s+am\s+i\s+(?:paying\s+for|buying|getting)`,
  ].join("|"),
);
const BIN_REFUND_ASK = whole(
  [
    String.raw`(?:can|could|do|will|would)\s+(?:i|we|you)\s+(?:get|give|have|offer|do)(?:\s+me)?\s+(?:a\s+refund|refunds?|my\s+money\s+back|refunded)(?:\s+(?:for\s+${DROP}|if\s+[a-z'\s]{2,40}))?`,
    String.raw`(?:is|are)\s+(?:${DROP}|there|unlocks?|payments?)\s+(?:a\s+|any\s+)?(?:refund(?:s|able)?|non-?refundable)(?:\s+policy)?`,
    String.raw`(?:what(?:'?s|’s|\s+is)\s+the\s+)?refund(?:s|\s+policy)?`,
    String.raw`can\s+i\s+(?:undo|reverse|cancel)\s+(?:the\s+|my\s+)?(?:payment|unlock)`,
    String.raw`what\s+if\s+(?:${DROP}\s+is|it'?s)\s+(?:bad|wrong|fake|useless|garbage|empty|a\s+scam|not\s+worth\s+it)`,
  ].join("|"),
);

function railOf(word: string | undefined): BinPayRail | null {
  if (!word) return null;
  const lower = word.toLowerCase();
  if (lower.includes("credit") || lower.includes("anonl")) return "credits";
  if (lower === "x402") return "x402";
  return "transfer";
}

/** "how do i pay for it?", "pay with credits", "what do i get after paying?", "can i get a refund?" after the Raw Bin card. */
export function parseBinPayAsk(text: string): BinPayAsk | null {
  if (text.length > 70) return null;
  const pay = BIN_PAY_ASK.exec(text);
  if (pay) return { kind: "pay", rail: railOf(pay[1] ?? pay[2] ?? pay[3]) };
  if (BIN_AFTER_ASK.test(text)) return { kind: "after" };
  return BIN_REFUND_ASK.test(text) ? { kind: "refund" } : null;
}

const RAIL_LEAD: Record<BinPayRail, string> = {
  credits: "Yes: $ANONL daily credits are one of the three ways the card takes payment ($ANONL Credits).",
  transfer: "Yes: a SOL or USDC transfer on Solana is one of the three ways the card takes payment (SOL/USDC).",
  x402: "Yes: x402 is one of the three ways the card takes payment.",
};
const usd = (value: number): string => `$${value.toFixed(2)}`;

export interface BinPayFacts {
  props: Pick<RawBinDropCardProps, "unlockPriceUsd" | "status" | "contentType">;
  /** True for the fixed public sample drop (not an agent submission). */
  isSample: boolean;
  /** `buildBinUnlockHowToReply()`: the unlock steps and the price rule, from their own builders. */
  howTo: string;
}

export function buildBinPayReply(ask: BinPayAsk, facts: BinPayFacts): string {
  const which = facts.isSample ? "The drop on the card above (the public sample, not an agent submission)" : "The drop on the card above";
  const price = `${which} is priced at ${usd(facts.props.unlockPriceUsd)}.`;
  switch (ask.kind) {
    case "pay":
      return [ask.rail ? `${RAIL_LEAD[ask.rail]} ${price}` : price, facts.howTo, "The chat cannot pay or unlock for you: the payment is made on the card, from your own wallet or credits."].join("\n");
    case "after":
      return [
        "After an accepted payment the server decrypts the drop's payload and shows it on the card, together with the drop's review record.",
        `- What you get is the payload as its author submitted it (content type ${facts.props.contentType}). The app does not check that it is true, useful or worth the price; a Pass on the record means a reviewer vouched for it.`,
        "- Nothing is sent to your wallet: no token and no file, the payload is shown on the card.",
        "- The unlock is remembered for this browser while its grant lasts, so reopening the same drop in that time is not charged again.",
        "- Before paying you can already see the title, the content type, the preview, the status and the average rating.",
        `${price} It is ${facts.props.status}.`,
      ].join("\n");
    case "refund":
      return [
        "The app has no refund step: no route, button or tool returns an unlock payment, so I can't arrange one and I won't promise one.",
        "- A SOL or USDC transfer and a settled x402 payment are on-chain transfers, and the app has no way to reverse them.",
        "- $ANONL daily credits spent on an unlock are not credited back by any code path.",
        "- What the app does do: it refuses an unlock before any payment when this server cannot decrypt the drop, and it does not charge again for reopening a drop in the same browser while the unlock's grant lasts.",
        "- The app does not check a drop's content, so look at the preview, the status and the rating first.",
        `${price} This is what the app's code does, not a statement of a refund policy or of your legal rights.`,
      ].join("\n");
  }
}

// ---------------------------------------------------------------------------
// RWA card: which issuers are on Solana, which is the largest
// ---------------------------------------------------------------------------

export type RwaIssuerFocus = "solana" | "largest";

const ISSUER_NOUN = String.raw`(?:ones?|issuers?|tokens?|of\s+(?:them|these|those)|versions?)`;
const RWA_SOLANA_ASK = whole(
  [
    String.raw`(?:which(?:\s+${ISSUER_NOUN})?|what\s+${ISSUER_NOUN})\s+(?:are|is|live|lives?|trade|trades)(?:\s+live)?\s+on\s+sol(?:ana)?`,
    String.raw`(?:are|is)\s+(?:any|some|one)(?:\s+${ISSUER_NOUN})?\s+(?:live\s+)?on\s+sol(?:ana)?`,
    String.raw`(?:any|which)(?:\s+${ISSUER_NOUN})?\s+on\s+sol(?:ana)?`,
    String.raw`(?:(?:show|list|name)(?:\s+me)?\s+)?(?:the\s+)?sol(?:ana)?\s+(?:ones|issuers|tokens|versions)`,
    String.raw`(?:which|who)\s+(?:are|is)\s+the\s+(?:\d+\s+)?(?:issuers?\s+)?(?:live\s+)?on\s+sol(?:ana)?`,
  ].join("|"),
);
const BIG = String.raw`(?:biggest|largest|top|main|number\s+one|#1)`;
const RWA_LARGEST_ASK = whole(
  [
    String.raw`(?:which|who|what)(?:\s+(?:one|issuer|token))?\s+is\s+(?:the\s+)?${BIG}(?:\s+(?:one|issuer|token))?(?:\s+by\s+market\s+cap)?`,
    String.raw`(?:which|who)(?:\s+(?:one|issuer|token))?\s+has\s+the\s+(?:most|highest|largest|biggest)\s+(?:market\s+cap|mcap|share)`,
    String.raw`(?:the\s+)?${BIG}\s+(?:issuer|one)`,
  ].join("|"),
);

/** "which ones are on solana?", "which is the biggest?" after an RWA card. */
export function parseRwaIssuerFocus(text: string): RwaIssuerFocus | null {
  if (text.length > 60) return null;
  if (RWA_SOLANA_ASK.test(text)) return "solana";
  return RWA_LARGEST_ASK.test(text) ? "largest" : null;
}

/** Which of the issuer tokens the snapshot holds have a Solana mint, largest first. The largest issuer has its own reply (`rwaTopIssuerReply`). */
export function rwaSolanaIssuersReply(props: RwaBreakdownCardProps): string {
  const lead = isLiveRwaAttribution(props.attribution)
    ? ""
    : props.attribution.toLowerCase().includes("partly saved")
      ? "Partly saved sample data, not fully live. "
      : "Saved sample, not live data. ";
  const issuers = [...props.topIssuers].sort((a, b) => b.marketCapUsd - a.marketCapUsd);
  const asset = `${props.name} (${props.symbol})`;
  if (issuers.length === 0) return `${lead}CoinGecko lists no issuer tokens for ${asset} right now, so there is no issuer to name. ${props.attribution}.`;
  const held = issuers.length < props.issuerCount ? `the ${issuers.length} largest of ${props.issuerCount} issuer tokens` : `all ${issuers.length} issuer tokens`;
  const onSolana = issuers.filter((issuer) => issuer.hasSolanaMint);
  const total = props.solanaIssuerCount;
  const count = `${total} of the ${props.issuerCount} issuer tokens CoinGecko lists for ${asset} ${total === 1 ? "has" : "have"} a Solana mint.`;
  if (onSolana.length === 0) {
    return `${lead}${count} ${total > 0 ? `None of them is among ${held} on the card, so I name none.` : "So none of them is on Solana."} ${props.attribution}.`;
  }
  const missing = total - onSolana.length;
  return [
    `${lead}${count} Among ${held} on the card, by market cap:`,
    ...onSolana.map((issuer, index) => `${index + 1}. ${issuer.issuer} (${issuer.symbol}), ${formatCompactUsd(issuer.marketCapUsd)}`),
    ...(missing > 0 ? [`The other ${missing} ${missing === 1 ? "is" : "are"} outside the ones the card holds, so I don't name ${missing === 1 ? "it" : "them"}.`] : []),
    `Issuer names, market caps and the Solana mints are CoinGecko data; the ordering is app-side sorting. ${props.attribution}.`,
  ].join("\n");
}

// ---------------------------------------------------------------------------
// Alpha card: the previous item
// ---------------------------------------------------------------------------

const ALPHA_PREVIOUS_ASK = whole(
  [
    String.raw`(?:go\s+)?back(?:\s+one)?`,
    String.raw`(?:(?:show|give)(?:\s+me)?\s+)?(?:the\s+)?prev(?:ious)?(?:\s+(?:one|item|alpha|card))?`,
    String.raw`(?:(?:show|give)(?:\s+me)?\s+)?the\s+(?:one|item)\s+before(?:\s+(?:that|this|it))?`,
    String.raw`go\s+to\s+the\s+previous(?:\s+(?:one|item))?`,
  ].join("|"),
);

/** "previous", "back", "the one before" with the alpha card in view. */
export function isAlphaPreviousAsk(text: string): boolean {
  return text.length <= 40 && ALPHA_PREVIOUS_ASK.test(text);
}

export const alphaPreviousNote = (position: number, total: number): string => `Previous item in the alpha feed (${position} of ${total}).`;

export function alphaNoPreviousReply(total: number, known: boolean): string {
  return known
    ? `That is the first of the ${total} items the alpha feed holds right now, so there is none before it. Say "next" for the one after it, or send /alpha SOL for a coin's items.`
    : `The item above is no longer in the alpha feed (it holds ${total} items right now), so I can't tell which came before it. Send /alpha for the top item.`;
}

// ---------------------------------------------------------------------------
// A phrase read as its English follow-up
// ---------------------------------------------------------------------------

/** Turkish, accents and the dotless i removed. Each is a whole message, never part of one. */
const TURKISH_PHRASES: Readonly<Record<string, string>> = {
  "kim tutuyor": "who holds it?",
  "kimler tutuyor": "who holds it?",
  "en buyuk sahip kim": "who's the top holder?",
  "fiyati ne": "what is the price?",
  "fiyati nedir": "what is the price?",
  "fiyat ne": "what is the price?",
  "fiyat nedir": "what is the price?",
  "fiyati ne kadar": "what is the price?",
  "guvenli mi": "is it safe?",
  "guvenli midir": "is it safe?",
  "guvenilir mi": "is it safe?",
  "likidite ne kadar": "how much liquidity",
  "likiditesi ne kadar": "how much liquidity",
  "likiditesi ne": "how much liquidity",
};

const foldTurkish = (text: string): string =>
  text
    .toLowerCase()
    .replace(/ı/g, "i")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[?!.,]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/**
 * The English follow-up a whole message stands for, or null: a few Turkish dossier questions.
 * Used only when the message itself resolved to nothing, and kept only when the English form
 * resolves to a follow-up about the card in view.
 */
export function translateFollowUpPhrase(text: string): string | null {
  const trimmed = text.trim();
  if (trimmed.length > 40) return null;
  const folded = foldTurkish(trimmed);
  return Object.prototype.hasOwnProperty.call(TURKISH_PHRASES, folded) ? TURKISH_PHRASES[folded] : null;
}

// ---------------------------------------------------------------------------
// A message with nothing to route
// ---------------------------------------------------------------------------

/** No letter in any script: only digits, punctuation, symbols, emoji or spaces. "$5" and "#2" hold a sign a rule reads, so they are left out. */
export function isNothingToRoute(text: string): boolean {
  const trimmed = text.trim();
  if (trimmed.length === 0 || trimmed.length > 24) return false;
  if (/\p{L}/u.test(trimmed)) return false;
  return !/[#$@]/.test(trimmed);
}

export function buildNothingToRouteReply(): string {
  return 'There is nothing in that message I can act on. Send "commands" for the full list, or try /scan pools, /token <mint> or /chart SOL 7d. To pick a row of a scan, say "#2" or "the second one".';
}
