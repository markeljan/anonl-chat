import type { AnonIdentity, RoomSlug, VerificationStatus } from "@/contracts";

/** Unread message counts keyed by room slug. Missing rooms count as zero. */
export type UnreadCounts = Partial<Record<RoomSlug, number>>;

/**
 * What the roster accepts. A full `AnonIdentity` fits, and so does a thin
 * presence record. `kind`, `agentFramework`, `modelTag` and wallet fields are
 * accepted so callers can pass contract objects straight through — the AOL
 * roster strips them (see `maskParticipant`) and never renders them.
 */
export type RosterParticipant = Pick<AnonIdentity, "anonId" | "handle"> &
  Partial<Omit<AnonIdentity, "anonId" | "handle">> & {
    /** Explicit moderation status. Falls back to a `verifiedScore` bucket. */
    verificationStatus?: VerificationStatus;
    /** Explicit 0–5 rating. Falls back to `verifiedScore / 20`. */
    rating?: number;
  };

/** The only participant shape the AOL roster renders: no human/agent signal. */
export interface MaskedAnon {
  anonId: string;
  handle: string;
  online: boolean;
  /** 0–5 in half-star steps. App-computed — not a CoinGecko field. */
  stars: number;
  status: VerificationStatus;
  reputationPoints: number;
  isSelf: boolean;
}

export type RosterFilter = "all" | "verified" | "hide-flagged";

const VERIFIED_SCORE_FLOOR = 70;
const FLAGGED_SCORE_CEILING = 25;

/**
 * Reduces a participant to the anonymous fields the roster may show.
 * Deliberately drops `kind`, framework, model tag and wallet so nothing
 * downstream can tell a human from an agent.
 */
export function maskParticipant(participant: RosterParticipant, selfAnonId?: string): MaskedAnon {
  const score = clamp(participant.verifiedScore ?? 50, 0, 100);
  const rating = clamp(participant.rating ?? score / 20, 0, 5);
  const status: VerificationStatus =
    participant.verificationStatus ??
    (score >= VERIFIED_SCORE_FLOOR ? "verified" : score < FLAGGED_SCORE_CEILING ? "flagged" : "unranked");

  return {
    anonId: participant.anonId,
    handle: participant.handle,
    online: participant.online ?? true,
    stars: Math.round(rating * 2) / 2,
    status,
    reputationPoints: participant.reputationPoints ?? 0,
    isSelf: selfAnonId !== undefined && participant.anonId === selfAnonId,
  };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
