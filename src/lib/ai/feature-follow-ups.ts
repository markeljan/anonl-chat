/**
 * Follow-ups about the vault, launch and recap cards, and pool-scan follow-ups asked in Spanish,
 * French, German or Portuguese.
 *
 * Pure and client-safe. Every statement comes from the fee config, from a reply this module's
 * neighbours already give (buildFeatureHowToReply), or from a constant mirrored from the file that
 * owns it (feature-follow-ups.test.ts reads those files and fails if one moves). No balance,
 * reward or trade is ever stated for the visitor: the chat reads none.
 *
 * On anonl.fun on 2026-12-09 23:27 UTC each of these waited about 6 s for the model and got the
 * unknown reply, or (launch fees, wallet recap) an answer to a different question.
 */
import { DEFAULT_FEE_CONFIG } from "@/contracts/rewards";
import { ANONL_HAS_LIQUIDITY_POOL } from "@/lib/solana/anonl-token";
import { VAULT_PUBLIC_BALANCE_LABEL } from "./app-asks";

const LEAD = String.raw`(?:(?:and|ok|okay|so|then|now|please|pls|hmm|cool|nice|but|wait)[,\s]+)*`;
const TAIL = String.raw`(?:\s+(?:please|pls|then|instead|too|here|now|exactly))?\s*[?.!]*\s*$`;
const whole = (body: string) => new RegExp(String.raw`^\s*${LEAD}(?:${body})${TAIL}`, "i");
const pct = (bps: number): string => `${Number((bps / 100).toFixed(2))}%`;

// ---------------------------------------------------------------------------
// Constants mirrored from files this module does not import
// ---------------------------------------------------------------------------

/** `planSteps.deposit` and `planSteps.withdraw` in src/lib/solana/confidential-transfer.ts. */
export const VAULT_DEPOSIT_STEPS = ["Check that the Token-2022 account is configured and approved", "Deposit public tokens into encrypted pending balance"] as const;
export const VAULT_WITHDRAW_STEPS = [
  "Generate equality and range proofs locally",
  "Verify proofs into on-chain context accounts",
  "Withdraw confidential funds to public balance",
  "Close proof context accounts to reclaim rent",
] as const;
/** `planSteps.confidential_transfer`: the step that moves an amount between two wallets. */
export const VAULT_TRANSFER_STEP = "Transfer encrypted balance to the recipient's pending balance";
/** `MAX_TRANSFER_FEE_BPS` in src/lib/launchpad/bonding-curve.ts. */
export const LAUNCH_MAX_FEE_BPS = 500;
/** The Launchpad tab that lists saved plans (src/components/launchpad/LaunchpadDrawer.tsx). */
export const LAUNCH_FEED_TAB = "Launch Feed";

// ---------------------------------------------------------------------------
// After the vault card
// ---------------------------------------------------------------------------

export type VaultAsk = "private" | "withdraw" | "deposit" | "balance" | "mainnet";

const IT = String.raw`(?:it|this|that|the\s+vault|the\s+shielded\s+vault|my\s+(?:balance|deposit|transfer)|a\s+(?:deposit|transfer|tip))`;
const VAULT_PRIVATE_ASK = whole(
  [
    String.raw`(?:is|are)\s+${IT}\s+(?:really\s+|actually\s+|fully\s+|truly\s+)?(?:private|anonymous|hidden|shielded|confidential|encrypted|untraceable|secret)`,
    String.raw`how\s+private\s+is\s+${IT}`,
    String.raw`(?:what|which)(?:\s+(?:exactly|parts?))?\s+(?:is|are|stays?|gets?)\s+(?:actually\s+)?(?:private|hidden|shielded|encrypted|public|visible)`,
    String.raw`(?:can|could)\s+(?:anyone|people|others|someone|they)\s+see\s+(?:${IT}|my\s+(?:balance|amounts?|transfers?|tips?)|how\s+much\s+i\s+(?:have|hold|sent|send))`,
    String.raw`who\s+can\s+see\s+(?:${IT}|my\s+(?:balance|amounts?|transfers?|tips?))`,
    String.raw`what\s+does\s+(?:${IT}|shielded|confidential)\s+(?:hide|mean)`,
  ].join("|"),
);
const vaultMoveAsk = (verb: string) =>
  whole(
    [
      String.raw`how\s+(?:do|can|could|would|does)\s+(?:i|we|you|one)\s+(?:${verb})(?:\s+(?:it|them|my\s+(?:tokens?|funds?|\$?anonl|balance)|tokens?|funds?|\$?anonl|some|from\s+(?:it|the\s+vault)|(?:in|into|to)\s+(?:it|the\s+vault)))?`,
      String.raw`(?:can|could|may)\s+i\s+(?:${verb})(?:\s+(?:it|them|my\s+(?:tokens?|funds?|\$?anonl|balance)|tokens?|funds?|\$?anonl|some|from\s+(?:it|the\s+vault)|(?:in|into|to)\s+(?:it|the\s+vault)))?`,
      String.raw`how\s+(?:to|does)\s+(?:${verb}|a\s+(?:${verb}))(?:\s+work)?`,
      String.raw`(?:${verb})\s+(?:steps|how|help)`,
    ].join("|"),
  );
const VAULT_WITHDRAW_ASK = vaultMoveAsk(String.raw`withdraw(?:al)?|unshield|cash\s+out|take\s+(?:it|them|my\s+(?:tokens?|funds?))\s+out|get\s+(?:it|them|my\s+(?:tokens?|funds?))\s+out|move\s+(?:it|them)\s+out`);
const VAULT_DEPOSIT_ASK = vaultMoveAsk(String.raw`deposit|shield|add\s+(?:funds|tokens)|put\s+(?:tokens?|funds?|\$?anonl)\s+in|fund\s+(?:it|the\s+vault)|top\s+(?:it\s+)?up`);
const VAULT_BALANCE_ASK = whole(
  [
    String.raw`(?:what(?:'?s|’s|\s+is)|show(?:\s+me)?|check|see|view|tell\s+me)\s+(?:my|the)\s+(?:(?:shielded|confidential|vault|pending|available|private|encrypted|\$?anonl)\s+)*balances?`,
    String.raw`how\s+much\s+(?:(?:\$?anonl|tokens?)\s+)?(?:do\s+i\s+have|is)\s+(?:in\s+(?:it|there|the\s+vault|my\s+vault)|shielded)`,
    String.raw`how\s+much\s+(?:is|are)\s+(?:my\s+)?(?:shielded|confidential|pending)(?:\s+balance)?`,
    String.raw`how\s+much\s+(?:(?:\$?anonl|tokens?)\s+)?do\s+i\s+have`,
    String.raw`(?:my\s+)?(?:shielded|confidential|vault|pending)\s+balance`,
    String.raw`is\s+(?:that|this|it)\s+my\s+(?:real\s+|actual\s+)?balance`,
  ].join("|"),
);

const VAULT_MAINNET_ASK = whole(
  [
    String.raw`(?:is|are)\s+${IT}\s+(?:really\s+|actually\s+|live\s+)?(?:on\s+)?(?:mainnet|main\s+net|devnet|testnet|on\s+chain|onchain|live|real|a\s+(?:preview|simulation|demo|sample|mock))`,
    String.raw`(?:is|are)\s+${IT}\s+on\s+(?:solana\s+)?(?:mainnet|devnet|testnet)`,
    String.raw`(?:does|will)\s+${IT}\s+(?:really\s+|actually\s+)?(?:send|sign|move|touch)\s+(?:anything|real\s+(?:tokens|funds|money))(?:\s+on\s+(?:chain|mainnet|solana))?`,
    String.raw`which\s+(?:network|chain|cluster)\s+(?:is|does)\s+${IT}(?:\s+(?:on|use|run\s+on))?`,
    String.raw`what\s+(?:is|does)\s+token2022_(?:mainnet|plan_preview)(?:\s+mean)?`,
    String.raw`what\s+mode\s+is\s+${IT}(?:\s+in)?`,
  ].join("|"),
);

/** "is it private?", "how do i withdraw?", "how do i deposit?", "what is my shielded balance?" after the vault card. */
export function parseVaultAsk(text: string): VaultAsk | null {
  if (text.length > 80) return null;
  if (VAULT_BALANCE_ASK.test(text)) return "balance";
  if (VAULT_MAINNET_ASK.test(text)) return "mainnet";
  if (VAULT_WITHDRAW_ASK.test(text)) return "withdraw";
  if (VAULT_DEPOSIT_ASK.test(text)) return "deposit";
  return VAULT_PRIVATE_ASK.test(text) ? "private" : null;
}

const OPEN_VAULT = "Open the Shielded Vault button in the top bar";
const PLAN_PREVIEW =
  "Without a connected wallet, or without those conditions, Review plan returns mode token2022_plan_preview: the list of steps, with nothing signed or sent.";
const SIGNABLE =
  "a transaction you can sign (mode token2022_mainnet, with a Sign and send button) is built only when a wallet is connected, this server has the $ANONL mint configured, your $ANONL token account has an approved confidential-transfer extension, and the built transaction passes a mainnet simulation";
const sampleLine = (walletConnected: boolean): string =>
  walletConnected ? "The card above is a preview for the connected wallet, not a confirmed balance." : "The card above is a sample vault, not your wallet: no wallet is connected in this chat.";

export function buildVaultAskReply(ask: VaultAsk, walletConnected = false): string {
  switch (ask) {
    case "private":
      return [
        "Partly: the Shielded Vault uses Token-2022 Confidential Transfers for $ANONL, and what that hides is amounts, not activity.",
        `- Encrypted: the pending and available confidential balances, and the amount of a Private tip (its step is "${VAULT_TRANSFER_STEP}").`,
        `- Not hidden: a deposit starts from your public balance ("${VAULT_DEPOSIT_STEPS[1]}") and a withdrawal returns to it ("${VAULT_WITHDRAW_STEPS[2]}"), so those two steps touch public tokens. The transactions themselves and the wallets that sign them are on Solana like any other.`,
        "- A reward transfer carries a memo, and a memo is plain text on chain.",
        "- The app holds no proof keys: decrypting a balance and making the zero-knowledge proofs happen in your own client. Without them the vault shows a plan preview and sends nothing.",
        `${sampleLine(walletConnected)} This describes what the code does; it is not a privacy guarantee or advice.`,
      ].join("\n");
    case "withdraw":
      return [
        "To withdraw from the Shielded Vault (confidential balance back to public balance):",
        `- ${OPEN_VAULT}, pick Withdraw, enter an amount and press Review plan.`,
        `- The steps of a withdrawal: ${VAULT_WITHDRAW_STEPS.map((step, index) => `(${index + 1}) ${step}`).join("; ")}.`,
        "- It needs zero-knowledge proofs. The app does not generate them: you paste a proof context your own client produced. Without it a withdrawal stays a plan preview.",
        `- With the proofs, ${SIGNABLE}. Your wallet pays Solana's network fee; the vault charges no AnOnL fee.`,
        `- ${PLAN_PREVIEW}`,
        `${sampleLine(walletConnected)} I can't see what you hold, so I name no amount you could withdraw.`,
      ].join("\n");
    case "deposit":
      return [
        "To deposit into the Shielded Vault (public $ANONL into the confidential balance):",
        `- ${OPEN_VAULT}, pick Deposit, enter an amount and press Review plan.`,
        `- The steps of a deposit: ${VAULT_DEPOSIT_STEPS.map((step, index) => `(${index + 1}) ${step}`).join("; ")}. A deposit needs no proof.`,
        "- The deposit lands in the pending balance. Apply pending balance then moves it to the available balance.",
        `- ${SIGNABLE[0].toUpperCase()}${SIGNABLE.slice(1)}. Your wallet pays Solana's network fee; the vault charges no AnOnL fee.`,
        `- ${PLAN_PREVIEW}`,
        ...(ANONL_HAS_LIQUIDITY_POOL ? [] : ["- $ANONL has no liquidity pool yet, so the app cannot sell you any to deposit."]),
        sampleLine(walletConnected),
      ].join("\n");
    case "mainnet":
      return [
        "The card above is not a mainnet transaction: it is a vault card, and nothing has been signed or sent by showing it.",
        `- ${sampleLine(walletConnected)} The card itself carries no mode; a mode is set only on the plan Review plan returns.`,
        "- $ANONL is a real Token-2022 mint on Solana mainnet, and the vault targets mainnet, not devnet or a testnet.",
        `- token2022_mainnet: ${SIGNABLE}. Only that mode builds something that can reach mainnet, and only if you sign and send it.`,
        `- token2022_plan_preview: ${PLAN_PREVIEW.replace("Review plan returns mode token2022_plan_preview: ", "Review plan returns ")}`,
        "So what you see is a preview until a plan comes back as token2022_mainnet and you sign it in your own wallet.",
      ].join("\n");
    case "balance":
      return [
        `I can't tell you a shielded balance, and I state no figure. ${sampleLine(walletConnected)}`,
        "- A confidential balance is stored encrypted. Only your own client keys can decrypt it, and the app does not hold them, so neither the chat nor the server reads it.",
        "- On the card, the pending and available balances are shown as ciphertext previews, not amounts.",
        `- What the app can show once a wallet is connected: your public $ANONL balance, on the ${VAULT_PUBLIC_BALANCE_LABEL} line of the Shielded Vault drawer (the Shielded Vault button in the top bar).`,
        '- Unclaimed fee-share payouts are looked up when you pick Shielded claim and press Review plan; ask "how do I claim?" for that.',
      ].join("\n");
  }
}

// ---------------------------------------------------------------------------
// After the launch card
// ---------------------------------------------------------------------------

export type LaunchAsk = "fees" | "after";

const LAUNCH_FEES_ASK = whole(
  [
    String.raw`who\s+(?:gets|earns|receives|collects|keeps|takes|is\s+paid)\s+(?:the\s+|those\s+|these\s+|its\s+|any\s+)?(?:launch\s+|trading\s+|transfer\s+|creator\s+)?fees?`,
    String.raw`where\s+(?:do|does|will|would)\s+(?:the\s+|those\s+|its\s+)?(?:launch\s+|trading\s+|transfer\s+)?fees?\s+go`,
    String.raw`(?:how\s+(?:is|are)|what(?:'?s|’s|\s+is))\s+(?:the\s+|its\s+)?(?:launch\s+|transfer\s+)?fees?\s+split(?:\s+up)?`,
    String.raw`how\s+(?:is|are)\s+(?:the\s+|its\s+)?(?:launch\s+|transfer\s+)?fees?\s+(?:shared|divided|distributed)`,
    String.raw`(?:do|does|will|would)\s+(?:i|the\s+creator|creators?)\s+(?:get|earn|receive|keep)\s+(?:the\s+|any\s+|a\s+share\s+of\s+(?:the\s+)?)?fees?`,
    String.raw`what(?:'?s|’s|\s+is)\s+the\s+fee(?:\s+(?:on\s+(?:it|this|a\s+launch)|for\s+(?:it|this|a\s+launch)))?`,
    String.raw`what\s+do\s+i\s+earn(?:\s+from\s+(?:it|this|a\s+launch))?`,
  ].join("|"),
);
const LAUNCH_AFTER_ASK = whole(
  [
    String.raw`what\s+happens\s+(?:after|when|once|if)\s+i\s+(?:launch|save|press|click|submit|create)(?:\s+(?:it|this|the\s+plan|a\s+(?:token|plan|launch)|save(?:\s+launch\s+plan)?))?`,
    String.raw`what\s+happens\s+(?:next|then|after(?:\s+(?:that|this|launch(?:ing)?))?|afterwards?)`,
    String.raw`(?:and\s+)?then\s+what`,
    String.raw`what(?:'?s|’s|\s+is)\s+(?:the\s+)?next(?:\s+step)?(?:\s+after\s+(?:that|this|launch(?:ing)?|i\s+launch))?`,
    String.raw`what\s+(?:do|should|can)\s+i\s+do\s+(?:next|after(?:\s+(?:that|this|launch(?:ing)?))?)`,
    String.raw`(?:does|will|is)\s+(?:it|this|the\s+token)\s+(?:actually\s+|really\s+)?(?:get\s+)?(?:mint(?:ed)?|go\s+live|trade|trading|launch(?:ed)?|real|tradable|on\s+chain|onchain|listed|created?)(?:\s+(?:on\s+solana|after|then))?`,
    String.raw`is\s+(?:it|this)\s+(?:a\s+)?real(?:\s+(?:token|launch))?`,
    String.raw`can\s+(?:people|anyone|i|others)\s+(?:buy|trade)\s+(?:it|this)(?:\s+(?:after|then|now))?`,
  ].join("|"),
);

/** "who gets the fees?", "what happens after i launch?" after the launch card. */
export function parseLaunchAsk(text: string): LaunchAsk | null {
  if (text.length > 80) return null;
  if (LAUNCH_FEES_ASK.test(text)) return "fees";
  return LAUNCH_AFTER_ASK.test(text) ? "after" : null;
}

export function buildLaunchAskReply(ask: LaunchAsk): string {
  const fee = DEFAULT_FEE_CONFIG;
  if (ask === "fees") {
    return [
      "Nobody, today: a launch here is a saved plan. Nothing is minted and nothing trades, so no fee is collected, and saving the plan charges none.",
      `- The fee on a launch is a setting of the plan's preview: ${pct(fee.totalFeeBps)} by default, from the fee config (the preview allows up to ${pct(LAUNCH_MAX_FEE_BPS)}).`,
      `- How that preview splits it: ${pct(fee.protocolShareBps)} to the protocol treasury (${pct(fee.moderatorShareOfProtocolBps)} of the trade from that share is set aside for the moderator pool), ${pct(fee.creatorShareBps)} to the creator, and ${pct(fee.alphaShareBps)} shared among the alpha sources the launch cites.`,
      `- With a referral link the preview gives the referrer ${fee.referrerShareOfFeePct}% of the collected fee and the invitee ${fee.inviteeDiscountPct}% off.`,
      'These are the same defaults a swap Blink uses; ask "what are the fees?" for those. No amount is owed to or by you for a saved plan.',
    ].join("\n");
  }
  return [
    "After you press Save launch plan, the app saves a launch record and that is all: it does not create a token.",
    `- Saved: the name, symbol, description and quote asset you entered, with an app-computed bonding-curve preview. It is listed on the ${LAUNCH_FEED_TAB} tab of the Launchpad.`,
    "- Not done: nothing is minted on Solana, there is no pool and nothing trades. The mint address on a launch is a preview string and its Blink is disabled.",
    "- The curve progress and virtual market cap on the card are example curve figures, not market values.",
    "- No fee is charged and no payment is asked for.",
    "The app has no step today that turns a saved plan into a token, so nobody can buy it. $ANONL itself is a real mainnet Token-2022 mint, created outside the app.",
  ].join("\n");
}

// ---------------------------------------------------------------------------
// A recap for a wallet
// ---------------------------------------------------------------------------

const WALLET_RECAP_ASK =
  /\b(?:my|our)\s+(?:(?:own|real|actual|wallet(?:'s)?|connected|last|latest|recent|personal)\s+)*(?:recap|trades?|swaps?|pnl|p&l|profit|history|performance|wallet)\b|\bwallet\s+(?:recap|pnl|history)\b|\b(?:recap|pnl|history|trades?)\s+(?:for|of|on)\s+(?:my\s+|this\s+|the\s+|that\s+)?(?:wallet|address|account)\b|\b(?:recap|pnl)\s+(?:for|of)\s+[1-9A-HJ-NP-Za-km-z]{32,44}\b|\bhow\s+(?:did|have|am)\s+i\s+(?:do|done|doing|trade|traded)\b|\bwhat\s+did\s+i\s+(?:trade|make|earn|lose)\b/i;

/** "show my wallet recap", "recap for <address>": a recap of a real wallet, which the app does not have. */
export function isWalletRecapAsk(text: string): boolean {
  return text.length <= 140 && WALLET_RECAP_ASK.test(text);
}

/** The recap card is a fixed sample; what the app does hold per wallet. Never echoes an address. */
export function buildRecapWalletReply(): string {
  return [
    "I can't make a recap for a wallet: the recap card is an illustrative fee-split sample, a fixed example trade, not read from any wallet or transaction. The chat does not look up a wallet's trades or PnL, so I state none.",
    "What the app does hold per wallet:",
    "- Fee-share ledger: GET /api/rewards?wallet=<address> returns the ledger entries where that wallet paid a swap fee or was paid a share of one.",
    "- $ANONL daily credits: the same call returns the wallet's credit tier, and the wallet bar shows your tier and the day's credits once a wallet is connected.",
    "- Unclaimed fee-share payouts: in the Shielded Vault, pick Shielded claim and press Review plan.",
    "A recap of a real trade would carry its transaction signature and a Solana Explorer link; the sample has neither. The card with this reply is that sample.",
  ].join("\n");
}

// ---------------------------------------------------------------------------
// Pool-scan follow-ups in Spanish, French, German and Portuguese
// ---------------------------------------------------------------------------

export type ForeignScanAsk =
  | { kind: "rank"; direction: "fewest_flags" | "most_flags" }
  | { kind: "row"; row: number | "last" }
  /** "quanto de liquidez tem?", "cuanta liquidez hay?": the liquidity of the rows in view. */
  | { kind: "liquidity" };

/** Ordinal words, accents removed. "second" (French) is left out: it is also English. */
const FOREIGN_ORDINALS: Readonly<Record<string, number | "last">> = {
  // Spanish
  primero: 1, primer: 1, primera: 1, segundo: 2, segunda: 2, tercero: 3, tercer: 3, tercera: 3, cuarto: 4, cuarta: 4, quinto: 5, quinta: 5, sexto: 6, sexta: 6, ultimo: "last", ultima: "last",
  // French
  premier: 1, premiere: 1, deuxieme: 2, troisieme: 3, quatrieme: 4, cinquieme: 5, sixieme: 6, dernier: "last", derniere: "last",
  // German
  erste: 1, ersten: 1, erster: 1, erstes: 1, zweite: 2, zweiten: 2, zweiter: 2, dritte: 3, dritten: 3, dritter: 3, vierte: 4, vierten: 4, funfte: 5, funften: 5, fuenfte: 5, fuenften: 5, sechste: 6, sechsten: 6, letzte: "last", letzten: "last", letzter: "last",
  // Portuguese
  primeiro: 1, primeira: 1, terceiro: 3, terceira: 3, quarto: 4, quarta: 4,
  // Italian ("quarto", "quinto", "ultimo" are shared with the above)
  primo: 1, prima: 1, secondo: 2, seconda: 2, terzo: 3, terza: 3, sesto: 6, sesta: 6,
};
/** "liquidity" in Portuguese and Spanish, French and German, accents removed. */
const FOREIGN_LIQUIDITY = new Set(["liquidez", "liquidite", "liquiditat", "liquiditaet", "liquidita"]);
/** Words that may stand around it: "how much ... is there / does it have". Read only next to a liquidity word. */
const FOREIGN_AMOUNT_FILLER = new Set(["quanto", "quanta", "tem", "ha", "cuanto", "cuanta", "hay", "tiene", "tienen", "combien", "il", "y", "wie", "viel", "hat", "gibt", "es", "eles", "ele", "c'e", "ce", "hanno", "di"]);
const FOREIGN_SAFEST = new Set(["seguro", "segura", "seguros", "sur", "sure", "surs", "sicherste", "sichersten", "sicherster", "sicher", "sicuro", "sicura", "sicuri"]);
const FOREIGN_RISKIEST = new Set([
  "arriesgado", "arriesgada", "riesgoso", "riesgosa", "peligroso", "peligrosa", "risque", "risquee", "dangereux", "dangereuse",
  "riskanteste", "riskantesten", "riskant", "gefahrlichste", "gefahrlichsten", "gefaehrlichste", "gefaehrlichsten", "arriscado", "arriscada", "perigoso", "perigosa",
  "rischioso", "rischiosa", "pericoloso", "pericolosa",
]);
/** A superlative marker must come with the adjective, so English "sure" (or "o sure", "la sure") never matches. */
const FOREIGN_MOST = new Set(["mas", "plus", "mais", "am", "der", "die", "das", "den", "piu"]);
const FOREIGN_LEAST = new Set(["menos", "moins", "wenigsten", "wenigste", "meno"]);
/** Every other word such a message may hold: articles, "which", "is", "show me", "and", "one", "pool". */
const FOREIGN_FILLER = new Set([
  "y", "e", "et", "und", "cual", "que", "qual", "quel", "quelle", "lequel", "laquelle", "welcher", "welche", "welches", "es", "est", "ist", "sind", "son", "sont", "sao",
  "el", "la", "los", "las", "le", "les", "o", "a", "os", "as", "der", "die", "das", "den", "dem", "un", "una", "une", "um", "uma", "ein", "eine", "einen",
  "de", "del", "du", "des", "do", "da", "von", "muestrame", "muestra", "mostrar", "mostra", "mostre", "montre", "montrez", "moi", "me", "zeig", "zeige", "mir", "ver", "voir",
  "inspecciona", "inspeccionar", "inspecte", "inspecter", "inspecionar", "pool", "pools", "token", "tokens", "uno", "celui", "ci", "bitte", "por", "favor", "s'il", "sil", "vous", "plait", "te",
  "sobre", "uber", "ueber", "dime", "dis", "sag", "diga", "cuentame",
  // Portuguese: "me fale mais sobre o primeiro", "conte-me sobre o segundo", "quero ver o terceiro"
  "fale", "fala", "falar", "conte", "conta", "contar", "quero", "detalhes", "mostrar",
  // Italian: "parlami del primo", "dimmi di più sul secondo", "mostrami il terzo", "qual è il più sicuro?"
  "parlami", "dimmi", "mostrami", "fammi", "vedere", "vedi", "il", "lo", "della", "dello", "sul", "sulla", "di", "quale", "quali", "per", "favore", "piacere", "ispeziona", "controlla",
]);

const normalizeForeign = (text: string): string[] =>
  text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[¿¡?!.,;:"«»]/g, " ")
    .split(/\s+/)
    .filter(Boolean);

/**
 * "cual es el mas seguro?", "et le deuxième?", "zeig mir den ersten": the same ask the English
 * scan follow-ups take, or null. A small word table, not a translator: every word of the message
 * must be in it, so nothing else is read this way.
 */
export function parseForeignScanAsk(text: string): ForeignScanAsk | null {
  if (text.length > 60) return null;
  const words = normalizeForeign(text);
  if (words.length === 0 || words.length > 8) return null;
  // Italian "secondo me / te / lui / lei" is "in my (your, his, her) opinion", not the second row.
  const secondo = words.indexOf("secondo");
  if (secondo >= 0 && ["me", "te", "lui", "lei", "noi", "voi", "loro"].includes(words[secondo + 1] ?? "")) return null;
  let row: number | "last" | null = null;
  let direction: "fewest_flags" | "most_flags" | null = null;
  let marker = false;
  let least = false;
  // A liquidity word with nothing but "how much / is there / does it have" around it.
  if (words.some((word) => FOREIGN_LIQUIDITY.has(word))) {
    const rest = words.filter((word) => !FOREIGN_LIQUIDITY.has(word));
    return rest.length <= 5 && rest.every((word) => FOREIGN_AMOUNT_FILLER.has(word) || FOREIGN_FILLER.has(word)) ? { kind: "liquidity" } : null;
  }
  for (const word of words) {
    if (Object.prototype.hasOwnProperty.call(FOREIGN_ORDINALS, word)) {
      if (row !== null) return null;
      row = FOREIGN_ORDINALS[word];
    } else if (FOREIGN_SAFEST.has(word) || FOREIGN_RISKIEST.has(word)) {
      if (direction !== null) return null;
      direction = FOREIGN_SAFEST.has(word) ? "fewest_flags" : "most_flags";
    } else if (FOREIGN_LEAST.has(word)) {
      least = true;
    } else if (FOREIGN_MOST.has(word) || FOREIGN_FILLER.has(word)) {
      marker ||= FOREIGN_MOST.has(word);
    } else {
      return null;
    }
  }
  if (row !== null && direction !== null) return null;
  if (row !== null) return { kind: "row", row };
  if (direction === null || !(marker || least)) return null;
  // "el menos seguro" is the riskiest; "le moins risqué" the safest.
  const flipped = least ? (direction === "fewest_flags" ? "most_flags" : "fewest_flags") : direction;
  return { kind: "rank", direction: flipped };
}

/** One line closing a reply to a message read through the word table (the reply still opens with its row or ranking). */
export const ANSWERING_IN_ENGLISH_NOTE = "I answer in English.";
