import "server-only";
import { createHash, timingSafeEqual } from "node:crypto";

/** A FEE_ADMIN_KEY shorter than this is treated as unset: nobody is a fee admin. */
export const MIN_FEE_ADMIN_KEY_LENGTH = 16;

/**
 * `FEE_ADMIN_KEY` check for PATCH /api/rewards. Both sides are hashed to 32-byte SHA-256 digests
 * before `timingSafeEqual`, so neither the compare time nor an early length check tells a caller
 * how long the key is (same approach as the moderator key in `src/lib/agents/auth.ts`).
 * Unset, empty, or short (< 16 chars) key: nobody is a fee admin.
 */
export function isAuthorizedFeeAdminKey(supplied: string, secret: string | undefined): boolean {
  if (!secret || secret.length < MIN_FEE_ADMIN_KEY_LENGTH) return false;
  const given = createHash("sha256").update(supplied).digest();
  const expected = createHash("sha256").update(secret).digest();
  return timingSafeEqual(given, expected);
}

/** The key from `Authorization: Bearer ...` or `x-fee-admin-key`, or "" when absent. */
export function suppliedFeeAdminKey(request: Request): string {
  return request.headers.get("authorization")?.replace(/^Bearer /i, "") || request.headers.get("x-fee-admin-key") || "";
}
