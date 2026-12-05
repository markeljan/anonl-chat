import {
  DEFAULT_FEE_CONFIG,
  FeeConfigSchema,
  type BlinkCardRecord,
  type ContextSourceRef,
  type FeeConfig,
  type FeeRecipientPayout,
  type FeeSplitBreakdown,
  type ReferralRecord,
} from "@/contracts/rewards";

const BPS = 10_000n;

function decimalParts(value: number): [bigint, number] {
  const [coefficient, exponent = "0"] = value.toString().split("e");
  const [whole, fraction = ""] = coefficient.split(".");
  const scale = fraction.length - Number(exponent);
  const units = BigInt(whole + fraction);
  return scale < 0 ? [units * 10n ** BigInt(-scale), 0] : [units, scale];
}

function percentage(amount: bigint, pct: number): bigint {
  const [parts, scale] = decimalParts(pct);
  return amount * parts / (100n * 10n ** BigInt(scale));
}

function distribute(amount: bigint, weights: number[]): bigint[] {
  const decimals = weights.map(decimalParts);
  const scale = Math.max(...decimals.map(([, places]) => places));
  const units = decimals.map(([weight, places]) => weight * 10n ** BigInt(scale - places));
  const total = units.reduce((sum, weight) => sum + weight, 0n);
  if (!total) return weights.map(() => 0n);
  const payouts = units.map((weight) => amount * weight / total);
  const order = units.map((weight, index) => ({ index, remainder: amount * weight % total }));
  order.sort((a, b) => a.remainder === b.remainder ? a.index - b.index : a.remainder > b.remainder ? -1 : 1);
  const extra = amount - payouts.reduce((sum, payout) => sum + payout, 0n);
  for (let i = 0; i < Number(extra); i++) payouts[order[i].index]++;
  return payouts;
}

export function resolveFeeConfig(update: Partial<FeeConfig> = {}, current = DEFAULT_FEE_CONFIG): FeeConfig {
  const config = { ...current, ...update };
  if (update.totalFeeBps !== undefined &&
      update.protocolShareBps === undefined && update.creatorShareBps === undefined && update.alphaShareBps === undefined &&
      Number.isInteger(update.totalFeeBps) && update.totalFeeBps >= 0 && update.totalFeeBps <= 500) {
    const proportions = current.totalFeeBps ? current : DEFAULT_FEE_CONFIG;
    const shares = distribute(BigInt(update.totalFeeBps), [
      proportions.protocolShareBps, proportions.creatorShareBps, proportions.alphaShareBps,
    ]);
    [config.protocolShareBps, config.creatorShareBps, config.alphaShareBps] = shares.map(Number);
    config.moderatorShareOfProtocolBps = Math.round(
      config.protocolShareBps * proportions.moderatorShareOfProtocolBps / Math.max(1, proportions.protocolShareBps),
    );
  }
  const parsed = FeeConfigSchema.parse(config);
  if (parsed.moderatorShareOfProtocolBps > parsed.protocolShareBps) {
    throw new RangeError("Moderator bps must fit within protocol bps");
  }
  return parsed;
}

export function effectiveFeeBps(config: FeeConfig, hasReferral: boolean): number {
  const bps = BigInt(config.totalFeeBps);
  if (!hasReferral) return Number(bps);
  const [discount, scale] = decimalParts(config.inviteeDiscountPct);
  const divisor = 100n * 10n ** BigInt(scale);
  return Number(bps * (divisor - discount) / divisor);
}

export interface FeeSplitInput {
  grossAmountBaseUnits: bigint;
  config?: FeeConfig;
  card?: Pick<BlinkCardRecord, "creatorAnonId" | "creatorWallet" | "contextSources">;
  contextSources?: ContextSourceRef[];
  referral?: Pick<ReferralRecord, "ownerAnonId" | "ownerWallet">;
  collectedFeeBaseUnits?: bigint;
  feeUnitUsd?: number;
  treasuryWallet?: string;
}

export function calculateFeeSplit(input: FeeSplitInput): FeeSplitBreakdown {
  const { grossAmountBaseUnits: gross, card, referral, treasuryWallet } = input;
  const config = resolveFeeConfig(input.config);
  const effective = effectiveFeeBps(config, Boolean(referral));
  const fee = input.collectedFeeBaseUnits ?? gross * BigInt(effective) / BPS;
  if (gross < 0n || fee < 0n || fee > gross || (effective === 0 && fee > 0n)) {
    throw new RangeError("Invalid base-unit amounts");
  }

  const sources = input.contextSources ?? card?.contextSources ?? [];
  if (sources.some(({ weight }) => !Number.isFinite(weight) || weight <= 0)) {
    throw new RangeError("Context weights must be positive and finite");
  }
  const referred = referral ? percentage(fee, config.referrerShareOfFeePct) : 0n;
  const [protocol, moderator, creator, alpha] = distribute(fee - referred, [
    config.protocolShareBps - config.moderatorShareOfProtocolBps,
    config.moderatorShareOfProtocolBps,
    config.creatorShareBps,
    config.alphaShareBps,
  ]);
  const protocolNet = protocol + (card ? 0n : creator) + (sources.length ? 0n : alpha);
  const payouts: FeeRecipientPayout[] = [];
  function pay(role: FeeRecipientPayout["role"], id: string, wallet: string | undefined, share: number, amount: bigint) {
    if (amount === 0n) return;
    payouts.push({
      role, recipientAnonId: id, recipientWallet: wallet, bpsOrShare: share,
      amountBaseUnits: amount.toString(), amountUsd: Number(amount) * (input.feeUnitUsd ?? 0),
      claimedConfidentially: false,
    });
  }
  pay("protocol", "protocol", treasuryWallet, config.protocolShareBps - config.moderatorShareOfProtocolBps, protocolNet);
  pay("moderator", "moderators", undefined, config.moderatorShareOfProtocolBps, moderator);
  if (card) pay("creator", card.creatorAnonId, card.creatorWallet, config.creatorShareBps, creator);
  if (referral) pay("referrer", referral.ownerAnonId, referral.ownerWallet, config.referrerShareOfFeePct, referred);
  const sourceAmounts = distribute(alpha, sources.map(({ weight }) => weight));
  sources.forEach((source, index) => pay("alpha", source.authorAnonId, source.authorWallet, source.weight, sourceAmounts[index]));
  return {
    grossAmountBaseUnits: gross.toString(),
    effectiveFeeBps: effective,
    discountAppliedPct: referral ? config.inviteeDiscountPct : 0,
    totalFeeBaseUnits: fee.toString(),
    netSwapBaseUnits: (gross - fee).toString(),
    protocolNetBaseUnits: protocolNet.toString(),
    moderatorBaseUnits: moderator.toString(),
    creatorBaseUnits: (card ? creator : 0n).toString(),
    alphaPoolBaseUnits: (sources.length ? alpha : 0n).toString(),
    referrerBaseUnits: referred.toString(),
    payouts,
  };
}
