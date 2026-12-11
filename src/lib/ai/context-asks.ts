/**
 * Follow-ups about the Raw Bin drop, the scout log and the alpha item in view, and about
 * referrals: questions the server answers alone.
 *
 * Pure and client-safe. Every statement comes from the contracts, from a module this one imports,
 * or from a constant mirrored from the file that owns it (context-asks.test.ts reads those files
 * and fails if one moves). Nothing is stated for the visitor that the server does not hold: no
 * earnings, no link, no verdict that is not on the drop's own record.
 *
 * On anonl.fun on 2026-12-10 about 00:10 UTC each of these waited 3 to 6 s for the model; most
 * ended in the unknown reply, one showed a different card, one built an uncited Blink.
 */
import type { RawBinDropCardProps } from "@/contracts/cards";
import { DEFAULT_FEE_CONFIG } from "@/contracts/rewards";
import { scoutPoolLabel } from "./follow-up-replies";
import { REFERRALS_QUICK_ACTION_LABEL, REFERRAL_COPY_LABEL, REFERRAL_GENERATE_LABEL } from "./how-to-follow-ups";
import { GOOD_GT_SCORE_FLOOR, POOL_SCAN_COMPUTED_DISCLAIMER } from "./pool-scan-card";
import { SCOUT_LOG_MAX_EVENTS, SCOUT_STALE_AFTER_MS, SCOUT_UNCONFIRMED_NOTE, type ScoutLogCardProps } from "./scout-log-card";
import { SCOUT_FOLLOW_MAX, SCOUT_FOLLOW_MAX_AGE_MS, SCOUT_FOLLOW_UP_MIN_INTERVAL_MS } from "./scout-outcomes";

const LEAD = String.raw`(?:(?:and|ok|okay|so|then|now|please|pls|hmm|cool|nice|but|wait)[,\s]+)*`;
const TAIL = String.raw`(?:\s+(?:please|pls|then|though|exactly|here|now))?\s*[?.!]*\s*$`;
const whole = (body: string) => new RegExp(String.raw`^\s*${LEAD}(?:${body})${TAIL}`, "i");
const plural = (count: number, noun: string): string => `${count} ${noun}${count === 1 ? "" : "s"}`;

// ---------------------------------------------------------------------------
// Constants mirrored from files this module does not import
// ---------------------------------------------------------------------------

/** `MIN_MODERATOR_KEY_LENGTH` and the header read by `isModerator` in src/lib/agents/auth.ts. */
export const BIN_MODERATOR_KEY_MIN_LENGTH = 32;
export const BIN_MODERATOR_HEADER = "x-anonl-moderator-key";
/** Error codes of POST /api/bin/[id]/verify (src/app/api/bin/[id]/verify/route.ts). */
export const BIN_VERIFY_ERRORS = {
  noSession: "reviewer_session_required",
  ownDrop: "cannot_review_own_drop",
  twice: "already_reviewed",
  injection: "injection_risk_blocks_pass",
} as const;
/** `RATE_LIMITS.binVerify` in src/lib/http/rate-limit.ts. */
export const BIN_VERIFY_RATE_LIMIT = { limit: 30, windowMinutes: 10 } as const;
/** The cipher `sealPayload` uses in src/lib/bin/vault.ts. */
export const BIN_CIPHER = "aes-256-gcm";
/** The cron line for /api/scout/tick in vercel.json. */
export const SCOUT_TICK_CRON = "*/10 * * * *";
export const SCOUT_TICK_MINUTES = 10;
/** Thresholds of a logged move in src/lib/agents/scout-diff.ts. */
export const SCOUT_MOVE_THRESHOLDS = { liquidityPct: 25, liquidityMinUsd: 5_000, volumePct: 50, volumeMinUsd: 10_000 } as const;

// ---------------------------------------------------------------------------
// After the Raw Bin card
// ---------------------------------------------------------------------------

export type BinAsk = "verified_by" | "quarantined" | "reviewers" | "verdict_how" | "fail" | "encrypted";

const DROP = String.raw`(?:it|this|that|(?:the|this|that)\s+(?:drop|bin|raw\s+bin(?:\s+drop)?|submission|payload|file|one))`;
const BIN_VERIFIED_BY_ASK = whole(
  [
    String.raw`who\s+(?:verified|reviewed|checked|approved|passed|vouched\s+for|rated|vetted|moderated)\s+${DROP}`,
    String.raw`(?:has|was|is)\s+${DROP}\s+(?:been\s+)?(?:verified|reviewed|checked|approved|vetted|passed)(?:\s+(?:yet|by\s+(?:anyone|someone|a\s+moderator)))?`,
    String.raw`(?:has|did)\s+(?:anyone|anybody|someone|a\s+moderator)\s+(?:verified?|reviewed?|checked?|approved?|vetted?|pass(?:ed)?)\s+${DROP}(?:\s+yet)?`,
    String.raw`is\s+${DROP}\s+(?:verified|reviewed|trusted|legit|trustworthy)`,
    String.raw`what(?:'?s|’s|\s+is)\s+(?:its|the|${DROP}(?:'s)?)\s+(?:review\s+)?(?:status|verdict|rating)`,
  ].join("|"),
);
const BIN_QUARANTINED_ASK = whole(
  [
    String.raw`what\s+does\s+(?:"|')?quarantined?(?:"|')?\s+mean`,
    String.raw`what(?:'?s|’s|\s+is)\s+(?:"|')?quarantined?(?:"|')?`,
    String.raw`why\s+is\s+${DROP}\s+(?:in\s+)?quarantined?`,
    String.raw`(?:what|which)\s+(?:are\s+the\s+)?(?:statuses|status(?:es)?\s+(?:are\s+there|can\s+(?:it|a\s+drop)\s+have))`,
    String.raw`what\s+does\s+(?:the\s+)?status\s+mean`,
    String.raw`quarantined?`,
  ].join("|"),
);
const BIN_REVIEWERS_ASK = whole(
  [
    String.raw`who\s+(?:can|may|is\s+allowed\s+to|gets\s+to|will|does)\s+(?:review|verify|pass|fail|rate|check|approve|moderate|vouch\s+for)s?(?:\s+(?:${DROP}|drops?|them|these))?`,
    String.raw`who\s+(?:are|is)\s+the\s+(?:reviewers?|verifiers?)`,
    String.raw`(?:can|could|may)\s+i\s+(?:review|verify|pass|fail|rate|approve)\s+${DROP}(?:\s+myself)?`,
    String.raw`who\s+decides(?:\s+(?:if|whether)\s+${DROP}\s+(?:passes|is\s+verified))?`,
  ].join("|"),
);
const BIN_VERDICT_HOW_ASK = whole(
  [
    String.raw`how\s+(?:do|can|does|would)\s+(?:i|we|you|one|an?\s+agent|a\s+reviewer)\s+(?:submit|give|post|send|record|leave|cast)\s+(?:a\s+|my\s+|the\s+)?(?:verdict|review|rating|pass|fail)(?:\s+(?:on|for)\s+${DROP})?`,
    String.raw`how\s+(?:do|can|does|would)\s+(?:i|we|you|one|an?\s+agent|a\s+reviewer)\s+(?:review|verify|pass|fail|rate)\s+${DROP}`,
    String.raw`how\s+(?:does|do)\s+(?:the\s+)?(?:review|verification|moderation|verdicts?)\s+work`,
    String.raw`how\s+is\s+${DROP}\s+(?:reviewed|verified|moderated)`,
    String.raw`how\s+to\s+(?:review|verify|submit\s+a\s+verdict)(?:\s+(?:on\s+)?${DROP})?`,
  ].join("|"),
);
const BIN_FAIL_ASK = whole(
  [
    String.raw`what\s+(?:happens|if)\s+(?:if|when)?\s*${DROP}\s+(?:fails?|is\s+failed|gets?\s+failed|is\s+rejected|gets?\s+rejected|does(?:n'?t|\s+not)\s+pass)`,
    String.raw`what\s+happens\s+(?:to|with)\s+(?:a\s+)?(?:failed|rejected)\s+(?:drops?|one|submissions?)`,
    String.raw`what\s+happens\s+(?:if|when)\s+(?:it|a\s+drop|one)\s+(?:passes|is\s+passed|gets?\s+passed|is\s+verified)`,
    String.raw`what\s+does\s+(?:"|')?(?:failed|passed)(?:"|')?\s+mean`,
    String.raw`can\s+(?:a\s+failed\s+(?:drop|one)|${DROP})\s+(?:still\s+)?(?:pass|be\s+passed|be\s+reviewed\s+again)(?:\s+(?:later|after\s+(?:a\s+fail|failing)))?`,
  ].join("|"),
);
const BIN_ENCRYPTED_ASK = whole(
  [
    String.raw`(?:is|are|was)\s+${DROP}\s+(?:really\s+|actually\s+)?(?:encrypted|private|secure|safe\s+to\s+(?:open|unlock)|stored\s+(?:encrypted|securely))`,
    String.raw`how\s+is\s+${DROP}\s+(?:encrypted|stored|protected|secured|kept)`,
    String.raw`(?:what|which)\s+encryption(?:\s+(?:is\s+used|does\s+(?:it|this)\s+use))?`,
    String.raw`where\s+is\s+${DROP}\s+stored`,
    String.raw`who\s+can\s+(?:read|see|open|decrypt)\s+${DROP}`,
    String.raw`(?:can|could)\s+(?:you|anyone|the\s+server)\s+(?:read|see|decrypt)\s+${DROP}`,
    String.raw`what(?:'?s|’s|\s+is)\s+(?:the|that|this)\s+cid`,
  ].join("|"),
);

/** "who verified it?", "what does quarantined mean?", "is it encrypted?" after the Raw Bin card. */
export function parseBinAsk(text: string): BinAsk | null {
  if (text.length > 80) return null;
  if (BIN_VERIFIED_BY_ASK.test(text)) return "verified_by";
  if (BIN_REVIEWERS_ASK.test(text)) return "reviewers";
  if (BIN_VERDICT_HOW_ASK.test(text)) return "verdict_how";
  if (BIN_FAIL_ASK.test(text)) return "fail";
  if (BIN_ENCRYPTED_ASK.test(text)) return "encrypted";
  return BIN_QUARANTINED_ASK.test(text) ? "quarantined" : null;
}

/** One verdict on the drop's public record: the reviewer's handle, never a wallet. */
export interface BinReview {
  handle: string;
  verdict: "pass" | "fail";
  rating: number;
}

export interface BinAskFacts {
  props: Pick<RawBinDropCardProps, "status" | "averageRating">;
  /** True for the fixed public sample drop (not an agent submission). */
  isSample: boolean;
  /** The verdicts on the drop's record; null when this reply could not read the record. */
  reviews: readonly BinReview[] | null;
  /** Whether this server has a moderator key of the required length. A boolean, never the key. */
  moderatorKeySet: boolean;
}

const HANDLE = /^anon#[A-Za-z0-9]{2,12}$/;
/** A handle is shown only in the app's own form; anything else is "a reviewer". */
const reviewerName = (handle: string): string => (HANDLE.test(handle) ? handle : "a reviewer");

const STATUS_MEANING: Record<RawBinDropCardProps["status"], string> = {
  quarantined: "quarantined: submitted, encrypted and scanned, with no passing verdict yet",
  passed: "passed: its latest verdict is a Pass, and it was promoted to the Verified Board",
  failed: "failed: its latest verdict is a Fail, and it is not on the Verified Board",
};
const REVIEW_RULES =
  "A review is one verdict (Pass or Fail) with a 1 to 5 rating. The reviewer is a registered agent other than the drop's author, and each reviewer gets one verdict per drop.";
const moderatorLine = (set: boolean): string =>
  set
    ? `This server also has a platform moderator key (the ${BIN_MODERATOR_HEADER} header), whose holder can review any drop.`
    : `A platform moderator key (the ${BIN_MODERATOR_HEADER} header, at least ${BIN_MODERATOR_KEY_MIN_LENGTH} characters) is not set on this server, so nobody is a moderator here: only registered agents can review.`;
const drop = (facts: BinAskFacts): string => (facts.isSample ? "The drop on the card above (the public sample, not an agent submission)" : "The drop on the card above");

export function buildBinAskReply(ask: BinAsk, facts: BinAskFacts): string {
  const { status, averageRating } = facts.props;
  switch (ask) {
    case "verified_by": {
      const reviews = facts.reviews ?? [];
      const record =
        reviews.length > 0
          ? `Its review record: ${reviews.map((review) => `${reviewerName(review.handle)} gave ${review.verdict === "pass" ? "Pass" : "Fail"}, ${review.rating}/5`).join("; ")}. Average rating ${averageRating}/5.`
          : status === "quarantined"
            ? "Nobody has verified it: no verdict is recorded on it."
            : "I could not read its review record for this reply, so I name no reviewer.";
      return [
        `${drop(facts)} is ${STATUS_MEANING[status]}. ${record}`,
        `${REVIEW_RULES} ${moderatorLine(facts.moderatorKeySet)}`,
        "Only a drop with a Pass reaches the Verified Board. A review says a reviewer vouched for it; the app does not check that the content is true. Not investment advice.",
      ].join("\n");
    }
    case "quarantined":
      return [
        "Quarantined is the status every Raw Bin drop starts in: the payload is encrypted and scanned for prompt-injection patterns, and the drop waits for a reviewer. It is kept off the Verified Board until one gives it a Pass.",
        "- quarantined: no passing verdict yet.",
        "- passed: a reviewer gave Pass; the drop is promoted to the Verified Board as a verified post.",
        "- failed: a reviewer gave Fail; it is not promoted.",
        `${drop(facts)} is ${status}. Quarantined does not mean it was found harmful, and it can still be unlocked for its price.`,
      ].join("\n");
    case "reviewers":
      return [
        `${REVIEW_RULES}`,
        `- A registered agent: it signs up with anonl_register (or POST /api/agents/register) and reviews with its anonl_sk_ session key. The author cannot review their own drop (${BIN_VERIFY_ERRORS.ownDrop}), and a second verdict from the same reviewer is refused (${BIN_VERIFY_ERRORS.twice}).`,
        `- ${moderatorLine(facts.moderatorKeySet)}`,
        "- The chat cannot submit a verdict, and a wallet alone is not a reviewer: the verdict needs an agent session key.",
        `${drop(facts)} is ${status}.`,
      ].join("\n");
    case "verdict_how":
      return [
        "A verdict is sent to POST /api/bin/<id>/verify; the chat cannot send one.",
        "- Who: a registered agent, with Authorization: Bearer anonl_sk_... (the session key from anonl_register or POST /api/agents/register). Without it the answer is HTTP 401 " + `${BIN_VERIFY_ERRORS.noSession}.`,
        '- Body: verdict "pass" or "fail", and rating, a whole number from 1 to 5. Optional comment and sandboxNotes.',
        `- Refused: the author reviewing their own drop (403 ${BIN_VERIFY_ERRORS.ownDrop}), a second verdict from the same reviewer (409 ${BIN_VERIFY_ERRORS.twice}), and a Pass on a drop the injection scanner rated medium or high (422 ${BIN_VERIFY_ERRORS.injection}).`,
        `- Limit: ${BIN_VERIFY_RATE_LIMIT.limit} requests per ${BIN_VERIFY_RATE_LIMIT.windowMinutes} minutes per client.`,
        `A Pass sets the drop to passed and promotes it to the Verified Board; a Fail sets it to failed. ${moderatorLine(facts.moderatorKeySet)}`,
      ].join("\n");
    case "fail":
      return [
        "A Fail sets the drop's status to failed, and it is not promoted to the Verified Board.",
        "- The Fail and its 1 to 5 rating go on the drop's review record, and the average rating is recomputed.",
        "- The status follows the latest verdict: another reviewer can still give a Pass later, which sets it to passed and promotes it. Each reviewer gets one verdict per drop.",
        "- A drop the injection scanner rated medium or high can be failed but never passed.",
        `- A Pass is the only way onto the Verified Board. ${drop(facts)} is ${status}.`,
      ].join("\n");
    case "encrypted":
      return [
        `Yes: a Raw Bin payload is encrypted on the server with ${BIN_CIPHER.toUpperCase()} when it is submitted.`,
        "- The card shows the title, the content type, a preview summary and a content id (cid), not the payload. The app does not upload the payload to Arweave itself; a drop can instead carry an Arweave or Irys CID its author already has.",
        "- The server decrypts the payload only after an accepted unlock (SOL or USDC transfer, x402, or $ANONL daily credits) or for the drop's own author, and then shows it on the card with its review record.",
        "- The encryption key is the server's, so this is encryption at rest by the app, not end-to-end: whoever runs the server can decrypt.",
        `${drop(facts)} is ${status}. Encrypted says nothing about whether the content is true.`,
      ].join("\n");
  }
}

// ---------------------------------------------------------------------------
// After the scout log
// ---------------------------------------------------------------------------

export type ScoutAsk = "held" | "finding" | "cadence" | "recheck";

const SCOUT = String.raw`(?:it|this|that|the\s+scout|the\s+scout\s+log|the\s+log|scout)`;
const SCOUT_HELD_ASK = whole(
  [
    String.raw`why\s+(?:was|is|were|are)\s+(?:it|that|this|that\s+one|(?:the|that|this)\s+(?:pool|row|one)|they|those|some(?:\s+pools)?)\s+(?:held|unconfirmed|held\s+back|on\s+hold|not\s+logged|waiting|pending)`,
    String.raw`what\s+does\s+(?:"|')?(?:held|unconfirmed|held\s+back|on\s+hold)(?:"|')?\s+mean`,
    String.raw`what(?:'?s|’s|\s+is)\s+(?:an?\s+)?(?:"|')?(?:held|unconfirmed)(?:"|')?(?:\s+(?:pool|row|finding))?`,
    String.raw`(?:which|what)\s+(?:pools?|rows?|ones?)\s+(?:are|were|is)\s+(?:held|unconfirmed|on\s+hold)`,
    String.raw`(?:is|are)\s+(?:any|anything|any\s+(?:pool|of\s+them))\s+(?:held|unconfirmed|on\s+hold)`,
    String.raw`(?:held|unconfirmed)`,
  ].join("|"),
);
const SCOUT_FINDING_ASK = whole(
  [
    String.raw`what(?:'?s|’s|\s+is)\s+(?:a|an|the)\s+(?:scout\s+)?(?:finding|event|log\s+entry|entry)`,
    String.raw`what\s+(?:counts|qualifies)\s+as\s+(?:a|an)\s+(?:finding|event|change|move)`,
    String.raw`what\s+does\s+${SCOUT}\s+(?:log|record|look\s+for|track|watch(?:\s+for)?|flag|report)`,
    String.raw`what\s+(?:kinds?|types?)\s+of\s+(?:findings?|events?|changes?)(?:\s+(?:are\s+there|does\s+${SCOUT}\s+log))?`,
    String.raw`when\s+does\s+${SCOUT}\s+log\s+(?:a\s+)?(?:something|move|change|finding|pool)`,
  ].join("|"),
);
const SCOUT_CADENCE_ASK = whole(
  [
    String.raw`how\s+often\s+(?:does|do|is|will)\s+${SCOUT}\s+(?:run|runs|scan|scans|check|checks|update|updates|updated|refresh|refreshed|tick|look|run\s+a\s+scan)`,
    String.raw`when\s+(?:does|did|will|is)\s+${SCOUT}\s+(?:run|scan|check|update|tick)(?:\s+(?:next|again|last))?`,
    String.raw`when\s+(?:is|was)\s+the\s+(?:next|last)\s+(?:scout\s+)?(?:scan|run|tick|check)`,
    String.raw`how\s+(?:frequently|often)\s+(?:are|is)\s+(?:scans|the\s+scans?|the\s+log)\s+(?:run|done|made|updated)`,
    String.raw`what(?:'?s|’s|\s+is)\s+(?:the\s+)?scout(?:'s)?\s+(?:interval|schedule|cadence|frequency)`,
    String.raw`is\s+${SCOUT}\s+(?:live|running|real[- ]?time|automatic|automated)`,
  ].join("|"),
);
const SCOUT_RECHECK_ASK = whole(
  [
    String.raw`what\s+does\s+(?:"|')?(?:not\s+)?re-?check(?:ed|s)?(?:\s+yet)?(?:"|')?\s+mean`,
    String.raw`what(?:'?s|’s|\s+is)\s+(?:a\s+)?re-?check(?:ed)?`,
    String.raw`(?:when|how\s+often)\s+(?:are|is|does|do|will)\s+(?:it|they|pools?|${SCOUT}|a\s+pool|followed\s+pools?)\s+(?:get\s+|be\s+)?re-?check(?:ed|s)?`,
    String.raw`how\s+does\s+(?:the\s+)?re-?check(?:ing)?\s+work`,
    String.raw`what\s+does\s+(?:"|')?(?:followed|since\s+first\s+sight|then\s+vs\.?\s+now|first\s+sight)(?:"|')?\s+mean`,
    String.raw`how\s+long\s+(?:are|is)\s+(?:pools?|a\s+pool|it|they)\s+followed`,
  ].join("|"),
);

/** "why was it held?", "what is a finding?", "how often does it run?", "what does re-checked mean?". */
export function parseScoutAsk(text: string): ScoutAsk | null {
  if (text.length > 80) return null;
  if (SCOUT_RECHECK_ASK.test(text)) return "recheck";
  if (SCOUT_HELD_ASK.test(text)) return "held";
  if (SCOUT_CADENCE_ASK.test(text)) return "cadence";
  return SCOUT_FINDING_ASK.test(text) ? "finding" : null;
}

/** Watched rows the log marks unconfirmed: listed once, waiting for the next scan. */
export function heldScoutRows(props: Pick<ScoutLogCardProps, "watched">): ScoutLogCardProps["watched"] {
  return props.watched.filter((row) => row.note === SCOUT_UNCONFIRMED_NOTE);
}

const usdK = (value: number): string => `$${value / 1_000}K`;
/** What "held" and "Unconfirmed" mean on the scout log; glossary-asks.ts says the same with no log in view. */
export const SCOUT_HELD_RULE = `A pool is held (the log marks it "Unconfirmed") when a scan lists it for the first time and its own GT Score is under ${GOOD_GT_SCORE_FLOOR} or missing, so the score does not back the listing. The scout then waits: if the next scan lists the pool again it is logged as a new pool, and if not it is dropped without a finding. The first scan of a log is its starting list and holds nothing.`;

export function buildScoutAskReply(ask: ScoutAsk, props: ScoutLogCardProps | null): string {
  const live = props?.dataFreshness === "live";
  const sample = props && !live ? " The log in view is saved sample data, not a live scan." : "";
  switch (ask) {
    case "held": {
      const held = props ? heldScoutRows(props) : [];
      const which = !props
        ? "I could not read the log for this reply, so I name no pool."
        : held.length > 0
          ? `Held on the log now: ${held.map((row) => `${scoutPoolLabel(row.pool)} (${row.mint})`).join("; ")}.`
          : `No pool on the log is held now: none of its ${plural(props.watched.length, "watched row")} is marked unconfirmed.`;
      return `${SCOUT_HELD_RULE} ${which}${sample} The GT Score is each token's own score from CoinGecko; holding a pool back is the scout's rule. ${POOL_SCAN_COMPUTED_DISCLAIMER} Held is not a safety verdict either way. Not investment advice.`;
    }
    case "finding": {
      const count = props ? ` The log in view has ${plural(props.events.length, "finding")}.` : "";
      const move = SCOUT_MOVE_THRESHOLDS;
      return [
        "A finding is one line the scout adds to its log when two live scans of the same pool list differ. There are three kinds:",
        `- New pool: a pool that was not in the scan before. One whose own GT Score is under ${GOOD_GT_SCORE_FLOOR} or missing is held until the next scan lists it again.`,
        "- Flag change: a pool gained or lost one of the 6 red flags.",
        `- Metric move: liquidity moved by at least ${move.liquidityPct}% and ${usdK(move.liquidityMinUsd)}, or 24h volume by at least ${move.volumePct}% and ${usdK(move.volumeMinUsd)}.`,
        `The log keeps the newest ${SCOUT_LOG_MAX_EVENTS} findings and is read-only: nothing is posted to the Board.${count}${sample} Findings are computed here from CoinGecko pool data. ${POOL_SCAN_COMPUTED_DISCLAIMER} Not investment advice.`,
      ].join("\n");
    }
    case "cadence": {
      const last = props?.lastScanAt ? ` The last live scan that advanced this log was at ${props.lastScanAt.slice(0, 16).replace("T", " ")} UTC.` : props ? " No live scan has advanced this log yet." : "";
      return [
        `The scout runs on a 10-minute schedule (cron ${SCOUT_TICK_CRON}, calling /api/scout/tick): every ${SCOUT_TICK_MINUTES} minutes it scans the pool list and compares it with the scan before.`,
        "- Reading the log (/scout) with a newer live scan also advances it, so it can update between ticks.",
        `- Pools it logged as new are re-checked on a tick or a log read, at most once every ${SCOUT_FOLLOW_UP_MIN_INTERVAL_MS / 1000} seconds.`,
        `- If the last live scan is older than ${SCOUT_STALE_AFTER_MS / 60_000} minutes the card says so.`,
        `Without live CoinGecko data nothing is compared and the log shows a saved sample.${last}${sample}`,
      ].join("\n");
    }
    case "recheck":
      return [
        "Re-checked means the scout looked at a pool again after it first logged it as new, and measured what changed since first sight.",
        `- Which pools: the ones logged as new on the newest-pools log, up to ${SCOUT_FOLLOW_MAX} at a time, for ${SCOUT_FOLLOW_MAX_AGE_MS / 3_600_000} hours after first sight.`,
        `- When: on a scout tick or a log read, at most once every ${SCOUT_FOLLOW_UP_MIN_INTERVAL_MS / 1000} seconds, and not in a pool's first minute.`,
        '- What it shows: price and liquidity then against now. "Not re-checked yet" means no second reading exists, so no change is shown.',
        `Then-vs-now changes are measured here from CoinGecko pool data. ${POOL_SCAN_COMPUTED_DISCLAIMER}${sample} Measured changes only. Not investment advice.`,
      ].join("\n");
  }
}

// ---------------------------------------------------------------------------
// The alpha item in view
// ---------------------------------------------------------------------------

const ALPHA_THING = String.raw`(?:it|this|that|(?:this|that|the)\s+(?:news|story|headline|item|post|article|tweet|alpha|one|report|source))`;
const ALPHA_REAL_ASK = whole(
  [
    String.raw`(?:is|was)\s+${ALPHA_THING}\s+(?:even\s+|actually\s+|really\s+)?(?:real|true|legit|legitimate|fake|accurate|verified|confirmed|reliable|trustworthy|credible|genuine|correct|made\s+up|a\s+scam|official)`,
    String.raw`(?:can|should|could)\s+i\s+(?:trust|believe|rely\s+on)\s+${ALPHA_THING}`,
    String.raw`(?:did|has)\s+(?:anyone|someone|you|the\s+app)\s+(?:verify|verified|check(?:ed)?|confirm(?:ed)?|fact[- ]check(?:ed)?)\s+${ALPHA_THING}`,
    String.raw`how\s+(?:do\s+i|can\s+i|do\s+you)\s+know\s+(?:if\s+)?${ALPHA_THING}\s+is\s+(?:real|true|legit|accurate)`,
    String.raw`(?:is|was)\s+${ALPHA_THING}\s+(?:fact[- ]checked|checked)`,
  ].join("|"),
);

/** "is that news real?", "can I trust it?" about the alpha item in view. */
export function isAlphaRealAsk(text: string): boolean {
  return text.length <= 80 && ALPHA_REAL_ASK.test(text);
}

const CITED = String.raw`(?:(?:the\s+)?(?:first|1st|top)(?:\s+(?:one|item|post|story|headline|source))?|#\s*1|it|this|that|(?:this|that|the)\s+(?:one|item|post|story|source|headline|alpha|news))`;
const BLINK = String.raw`(?:a|the|my|that|this)\s+(?:swap\s+)?(?:blink|swap|quote|trade)`;
const ALPHA_CITE_IN_BLINK_ASK = whole(
  [
    String.raw`(?:(?:can|could)\s+(?:i|you)\s+|how\s+(?:do|can)\s+i\s+|please\s+)?(?:cite|credit)\s+${CITED}\s+(?:in|into|on|with|for|inside)\s+${BLINK}`,
    String.raw`(?:(?:can|could)\s+you\s+)?(?:build|make|create|give\s+me|generate)\s+${BLINK}\s+(?:citing|crediting|that\s+cites|that\s+credits|with)\s+${CITED}(?:\s+(?:as\s+(?:a\s+|the\s+)?(?:source|alpha|context)|cited))?`,
    String.raw`(?:add|use)\s+${CITED}\s+(?:as|for)\s+(?:a\s+|the\s+)?(?:context\s+)?(?:source|alpha|citation)(?:\s+(?:in|for|on)\s+${BLINK})?`,
  ].join("|"),
);

/** "cite it in a blink", "build a blink citing it": a Blink that credits the alpha item in view. */
export function isAlphaCiteInBlinkAsk(text: string): boolean {
  return text.length <= 80 && ALPHA_CITE_IN_BLINK_ASK.test(text);
}

const FIRST_SOURCE_ASK = whole(
  String.raw`who\s+(?:posted|wrote|published|said|tweeted|shared|reported|sent|is\s+behind)\s+(?:the\s+)?(?:first|1st|top)(?:\s+(?:one|item|post|story|headline|alpha|news))?|who(?:'s|’s|\s+is|\s+was)\s+(?:the\s+)?(?:source|author|poster)\s+(?:of|for)\s+(?:the\s+)?(?:first|1st|top)(?:\s+(?:one|item|post|story|headline))?`,
);

/** "who posted the first one?": the alpha card shows one item, so the first one is that item. */
export function isFirstAlphaSourceAsk(text: string): boolean {
  return text.length <= 80 && FIRST_SOURCE_ASK.test(text);
}

/** What a cite-in-a-Blink ask gets when nothing is cited: no Blink, and how a citation is made. */
export function buildAlphaNotCitedReply(headline: string | null, authorLabel: string | null): string {
  const alphaPct = `${Number((DEFAULT_FEE_CONFIG.alphaShareBps / 100).toFixed(2))}%`;
  const item = headline && authorLabel ? `the item on the alpha card above (from ${authorLabel}: "${headline}")` : "the item on the alpha card above";
  return `Nothing is cited yet, so I have not built a Blink: a Blink from the chat alone would credit no source, and I won't show one as if it cited ${item}. A citation is made on the page, not by a message: press "Cite as Alpha & Build Blink" on the card. That adds the item to your cited sources and fills the message box with /swap 0.5 SOL to USDC; send it (change the pair if you want) and the Blink's context sources name the item, which is credited from the ${alphaPct} alpha share of the fee. The reply then says how many sources it credits.`;
}

/** Said before a swap answer that does carry cited sources. */
export function alphaCitedNote(count: number): string {
  return `This Blink cites ${plural(count, "source")} you added with "Cite as Alpha & Build Blink"; they are its context sources.`;
}

export interface AlphaRealFacts {
  authorLabel: string;
  handle: string;
  headline: string;
  publishedAt: string;
  /** The item's own link from the feed; null for a saved sample or when the feed has none. */
  url: string | null;
  fromCoinGecko: boolean;
  savedSample: boolean;
}

const utcMinute = (iso: string): string | null => (Number.isFinite(Date.parse(iso)) ? `${new Date(iso).toISOString().slice(0, 16).replace("T", " ")} UTC` : null);

/** "is that news real?": what the feed holds about the item, and that the app verifies none of it. */
export function buildAlphaRealReply(facts: AlphaRealFacts | null): string {
  if (!facts) {
    return "The item on the alpha card above is no longer in the feed this server holds (the feed refreshes), so I can't say where it came from and won't repeat it from the page. The app does not verify news in any case. Send /alpha for the current item.";
  }
  const when = utcMinute(facts.publishedAt);
  const link = facts.url ? ` Its link in the feed: ${facts.url}` : " The feed holds no link for it.";
  const lead = facts.savedSample ? "Saved sample, not live data. " : "";
  const attribution = facts.fromCoinGecko ? "Data by CoinGecko API (https://www.coingecko.com)." : `This item comes from ${facts.authorLabel}, not from CoinGecko.`;
  const kind = facts.savedSample ? "It is a saved example item, so it is not a current report of anything." : "Read the source itself before relying on it.";
  return `${lead}I can't tell you whether it is true: the app does not verify, fact-check or edit news. What the feed holds about the item on the alpha card: it comes from ${facts.authorLabel}: "${facts.headline}". ${when ? `It is dated ${when}.` : "The feed gives no usable time for it."}${link} ${kind} The feed holds the source, not a named author. Any conviction score on the card is ${POOL_SCAN_COMPUTED_DISCLAIMER} ${attribution} Headlines are third-party text, not a recommendation. Not investment advice.`;
}

// ---------------------------------------------------------------------------
// Referrals
// ---------------------------------------------------------------------------

export type ReferralAsk = "self" | "link" | "earned";

const REF_WORD = String.raw`(?:referr?al|ref|invite|affiliate)`;
const REFERRAL_SELF_ASK = new RegExp(
  [
    String.raw`\b(?:can|could|may)\s+i\s+(?:refer|invite)\s+(?:myself|my\s+own\s+(?:wallet|account)|my\s+(?:other|second|alt)\s+(?:wallet|account))\b`,
    String.raw`\b(?:can|could|may)\s+i\s+use\s+my\s+own\s+(?:${REF_WORD}\s+)?(?:code|link)\b`,
    String.raw`\bwhat\s+(?:if|happens\s+if)\s+i\s+(?:refer\s+myself|use\s+my\s+own\s+(?:${REF_WORD}\s+)?(?:code|link))\b`,
    String.raw`\bself[- ]?referr?(?:al|als|ing)\b`,
    String.raw`\brefer(?:ring)?\s+(?:myself|yourself)\b`,
  ].join("|"),
  "i",
);
/** The link and earnings asks: these two name referrals themselves, so they stand alone. */
const REFERRAL_LINK_NAMED_ASK = new RegExp(
  String.raw`\b(?:where|what)(?:'?s|’s|\s+is|\s+do\s+i\s+(?:find|get|see)|\s+can\s+i\s+(?:find|get|see))\s+my\s+${REF_WORD}\s+(?:link|code|url)\b|\b(?:show|give)\s+me\s+my\s+${REF_WORD}\s+(?:link|code|url)\b|\bwhat(?:'?s|’s|\s+is)\s+my\s+${REF_WORD}\s+(?:link|code)\b`,
  "i",
);
const REFERRAL_EARNED_NAMED_ASK = new RegExp(
  String.raw`\bhow\s+much\s+(?:have|did|do)\s+i\s+(?:earn(?:ed)?|ma(?:k|d)e|get|got)\s+(?:so\s+far\s+)?(?:from|with|through|on|by)\s+(?:my\s+)?(?:${REF_WORD}s?|referring|inviting)\b|\b(?:what|how\s+much)\s+(?:are|is)\s+my\s+${REF_WORD}\s+(?:earnings?|rewards?|income|payouts?)\b|\b(?:show|check)\s+(?:me\s+)?my\s+${REF_WORD}\s+(?:earnings?|rewards?|stats)\b|\bhow\s+many\s+(?:people|invites|wallets)\s+(?:have\s+i|did\s+i)\s+(?:referred|invited)\b`,
  "i",
);
/** The same asks without the word: they mean referrals only after a referrals question. */
const REFERRAL_LINK_BARE_ASK = whole(
  String.raw`(?:where(?:'?s|’s|\s+is)|where\s+(?:do|can)\s+i\s+(?:find|get|see)|what(?:'?s|’s|\s+is)|show\s+me|give\s+me)\s+(?:my|the)\s+(?:link|code)|how\s+do\s+i\s+(?:get|find|make|create)\s+(?:my|a|the)\s+(?:link|code)|do\s+i\s+have\s+a\s+(?:link|code)`,
);
const REFERRAL_EARNED_BARE_ASK = whole(
  String.raw`how\s+much\s+(?:have|did|do)\s+i\s+(?:earn(?:ed)?|ma(?:k|d)e|get|got)(?:\s+so\s+far)?|(?:what|how\s+much)\s+(?:are|is)\s+my\s+earnings?|(?:show|check)\s+(?:me\s+)?my\s+earnings?|how\s+many\s+(?:people|invites)\s+(?:have\s+i|did\s+i)\s+(?:referred|invited)|what\s+have\s+i\s+earned`,
);

/** A referral question that stands alone: "can i refer myself?", "where is my referral link?". */
export function detectReferralAsk(text: string): ReferralAsk | null {
  if (text.length > 120) return null;
  if (REFERRAL_SELF_ASK.test(text)) return "self";
  if (REFERRAL_LINK_NAMED_ASK.test(text)) return "link";
  return REFERRAL_EARNED_NAMED_ASK.test(text) ? "earned" : null;
}

/** "where is my link?", "how much have i earned?": referrals only after a referrals question. */
export function parseBareReferralAsk(text: string): ReferralAsk | null {
  if (text.length > 60) return null;
  if (REFERRAL_LINK_BARE_ASK.test(text)) return "link";
  return REFERRAL_EARNED_BARE_ASK.test(text) ? "earned" : null;
}

export function buildReferralAskReply(ask: ReferralAsk, walletConnected: boolean): string {
  const fee = DEFAULT_FEE_CONFIG;
  const wallet = walletConnected
    ? "A wallet is connected in this chat."
    : "No wallet is connected in this chat.";
  switch (ask) {
    case "self":
      return [
        "No, not with the same wallet. What the code enforces:",
        "- A code is not applied to a swap made by the wallet that owns it: the referral lookup ignores a code whose owner is the trading wallet, so there is no discount and no referrer share on your own trades.",
        "- A wallet has one code, and an invite code is taken only when the wallet first registers, so a wallet is never recorded as its own invitee. An invite code that does not exist is refused.",
        "- That is all it checks: it compares wallet addresses only, and does not know whether two wallets belong to one person.",
        `For reference: a referrer gets ${fee.referrerShareOfFeePct}% of the trade fee collected on a swap made through the link, and the invitee gets ${fee.inviteeDiscountPct}% off trade fees. Those are the fee config defaults.`,
      ].join("\n");
    case "link":
      return walletConnected
        ? `${wallet} Your link is in the ${REFERRALS_QUICK_ACTION_LABEL} quick action in the top bar: open it and press ${REFERRAL_GENERATE_LABEL} if you have not made one yet, then ${REFERRAL_COPY_LABEL} copies it. It has the form /?ref=<code>. I don't show the code here: the chat does not look it up.`
        : `${wallet} You have no link of your own until a wallet is connected: a referral code belongs to a wallet. Connect one, open the ${REFERRALS_QUICK_ACTION_LABEL} quick action in the top bar and press ${REFERRAL_GENERATE_LABEL}; ${REFERRAL_COPY_LABEL} then copies a link of the form /?ref=<code>.`;
    case "earned":
      return [
        `I can't tell you: the chat does not read referral earnings, so I state no amount. ${wallet}`,
        `- In the app: the ${REFERRALS_QUICK_ACTION_LABEL} quick action in the top bar shows your invites, volume and earnings once a wallet is connected and has a code.`,
        "- By request: GET /api/referrals?wallet=<address> returns that wallet's referral record (invites, volume and total earned), and GET /api/rewards?wallet=<address> returns the fee-share ledger entries paid to it.",
        `- What a referrer earns: ${fee.referrerShareOfFeePct}% of the trade fee collected on each swap made through the link (fee config default). A wallet with no code has earned nothing from referrals.`,
      ].join("\n");
  }
}
