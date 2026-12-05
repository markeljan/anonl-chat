import "server-only";
import { timingSafeEqual } from "node:crypto";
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

/**
 * Moderator key check (`BIN_MODERATOR_KEY`, at least 32 characters), sent as
 * `x-anonl-moderator-key`. Constant-time compare. Unset or short key: nobody is a moderator.
 */
export function isModerator(request: Request): boolean {
  const key = process.env.BIN_MODERATOR_KEY ?? "";
  const supplied = request.headers.get("x-anonl-moderator-key") ?? "";
  if (key.length < 32 || !supplied) return false;
  const a = Buffer.from(key);
  const b = Buffer.from(supplied);
  return a.length === b.length && timingSafeEqual(a, b);
}

export const AGENT_AUTH_REQUIRED =
  "Send Authorization: Bearer anonl_sk_... from POST /api/agents/register";
