import { randomBytes } from "node:crypto";
import type { ReferralRecord } from "@/contracts/rewards";
import { updateRewards } from "./store";

export const REFERRAL_SIGNUP_BONUS_MICRO_USD = 50_000;
const CODE = /^[a-z0-9]{3,32}$/;

export function getReferral(code?: string | null, invitee?: string): Promise<ReferralRecord | undefined> {
  const key = code?.toLowerCase();
  if (!key || !CODE.test(key)) return Promise.resolve(undefined);
  return updateRewards((state) => {
    const record = state.referrals[key];
    return record && record.ownerWallet !== invitee && record.ownerAnonId !== invitee ? record : undefined;
  });
}

export async function registerReferral(wallet: string, referredBy?: string): Promise<ReferralRecord> {
  return updateRewards((state) => {
    const existing = Object.values(state.referrals).find((item) => item.ownerWallet === wallet);
    if (existing) return existing;
    const parent = referredBy && CODE.test(referredBy) ? state.referrals[referredBy] : undefined;
    if (referredBy && (!parent || parent.ownerWallet === wallet)) throw new RangeError("Invalid referral code");
    let code: string;
    do { code = randomBytes(6).toString("hex"); } while (state.referrals[code]);
    const createdAt = new Date().toISOString();
    if (parent) {
      state.invites[wallet] = { code: parent.code, day: createdAt.slice(0, 10) };
      parent.invitesCount++;
      parent.bonusCreditsGrantedUsd += REFERRAL_SIGNUP_BONUS_MICRO_USD / 1e6;
    }
    return state.referrals[code] = {
      code, ownerAnonId: wallet, ownerWallet: wallet, invitesCount: 0,
      bonusCreditsGrantedUsd: 0, totalEarnedUsd: 0, totalVolumeUsd: 0, createdAt,
    };
  });
}

export function findWalletReferral(wallet: string): Promise<ReferralRecord | undefined> {
  return updateRewards((state) => Object.values(state.referrals).find((item) => item.ownerWallet === wallet));
}
