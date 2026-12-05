import { DEFAULT_FEE_CONFIG, type FeeConfig, type RewardLedgerEntry } from "@/contracts/rewards";
import { USDC_SOLANA_MINT } from "@/contracts/solana";
import { resolveFeeConfig } from "./fee-split";
import { updateRewards } from "./store";

export function getFeeConfig(): Promise<FeeConfig> {
  return updateRewards((state) => state.feeConfig ?? DEFAULT_FEE_CONFIG);
}

export function setFeeConfig(update: Partial<FeeConfig>): Promise<FeeConfig> {
  return updateRewards((state) => state.feeConfig = resolveFeeConfig({
    ...update, updatedAt: new Date().toISOString(),
  }, state.feeConfig));
}

export function recordReward(entry: RewardLedgerEntry): Promise<RewardLedgerEntry> {
  return updateRewards((state) => {
    const prior = state.ledger[entry.id];
    if (prior) return prior;
    const referral = entry.referralCode && state.referrals[entry.referralCode];
    if (referral) {
      if (entry.feeMint === USDC_SOLANA_MINT) {
        referral.totalVolumeUsd += Number(entry.breakdown.grossAmountBaseUnits) / (10 ** entry.feeDecimals);
      }
      referral.totalEarnedUsd += entry.breakdown.payouts.find((payout) => payout.role === "referrer")?.amountUsd ?? 0;
    }
    state.ledger[entry.id] = entry;
    return entry;
  });
}

export async function readRewards(wallet?: string) {
  return updateRewards((state) => {
    const entries = Object.values(state.ledger).reverse();
    const totals = new Map<string, { recipientAnonId: string; feeMint: string; feeDecimals: number; amount: bigint; amountUsd: number }>();
    for (const entry of entries) {
      for (const payout of entry.breakdown.payouts) {
        const key = JSON.stringify([payout.recipientAnonId, entry.feeMint]);
        const total = totals.get(key) ?? {
          recipientAnonId: payout.recipientAnonId, feeMint: entry.feeMint, feeDecimals: entry.feeDecimals,
          amount: 0n, amountUsd: 0,
        };
        total.amount += BigInt(payout.amountBaseUnits);
        total.amountUsd += payout.amountUsd;
        totals.set(key, total);
      }
    }
    const leaderboard = Array.from(totals.values()).sort((a, b) => b.amountUsd - a.amountUsd ||
      a.feeMint.localeCompare(b.feeMint) || (a.amount === b.amount ? 0 : a.amount > b.amount ? -1 : 1))
      .slice(0, 100).map(({ amount, ...total }) => ({ ...total, amountBaseUnits: amount.toString() }));
    const ledger = wallet ? entries.filter((entry) => entry.payerWallet === wallet ||
      entry.breakdown.payouts.some((payout) => payout.recipientWallet === wallet)) : entries;
    return { ledger: ledger.slice(0, 100), leaderboard, feeConfig: state.feeConfig ?? DEFAULT_FEE_CONFIG };
  });
}

export function listClaimableRewards(wallet: string) {
  return updateRewards((state) => {
    const claimable = new Map<string, { mint: string; decimals: number; amount: bigint }>();
    for (const { feeMint, feeDecimals, breakdown } of Object.values(state.ledger)) {
      for (const payout of breakdown.payouts) {
        if (payout.recipientWallet !== wallet || payout.claimedConfidentially) continue;
        const item = claimable.get(feeMint) ?? { mint: feeMint, decimals: feeDecimals, amount: 0n };
        item.amount += BigInt(payout.amountBaseUnits);
        claimable.set(feeMint, item);
      }
    }
    return Array.from(claimable.values(), ({ amount, ...item }) => ({ ...item, amountBaseUnits: amount.toString() }));
  });
}
