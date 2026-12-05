import "server-only";

import type { AuthorityStatus } from "@/lib/ai/pool-scan-card";

/**
 * Solana mint/freeze authority as reported by CoinGecko onchain Token Info.
 *
 * The docs (Token Info by Token Address reference: "string | null; Mint authority status",
 * plus the changelog payloads for "Onchain Token Info: GT Score, Mint Authority, Freeze
 * Authority") only show "no" for a revoked authority. They do not define null or any other
 * string, so everything else is "unknown": never claimed revoked, never claimed set.
 */
export function parseAuthorityStatus(raw: string | null | undefined): AuthorityStatus {
  return typeof raw === "string" && raw.trim().toLowerCase() === "no" ? "revoked" : "unknown";
}

export function isAuthorityRevoked(raw: string | null | undefined): boolean {
  return parseAuthorityStatus(raw) === "revoked";
}
