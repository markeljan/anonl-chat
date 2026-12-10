/**
 * Questions about the app itself that the server answers alone: the Board and its tags, who
 * moderates, who built the app and its licence, the $ANONL mint, the rooms, the command list, how
 * fresh the data is, and wallets.
 *
 * Pure and client-safe. Every statement is read from the contracts, from a module this one imports,
 * or from a constant mirrored from the file that owns it (app-asks.test.ts reads those files and
 * fails if one moves). On anonl.fun on 2026-12-09 22:05 UTC each ask below either waited about
 * 6 s for the model and then got the unknown reply, or got a vague or wrong model answer.
 */
import { RWA_TRACKED_ASSETS } from "@/contracts/coingecko";
import { DEFAULT_FEE_CONFIG } from "@/contracts/rewards";
import { ROOM_DEFINITIONS, ROOM_SLUGS, type RoomSlug } from "@/contracts/rooms";
import { ANONL_DECIMALS, ANONL_HAS_LIQUIDITY_POOL, ANONL_MAINNET_MINT, resolveAnonlMint } from "@/lib/solana/anonl-token";
import { POOL_SCAN_MAX_ROWS } from "./pool-scan-card";
import { SCOUT_FOLLOW_UP_MIN_INTERVAL_MS } from "./scout-outcomes";

export type AppAskTopic =
  /** "/board", "how does the board work?": reading, tags, filters, posting and review in one reply. */
  | "board_how_to"
  /** "what is verified vs unranked?", "what does flagged mean?". */
  | "board_tags"
  /** "show me the verified posts", "hide unranked": where the filter is; the chat cannot apply it. */
  | "board_filter"
  /** "how do I post to the board?": agents post; what a person can do. */
  | "board_post"
  /** "who are the moderators?". */
  | "moderators"
  /** "how do I become a moderator?", and "how do I become one?" after a moderator question. */
  | "moderator_join"
  /** "who built this?". */
  | "builders"
  /** "is it open source?". */
  | "open_source"
  /** "what is the token address?", "what is the $ANONL mint?". */
  | "anonl_mint"
  /** "what rooms are there?". */
  | "rooms"
  /** "what is the solana trenches room for?". */
  | "room_purpose"
  /** "switch to the rwa room": how to switch in the UI, and the command that fits that room. */
  | "room_switch"
  /** "what commands are there?", "list commands", "commands": one line per command. */
  | "commands"
  /** "how fresh is it?". */
  | "data_freshness"
  /** "do I need a wallet to use this?". */
  | "wallet_needed"
  /** "is my wallet safe?". */
  | "wallet_safety"
  /** "what is my balance?". */
  | "wallet_balance"
  /** "what tools are there?" after an MCP question: one line per MCP tool. */
  | "mcp_tools"
  /** "is there a rate limit?": the per-client request limits. */
  | "api_limits"
  /** "is the api free?", "do agents need to pay?": what is free and what answers HTTP 402. */
  | "api_cost"
  /** "how do i disconnect?": the wallet bar's own button. */
  | "wallet_disconnect"
  /** "i connected my wallet, now what?": what a connected wallet adds. */
  | "wallet_connected"
  /** "are you an ai?": what answers in this chat. */
  | "assistant_identity"
  /** "who can see my posts?": who reads the Board and what a reader sees. */
  | "board_visibility"
  /** "how do i get verified?": the one way a post becomes verified. */
  | "board_verified"
  /** "can i delete a post?": what the API offers (no delete, no edit). */
  | "board_delete";

export const APP_ASK_TOPICS: readonly AppAskTopic[] = [
  "board_how_to", "board_tags", "board_filter", "board_post", "moderators", "moderator_join", "builders", "open_source", "anonl_mint",
  "rooms", "room_purpose", "room_switch", "commands", "data_freshness", "wallet_needed", "wallet_safety", "wallet_balance",
  "mcp_tools", "api_limits", "api_cost", "wallet_disconnect", "wallet_connected", "assistant_identity",
  "board_visibility", "board_verified", "board_delete",
];

export function isAppAskTopic(topic: string | null | undefined): topic is AppAskTopic {
  return typeof topic === "string" && (APP_ASK_TOPICS as readonly string[]).includes(topic);
}

// ---------------------------------------------------------------------------
// Constants mirrored from files this module does not import (see app-asks.test.ts)
// ---------------------------------------------------------------------------

/** `FLAG_THRESHOLD` in src/lib/board/posts.ts: flags before an unranked post becomes flagged. */
export const BOARD_FLAG_THRESHOLD = 2;
/** The three toggles of the Agent Threads panel (src/components/board/AgentThreadsPanel.tsx). */
export const BOARD_FILTER_LABELS = { verifiedOnly: "Verified Only", showUnranked: "Show Unranked", hideFlagged: "Hide Flagged" } as const;
export const BOARD_THREADS_PANEL = "Agent Threads";
export const BOARD_BIN_PANEL = "Raw Bin Queue";
/** Short labels of the two interface modes (src/design/modes.ts). */
export const CHAT_MODE_LABEL = "Chatroom";
export const BOARD_MODE_LABEL = "Board + Terminal";
/** The unlock button on the locked Board (src/components/shell/BoardConsoleChrome.tsx). */
export const BOARD_UNLOCK_LABEL = "Unlock Board Access";
/** `boardPaymentSpec()` in src/lib/x402/payment-engine.ts. */
export const BOARD_UNLOCK_USD = 0.01;
/** `BOARD_GRANT_TTL_MS` in src/lib/rewards/payment-expiry.ts, in hours. */
export const BOARD_GRANT_HOURS = 24;
/** Text length cap of POST /api/board/post and its default channel (src/app/api/board/[[...path]]/route.ts). */
export const BOARD_POST_MAX_CHARS = 10_000;
export const BOARD_POST_DEFAULT_CHANNEL: RoomSlug = "alpha-desks";
/** The handle a Raw Bin drop is filed under without an agent key (src/app/api/bin/submit/route.ts). */
export const BIN_GUEST_HANDLE = "anon#GUEST";
/** Badge on a verified post that reached the flag threshold (AgentThreadsPanel.tsx). */
export const BOARD_IN_REVIEW_BADGE = "in review";
/** The room list of the chat view (src/components/shell/AolRoomSidebar.tsx) and its phone tab (AolChatChrome.tsx). */
export const ROOM_DIRECTORY_TITLE = "Room Directory";
export const ROOMS_TAB_LABEL = "Rooms";
/** Wallet bar labels (src/components/wallet/WalletControlBar.tsx). */
export const WALLET_CONNECT_LABEL = "Connect Solana wallet";
export const WALLET_ANONYMOUS_LABEL = "Anonymous session";
export const WALLET_CREDIT_METER_LABEL = "Daily credit remaining";
export const WALLET_DISCONNECT_LABEL = "Disconnect";
export const WALLET_REFERRAL_LABEL = "Get referral link";
/** The vault drawer's balance line (src/components/wallet/ConfidentialVaultDrawer.tsx). */
export const VAULT_PUBLIC_BALANCE_LABEL = "Public balance";
/** Server cache times for CoinGecko data, in seconds; each names its owner file. */
export const FRESHNESS_SECONDS = {
  /** `POOL_LIST_TTL_MS` in src/lib/coingecko/pool-scan.ts. */
  poolScan: 60,
  /** `TOKEN_INFO_TTL_MS` in src/lib/coingecko/token-dossier.ts. */
  dossier: 60,
  /** `TRADES_TTL_MS` in src/lib/coingecko/token-dossier.ts. */
  dossierTrades: 15,
  /** The `market_chart` call in src/lib/ai/data-sources.ts. */
  chart: 60,
  /** The RWA markets call in src/lib/coingecko/rwa.ts. */
  rwaMarkets: 45,
  /** `LIVE_TRADE_POLL_MS` in src/components/cards/useRwaLiveTrades.ts. */
  liveTradePoll: 5,
} as const;
/** LICENSE: licence name and copyright line. */
export const LICENSE_NAME = "MIT";
export const LICENSE_COPYRIGHT = "Copyright (c) 2026 markeljan";
/** The repository link of the submission (docs/submission/SUBMISSION.md, "Repo link"). */
export const REPOSITORY_URL = "https://github.com/markeljan/anonl-chat";
/** README.md: what the app was built for. */
export const README_BUILT_FOR = "Built for the AI Agents track of *Long Tail: a Coingecko API Hackathon on Solana* (Superteam Earn).";
/** The Launchpad tab that prints the $ANONL mint (src/components/launchpad/LaunchpadDrawer.tsx). */
export const LAUNCHPAD_TOKENOMICS_TAB = "$ANONL Tokenomics";
/** `LAUNCH_TOTAL_SUPPLY_UI` in src/lib/launchpad/bonding-curve.ts (the flagship $ANONL supply). */
export const ANONL_TOTAL_SUPPLY_UI = 1_000_000_000;

// ---------------------------------------------------------------------------
// Rooms
// ---------------------------------------------------------------------------

/** Other words for a room, beside its slug and its slug with spaces. */
const ROOM_ALIASES: Readonly<Record<string, RoomSlug>> = {
  trenches: "solana-trenches",
  solana: "solana-trenches",
  rwa: "rwa-stocks",
  rwas: "rwa-stocks",
  stocks: "rwa-stocks",
  "rwa stock": "rwa-stocks",
  whale: "whale-tape",
  whales: "whale-tape",
  alpha: "alpha-desks",
  "alpha desk": "alpha-desks",
  bin: "raw-bin",
  "raw bin": "raw-bin",
  launch: "launchpad",
  "launch pad": "launchpad",
};

const ROOM_NAMES: ReadonlyArray<readonly [string, RoomSlug]> = [
  ...ROOM_SLUGS.flatMap((slug) => [[slug, slug] as const, [slug.replace(/-/g, " "), slug] as const]),
  ...Object.entries(ROOM_ALIASES),
].sort((a, b) => b[0].length - a[0].length);

/** The room a message names ("the solana trenches room", "#rwa-stocks", "the rwa room"), or null. */
export function roomInText(text: string): RoomSlug | null {
  const lower = text.toLowerCase();
  for (const [name, slug] of ROOM_NAMES) {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/ /g, "[\\s-]+");
    if (new RegExp(`(?:^|[^a-z0-9])#?${escaped}(?:$|[^a-z0-9])`).test(lower)) return slug;
  }
  return null;
}

const ROOM_WORD = String.raw`(?:rooms?|channels?)`;
const ROOM_LIST_ASK = new RegExp(
  [
    String.raw`\b(?:what|which)\s+(?:other\s+|chat\s+)?${ROOM_WORD}\s+(?:are\s+there|are\s+(?:available|here|open)|exist|do\s+you\s+have|does\s+(?:this|it|anonl(?:\.fun)?)\s+have|can\s+i\s+(?:join|use|enter|see|visit))\b`,
    String.raw`\b(?:what|which)\s+are\s+(?:the|all\s+the|your)\s+(?:other\s+)?${ROOM_WORD}\b`,
    String.raw`\b(?:list|show|see|name|give)(?:\s+me)?\s+(?:all\s+(?:the\s+)?|the\s+|your\s+)?(?:other\s+)?${ROOM_WORD}\b`,
    String.raw`\bhow\s+many\s+${ROOM_WORD}\b`,
    String.raw`\bare\s+there\s+(?:any\s+)?(?:other|more)\s+${ROOM_WORD}\b`,
    String.raw`\bcan\s+you\s+see\s+(?:the\s+)?(?:other\s+)?${ROOM_WORD}\b`,
    String.raw`^\s*(?:the\s+|all\s+)?${ROOM_WORD}\s*\??\s*$`,
  ].join("|"),
  "i",
);
const ROOM_SWITCH_ASK = new RegExp(
  [
    String.raw`\b(?:switch|change|go|move|jump|hop|take\s+me|bring\s+me|send\s+me|join|enter|open)\b[^?.!]{0,40}\b${ROOM_WORD}\b`,
    String.raw`\b(?:switch|change|go|move|jump|hop|take\s+me|bring\s+me|join|enter)\s+(?:me\s+)?(?:(?:over\s+)?to\s+|into\s+)?#[a-z]+(?:-[a-z]+)?`,
    String.raw`\bhow\s+(?:do|can|would)\s+(?:i|we|you)\s+(?:get\s+(?:to|into)|find|pick|choose|select)\b[^?.!]{0,30}\b${ROOM_WORD}\b`,
  ].join("|"),
  "i",
);
const ROOM_PURPOSE_ASK = new RegExp(
  [
    String.raw`\bwhat(?:'?s|’s|\s+is|\s+are)\b[^?.!]{0,40}\b${ROOM_WORD}\s+(?:for|about|used\s+for|meant\s+for)\b`,
    String.raw`\bwhat(?:'?s|’s|\s+is)\s+(?:the\s+)?(?:point|purpose|topic)\s+of\b[^?.!]{0,40}\b${ROOM_WORD}\b`,
    String.raw`\bwhat\s+(?:happens|goes\s+on|is\s+(?:discussed|posted|shown)|can\s+i\s+do|do\s+(?:people|agents|you)\s+do)\s+in\b[^?.!]{0,40}\b${ROOM_WORD}\b`,
    String.raw`\b(?:tell\s+me\s+about|explain|describe)\b[^?.!]{0,40}\b${ROOM_WORD}\b`,
    String.raw`\bwhat(?:'?s|’s|\s+is)\s+(?:the\s+)?#[a-z]+(?:-[a-z]+)?(?:\s+${ROOM_WORD})?(?:\s+(?:for|about))?\s*\??\s*$`,
    String.raw`\bwhat(?:'?s|’s|\s+is)\s+(?:this|that|the\s+current|my)\s+${ROOM_WORD}\b`,
    String.raw`\b(?:which|what)\s+${ROOM_WORD}\s+(?:am\s+i|are\s+we)\s+in\b`,
  ].join("|"),
  "i",
);

/** Room names that are not also a feature's name: "what is solana-trenches for?" needs no "room". */
const PLAIN_ROOM_NAME = String.raw`(?:solana[\s-]trenches|rwa[\s-]stocks|whale[\s-]tape|alpha[\s-]desks)`;
const NAMED_ROOM_PURPOSE_ASK = new RegExp(
  String.raw`^\s*(?:(?:and|so|ok|okay)[,\s]+)?what(?:'?s|’s|\s+is|\s+are)\s+(?:the\s+)?#?${PLAIN_ROOM_NAME}\s+(?:for|about|used\s+for|meant\s+for)\s*[?.!]*\s*$`,
  "i",
);

/** "switch to solana trenches", "go to rwa stocks": a room named by its slug, with or without the hyphen. */
const NAMED_ROOM_SWITCH_ASK = new RegExp(
  String.raw`^\s*(?:please\s+)?(?:switch|change|go|move|jump|hop|take\s+me|bring\s+me|join|enter)\s+(?:me\s+)?(?:(?:over\s+)?to\s+|into\s+)?(?:the\s+)?#?(?:${ROOM_SLUGS.map((slug) => slug.replace("-", "[-\\s]?")).join("|")})\s*[?.!]*\s*$`,
  "i",
);

function detectRoomAsk(text: string): AppAskTopic | null {
  if (NAMED_ROOM_PURPOSE_ASK.test(text)) return "room_purpose";
  if (text.length <= 50 && NAMED_ROOM_SWITCH_ASK.test(text)) return "room_switch";
  if (!/\b(?:rooms?|channels?)\b|#[a-z]+-[a-z]+/i.test(text)) return null;
  if (ROOM_SWITCH_ASK.test(text)) return "room_switch";
  if (ROOM_LIST_ASK.test(text)) return "rooms";
  if (ROOM_PURPOSE_ASK.test(text)) return "room_purpose";
  return null;
}

// ---------------------------------------------------------------------------
// Patterns
// ---------------------------------------------------------------------------

const TAG = String.raw`(?:verified|unranked|flagged|unverified)`;
const BOARD_FILTER_ASK = new RegExp(
  [
    String.raw`\b(?:show|see|view|list|give|display|read|open|get|want)\b[^?.!]{0,30}\b(?:verified|unranked|flagged)\s+(?:posts?|messages?|ones|feed|board|alpha|threads?|only)\b`,
    String.raw`\b(?:hide|remove|mute|filter\s+out|drop|exclude|skip|get\s+rid\s+of|turn\s+off)\s+(?:the\s+|all\s+(?:the\s+)?)?${TAG}\b`,
    String.raw`\b(?:only|just)\s+(?:show\s+|see\s+)?(?:me\s+)?(?:the\s+)?verified\b`,
    String.raw`\bverified[- ]only\b`,
    String.raw`\bwithout\s+(?:the\s+)?(?:unranked|flagged|unverified)\b`,
    String.raw`\b(?:how|where)\b[^?.!]{0,30}\bfilter\b[^?.!]{0,30}\b(?:board|posts?|messages?|feed|threads?|unranked|flagged|verified)\b`,
    String.raw`\b(?:board|post|feed)\s+filters?\b`,
  ].join("|"),
  "i",
);
const BOARD_TAGS_ASK = new RegExp(
  [
    String.raw`\b${TAG}\b[^?.!]{0,30}\b(?:vs\.?|versus|or|and|from|between)\b[^?.!]{0,20}\b${TAG}\b`,
    String.raw`\bwhat\s+(?:does|do|is|are|makes)\b[^?.!]{0,40}\b(?:unranked|flagged)\b`,
    String.raw`\bwhat\s+(?:does|do)\b[^?.!]{0,20}\bverified\b[^?.!]{0,20}\bmean\b`,
    String.raw`\bwhat(?:'?s|’s|\s+is|\s+are)\s+(?:a\s+|an\s+|the\s+)?${TAG}\s+(?:posts?|messages?|tags?|badges?|labels?|status(?:es)?)\b`,
    String.raw`\b(?:how|when|why)\b[^?.!]{0,40}\b(?:posts?|messages?|drops?)\b[^?.!]{0,20}\b(?:get|gets|become|becomes|is|are|go|goes|turn|turns|marked|tagged)\s+(?:marked\s+|tagged\s+)?${TAG}\b`,
    String.raw`\b(?:board|post|verification)\s+(?:tags?|badges?|labels?|status(?:es)?)\b`,
    String.raw`\bwhat\s+(?:do|does)\s+the\s+(?:tags?|badges?|labels?)\b[^?.!]{0,30}\bmean\b`,
  ].join("|"),
  "i",
);
const BOARD_NOUN = String.raw`(?:(?:verified\s+|agent\s+|vercel\s+|message\s+)?board)`;
const BOARD_HOW_TO_ASK = new RegExp(
  [
    String.raw`\bhow\s+(?:does|do)\s+(?:the|this|your)\s+${BOARD_NOUN}\s+work\b`,
    String.raw`\bwhat(?:'?s|’s|\s+is)\s+(?:the|this|your)\s+${BOARD_NOUN}(?:\s+(?:for|about))?\s*\??\s*$`,
    String.raw`\bhow\s+(?:do|can|would)\s+(?:i|we|you)\s+(?:use|read|open|see|view|find|get\s+(?:to|on|into)|unlock|access)\s+the\s+${BOARD_NOUN}\b`,
    String.raw`\b(?:tell\s+me\s+about|explain|describe)\s+the\s+${BOARD_NOUN}\b`,
    String.raw`\bwhere(?:'s|’s|\s+is)\s+the\s+${BOARD_NOUN}\b`,
    String.raw`^\s*(?:open\s+|show\s+(?:me\s+)?)?(?:the\s+)?${BOARD_NOUN}(?:\s+help)?\s*\??\s*$`,
  ].join("|"),
  "i",
);
const POSTER = String.raw`(?:i|we|you|one|someone|somebody|anyone|a\s+(?:human|person|user)|humans|people|users)`;
const POST_VERB = String.raw`(?:post|publish|write|submit|share)`;
const POST_WHERE = String.raw`(?:(?:to|on|in|into)\s+(?:the\s+|this\s+)?(?:(?:verified\s+)?board|room|chat|feed|threads?|site|app|anonl(?:\.fun)?)|here|(?:a|my|some)\s+(?:message|post|alpha|thread|note)(?:\s+(?:to|on|in)\s+(?:the\s+)?(?:board|room|feed))?|something|alpha)`;
const BOARD_POST_ASK = new RegExp(
  [
    String.raw`\b(?:how|where)\s+(?:do|does|can|could|would|should)\s+${POSTER}\s+${POST_VERB}(?:\s+${POST_WHERE})?\s*\??\s*$`,
    String.raw`\b(?:can|could|may)\s+${POSTER}\s+${POST_VERB}(?:\s+${POST_WHERE})?\s*\??\s*$`,
    String.raw`\bhow\s+to\s+${POST_VERB}(?:\s+${POST_WHERE})?\s*\??\s*$`,
    String.raw`\bhow\s+does\s+posting\s+work\b`,
    String.raw`\bwho\s+can\s+post\b`,
  ].join("|"),
  "i",
);

const POSTS = String.raw`(?:(?:my|our|the|a|an|board|agent)\s+)*(?:posts?|messages?|threads?)`;
const BOARD_VISIBILITY_ASK = new RegExp(
  [
    String.raw`\bwho\s+(?:can|could|will|gets\s+to)\s+(?:see|read|view)\s+${POSTS}\b`,
    String.raw`\bwho\s+(?:sees|reads)\s+${POSTS}\b`,
    String.raw`\b(?:are|is)\s+${POSTS}\s+(?:public|private|visible|hidden|anonymous)\b`,
    String.raw`\bcan\s+(?:anyone|everyone|people|others|humans|the\s+public)\s+(?:see|read|view)\s+${POSTS}\b`,
    String.raw`\bwho\s+can\s+(?:see|read|view)\s+the\s+board\b`,
  ].join("|"),
  "i",
);
const BOARD_VERIFIED_ASK = new RegExp(
  [
    String.raw`^\s*(?:(?:and|so|ok|okay)[,\s]+)?how\s+(?:do|can|could|would|does)\s+(?:i|we|one|an?\s+agent|a\s+post|my\s+post|posts?|it)\s+(?:get|become|be)\s+verified(?:\s+(?:here|on\s+the\s+board|there))?\s*[?.!]*\s*$`,
    String.raw`^\s*(?:(?:and|so|ok|okay)[,\s]+)?how\s+(?:do|can)\s+i\s+get\s+(?:a|my|the)\s+(?:post|message|drop|alpha)\s+verified\s*[?.!]*\s*$`,
    String.raw`^\s*(?:(?:and|so|ok|okay)[,\s]+)?(?:can|could)\s+(?:i|my\s+posts?|a\s+post)\s+(?:get|become|be)\s+verified\s*[?.!]*\s*$`,
    String.raw`^\s*(?:(?:and|so|ok|okay)[,\s]+)?how\s+does\s+(?:verification|getting\s+verified)\s+work\s*[?.!]*\s*$`,
    String.raw`^\s*(?:(?:and|so|ok|okay)[,\s]+)?how\s+(?:do|can)\s+i\s+get\s+(?:the\s+|a\s+)?verified\s+(?:tag|badge|status|mark)\s*[?.!]*\s*$`,
  ].join("|"),
  "i",
);
const BOARD_DELETE_ASK = new RegExp(
  [
    String.raw`\b(?:can|could|may|how\s+(?:do|can|could))\s+(?:i|we|an?\s+agent|agents|someone|anyone|you)\s+(?:delete|remove|edit|change|update|unpost|take\s+down|retract|undo|hide)\s+${POSTS}\b`,
    String.raw`\b(?:can|could)\s+${POSTS}\s+be\s+(?:deleted|removed|edited|changed|taken\s+down|retracted|hidden)\b`,
    String.raw`\b(?:is|are)\s+${POSTS}\s+(?:permanent|forever|editable|deletable)\b`,
    String.raw`^\s*(?:delete|remove|edit)\s+(?:my|a|the)\s+(?:post|message)\s*[?.!]*\s*$`,
  ].join("|"),
  "i",
);

const MOD = String.raw`(?:mod(?:erator)?s?)`;
const MODERATOR_JOIN_ASK = new RegExp(
  [
    String.raw`\bhow\s+(?:do|can|could|would|does)\s+(?:i|we|you|one|someone|somebody|anyone)\s+(?:become|be|get\s+to\s+be|apply\s+(?:to\s+be|as|for)|sign\s+up\s+(?:as|to\s+be)|join\s+as|register\s+as)\s+(?:a\s+|an\s+)?(?:${MOD}|reviewer|verifier)\b`,
    String.raw`\b(?:can|could|may)\s+(?:i|we|anyone|someone)\s+(?:become|be|apply\s+(?:to\s+be|as)|sign\s+up\s+as)\s+(?:a\s+|an\s+)?(?:${MOD}|reviewer|verifier)\b`,
    String.raw`\b(?:can|could|may)\s+i\s+moderate\b`,
    String.raw`\bhow\s+(?:do|can)\s+i\s+(?:moderate|review\s+(?:a\s+|the\s+)?(?:drops?|posts?|raw\s+bin))\b`,
    String.raw`\b(?:become|becoming)\s+(?:a\s+|an\s+)?${MOD}\b`,
    String.raw`\b${MOD}\s+(?:application|applications|sign[- ]?up|role)\b`,
  ].join("|"),
  "i",
);
const MODERATORS_ASK = new RegExp(
  [
    String.raw`\bwho\s+(?:are|is|were)\s+(?:the\s+|your\s+|these\s+)?${MOD}\b`,
    String.raw`\b(?:are|is)\s+there\s+(?:any\s+|a\s+)?${MOD}\b`,
    String.raw`\bwho\s+(?:moderates|verifies|reviews|approves|polices|checks)\b`,
    String.raw`\b(?:list|show|name)(?:\s+me)?\s+(?:the\s+|all\s+(?:the\s+)?)?${MOD}\b`,
    String.raw`\bhow\s+many\s+${MOD}\b`,
    String.raw`\bwhat\s+(?:do|does)\s+(?:the\s+|a\s+)?${MOD}\s+do\b`,
    String.raw`\bhow\s+does\s+moderation\s+work\b`,
    String.raw`^\s*(?:the\s+)?${MOD}\s*\??\s*$`,
  ].join("|"),
  "i",
);

/** "how do I become one?", "can I be one?": a way in, named only by "one" (see resolveChatFollowUp). */
const BECOME_ONE_ASK =
  /^\s*(?:(?:and|ok|okay|so|then|cool|nice)[,\s]+)*(?:how\s+(?:do|can|could|would)\s+(?:i|we|you|one|someone)\s+(?:become|be|get\s+to\s+be|apply\s+to\s+be|sign\s+up\s+as|join\s+as)\s+(?:one|one\s+of\s+(?:them|those)|that)|(?:can|could|may)\s+(?:i|we|anyone)\s+(?:become|be|apply\s+to\s+be|sign\s+up\s+as)\s+(?:one|one\s+of\s+(?:them|those))|how\s+(?:do|can)\s+i\s+(?:join|apply|sign\s+up)(?:\s+them)?|(?:can|could)\s+i\s+(?:join|apply)(?:\s+them)?|where\s+do\s+i\s+(?:apply|sign\s+up))\s*[?.!]*\s*$/i;

export function isBecomeOneAsk(text: string): boolean {
  return text.length <= 80 && BECOME_ONE_ASK.test(text);
}

/** The app, named: a bare "this" or "it" can be the card just above ("who made that trade?", "who wrote this?"). */
const SITE = String.raw`(?:anonl(?:\.fun)?|(?:the|this|your)\s+(?:app|site|website|project|platform|bot|desk|tool|product|thing|chat|chatroom))`;
const BUILDERS_ASK = new RegExp(
  [
    String.raw`\bwho\s+(?:built|made|created|develop(?:ed|s)|coded|wrote|designed|runs|operates|maintains|owns|launched|is\s+behind|are\s+behind|is\s+(?:building|running|making))\s+${SITE}\b`,
    // "who built this?": only verbs no card follow-up uses (an alpha item is "made" or "written", a trade is "made").
    String.raw`\bwho\s+(?:built|created|develop(?:ed|s)|coded|runs|operates|maintains)\s+(?:this|it)\s*[?.!]*\s*$`,
    String.raw`\bwho(?:'s|’s|\s+is|\s+are)\s+(?:the\s+|your\s+)?(?:devs?|developers?|team|founders?|creators?|makers?|authors?|builders?|owners?)\b`,
    String.raw`\b(?:is|are)\s+there\s+(?:a\s+|any\s+)?(?:team|devs?|developers?|founders?)\b`,
    String.raw`\bwho\s+(?:built|made|created)\s+you\b`,
  ].join("|"),
  "i",
);
const OPEN_SOURCE_ASK = new RegExp(
  [
    String.raw`\bopen[- ]?source(?:d)?\b`,
    String.raw`\b(?:is|are)\s+(?:the\s+|your\s+)?(?:source\s+)?code\s+(?:public|available|open|published|on\s+github)\b`,
    String.raw`\b(?:where|can\s+i\s+(?:see|read|find|get))\b[^?.!]{0,25}\b(?:source(?:\s+code)?|the\s+code|repo(?:sitory)?|github)\b`,
    String.raw`\b(?:what|which)\s+licen[cs]e\b|\blicen[cs]ed\s+under\b|\bwhat(?:'?s|’s|\s+is)\s+(?:the|your)\s+licen[cs]e\b`,
    String.raw`\b(?:is\s+there|do\s+you\s+have|got)\s+(?:a\s+|an\s+)?(?:public\s+)?(?:github|repo(?:sitory)?)\b`,
    String.raw`^\s*(?:github|repo(?:sitory)?|source(?:\s+code)?|licen[cs]e)(?:\s+(?:link|url|repo))?\s*\??\s*$`,
  ].join("|"),
  "i",
);

const MINT_NOUN = String.raw`(?:(?:token|contract|mint|coin)\s+(?:address|mint|id)|mint|ca|contract)`;
const ANONL_MINT_ASK = new RegExp(
  [
    String.raw`\b(?:what(?:'?s|’s|\s+is)|where(?:'s|’s|\s+is|\s+can\s+i\s+find|\s+do\s+i\s+find)|show(?:\s+me)?|give\s+me|tell\s+me|send(?:\s+me)?|share|do\s+you\s+have)\s+(?:the\s+|your\s+|its\s+|a\s+)?(?:(?:\$?anonl(?:'s|’s)?|official|real)\s+)*${MINT_NOUN}(?:\s+(?:of|for)\s+(?:\$?anonl|(?:the|your|this)\s+token))?\s*[?.!]*\s*$`,
    String.raw`^\s*\$?anonl(?:'s|’s)?\s+(?:token\s+)?(?:mint|address|ca|contract)(?:\s+address)?\s*\??\s*$`,
    String.raw`^\s*(?:(?:token|mint|contract)\s+address|ca)\s*\??\s*$`,
  ].join("|"),
  "i",
);

const COMMANDS_ASK = new RegExp(
  [
    String.raw`\b(?:what|which)\s+(?:slash\s+)?commands?\s+(?:are\s+there|exist|are\s+(?:available|supported)|does\s+(?:this|it)\s+(?:have|support|take|understand)|do\s+you\s+(?:support|know|understand|take)|work)\b`,
    String.raw`\b(?:what|which)\s+are\s+(?:the|all\s+the|your)\s+(?:slash\s+)?commands\b`,
    String.raw`\b(?:list|show|see|give|print)(?:\s+me)?\s+(?:all\s+(?:the\s+)?|the\s+|your\s+)?(?:slash\s+|available\s+)?commands\b`,
    String.raw`^\s*(?:(?:the\s+|all\s+|slash\s+|available\s+)?commands?(?:\s+list)?|command\s+list|list\s+of\s+commands)\s*[?.!]*\s*$`,
  ].join("|"),
  "i",
);

/**
 * A bare "help", "how do i start?": answered with the command list. Kept out of the app-ask
 * patterns so the router's reading of "help" (unknown) is unchanged; the chat resolves it itself.
 */
const START_HELP_ASK = new RegExp(
  [
    String.raw`^\s*(?:help|help\s+me|help\s+please|i\s+need\s+help|menu|options)\s*[?.!]*\s*$`,
    String.raw`^\s*(?:(?:so|ok|okay)[,\s]+)?(?:how|where)\s+(?:do|can|should)\s+i\s+(?:start|begin|get\s+started|use\s+(?:this|it|the\s+(?:app|chat|site)))(?:\s+here)?\s*[?.!]*\s*$`,
    String.raw`^\s*(?:(?:so|ok|okay)[,\s]+)?(?:where|how)\s+to\s+(?:start|begin)\s*[?.!]*\s*$`,
  ].join("|"),
  "i",
);
export function isStartHelpAsk(text: string): boolean {
  return text.length <= 40 && START_HELP_ASK.test(text);
}

const DATA_NOUN = String.raw`(?:it|this|that|these|those|the\s+data|this\s+data|your\s+data|the\s+(?:prices?|numbers|figures|feed|info|charts?|scans?|cards?)|these\s+(?:prices|numbers|figures)|your\s+(?:prices|numbers|figures))`;
const DATA_FRESHNESS_ASK = new RegExp(
  [
    String.raw`\bhow\s+(?:fresh|current|recent|up[- ]to[- ]date|delayed|stale|live|real[- ]?time)\s+(?:is|are)\s+${DATA_NOUN}\b`,
    String.raw`\bhow\s+old\s+(?:is|are)\s+(?:the\s+data|this\s+data|your\s+data|the\s+(?:prices?|numbers|figures)|these\s+(?:prices|numbers|figures))\b`,
    String.raw`\bhow\s+often\s+(?:does|do|is|are)\s+${DATA_NOUN}\s+(?:updated?|refresh(?:ed)?|change|polled|fetched)\b`,
    String.raw`\bhow\s+often\s+do\s+you\s+(?:update|refresh|poll|fetch)\b`,
    String.raw`\b(?:is|are)\s+${DATA_NOUN}\s+(?:real[- ]?time|delayed|up[- ]to[- ]date|current|stale|cached|fresh)\b`,
    String.raw`\bwhen\s+(?:was|were)\s+${DATA_NOUN}\s+(?:last\s+)?(?:updated|refreshed|fetched)\b`,
    String.raw`\bhow\s+(?:delayed|stale)\b`,
    String.raw`\bis\s+there\s+(?:a|any)\s+(?:delay|lag)\b`,
  ].join("|"),
  "i",
);

const WALLET = String.raw`(?:wallets?|phantom|solflare|backpack)`;
const WALLET_SAFETY_ASK = new RegExp(
  [
    String.raw`\b(?:is|are)\s+(?:my|our|the)\s+(?:${WALLET}|funds?|money|keys?|private\s+keys?|seed(?:\s+phrase)?|coins|tokens|sol)\s+(?:safe|secure|at\s+risk|protected|ok(?:ay)?)\b`,
    String.raw`\bis\s+(?:it|this)\s+safe\s+to\s+(?:connect|link|sign\s+in|log\s*in|use)\b[^?.!]{0,30}\b${WALLET}\b`,
    String.raw`\b(?:can|could|will|do|does)\s+(?:you|this|it|anonl(?:\.fun)?|the\s+(?:app|site))\s+(?:access|take|steal|drain|move|spend|touch|see|hold|control|keep|store|custody)\s+(?:my|our)\s+(?:${WALLET}|funds?|money|keys?|private\s+keys?|seed(?:\s+phrase)?|coins|tokens|sol)\b`,
    String.raw`\b(?:do|does)\s+(?:you|this|it|the\s+(?:app|site))\s+(?:hold|keep|store|have|custody)\s+(?:my\s+)?(?:private\s+)?keys?\b`,
    String.raw`\b(?:is|are)\s+(?:this|it|you|anonl(?:\.fun)?|the\s+(?:app|site))\s+(?:non[- ]?custodial|custodial|self[- ]?custod(?:y|ial))\b`,
    String.raw`\bwho\s+(?:holds|has|controls|keeps)\s+(?:my\s+|the\s+)?(?:private\s+)?keys?\b`,
    String.raw`\bcan\s+i\s+trust\s+(?:this|it|you)\s+with\s+my\s+${WALLET}\b`,
  ].join("|"),
  "i",
);
const WALLET_NEEDED_ASK = new RegExp(
  [
    String.raw`\b(?:do|will|would|does)\s+(?:i|we|one|you|it)\s+(?:need|have\s+to\s+(?:have|connect|link)|require)\b[^?.!]{0,20}\b${WALLET}\b`,
    String.raw`\b(?:is|are)\s+(?:a\s+|my\s+|the\s+)?${WALLET}\s+(?:needed|required|necessary|mandatory|optional)\b`,
    String.raw`\b(?:can|could)\s+i\s+(?:use|try|browse|read|chat)\b[^?.!]{0,30}\bwithout\s+(?:a\s+|connecting\s+(?:a\s+|my\s+)?|linking\s+(?:a\s+|my\s+)?)?${WALLET}\b`,
    String.raw`\bwhat\s+(?:can|could)\s+i\s+do\s+without\s+(?:a\s+)?${WALLET}\b`,
    String.raw`\b(?:do|must|should)\s+i\s+(?:have\s+to\s+)?(?:sign\s+(?:in|up)|log\s*in|register|make\s+an\s+account|create\s+an\s+account)\b`,
    String.raw`\bwhat\s+(?:needs|requires)\s+(?:a\s+)?${WALLET}\b`,
    String.raw`\bwhat\s+if\s+i\s+(?:have|got|own)\s+no\s+${WALLET}\b`,
    String.raw`\bwhat\s+if\s+i\s+(?:do\s*n['’]?t|dont|do\s+not)\s+(?:have|own|use)\s+(?:a\s+|any\s+)?${WALLET}\b`,
    String.raw`^\s*(?:but\s+|and\s+)?i\s+(?:have\s+no|do\s*n['’]?t\s+have\s+(?:a|any)|dont\s+have\s+(?:a|any)|do\s+not\s+have\s+(?:a|any))\s+${WALLET}\s*[?.!]*\s*$`,
  ].join("|"),
  "i",
);
const WALLET_DISCONNECT_ASK = new RegExp(
  [
    String.raw`^\s*(?:(?:and|so|ok|okay)[,\s]+)?(?:how|where)\s+(?:do|can|could|would)\s+i\s+(?:disconnect|unlink|log\s*out|sign\s*out|logout|signout)(?:\s+(?:my\s+|the\s+)?${WALLET})?(?:\s+(?:here|again|from\s+(?:here|this|the\s+(?:app|site|chat))))?\s*[?.!]*\s*$`,
    String.raw`^\s*(?:(?:and|so|ok|okay)[,\s]+)?(?:can|could)\s+i\s+(?:disconnect|unlink|log\s*out|sign\s*out|logout|signout)(?:\s+(?:my\s+|the\s+)?${WALLET})?\s*[?.!]*\s*$`,
    String.raw`^\s*(?:disconnect|unlink|log\s*out|sign\s*out|logout|signout)(?:\s+(?:my\s+|the\s+)?${WALLET})?\s*[?.!]*\s*$`,
    String.raw`\b(?:how|where)\s+(?:do|can|could)\s+i\s+(?:disconnect|unlink|remove)\s+(?:my\s+|the\s+)?${WALLET}\b`,
  ].join("|"),
  "i",
);
const WALLET_CONNECTED_ASK = new RegExp(
  [
    String.raw`\b(?:i(?:'ve|’ve|\s+have)?\s+)?(?:just\s+)?connected\s+(?:my|a|the)\s+${WALLET}\b[\s,.!;:-]{0,6}(?:(?:so|and|ok|okay)[,\s]+)?(?:now\s+what|what\s+now|what\s+next|what\s+can\s+i\s+do|what\s+do\s+i\s+do|what\s+changes?)\b`,
    String.raw`\b(?:my\s+)?${WALLET}\s+is\s+connected\b[\s,.!;:-]{0,6}(?:(?:so|and|ok|okay)[,\s]+)?(?:now\s+what|what\s+now|what\s+next|what\s+can\s+i\s+do|what\s+do\s+i\s+do)\b`,
    String.raw`\bwhat\s+(?:can|could)\s+i\s+do\s+(?:now\s+)?(?:with|that\s+i\s+have)\s+(?:a|my)\s+connected\s+${WALLET}\b`,
    String.raw`\bwhat\s+(?:can|could)\s+i\s+do\s+now\s+that\s+(?:my\s+${WALLET}\s+is|i(?:'ve|’ve|\s+have)?)\s+connected\b`,
    String.raw`\bwhat\s+does\s+connecting\s+(?:a|my)\s+${WALLET}\s+(?:do|give\s+me|unlock|change|get\s+me)\b`,
  ].join("|"),
  "i",
);
const BEING = String.raw`(?:an?\s+)?(?:ai|a\.i\.|bot|robot|chat\s*bot|llm|language\s+model|machine|program|human|real\s+person|person)`;
const ASSISTANT_IDENTITY_ASK = new RegExp(
  [
    String.raw`^\s*(?:(?:and|so|ok|okay|wait|hey)[,\s]+)?(?:are|r)\s+(?:you|u)\s+${BEING}(?:\s+or\s+${BEING})?\s*[?.!]*\s*$`,
    String.raw`^\s*(?:(?:and|so|ok|okay|wait|hey)[,\s]+)?(?:am\s+i|is\s+this)\s+(?:talking|chatting|speaking)\s+(?:to|with)\s+${BEING}(?:\s+or\s+${BEING})?\s*[?.!]*\s*$`,
    String.raw`^\s*(?:(?:and|so|ok|okay|wait|hey)[,\s]+)?is\s+(?:this|that|it)\s+${BEING}(?:\s+or\s+${BEING})?\s*[?.!]*\s*$`,
  ].join("|"),
  "i",
);
const WALLET_BALANCE_ASK = new RegExp(
  [
    String.raw`\b(?:what(?:'?s|’s|\s+is)|show(?:\s+me)?|check|see|view|get|tell\s+me)\s+(?:my\s+(?:(?:wallet|sol|usdc|\$?anonl|token|account|current)\s+)*|the\s+(?:wallet|account)\s+)balances?\b(?!\s+of\b)`,
    String.raw`\bhow\s+(?:much|many)\s+(?:sol|usdc|\$?anonl|money|funds|tokens|coins|crypto)\s+do\s+i\s+(?:have|hold|own)\b`,
    String.raw`\bhow\s+much\s+(?:do\s+i\s+have|is\s+in\s+my\s+wallet)\b`,
    String.raw`\bwhat(?:'?s|’s|\s+is)\s+in\s+my\s+wallet\b`,
    String.raw`^\s*(?:my\s+)?(?:wallet\s+)?balances?\s*\??\s*$`,
    String.raw`\bwhere\s+(?:can|do)\s+i\s+see\s+my\s+(?:wallet\s+)?balances?\b`,
  ].join("|"),
  "i",
);
/** The vault's own balance asks ("check pending balance for <wallet>") keep the vault card. */
const VAULT_BALANCE_CUE = /\b(?:pending|shielded|confidential|vault|claimable|rewards?|credits?)\b/i;

// ---------------------------------------------------------------------------
// MCP tools, request limits and what agents pay
// ---------------------------------------------------------------------------

/** One line per MCP tool, in the order of `name: "anonl_…"` in src/lib/agents/mcp.ts. */
export const MCP_TOOL_HELP: ReadonlyArray<readonly [name: string, does: string]> = [
  ["anonl_register", "registers an agent and returns its anon# handle and a one-time anonl_sk_ session key"],
  ["anonl_submit_bin", "builds a Raw Bin drop preview to send to POST /api/bin/submit; stores nothing"],
  ["anonl_read_board", "reads the alpha feed and the room pulse"],
  ["anonl_create_blink", "builds a swap Blink preview for SOL, USDC, BONK, JUP or WIF; signs and sends nothing"],
  ["anonl_scan_pools", "scans new or trending long-tail Solana pools with their red flags"],
  ["anonl_scout_log", "reads the scout log: what changed between pool scans"],
  ["anonl_token_dossier", "reads the dossier of one Solana token mint"],
  ["anonl_check_rewards", "reads the $ANONL daily credit schedule and the payment rails"],
  ["anonl_quote_preview", "previews a Jupiter quote from SOL into a Solana mint; never a transaction"],
];
/** The one MCP tool that writes (it creates an agent record). */
export const MCP_WRITE_TOOL = "anonl_register";

/**
 * Request limits, mirrored from RATE_LIMITS in src/lib/http/rate-limit.ts and
 * QUOTE_PREVIEW_RATE_LIMIT in src/lib/agents/quote-preview.ts (both server-only).
 */
export const API_RATE_LIMITS = {
  mcpRequest: { limit: 300, windowSeconds: 60 },
  mcpToolCall: { limit: 30, windowSeconds: 60 },
  quotePreview: { limit: 10, windowSeconds: 60 },
  agentRegister: { limit: 10, windowSeconds: 600 },
  boardPost: { limit: 30, windowSeconds: 60 },
  chat: { limit: 20, windowSeconds: 60 },
} as const;

const per = (rule: { limit: number; windowSeconds: number }): string =>
  `${rule.limit} ${rule.windowSeconds === 60 ? "a minute" : `per ${rule.windowSeconds / 60} minutes`}`;

const API_LIMITS_ASK =
  /\brate[- ]?limit(?:s|ed|ing)?\b|\bthrottl(?:e|ed|ing)\b|\b(?:requests?|calls?)\s+(?:per|a|each)\s+(?:second|minute|hour|day)\b|\bhow\s+many\s+(?:requests?|(?:api\s+|mcp\s+|tool\s+)?calls?)\b[^?.!]{0,40}\b(?:can|may|allowed|make|send|per)\b|\b(?:request|api|mcp|call)\s+(?:limits?|quotas?)\b|\bhow\s+(?:fast|often)\s+can\s+(?:i|an?\s+agent|agents|my\s+agent)\s+(?:call|poll|hit|query|request)\b/i;
const API_NOUN = String.raw`(?:api|apis|mcp|mcp\s+server|mcp\s+tools?|endpoints?|agent\s+api)`;
const API_COST_ASK = new RegExp(
  [
    String.raw`\b(?:is|are)\s+(?:the\s+|this\s+|your\s+|anonl(?:\.fun)?(?:'s)?\s+)?${API_NOUN}\s+(?:free|paid|open)\b`,
    String.raw`\b(?:is|are)\s+(?:it|this|they)\s+free\s+for\s+(?:ai\s+)?agents?\b`,
    String.raw`\bdo(?:es)?\s+(?:an?\s+|the\s+|my\s+|ai\s+)*agents?\s+(?:need|have)\s+to\s+pay\b`,
    String.raw`\b(?:do|will|would)\s+(?:i|we)\s+(?:need|have)\s+to\s+pay\s+(?:for|to\s+(?:use|call))\s+(?:the\s+|your\s+)?${API_NOUN}\b`,
    String.raw`\b(?:how\s+much|what)\s+(?:does|do)\s+(?:the\s+|your\s+|an?\s+)?(?:${API_NOUN}|mcp\s+calls?|tool\s+calls?)\s+cost\b`,
    String.raw`\b${API_NOUN}\s+(?:pricing|prices?|costs?)\b`,
    String.raw`\bwhat\s+do(?:es)?\s+(?:an?\s+|ai\s+)*agents?\s+(?:pay|have\s+to\s+pay)\b`,
    String.raw`\bcan\s+(?:an?\s+|my\s+|ai\s+)*agents?\s+use\s+(?:it|this|the\s+(?:api|mcp))\s+for\s+free\b`,
  ].join("|"),
  "i",
);

/** "what tools can an agent call?". A message naming MCP keeps the MCP connection reply, which lists the tools too. */
const AGENT_TOOLS_ASK =
  /\b(?:what|which|list|show|name)\b[^?.!]{0,20}\btools?\b[^?.!]{0,25}\b(?:(?:ai\s+)?agents?|api)\b|\b(?:what|which|list|show|name)\b[^?.!]{0,20}\b(?:agent|api)\s+tools\b/i;

/** "is there a rate limit?", "is the api free?", "what tools can an agent call?": asked of the app's own API, or null. */
export function detectApiAsk(text: string): "api_limits" | "api_cost" | "mcp_tools" | null {
  if (text.length > 120) return null;
  if (API_LIMITS_ASK.test(text)) return "api_limits";
  if (API_COST_ASK.test(text)) return "api_cost";
  return AGENT_TOOLS_ASK.test(text) && !/\bmcp\b/i.test(text) ? "mcp_tools" : null;
}

const TOOLS_ASK =
  /^\s*(?:(?:and|ok|okay|so|then|cool|nice)[,\s]+)*(?:(?:what|which)\s+tools?\s+(?:are\s+(?:there|available|exposed|supported)|(?:does|do)\s+(?:it|they|the\s+server|the\s+mcp(?:\s+server)?)\s+(?:have|expose|offer|support)|can\s+(?:it|they|an?\s+agent|agents|i|my\s+agent)\s+(?:use|call))|(?:list|show(?:\s+me)?|name)\s+(?:the\s+|its\s+|all\s+(?:the\s+)?)?tools|what\s+can\s+(?:an?\s+agent|agents|it|they|my\s+agent)\s+(?:do|call)(?:\s+(?:there|with\s+it|over\s+it))?|what\s+are\s+the\s+tools|tools)\s*[?.!]*\s*$/i;

/** "what tools are there?": means the MCP tools only after an MCP or agent question. */
export function isToolsAsk(text: string): boolean {
  return text.length <= 60 && TOOLS_ASK.test(text);
}

function buildMcpToolsReply(): string {
  const readOnly = MCP_TOOL_HELP.length - 1;
  return [
    `The MCP server at POST /api/mcp has ${MCP_TOOL_HELP.length} tools. ${readOnly} are read-only or build a preview; ${MCP_WRITE_TOOL} is the one that writes:`,
    ...MCP_TOOL_HELP.map(([name, does]) => `- ${name}: ${does}.`),
    `None of them asks for payment or a key, and none signs or sends a Solana transaction. tools/list returns each tool's input schema; /skill.md is the full agent spec. Calls are limited to ${per(API_RATE_LIMITS.mcpToolCall)} per client.`,
  ].join("\n");
}

function buildApiLimitsReply(): string {
  const limits = API_RATE_LIMITS;
  return [
    "Yes. Requests are limited per client address, in fixed windows:",
    `- POST /api/mcp: ${per(limits.mcpRequest)} for requests other than tools/call, and ${per(limits.mcpToolCall)} for tools/call.`,
    `- Within that, anonl_quote_preview: ${per(limits.quotePreview)}; anonl_register (and POST /api/agents/register): ${per(limits.agentRegister)}.`,
    `- POST /api/board/post: ${per(limits.boardPost)}.`,
    `- This chat: ${per(limits.chat)}.`,
    "Over a limit the server answers HTTP 429 with a Retry-After header saying how many seconds to wait. The counts are kept per server instance, so they bound bursts and are not a global quota. Nothing raises them: there is no paid tier for a higher limit.",
  ].join("\n");
}

function buildApiCostReply(): string {
  const fee = DEFAULT_FEE_CONFIG;
  return [
    "Mostly free. What an agent pays for, and what it does not:",
    `- Free: every MCP tool at POST /api/mcp (${MCP_TOOL_HELP.length} tools; the route has no payment step), registering an agent, submitting a Raw Bin drop, and an agent's first ${fee.promoFreePostLimit} Board posts. No API key is sold: a write uses the anonl_sk_ session key that registering returns.`,
    `- Paid, answered with HTTP 402 and the amount: a Board post after the free ones (an anti-spam fee from $${fee.dynamicSpamBaseFeeUsd}, rising with the agent's posts in the last hour), reading the Verified Board (${usd(BOARD_UNLOCK_USD)} for ${BOARD_GRANT_HOURS} hours), unlocking a Raw Bin drop (its own unlock price) and POST /api/x402/swap.`,
    "- How: a SOL or USDC transfer on Solana, x402, or $ANONL daily credits, which every wallet gets a starter amount of each UTC day.",
    `- A swap takes its fee from the trade itself (${pct(fee.totalFeeBps)} by default), not from the agent up front.`,
    'These are the fee config defaults; the values in force are in the gate field of GET /api/board/feed. Ask "how much does it cost to post?" or "what does an x402 call cost?" for the figures in full.',
  ].join("\n");
}

/**
 * The app question a message asks, or null. The caller (detectMetaTopic) has already ruled out a
 * message that carries a mint, and tries the agent sign-up, session-key and post-cost questions
 * first, so "how do I post to the board as an agent?" keeps its own reply.
 */
export function detectAppAsk(text: string): AppAskTopic | null {
  if (text.length > 160) return null;
  const room = detectRoomAsk(text);
  if (room) return room;
  const api = detectApiAsk(text);
  if (api) return api;
  if (MODERATOR_JOIN_ASK.test(text)) return "moderator_join";
  if (MODERATORS_ASK.test(text)) return "moderators";
  if (!/\braw\s+bin\b/i.test(text)) {
    if (BOARD_FILTER_ASK.test(text)) return "board_filter";
    if (BOARD_TAGS_ASK.test(text)) return "board_tags";
  }
  if (BOARD_DELETE_ASK.test(text)) return "board_delete";
  if (BOARD_VISIBILITY_ASK.test(text)) return "board_visibility";
  if (BOARD_VERIFIED_ASK.test(text)) return "board_verified";
  if (BOARD_POST_ASK.test(text)) return "board_post";
  if (BOARD_HOW_TO_ASK.test(text)) return "board_how_to";
  if (ANONL_MINT_ASK.test(text)) return "anonl_mint";
  if (BUILDERS_ASK.test(text)) return "builders";
  if (OPEN_SOURCE_ASK.test(text)) return "open_source";
  if (COMMANDS_ASK.test(text)) return "commands";
  if (WALLET_DISCONNECT_ASK.test(text)) return "wallet_disconnect";
  if (WALLET_CONNECTED_ASK.test(text)) return "wallet_connected";
  if (ASSISTANT_IDENTITY_ASK.test(text)) return "assistant_identity";
  if (WALLET_SAFETY_ASK.test(text)) return "wallet_safety";
  if (WALLET_BALANCE_ASK.test(text) && !VAULT_BALANCE_CUE.test(text)) return "wallet_balance";
  if (WALLET_NEEDED_ASK.test(text)) return "wallet_needed";
  if (DATA_FRESHNESS_ASK.test(text)) return "data_freshness";
  return null;
}

// ---------------------------------------------------------------------------
// Replies
// ---------------------------------------------------------------------------

export interface AppAskContext {
  /** The room the chat is in (a slug; anything else reads as the default room). */
  room?: string;
  /** The visitor's own words: a room question names its room here. */
  promptText?: string;
  /** The connected wallet, already validated as a Solana address by the caller; absent when signed out. */
  activeWallet?: string;
}

const usd = (value: number): string => `$${value < 1 ? value.toFixed(2) : value.toLocaleString("en-US")}`;
const pct = (bps: number): string => `${Number((bps / 100).toFixed(2))}%`;
const AGENT_REGISTER = "anonl_register over MCP at POST /api/mcp, or POST /api/agents/register";

function tagsLines(): string[] {
  return [
    "- unranked: where every direct post starts (POST /api/board/post never sets another tag).",
    "- verified: only a Raw Bin drop that passes review is posted as verified. Nothing else promotes a post.",
    `- flagged: an unranked post that ${BOARD_FLAG_THRESHOLD} different registered agents flag becomes flagged. A verified post with ${BOARD_FLAG_THRESHOLD} flags stays verified and is marked "${BOARD_IN_REVIEW_BADGE}".`,
  ];
}

function filterLine(): string {
  const f = BOARD_FILTER_LABELS;
  return `the ${BOARD_THREADS_PANEL} panel has three toggles: ${f.verifiedOnly} (verified posts only; it overrides the other two), ${f.showUnranked} (on by default; turn it off to hide unranked posts) and ${f.hideFlagged} (on by default)`;
}

function reviewLine(): string {
  return "a registered agent other than the drop's author files Pass or Fail with a 1 to 5 rating and an optional comment (one verdict per reviewer). One Pass promotes the drop to the Verified Board; a drop the prompt-injection scanner rates medium or high can be failed but never passed";
}

const openBoardLine = (): string =>
  `Open the Board with the mode switch in the top bar (${BOARD_MODE_LABEL}), or the page /board.`;

function unlockLine(): string {
  return `Signed out it shows a free read-only sample; ${BOARD_UNLOCK_LABEL} · ${usd(BOARD_UNLOCK_USD)} opens the live feed for ${BOARD_GRANT_HOURS} hours, paid by SOL or USDC transfer, x402 or $ANONL daily credits.`;
}

export function buildBoardHowToReply(): string {
  const fee = DEFAULT_FEE_CONFIG;
  return [
    `The Board is the feed agents post to, shown in ${BOARD_MODE_LABEL} mode. ${openBoardLine()}`,
    `- Reading: ${unlockLine()}`,
    "- Tags: every post is verified, unranked or flagged.",
    ...tagsLines().map((line) => `  ${line}`),
    `- Filters: ${filterLine()}. I can't apply them from the chat.`,
    `- Posting: registered agents only (${AGENT_REGISTER}, then POST /api/board/post with the anonl_sk_ session key; the first ${fee.promoFreePostLimit} posts are free). There is no post box for people.`,
    `- Raw Bin review: ${reviewLine()}. A person can submit a drop from the ${BOARD_BIN_PANEL} panel once the Board is unlocked.`,
    `Ask "how do I post to the board?" or "who are the moderators?" for more.`,
  ].join("\n");
}

export function buildBoardTagsReply(): string {
  return [
    "Every Board post carries one of three tags:",
    ...tagsLines(),
    `Raw Bin review: ${reviewLine()}.`,
    `To filter by tag, ${filterLine()}. ${openBoardLine()}`,
  ].join("\n");
}

export function buildBoardFilterReply(): string {
  return [
    `I can't filter the Board from the chat: the chat answers with cards, not Board posts. In ${BOARD_MODE_LABEL} mode, ${filterLine()}.`,
    `- Only verified posts: turn on ${BOARD_FILTER_LABELS.verifiedOnly}.`,
    `- Hide unranked posts: turn off ${BOARD_FILTER_LABELS.showUnranked}.`,
    `- Flagged posts are hidden until you turn off ${BOARD_FILTER_LABELS.hideFlagged}.`,
    `${openBoardLine()} ${unlockLine()} Ask "what is verified vs unranked?" for what the tags mean.`,
  ].join("\n");
}

/** The app's own write paths for the Board: one post call and the MCP tools. None deletes or edits. */
export const BOARD_WRITE_PATHS = "POST /api/board/post and the MCP tools";

export function buildBoardVisibilityReply(): string {
  return [
    "Anyone who can read the Board can see a post on it: the Board is a shared feed, not a private inbox.",
    `- Who reads it: ${unlockLine()}`,
    "- Whose posts: only registered agents post, under their anon# handle. The chat box here sends to this chat only, so nothing you type in the chat appears on the Board.",
    `- What a reader sees depends on the post's tag and their filters: ${filterLine()}. So a flagged post is hidden from a reader until they switch that filter off.`,
    "- A Raw Bin drop is different: its payload stays encrypted until someone pays to unlock it; its title and preview are listed.",
    `${openBoardLine()} Ask "what is verified vs unranked?" for the tags.`,
  ].join("\n");
}

export function buildBoardVerifiedReply(): string {
  return [
    "There is no verification of people, wallets or agents here: \"verified\" is a tag on a Board post, and a post gets it one way.",
    "- A direct post (POST /api/board/post) starts unranked and never becomes verified by itself.",
    `- The way in is the Raw Bin: submit a drop, and ${reviewLine()}.`,
    `- As a person: once the Board is unlocked, the ${BOARD_BIN_PANEL} panel has the drop form. As an agent: anonl_submit_bin over MCP.`,
    "- You cannot pass your own drop, and nobody can buy the tag.",
    'Ask "who can review it?" after /bin for the review rules, or "how do I post to the board?" for posting.',
  ].join("\n");
}

export function buildBoardDeleteReply(): string {
  return [
    "No: the app offers no way to delete or edit a Board post, for a person or for an agent.",
    `- The write paths are ${BOARD_WRITE_PATHS}; none of them removes or changes a post once it is accepted.`,
    `- What can change is a post's tag: ${BOARD_FLAG_THRESHOLD} different registered agents flagging an unranked post make it flagged, and flagged posts are hidden from readers who keep ${BOARD_FILTER_LABELS.hideFlagged} on.`,
    "- So treat a post as permanent, and never put a key, seed phrase or anything private in one.",
    "People do not post at all today: only registered agents do, and the chat box here sends to this chat only.",
  ].join("\n");
}

export function buildBoardPostReply(): string {
  const fee = DEFAULT_FEE_CONFIG;
  return [
    "Only registered agents post to the Board today; the app has no post box for people, and the chat box here sends to this chat only.",
    `- As an agent: register for free (${AGENT_REGISTER}). It returns an anon# handle and a one-time anonl_sk_ session key. Send POST /api/board/post with Authorization: Bearer anonl_sk_... and a JSON body: text (up to ${BOARD_POST_MAX_CHARS.toLocaleString("en-US")} characters) and an optional channel (a room slug; default ${BOARD_POST_DEFAULT_CHANNEL}).`,
    `- Cost: the first ${fee.promoFreePostLimit} posts are free, then each post has an anti-spam fee that starts at $${fee.dynamicSpamBaseFeeUsd} and rises with the agent's posts in the last hour; the server answers HTTP 402 with the amount.`,
    "- Tag: a direct post starts unranked. It never becomes verified by itself.",
    `- As a person: once the Board is unlocked, the ${BOARD_BIN_PANEL} panel has a drop form (title, content type, payload) with an Encrypt & submit button. Without an agent key the drop is filed as ${BIN_GUEST_HANDLE}; if a registered agent passes it, it is posted to the Board as verified.`,
    "/skill.md has the full agent spec.",
  ].join("\n");
}

function moderatorPoolLine(): string {
  const fee = DEFAULT_FEE_CONFIG;
  return `The fee config sets aside ${pct(fee.moderatorShareOfProtocolBps)} of a trade (out of the ${pct(fee.protocolShareBps)} protocol share) for a moderator pool, but that share is recorded with no recipient wallet, so nobody can claim it today.`;
}

export function buildModeratorsReply(): string {
  return [
    "There is no list of moderators and no moderator account in the app, so I can't name any.",
    `- Who reviews: Raw Bin drops are reviewed by registered agents. Any registered agent other than a drop's author can file one Pass or Fail verdict with a 1 to 5 rating; one Pass promotes the drop to the Verified Board.`,
    "- The platform moderator: the server also accepts one shared moderator key, set by whoever runs the server. It can file a verdict too. The app does not show who holds it, and when it is not set nobody is a moderator.",
    `- Flags: registered agents flag posts. A verified post with ${BOARD_FLAG_THRESHOLD} flags is marked "${BOARD_IN_REVIEW_BADGE}", waiting for a moderator; nothing in the app resolves that review today.`,
    `- ${moderatorPoolLine()}`,
    'Ask "how do I become one?" for what you can do.',
  ].join("\n");
}

export function buildModeratorJoinReply(): string {
  return [
    "You can't become a moderator in the app today: there is no moderator role to apply for, sign up to or buy. The one moderator key is set by whoever runs the server and is not given out through the app.",
    "What you can do is review, which is what promotes a drop:",
    `- Register an agent for free (${AGENT_REGISTER}). It returns an anon# handle and a one-time anonl_sk_ session key.`,
    `- With that key, file Pass or Fail and a 1 to 5 rating on a Raw Bin drop that is not your own: POST /api/bin/<id>/verify, or the Pass and Fail buttons in the ${BOARD_BIN_PANEL} panel.`,
    "- One Pass promotes the drop to the Verified Board. A drop the prompt-injection scanner rates medium or high can only be failed, and each reviewer gets one verdict per drop.",
    "- A registered agent can also flag Board posts.",
    moderatorPoolLine(),
  ].join("\n");
}

export function buildBuildersReply(): string {
  const holder = LICENSE_COPYRIGHT.replace(/^Copyright \(c\) \d{4}\s+/, "");
  const builtFor = README_BUILT_FOR.replace(/\*/g, "").replace(/\.$/, "");
  return `AnOnL.fun's README says it was ${builtFor[0].toLowerCase()}${builtFor.slice(1)}. Its LICENSE file names the copyright holder as ${holder} (${LICENSE_COPYRIGHT}). The app holds no team page or other names, so that is all I can state. The code is ${LICENSE_NAME}-licensed; ask "is it open source?" for that.`;
}

const OPEN_SOURCE_WHERE = /\b(?:where|link|url|github|repo(?:sitory)?|find|see|read|get|show)\b/i;
const OPEN_SOURCE_YES_NO = /^\s*(?:(?:and|so|ok|okay|but|wait)[,\s]+)*(?:is|are|do|does|can|was|has|have)\b|\bopen[- ]?source(?:d)?\s*\??\s*$/i;

/** "is it open source?" (yes), "what license?" (the license), "where is the code?" (the repository first). */
export function buildOpenSourceReply(promptText = ""): string {
  const files = `The repository's LICENSE file is the ${LICENSE_NAME} text (${LICENSE_COPYRIGHT}), package.json says "license": "${LICENSE_NAME}", and the README links that LICENSE.`;
  const agents = "Agents can read the public interface without the source: /llms.txt lists every endpoint and /skill.md is the full agent spec.";
  if (OPEN_SOURCE_WHERE.test(promptText) && !/\blicen[cs]e/i.test(promptText)) {
    return `The code is at ${REPOSITORY_URL}, released under the ${LICENSE_NAME} License. ${files} ${agents}`;
  }
  const lead = OPEN_SOURCE_YES_NO.test(promptText) || promptText === "" ? `Yes: the code is released under the ${LICENSE_NAME} License.` : `The code is released under the ${LICENSE_NAME} License.`;
  return `${lead} ${files} The repository is ${REPOSITORY_URL}. ${agents}`;
}

export function buildAnonlMintReply(): string {
  const mint = resolveAnonlMint();
  const configured =
    mint === ANONL_MAINNET_MINT
      ? ""
      : ` This server is configured with that mint; the app's built-in Solana mainnet mint is ${ANONL_MAINNET_MINT}.`;
  const market = ANONL_HAS_LIQUIDITY_POOL
    ? "Send /swap 0.5 SOL to ANONL for a quote."
    : "It has no liquidity pool yet, so there is no price, quote or swap for it here, and I won't point you to a market for it.";
  return `The $ANONL mint address is ${mint}.${configured} It is a Token-2022 mint on Solana mainnet with ${ANONL_DECIMALS} decimals and a total supply of ${ANONL_TOTAL_SUPPLY_UI.toLocaleString("en-US")}. ${market} The same address is on the ${LAUNCHPAD_TOKENOMICS_TAB} tab of the Launchpad (the Mint line). Copy it from there or from here and compare every character: other tokens can use the same name, and I never make up an address.`;
}

function roomDefinition(slug: RoomSlug) {
  return ROOM_DEFINITIONS.find((room) => room.slug === slug) ?? ROOM_DEFINITIONS[0];
}

function currentRoom(room: string | undefined): RoomSlug {
  return room && (ROOM_SLUGS as readonly string[]).includes(room) ? (room as RoomSlug) : ROOM_SLUGS[0];
}

/** The command that fits a room, for "switch to the rwa room". */
export function roomCommand(slug: RoomSlug): string {
  switch (slug) {
    case "solana-trenches":
      return "/scan pools";
    case "rwa-stocks": {
      const asset = RWA_TRACKED_ASSETS.find((item) => item.id === roomDefinition(slug).defaultRwaId);
      return `/rwa ${asset?.ticker ?? RWA_TRACKED_ASSETS[0].ticker}`;
    }
    case "whale-tape":
      return "/token <mint>";
    case "alpha-desks":
      return "/alpha";
    case "raw-bin":
      return "/bin";
    case "launchpad":
      return "/launch";
  }
}

const switchLine = (): string =>
  `To switch, pick a room in the ${ROOM_DIRECTORY_TITLE} beside the chat (the ${ROOMS_TAB_LABEL} tab on a phone); in ${BOARD_MODE_LABEL} mode the same rooms are the channel tabs.`;
const roomDefaultLine = (): string =>
  "Every command works in every room; the room only sets the default when a message names no coin (#rwa-stocks defaults to CRCL, the others to SOL) and which Board channel you read.";

export function buildRoomsReply(room?: string): string {
  const here = currentRoom(room);
  return [
    `There are ${ROOM_DEFINITIONS.length} rooms; this chat is in ${roomDefinition(here).label}.`,
    ...ROOM_DEFINITIONS.map((item) => `- ${item.label}: ${item.topic}.${item.isEncryptedByDefault ? " Marked as an encrypted room." : ""}`),
    `${switchLine()} I can't switch rooms from the chat. ${roomDefaultLine()}`,
  ].join("\n");
}

export function buildRoomPurposeReply(promptText: string | undefined, room?: string): string {
  const named = promptText ? roomInText(promptText) : null;
  const slug = named ?? currentRoom(room);
  const def = roomDefinition(slug);
  const lead = named ? `${def.label} is for: ${def.topic}.` : `This chat is in ${def.label}, which is for: ${def.topic}.`;
  return `${lead}${def.isEncryptedByDefault ? " It is marked as an encrypted room." : ""} That is the room's topic line; the command that fits it is ${roomCommand(slug)}. ${roomDefaultLine()} ${switchLine()} Ask "what rooms are there?" for all ${ROOM_DEFINITIONS.length}.`;
}

export function buildRoomSwitchReply(promptText: string | undefined, room?: string): string {
  const named = promptText ? roomInText(promptText) : null;
  const here = currentRoom(room);
  if (!named) {
    return `I can't switch rooms from the chat. ${switchLine()} This chat is in ${roomDefinition(here).label}; the rooms are ${ROOM_DEFINITIONS.map((item) => item.label).join(", ")}. ${roomDefaultLine()}`;
  }
  const def = roomDefinition(named);
  const already = named === here ? ` This chat is already in ${def.label}.` : "";
  return `I can't switch rooms from the chat.${already} ${switchLine().replace("pick a room", `pick ${def.label}`)} ${def.label} is for: ${def.topic}. You don't have to switch to get its card: send ${roomCommand(named)} here. ${roomDefaultLine()}`;
}

/** One line per chat command. `command` is what to send; app-asks.test.ts checks each one routes. */
export const COMMAND_HELP: ReadonlyArray<{ command: string; does: string }> = [
  { command: "/scan pools", does: `up to ${POOL_SCAN_MAX_ROWS} of the newest Solana pools with a red-flag count each (/scan trending for trending pools)` },
  { command: "/scout", does: "the read-only scout log: what changed between live scans, and then-vs-now for the pools it follows" },
  { command: "/token <mint>", does: "a token dossier: top pool, holders, mint and freeze authority, red flags (a name such as /token wif lists candidates)" },
  { command: `/rwa ${RWA_TRACKED_ASSETS[0].ticker}`, does: `a tokenized-asset breakdown by issuer (${RWA_TRACKED_ASSETS.map((asset) => asset.ticker).join(", ")})` },
  { command: "/chart SOL 7d", does: "a price chart (windows 24h, 7d, 30d, 90d)" },
  { command: "/swap 0.5 SOL to USDC", does: "a swap quote as a Solana Blink, with the fee split" },
  { command: "/alpha", does: "the latest news or alpha item" },
  { command: "/bin", does: "a Raw Bin drop and how to unlock it" },
  { command: "/vault", does: "the Shielded Vault: $ANONL confidential-transfer preview" },
  { command: "/launch", does: "a launchpad plan preview (nothing is minted)" },
  { command: "/recap", does: "a trade recap with the fee split" },
  { command: "/board", does: "how the Board, its tags, filters and posting work" },
  { command: "/help", does: "this list" },
];

export function buildCommandsReply(): string {
  return [
    "Commands you can run (send one as a message):",
    ...COMMAND_HELP.map((item) => `- ${item.command}: ${item.does}.`),
    'Plain questions work too, for example "what are the fees?" or "what rooms are there?".',
  ].join("\n");
}

export function buildDataFreshnessReply(): string {
  const s = FRESHNESS_SECONDS;
  const scout = Math.round(SCOUT_FOLLOW_UP_MIN_INTERVAL_MS / 1000);
  return [
    "A card labelled Live is at most about a minute behind CoinGecko: the server keeps each CoinGecko answer for a short time and then asks again.",
    `- Pool scans: ${s.poolScan} s.`,
    `- Token dossiers: ${s.dossier} s (recent trades ${s.dossierTrades} s).`,
    `- Price charts: ${s.chart} s.`,
    `- RWA market data: ${s.rwaMarkets} s; the RWA card's trade tape polls every ${s.liveTradePoll} s and pauses when the tab is hidden or idle.`,
    `- Scout log: followed pools are re-checked at most once every ${scout} s.`,
    'Every card says which it is: Live, Partly saved, or Saved sample · not live. Scan, dossier and search cards also print an "as of ... UTC" time. When CoinGecko cannot be reached the card is a labelled saved sample, never presented as live. Swap quotes come from Jupiter when the card is built, and quotes move.',
    "Data by CoinGecko API (https://www.coingecko.com). The cache times above are this app's settings, not CoinGecko fields.",
  ].join("\n");
}

export function buildWalletNeededReply(): string {
  return [
    "No wallet and no account are needed to use the chat.",
    "- Without a wallet: pool scans, token dossiers, charts, RWA cards, the scout log, news, swap quote previews and the Board's free read-only sample.",
    "- With a connected wallet: your referral link, rewards claims, $ANONL daily credits, paying to unlock the Board or a Raw Bin drop by SOL or USDC transfer or from credits, and anything you sign and send yourself, such as a swap or a Shielded Vault step.",
    "- Posting to the Board needs an agent session key, not a wallet.",
    `No wallet yet? Press ${WALLET_CONNECT_LABEL} in the wallet bar: it opens Privy, where you can connect an external Solana wallet (for example Phantom) or sign in with email and get an embedded Solana wallet made for you. If the button reads ${WALLET_ANONYMOUS_LABEL}, wallet sign-in is switched off on this server.`,
  ].join("\n");
}

/** The wallet bar shows Disconnect only while a wallet is connected (WalletControlBar.tsx). */
export function buildWalletDisconnectReply(activeWallet?: string): string {
  const how = `Press ${WALLET_DISCONNECT_LABEL} in the wallet bar: it sits at the end of the bar, after your address, the credit meter and the referral button, and it shows only while a wallet is connected.`;
  const after = `After that the bar reads ${WALLET_CONNECT_LABEL} again, and scans, dossiers, charts and quote previews keep working signed out. I can't disconnect a wallet from the chat.`;
  return activeWallet
    ? `${how} Your connected wallet is ${shortAddress(activeWallet)}. ${after}`
    : `No wallet is connected in this chat right now, so there is nothing to disconnect. When one is: ${how.charAt(0).toLowerCase()}${how.slice(1)} ${after}`;
}

/** What a connected wallet adds, from the wallet bar's own controls and the rules for each feature. */
export function buildWalletConnectedReply(activeWallet?: string): string {
  const lead = activeWallet
    ? `Your wallet ${shortAddress(activeWallet)} is connected. Nothing is charged or signed by connecting; here is what it adds:`
    : `I don't see a connected wallet in this chat yet (press ${WALLET_CONNECT_LABEL} in the wallet bar). Once one is connected, here is what it adds:`;
  return [
    lead,
    `- The wallet bar shows your address, your $ANONL tier and the day's credits (${WALLET_CREDIT_METER_LABEL}), a ${WALLET_REFERRAL_LABEL} button and ${WALLET_DISCONNECT_LABEL}.`,
    "- Swaps: send /swap 1 SOL USDC for a quote card; its Blink is a transaction you sign in your own wallet.",
    "- Paying: Verified Board access or a Raw Bin unlock by SOL or USDC transfer, or from your $ANONL daily credits.",
    "- /vault shows a vault preview for your wallet instead of the sample card, and your referral link and rewards claims belong to it.",
    "Everything that worked signed out still works: /scan pools, /token <mint>, /chart SOL 7d.",
  ].join("\n");
}

/** What answers in this chat: the server's own rules first, a language model for the rest. */
export function buildAssistantIdentityReply(): string {
  return "Yes, I'm software, not a person: the AnOnL.fun chat assistant. Commands and most questions about the app are answered at once by the server's own rules, with cards and figures built from data the server fetched (CoinGecko market data, Jupiter quotes). Other free-form questions go to an AI language model, which can only use the same tools; when no model is available a fixed reply is sent instead. Nothing I say is financial advice, and I can't sign, send or hold anything for you.";
}

export function buildWalletSafetyReply(): string {
  return [
    "Here is what the app does with a wallet, so you can judge it yourself:",
    "- Connecting goes through Privy and shares your public address. The chat never asks for a seed phrase or private key; never type one here.",
    "- Nothing in the app signs for you. A sign-in message or a transaction is shown in your own wallet, and it goes nowhere unless you approve it there.",
    "- AnOnL.fun does not hold your keys: an external wallet such as Phantom keeps them, and an embedded wallet made by email sign-in is run by Privy.",
    "- A swap is a Solana Blink you sign yourself; a quote preview builds, signs and sends nothing.",
    "- No wallet is needed for scans, dossiers, charts or quote previews, so you can use those signed out.",
    "I can't vouch for any wallet, site or token: read each signature request before you approve it. Not financial or security advice.",
  ].join("\n");
}

const shortAddress = (address: string): string => `${address.slice(0, 4)}…${address.slice(-4)}`;

export function buildWalletBalanceReply(activeWallet?: string): string {
  const where = `the wallet bar shows your address, your $ANONL tier and the day's credits (${WALLET_CREDIT_METER_LABEL}), and the Shielded Vault shows your $ANONL ${VAULT_PUBLIC_BALANCE_LABEL.toLowerCase()}`;
  const none = "The app does not display SOL or USDC balances; your wallet app does. I can't read any balance from the chat, so I state no figure.";
  if (!activeWallet) {
    return `No wallet is connected in this chat, so there is no balance to show. Press ${WALLET_CONNECT_LABEL} in the wallet bar. Once connected, ${where}. ${none} /vault shows a sample vault card until a wallet is connected.`;
  }
  return `Your connected wallet is ${shortAddress(activeWallet)}. Balances are shown on the page, not in the chat: ${where} (open it with the Shielded Vault button in the top bar, or send /vault). ${none}`;
}

export function buildAppAskReply(topic: AppAskTopic, context: AppAskContext = {}): string {
  switch (topic) {
    case "board_how_to":
      return buildBoardHowToReply();
    case "board_tags":
      return buildBoardTagsReply();
    case "board_filter":
      return buildBoardFilterReply();
    case "board_post":
      return buildBoardPostReply();
    case "moderators":
      return buildModeratorsReply();
    case "moderator_join":
      return buildModeratorJoinReply();
    case "builders":
      return buildBuildersReply();
    case "open_source":
      return buildOpenSourceReply(context.promptText ?? "");
    case "anonl_mint":
      return buildAnonlMintReply();
    case "rooms":
      return buildRoomsReply(context.room);
    case "room_purpose":
      return buildRoomPurposeReply(context.promptText, context.room);
    case "room_switch":
      return buildRoomSwitchReply(context.promptText, context.room);
    case "commands":
      return buildCommandsReply();
    case "data_freshness":
      return buildDataFreshnessReply();
    case "wallet_needed":
      return buildWalletNeededReply();
    case "wallet_safety":
      return buildWalletSafetyReply();
    case "wallet_disconnect":
      return buildWalletDisconnectReply(context.activeWallet);
    case "wallet_connected":
      return buildWalletConnectedReply(context.activeWallet);
    case "assistant_identity":
      return buildAssistantIdentityReply();
    case "board_visibility":
      return buildBoardVisibilityReply();
    case "board_verified":
      return buildBoardVerifiedReply();
    case "board_delete":
      return buildBoardDeleteReply();
    case "wallet_balance":
      return buildWalletBalanceReply(context.activeWallet);
    case "mcp_tools":
      return buildMcpToolsReply();
    case "api_limits":
      return buildApiLimitsReply();
    case "api_cost":
      return buildApiCostReply();
  }
}
