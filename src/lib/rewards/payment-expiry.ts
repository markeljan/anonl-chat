export const PAYMENT_PROOF_TTL_MS = 10 * 60_000;
export const BOARD_GRANT_TTL_MS = 24 * 60 * 60_000;

export function paymentExpiry(scope: string, issuedAt: number, resetAt = Infinity) {
  const expiresAt = new Date(Math.min(issuedAt + PAYMENT_PROOF_TTL_MS, resetAt)).toISOString();
  return {
    expiresAt,
    ...(scope === "board" ? { grantExpiresAt: new Date(issuedAt + BOARD_GRANT_TTL_MS).toISOString() } : {}),
  };
}
