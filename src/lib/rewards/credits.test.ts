import { randomUUID } from "node:crypto";
import { describe, expect, mock, test } from "bun:test";

mock.module("server-only", () => ({}));
const { checkCredits, debitCredits, getCreditTier } = await import("./credits");
const { getReferral, registerReferral } = await import("./referrals");

const day = new Date("2026-12-04T23:59:59Z");
const starter = { balanceUi: 0, supplyPct: 0 };

describe("daily sponsored credits", () => {
  test("uses the contract tier thresholds and daily limits", async () => {
    const cases = [
      { holding: starter, tier: "starter", limit: 0.05 },
      { holding: { balanceUi: 100, supplyPct: 0.0001 }, tier: "holder", limit: 0.25 },
      { holding: { balanceUi: 100_000, supplyPct: 1 }, tier: "top_1pct", limit: 10 },
      { holding: { balanceUi: 1_000_000, supplyPct: 0.1 }, tier: "top_0_1pct", limit: 100 },
    ] as const;
    for (const { holding, tier, limit } of cases) {
      expect(getCreditTier(holding).tier).toBe(tier);
      expect(await checkCredits(randomUUID(), holding, day)).toMatchObject({ dailyCreditUsd: limit, remainingCreditUsd: limit });
    }
  });

  test("prevents concurrent overdrafts and resets at midnight UTC", async () => {
    const wallet = randomUUID();
    const attempted = await Promise.all(Array.from({ length: 8 }, () => debitCredits(wallet, starter, 0.01, day)));
    expect(attempted.filter((entry) => entry.accepted)).toHaveLength(5);
    const exhausted = await debitCredits(wallet, starter, 0.000001, day);
    expect(exhausted).toMatchObject({ accepted: false, remainingCreditUsd: 0, resetsAt: "2026-12-05T00:00:00.000Z" });
    expect(await checkCredits(wallet, starter, new Date("2026-12-05T00:00:00Z"))).toMatchObject({ remainingCreditUsd: 0.05 });
  });

  test("retries the same payment without debiting twice and rejects cross-resource replay", async () => {
    const wallet = randomUUID();
    const id = randomUUID();
    const payment = await debitCredits(wallet, starter, 0.03, day, { id, scope: "board" });
    const repeated = await debitCredits(wallet, starter, 0.03, day, { id, scope: "board" });
    const rejected = await debitCredits(wallet, starter, 0.01, day, { id, scope: "unlock:another" });
    expect(repeated.payment?.grantId).toBe(payment.payment?.grantId);
    expect(repeated.remainingCreditUsd).toBe(0.02);
    expect(rejected.accepted).toBe(false);
  });

  test("credits an invitee once and expires the bonus at midnight UTC", async () => {
    const inviter = randomUUID();
    const invitee = randomUUID();
    const { code } = await registerReferral(inviter);
    await Promise.all([registerReferral(invitee, code), registerReferral(invitee, code)]);
    expect(await getReferral(code, inviter)).toBeUndefined();
    expect(await getReferral(code)).toMatchObject({ invitesCount: 1, bonusCreditsGrantedUsd: 0.05 });
    const now = new Date();
    expect(await checkCredits(invitee, starter, now)).toMatchObject({ remainingCreditUsd: 0.1 });
    const tomorrow = new Date(now.getTime() + 86_400_000);
    expect(await checkCredits(invitee, starter, tomorrow)).toMatchObject({ remainingCreditUsd: 0.05 });
  });
});
