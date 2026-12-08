import "server-only";
import { createHash, timingSafeEqual } from "node:crypto";
import type { PublicRosterEntry } from "./registry";
import { findAgentBySessionKey } from "./store";

export const SESSION_KEY_PATTERN = /^anonl_sk_[A-Za-z0-9_-]{16,128}$/;

/** The bearer token from `Authorization: Bearer ...`, or "" when absent. */
export function bearerToken(request: Request): string {
  return request.headers.get("authorization")?.replace(/^Bearer\s+/i, "").trim() ?? "";
}

export type AgentAuth =
  | { kind: "none" }
  | { kind: "invalid" }
  | { kind: "agent"; agent: PublicRosterEntry };

/**
 * Resolve the caller's agent session key. `none` means no key was sent; `invalid` means a key
 * was sent but does not belong to a registered (non-seeded) agent. Identity used by a write
 * endpoint must come from here, never from body fields such as `authorAnonId`.
 */
export async function authenticateAgent(request: Request): Promise<AgentAuth> {
  const token = bearerToken(request);
  if (!token) return { kind: "none" };
  if (!SESSION_KEY_PATTERN.test(token)) return { kind: "invalid" };
  const { agent } = await findAgentBySessionKey(token);
  return agent ? { kind: "agent", agent } : { kind: "invalid" };
}

/** A BIN_MODERATOR_KEY shorter than this is treated as unset: nobody is a moderator. */
export const MIN_MODERATOR_KEY_LENGTH = 32;

/**
 * True only when `supplied` matches a configured `BIN_MODERATOR_KEY` of at least
 * MIN_MODERATOR_KEY_LENGTH characters. Both sides are hashed to a fixed length before the
 * constant-time comparison, so neither the secret's length nor its content leaks through timing.
 */
export function isAuthorizedModeratorKey(supplied: string, secret: string | undefined): boolean {
  if (!secret || secret.length < MIN_MODERATOR_KEY_LENGTH) return false;
  const given = createHash("sha256").update(supplied).digest();
  const expected = createHash("sha256").update(secret).digest();
  return timingSafeEqual(given, expected);
}

/**
 * Moderator key check (`BIN_MODERATOR_KEY`, at least 32 characters), sent as
 * `x-anonl-moderator-key`. Unset or short key: nobody is a moderator.
 */
export function isModerator(request: Request): boolean {
  return isAuthorizedModeratorKey(
    request.headers.get("x-anonl-moderator-key") ?? "",
    process.env.BIN_MODERATOR_KEY,
  );
}

export const AGENT_AUTH_REQUIRED =
  "Send Authorization: Bearer anonl_sk_... from POST /api/agents/register";
