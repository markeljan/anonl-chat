import { randomUUID } from "node:crypto";
import { ANONL_CREDIT_SCHEDULE } from "@/contracts/rewards";
import { REFERRAL_SIGNUP_BONUS_MICRO_USD } from "./referrals";
import { paymentExpiry } from "./payment-expiry";
import { updateRewards, type PaymentReceipt } from "./store";

export { ANONL_CREDIT_SCHEDULE };

export interface CreditHolding {
  balanceUi: number;
  supplyPct: number;
}

export function getCreditTier({ balanceUi, supplyPct }: CreditHolding) {
  return ANONL_CREDIT_SCHEDULE.findLast(
    (item) => balanceUi >= item.minAnonlBalance && supplyPct >= item.minSupplyPct,
  ) ?? ANONL_CREDIT_SCHEDULE[0];
}

export function usdToMicroUnits(usd: number): number {
  const amount = Math.round(usd * 1e6);
  if (!Number.isSafeInteger(amount) || usd < 0 || (usd > 0 && amount === 0)) throw new RangeError("Invalid USD amount");
  return amount;
}

interface CreditReceipt {
  id: string;
  scope: string;
}

export function debitCredits(
  wallet: string,
  holding: CreditHolding,
  usd: number,
  now = new Date(),
  receipt?: CreditReceipt,
) {
  const day = now.toISOString().slice(0, 10);
  const resetAt = new Date(Date.parse(day) + 86_400_000).toISOString();
  const tier = getCreditTier(holding);
  const charge = usdToMicroUnits(usd);
  return updateRewards((state) => {
    const key = `${day}:${wallet}`;
    const spent = state.usage[key] ?? 0;
    const bonus = state.invites[wallet]?.day === day ? REFERRAL_SIGNUP_BONUS_MICRO_USD : 0;
    const limit = usdToMicroUnits(tier.dailyCreditUsd) + bonus;
    const previous = receipt && state.payments[receipt.id];
    const repeat = previous && previous.scope === receipt.scope && previous.payer === wallet && previous.expiresAt > now.toISOString();
    const accepted = previous ? Boolean(repeat) : charge <= Math.max(0, limit - spent);
    const nextSpent = accepted && !repeat ? spent + charge : spent;
    let payment: PaymentReceipt | undefined;
    if (accepted && receipt) {
      payment = previous || {
        grantId: randomUUID(), rail: "anonl_credits", payer: wallet, scope: receipt.scope,
        ...paymentExpiry(receipt.scope, now.getTime(), Date.parse(resetAt)),
      };
      state.payments[receipt.id] = payment;
      state.payments["grant:" + payment.grantId] = payment;
    }
    if (nextSpent !== spent) state.usage[key] = nextSpent;
    return {
      accepted, tier: tier.tier, remainingCreditUsd: Math.max(0, limit - nextSpent) / 1e6,
      dailyCreditUsd: limit / 1e6, spentUsd: nextSpent / 1e6, resetsAt: resetAt, payment,
    };
  });
}

export function checkCredits(wallet: string, holding: CreditHolding, now?: Date) {
  return debitCredits(wallet, holding, 0, now);
}
