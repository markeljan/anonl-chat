import "server-only";
import { createHash, timingSafeEqual } from "node:crypto";

/**
 * `FEE_ADMIN_KEY` check for PATCH /api/rewards. Both sides are hashed to 32-byte SHA-256 digests
 * before `timingSafeEqual`, so neither the compare time nor an early length check tells a caller
 * how long the key is (same approach as the moderator key in `src/lib/agents/auth.ts`).
 * Unset or empty key: nobody is a fee admin.
 */
export function isAuthorizedFeeAdminKey(supplied: string, secret: string | undefined): boolean {
  if (!secret) return false;
  const given = createHash("sha256").update(supplied).digest();
  const expected = createHash("sha256").update(secret).digest();
  return timingSafeEqual(given, expected);
}

/** The key from `Authorization: Bearer ...` or `x-fee-admin-key`, or "" when absent. */
export function suppliedFeeAdminKey(request: Request): string {
  return request.headers.get("authorization")?.replace(/^Bearer /i, "") || request.headers.get("x-fee-admin-key") || "";
}
