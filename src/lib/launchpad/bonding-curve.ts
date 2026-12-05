import {
  ANONL_CREDIT_SCHEDULE,
  DEFAULT_FEE_CONFIG,
  USDC_SOLANA_MINT,
  WRAPPED_SOL_MINT,
  type TokenLaunchSpec,
} from "@/contracts";
import {
  ANONL_HAS_LIQUIDITY_POOL,
  ANONL_NO_LIQUIDITY_MESSAGE,
  resolveAnonlMint,
} from "@/lib/solana/anonl-token";

export type LaunchQuoteAsset = TokenLaunchSpec["quoteAsset"];

export const TOKEN_LAUNCH_DECIMALS = 6;
export const LAUNCH_TOTAL_SUPPLY_UI = 1_000_000_000;
export const INITIAL_VIRTUAL_TOKEN_RESERVE_UI = 1_073_000_000;
export const INITIAL_VIRTUAL_LIQUIDITY_USD = 18_000;
export const GRADUATION_RAISE_TARGET_USD = 51_000;
export const GRADUATION_LIQUIDITY_TARGET_USD =
  INITIAL_VIRTUAL_LIQUIDITY_USD + GRADUATION_RAISE_TARGET_USD; // $69,000 StonkFun target
export const MAX_TRANSFER_FEE_BPS = 500;
export const TOKEN_2022_PROGRAM_ID = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";

const BASE58_ALPHABET =
  "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const BPS_DENOMINATOR = 10_000n;

/**
 * Deterministic browser- and server-safe valid base58 44-char address generator
 * for simulated/planned Token-2022 mints and reference RWA pairs.
 */
export function deriveDeterministicMintAddress(seed: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  const chars: string[] = [];
  for (let i = 0; i < 44; i++) {
    const ch = seed.charCodeAt(i % Math.max(1, seed.length)) || 42;
    h1 = Math.imul(h1 ^ (ch + i * 31), 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (ch + i * 17 + 7), 0x85ebca6b) >>> 0;
    const idx = (h1 ^ h2 ^ (i * 13)) % BASE58_ALPHABET.length;
    chars.push(BASE58_ALPHABET[idx]);
  }
  return chars.join("");
}

export interface QuoteAssetConfig {
  symbol: LaunchQuoteAsset;
  name: string;
  mint: string;
  decimals: number;
  coingeckoId: string;
  isRwa: boolean;
  referencePriceUsd: number;
  initialVirtualQuoteUi: number;
  graduationTargetQuoteUi: number;
}

function buildQuoteAssetConfig(params: {
  symbol: LaunchQuoteAsset;
  name: string;
  mint: string;
  decimals: number;
  coingeckoId: string;
  isRwa: boolean;
  referencePriceUsd: number;
}): QuoteAssetConfig {
  const initialVirtualQuoteUi = Number(
    (INITIAL_VIRTUAL_LIQUIDITY_USD / params.referencePriceUsd).toFixed(
      Math.min(params.decimals, 6),
    ),
  );
  const graduationTargetQuoteUi = Number(
    (GRADUATION_RAISE_TARGET_USD / params.referencePriceUsd).toFixed(
      Math.min(params.decimals, 6),
    ),
  );
  return {
    ...params,
    initialVirtualQuoteUi,
    graduationTargetQuoteUi,
  };
}

export const QUOTE_ASSET_CONFIGS: Record<LaunchQuoteAsset, QuoteAssetConfig> = {
  SOL: buildQuoteAssetConfig({
    symbol: "SOL",
    name: "Solana",
    mint: WRAPPED_SOL_MINT,
    decimals: 9,
    coingeckoId: "solana",
    isRwa: false,
    referencePriceUsd: 185,
  }),
  USDC: buildQuoteAssetConfig({
    symbol: "USDC",
    name: "USD Coin",
    mint: USDC_SOLANA_MINT,
    decimals: 6,
    coingeckoId: "usd-coin",
    isRwa: false,
    referencePriceUsd: 1,
  }),
  CRCL: buildQuoteAssetConfig({
    symbol: "CRCL",
    name: "Circle RWA",
    mint: deriveDeterministicMintAddress("anonl:rwa:circle-internet-group"),
    decimals: 6,
    coingeckoId: "circle-internet-group",
    isRwa: true,
    referencePriceUsd: 142,
  }),
  NVDA: buildQuoteAssetConfig({
    symbol: "NVDA",
    name: "NVIDIA RWA",
    mint: deriveDeterministicMintAddress("anonl:rwa:nvidia"),
    decimals: 6,
    coingeckoId: "nvidia",
    isRwa: true,
    referencePriceUsd: 138,
  }),
  SPY: buildQuoteAssetConfig({
    symbol: "SPY",
    name: "S&P 500 RWA",
    mint: deriveDeterministicMintAddress("anonl:rwa:spdr-s-p-500-etf-trust"),
    decimals: 6,
    coingeckoId: "spdr-s-p-500-etf-trust",
    isRwa: true,
    referencePriceUsd: 595,
  }),
  ANONL: buildQuoteAssetConfig({
    symbol: "ANONL",
    name: "AnOnL.fun Token-2022",
    // Live mainnet mint (env-overridable), not a placeholder.
    mint: resolveAnonlMint(),
    decimals: 6,
    coingeckoId: "anonl-chat",
    isRwa: false,
    // Internal bonding-curve normalisation unit only. $ANONL has no pool and no market
    // price, so this value is never serialised to the API or shown in the UI
    // (see getPairedMarketsSummary and isLaunchQuoteAvailable).
    referencePriceUsd: 0.042,
  }),
};

export const QUOTE_ASSET_LIST: QuoteAssetConfig[] = [
  QUOTE_ASSET_CONFIGS.SOL,
  QUOTE_ASSET_CONFIGS.USDC,
  QUOTE_ASSET_CONFIGS.CRCL,
  QUOTE_ASSET_CONFIGS.NVDA,
  QUOTE_ASSET_CONFIGS.SPY,
  QUOTE_ASSET_CONFIGS.ANONL,
];

/** Whether a launch can be paired against this quote asset (needs a real pool to price it). */
export function isLaunchQuoteAvailable(symbol: LaunchQuoteAsset): boolean {
  return symbol !== "ANONL" || ANONL_HAS_LIQUIDITY_POOL;
}

/** Quote assets the UI may offer for new launches. $ANONL is excluded until it has a pool. */
export const LAUNCH_QUOTE_OPTIONS: QuoteAssetConfig[] = QUOTE_ASSET_LIST.filter((cfg) =>
  isLaunchQuoteAvailable(cfg.symbol),
);

export const FLAGSHIP_ANONL_TOKENOMICS = {
  symbol: "ANONL" as const,
  name: "AnOnL.fun",
  description:
    "Flagship Token-2022 asset powering AnOnL.fun: unlocks UTC-daily sponsored x402 credits and confidential alpha payouts.",
  tokenProgram: TOKEN_2022_PROGRAM_ID,
  defaultMintAddress: QUOTE_ASSET_CONFIGS.ANONL.mint,
  decimals: TOKEN_LAUNCH_DECIMALS,
  totalSupplyUi: LAUNCH_TOTAL_SUPPLY_UI,
  circulatingBootstrapUi: 10_000_000,
  // No market price is published for $ANONL: it has no liquidity pool yet.
  hasLiquidityPool: ANONL_HAS_LIQUIDITY_POOL,
  liquidityNote: ANONL_NO_LIQUIDITY_MESSAGE,
  transferFeeBps: DEFAULT_FEE_CONFIG.totalFeeBps,
  maxTransferFeeBps: MAX_TRANSFER_FEE_BPS,
  feeSplitBps: {
    protocolTotalBps: DEFAULT_FEE_CONFIG.protocolShareBps,
    protocolTreasuryNetBps:
      DEFAULT_FEE_CONFIG.protocolShareBps -
      DEFAULT_FEE_CONFIG.moderatorShareOfProtocolBps,
    moderatorPoolBps: DEFAULT_FEE_CONFIG.moderatorShareOfProtocolBps,
    creatorBps: DEFAULT_FEE_CONFIG.creatorShareBps,
    alphaContributorsBps: DEFAULT_FEE_CONFIG.alphaShareBps,
  },
  referralRules: {
    referrerShareOfFeePct: DEFAULT_FEE_CONFIG.referrerShareOfFeePct,
    inviteeDiscountPct: DEFAULT_FEE_CONFIG.inviteeDiscountPct,
  },
  confidentialTransfersEnabled: true,
  extensions: [
    "TransferFeeConfig",
    "ConfidentialTransferMint",
    "MetadataPointer",
    "TokenMetadata",
  ] as const,
  graduationTargetUsd: GRADUATION_LIQUIDITY_TARGET_USD,
  creditSchedule: ANONL_CREDIT_SCHEDULE,
};

export function toBaseUnits(amountUi: number, decimals: number): bigint {
  if (!Number.isFinite(amountUi) || amountUi <= 0) return 0n;
  const safeDecimals = Math.max(0, Math.min(18, Math.trunc(decimals)));
  const fixed = amountUi.toFixed(safeDecimals);
  const [wholePart, fracPart = ""] = fixed.split(".");
  const normalizedFrac = fracPart.padEnd(safeDecimals, "0").slice(0, safeDecimals);
  const combined = `${wholePart}${normalizedFrac}`.replace(/^0+/, "") || "0";
  return BigInt(combined);
}

export function fromBaseUnits(amountBase: bigint, decimals: number): number {
  if (amountBase <= 0n) return 0;
  const safeDecimals = Math.max(0, Math.min(18, Math.trunc(decimals)));
  const factor = 10n ** BigInt(safeDecimals);
  const whole = amountBase / factor;
  const frac = amountBase % factor;
  return Number(whole) + Number(frac) / Number(factor);
}

function ceilDiv(numerator: bigint, denominator: bigint): bigint {
  if (denominator <= 0n) return 0n;
  if (numerator <= 0n) return 0n;
  return (numerator + denominator - 1n) / denominator;
}

/**
 * Normalizes and enforces configurable transfer fee within [0, 500] bps (0%..5%),
 * optionally applying an invitee percentage discount (e.g. 10% off via ?ref=).
 */
export function computeTransferFeeBps(
  requestedFeeBps: number = DEFAULT_FEE_CONFIG.totalFeeBps,
  discountPct: number = 0,
): number {
  const baseBps = Number.isFinite(requestedFeeBps)
    ? Math.max(0, Math.min(MAX_TRANSFER_FEE_BPS, Math.round(requestedFeeBps)))
    : DEFAULT_FEE_CONFIG.totalFeeBps;
  const safeDiscount = Number.isFinite(discountPct)
    ? Math.max(0, Math.min(50, discountPct))
    : 0;
  const discounted = Math.round((baseBps * (100 - safeDiscount)) / 100);
  return Math.max(0, Math.min(MAX_TRANSFER_FEE_BPS, discounted));
}

/**
 * Clamps bonding curve progress strictly within [0, 100]%.
 */
export function computeCurveProgress(
  quoteRaised: number,
  graduationTargetQuote: number,
): number {
  if (
    Number.isNaN(quoteRaised) ||
    !Number.isFinite(graduationTargetQuote) ||
    quoteRaised <= 0 ||
    graduationTargetQuote <= 0
  ) {
    return 0;
  }
  if (!Number.isFinite(quoteRaised)) {
    return 100;
  }
  const pct = (quoteRaised / graduationTargetQuote) * 100;
  if (pct <= 0) return 0;
  if (pct >= 100) return 100;
  return Number(pct.toFixed(4));
}

export interface LaunchFeeSplit {
  effectiveFeeBps: number;
  discountAppliedPct: number;
  totalFeeBaseUnits: string;
  netAmountBaseUnits: string;
  protocolNetBaseUnits: string;
  moderatorBaseUnits: string;
  creatorBaseUnits: string;
  alphaBaseUnits: string;
  referrerBaseUnits: string;
}

/**
 * Exact BigInt fee split preserving conservation:
 * protocolNet + moderator + creator + alpha + referrer === totalFeeBaseUnits
 */
export function computeFeeSplitBaseUnits(
  grossAmountBaseUnits: bigint,
  requestedFeeBps: number = DEFAULT_FEE_CONFIG.totalFeeBps,
  options?: {
    hasReferral?: boolean;
    inviteeDiscountPct?: number;
    referrerSharePct?: number;
  },
): LaunchFeeSplit {
  const hasReferral = Boolean(options?.hasReferral);
  const discountAppliedPct = hasReferral
    ? (options?.inviteeDiscountPct ?? DEFAULT_FEE_CONFIG.inviteeDiscountPct)
    : 0;
  const effectiveFeeBps = computeTransferFeeBps(
    requestedFeeBps,
    discountAppliedPct,
  );

  if (grossAmountBaseUnits <= 0n || effectiveFeeBps === 0) {
    return {
      effectiveFeeBps,
      discountAppliedPct,
      totalFeeBaseUnits: "0",
      netAmountBaseUnits: (grossAmountBaseUnits > 0n ? grossAmountBaseUnits : 0n).toString(),
      protocolNetBaseUnits: "0",
      moderatorBaseUnits: "0",
      creatorBaseUnits: "0",
      alphaBaseUnits: "0",
      referrerBaseUnits: "0",
    };
  }

  const totalFee =
    (grossAmountBaseUnits * BigInt(effectiveFeeBps)) / BPS_DENOMINATOR;
  const netAmount = grossAmountBaseUnits - totalFee;

  const referrerSharePct = hasReferral
    ? BigInt(
        Math.max(
          0,
          Math.min(
            50,
            Math.round(
              options?.referrerSharePct ??
                DEFAULT_FEE_CONFIG.referrerShareOfFeePct,
            ),
          ),
        ),
      )
    : 0n;

  const referrer = (totalFee * referrerSharePct) / 100n;
  const remainingPool = totalFee - referrer;

  // Weight 100 protocol (80 treasury net + 20 moderator), 50 creator, 50 alpha => 200 total weight
  const totalWeight = BigInt(
    DEFAULT_FEE_CONFIG.protocolShareBps +
      DEFAULT_FEE_CONFIG.creatorShareBps +
      DEFAULT_FEE_CONFIG.alphaShareBps,
  );
  const modWeight = BigInt(DEFAULT_FEE_CONFIG.moderatorShareOfProtocolBps);
  const protoNetWeight =
    BigInt(DEFAULT_FEE_CONFIG.protocolShareBps) - modWeight;
  const creatorWeight = BigInt(DEFAULT_FEE_CONFIG.creatorShareBps);
  const alphaWeight = BigInt(DEFAULT_FEE_CONFIG.alphaShareBps);

  const moderator = (remainingPool * modWeight) / totalWeight;
  const creator = (remainingPool * creatorWeight) / totalWeight;
  const alpha = (remainingPool * alphaWeight) / totalWeight;
  // Deterministic remainder allocated to protocolNet so sum strictly equals totalFee
  const protoNetBase = (remainingPool * protoNetWeight) / totalWeight;
  const allocated = referrer + moderator + creator + alpha + protoNetBase;
  const remainder = totalFee - allocated;
  const protocolNet = protoNetBase + remainder;

  return {
    effectiveFeeBps,
    discountAppliedPct,
    totalFeeBaseUnits: totalFee.toString(),
    netAmountBaseUnits: netAmount.toString(),
    protocolNetBaseUnits: protocolNet.toString(),
    moderatorBaseUnits: moderator.toString(),
    creatorBaseUnits: creator.toString(),
    alphaBaseUnits: alpha.toString(),
    referrerBaseUnits: referrer.toString(),
  };
}

export interface LaunchQuoteInput {
  quoteAsset: LaunchQuoteAsset;
  amountUi: number;
  side?: "buy" | "sell";
  currentQuoteRaisedUi?: number;
  transferFeeBps?: number;
  hasReferralDiscount?: boolean;
  quotePriceUsdOverride?: number;
}

export interface LaunchQuoteResult {
  side: "buy" | "sell";
  quoteAsset: LaunchQuoteAsset;
  quotePriceUsd: number;
  inputAmountUi: number;
  inputAmountBaseUnits: string;
  outputAmountUi: number;
  outputAmountBaseUnits: string;
  feeAmountUi: number;
  feeAmountBaseUnits: string;
  effectiveFeeBps: number;
  feeBreakdown: LaunchFeeSplit;
  spotPriceBeforeQuote: number;
  spotPriceAfterQuote: number;
  spotPriceBeforeUsd: number;
  spotPriceAfterUsd: number;
  effectivePriceQuote: number;
  priceImpactPct: number;
  curveProgressBeforePct: number;
  curveProgressAfterPct: number;
  virtualMarketCapBeforeUsd: number;
  virtualMarketCapAfterUsd: number;
  quoteRaisedBeforeUi: number;
  quoteRaisedAfterUi: number;
  graduated: boolean;
}

/**
 * Deterministic constant-product (x * y = k) bonding curve quote computation.
 * Uses BigInt base-unit arithmetic for pool invariant preservation and fee splits.
 */
export function computeLaunchQuote(input: LaunchQuoteInput): LaunchQuoteResult {
  const cfg = QUOTE_ASSET_CONFIGS[input.quoteAsset];
  const side = input.side ?? "buy";
  const quotePriceUsd =
    input.quotePriceUsdOverride &&
    Number.isFinite(input.quotePriceUsdOverride) &&
    input.quotePriceUsdOverride > 0
      ? input.quotePriceUsdOverride
      : cfg.referencePriceUsd;

  const initialVirtualQuoteUi = Number(
    (INITIAL_VIRTUAL_LIQUIDITY_USD / quotePriceUsd).toFixed(
      Math.min(cfg.decimals, 6),
    ),
  );
  const graduationTargetQuoteUi = Number(
    (GRADUATION_RAISE_TARGET_USD / quotePriceUsd).toFixed(
      Math.min(cfg.decimals, 6),
    ),
  );

  const safeQuoteRaisedUi =
    Number.isFinite(input.currentQuoteRaisedUi) &&
    (input.currentQuoteRaisedUi ?? 0) > 0
      ? (input.currentQuoteRaisedUi as number)
      : 0;

  const vQuote0 = toBaseUnits(initialVirtualQuoteUi, cfg.decimals);
  const vToken0 = toBaseUnits(
    INITIAL_VIRTUAL_TOKEN_RESERVE_UI,
    TOKEN_LAUNCH_DECIMALS,
  );
  const k = vQuote0 * vToken0;

  const raisedBaseBefore = toBaseUnits(safeQuoteRaisedUi, cfg.decimals);
  const qBefore = vQuote0 + raisedBaseBefore;
  const tBefore = ceilDiv(k, qBefore);

  const qBeforeUi = fromBaseUnits(qBefore, cfg.decimals);
  const tBeforeUi = fromBaseUnits(tBefore, TOKEN_LAUNCH_DECIMALS);
  const spotBeforeQuote = tBeforeUi > 0 ? qBeforeUi / tBeforeUi : 0;
  const spotBeforeUsd = spotBeforeQuote * quotePriceUsd;
  const mcapBeforeUsd = spotBeforeUsd * LAUNCH_TOTAL_SUPPLY_UI;
  const progressBefore = computeCurveProgress(
    safeQuoteRaisedUi,
    graduationTargetQuoteUi,
  );

  const requestedFeeBps = input.transferFeeBps ?? DEFAULT_FEE_CONFIG.totalFeeBps;
  const safeAmountUi =
    Number.isFinite(input.amountUi) && input.amountUi > 0 ? input.amountUi : 0;

  if (safeAmountUi === 0) {
    const emptyFee = computeFeeSplitBaseUnits(0n, requestedFeeBps, {
      hasReferral: input.hasReferralDiscount,
    });
    return {
      side,
      quoteAsset: input.quoteAsset,
      quotePriceUsd,
      inputAmountUi: 0,
      inputAmountBaseUnits: "0",
      outputAmountUi: 0,
      outputAmountBaseUnits: "0",
      feeAmountUi: 0,
      feeAmountBaseUnits: "0",
      effectiveFeeBps: emptyFee.effectiveFeeBps,
      feeBreakdown: emptyFee,
      spotPriceBeforeQuote: spotBeforeQuote,
      spotPriceAfterQuote: spotBeforeQuote,
      spotPriceBeforeUsd: spotBeforeUsd,
      spotPriceAfterUsd: spotBeforeUsd,
      effectivePriceQuote: spotBeforeQuote,
      priceImpactPct: 0,
      curveProgressBeforePct: progressBefore,
      curveProgressAfterPct: progressBefore,
      virtualMarketCapBeforeUsd: Number(mcapBeforeUsd.toFixed(2)),
      virtualMarketCapAfterUsd: Number(mcapBeforeUsd.toFixed(2)),
      quoteRaisedBeforeUi: safeQuoteRaisedUi,
      quoteRaisedAfterUi: safeQuoteRaisedUi,
      graduated: progressBefore >= 100,
    };
  }

  if (side === "buy") {
    const grossInBase = toBaseUnits(safeAmountUi, cfg.decimals);
    const feeBreakdown = computeFeeSplitBaseUnits(grossInBase, requestedFeeBps, {
      hasReferral: input.hasReferralDiscount,
    });
    const netInBase = BigInt(feeBreakdown.netAmountBaseUnits);
    const feeBase = BigInt(feeBreakdown.totalFeeBaseUnits);

    const qAfter = qBefore + netInBase;
    const tAfter = ceilDiv(k, qAfter);
    const tokensOutBase = tBefore > tAfter ? tBefore - tAfter : 0n;

    const qAfterUi = fromBaseUnits(qAfter, cfg.decimals);
    const tAfterUi = fromBaseUnits(tAfter, TOKEN_LAUNCH_DECIMALS);
    const spotAfterQuote = tAfterUi > 0 ? qAfterUi / tAfterUi : spotBeforeQuote;
    const spotAfterUsd = spotAfterQuote * quotePriceUsd;
    const mcapAfterUsd = spotAfterUsd * LAUNCH_TOTAL_SUPPLY_UI;

    const outputAmountUi = fromBaseUnits(tokensOutBase, TOKEN_LAUNCH_DECIMALS);
    const netInUi = fromBaseUnits(netInBase, cfg.decimals);
    const effectivePriceQuote =
      outputAmountUi > 0 ? netInUi / outputAmountUi : spotBeforeQuote;
    const priceImpactPct =
      spotBeforeQuote > 0
        ? Math.max(
            0,
            Number(
              (
                ((spotAfterQuote - spotBeforeQuote) / spotBeforeQuote) *
                100
              ).toFixed(4),
            ),
          )
        : 0;

    const raisedAfterUi = fromBaseUnits(raisedBaseBefore + netInBase, cfg.decimals);
    const progressAfter = computeCurveProgress(
      raisedAfterUi,
      graduationTargetQuoteUi,
    );

    return {
      side: "buy",
      quoteAsset: input.quoteAsset,
      quotePriceUsd,
      inputAmountUi: safeAmountUi,
      inputAmountBaseUnits: grossInBase.toString(),
      outputAmountUi,
      outputAmountBaseUnits: tokensOutBase.toString(),
      feeAmountUi: fromBaseUnits(feeBase, cfg.decimals),
      feeAmountBaseUnits: feeBase.toString(),
      effectiveFeeBps: feeBreakdown.effectiveFeeBps,
      feeBreakdown,
      spotPriceBeforeQuote: spotBeforeQuote,
      spotPriceAfterQuote: spotAfterQuote,
      spotPriceBeforeUsd: spotBeforeUsd,
      spotPriceAfterUsd: spotAfterUsd,
      effectivePriceQuote,
      priceImpactPct,
      curveProgressBeforePct: progressBefore,
      curveProgressAfterPct: progressAfter,
      virtualMarketCapBeforeUsd: Number(mcapBeforeUsd.toFixed(2)),
      virtualMarketCapAfterUsd: Number(mcapAfterUsd.toFixed(2)),
      quoteRaisedBeforeUi: safeQuoteRaisedUi,
      quoteRaisedAfterUi: raisedAfterUi,
      graduated: progressAfter >= 100,
    };
  }

  // Sell branch: tokensIn -> quoteOut capped at current raised liquidity
  const tokensInBase = toBaseUnits(safeAmountUi, TOKEN_LAUNCH_DECIMALS);
  const tAfter = tBefore + tokensInBase;
  const qAfterRaw = ceilDiv(k, tAfter);
  const maxQuoteOut = raisedBaseBefore;
  const rawQuoteOut = qBefore > qAfterRaw ? qBefore - qAfterRaw : 0n;
  const grossQuoteOutBase =
    rawQuoteOut > maxQuoteOut ? maxQuoteOut : rawQuoteOut;
  const qAfter = qBefore - grossQuoteOutBase;

  const feeBreakdown = computeFeeSplitBaseUnits(
    grossQuoteOutBase,
    requestedFeeBps,
    { hasReferral: input.hasReferralDiscount },
  );
  const netQuoteOutBase = BigInt(feeBreakdown.netAmountBaseUnits);
  const feeBase = BigInt(feeBreakdown.totalFeeBaseUnits);

  const qAfterUi = fromBaseUnits(qAfter, cfg.decimals);
  const tAfterUi = fromBaseUnits(tAfter, TOKEN_LAUNCH_DECIMALS);
  const spotAfterQuote = tAfterUi > 0 ? qAfterUi / tAfterUi : spotBeforeQuote;
  const spotAfterUsd = spotAfterQuote * quotePriceUsd;
  const mcapAfterUsd = spotAfterUsd * LAUNCH_TOTAL_SUPPLY_UI;

  const outputAmountUi = fromBaseUnits(netQuoteOutBase, cfg.decimals);
  const grossOutUi = fromBaseUnits(grossQuoteOutBase, cfg.decimals);
  const effectivePriceQuote =
    safeAmountUi > 0 ? grossOutUi / safeAmountUi : spotBeforeQuote;
  const priceImpactPct =
    spotBeforeQuote > 0
      ? Math.max(
          0,
          Number(
            (
              ((spotBeforeQuote - spotAfterQuote) / spotBeforeQuote) *
              100
            ).toFixed(4),
          ),
        )
      : 0;

  const raisedAfterBase =
    raisedBaseBefore > grossQuoteOutBase
      ? raisedBaseBefore - grossQuoteOutBase
      : 0n;
  const raisedAfterUi = fromBaseUnits(raisedAfterBase, cfg.decimals);
  const progressAfter = computeCurveProgress(
    raisedAfterUi,
    graduationTargetQuoteUi,
  );

  return {
    side: "sell",
    quoteAsset: input.quoteAsset,
    quotePriceUsd,
    inputAmountUi: safeAmountUi,
    inputAmountBaseUnits: tokensInBase.toString(),
    outputAmountUi,
    outputAmountBaseUnits: netQuoteOutBase.toString(),
    feeAmountUi: fromBaseUnits(feeBase, cfg.decimals),
    feeAmountBaseUnits: feeBase.toString(),
    effectiveFeeBps: feeBreakdown.effectiveFeeBps,
    feeBreakdown,
    spotPriceBeforeQuote: spotBeforeQuote,
    spotPriceAfterQuote: spotAfterQuote,
    spotPriceBeforeUsd: spotBeforeUsd,
    spotPriceAfterUsd: spotAfterUsd,
    effectivePriceQuote,
    priceImpactPct,
    curveProgressBeforePct: progressBefore,
    curveProgressAfterPct: progressAfter,
    virtualMarketCapBeforeUsd: Number(mcapBeforeUsd.toFixed(2)),
    virtualMarketCapAfterUsd: Number(mcapAfterUsd.toFixed(2)),
    quoteRaisedBeforeUi: safeQuoteRaisedUi,
    quoteRaisedAfterUi: raisedAfterUi,
    graduated: progressAfter >= 100,
  };
}

export function buildLaunchBlinkUrl(params: {
  launchId: string;
  quoteMint: string;
  mintAddress: string;
  quoteAsset: LaunchQuoteAsset;
  symbol: string;
  transferFeeBps: number;
}): string {
  const query = new URLSearchParams({
    launchId: params.launchId,
    inputMint: params.quoteMint,
    outputMint: params.mintAddress,
    inputSymbol: params.quoteAsset,
    outputSymbol: params.symbol,
    feeBps: String(computeTransferFeeBps(params.transferFeeBps)),
  });
  return `/api/actions/swap?${query.toString()}`;
}

export function formatUsdCompact(value: number): string {
  if (!Number.isFinite(value)) return "$0";
  if (value >= 1_000_000) return `$${(value / 1_000_000).toFixed(2)}M`;
  if (value >= 1_000) return `$${(value / 1_000).toFixed(1)}K`;
  if (value >= 1) return `$${value.toFixed(2)}`;
  if (value > 0) return `$${value.toPrecision(3)}`;
  return "$0.00";
}

export function formatTokenAmount(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return "0";
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(2)}M`;
  if (value >= 1_000) return `${(value / 1_000).toFixed(2)}K`;
  if (value >= 1) return value.toFixed(4);
  return value.toPrecision(4);
}

/**
 * A quote-asset amount for display in market chips: at most 2 decimals, grouped thousands,
 * and compact K/M above 10,000 (275.6757 -> "275.68", 51000 -> "51K").
 */
export function formatQuoteAmount(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return "0";
  if (value >= 10_000) {
    return new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(value);
  }
  if (value >= 1) return new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 }).format(value);
  return value.toPrecision(3);
}

/** A reference USD price for display: 2 decimals below $10, none above. */
export function formatReferencePriceUsd(value: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 0,
    maximumFractionDigits: value < 10 ? 2 : 0,
  }).format(value);
}

export interface VerifiedAlphaOption {
  messageId: string;
  room: string;
  authorHandle: string;
  suggestedQuote: LaunchQuoteAsset;
  headline: string;
  thesis: string;
}

export interface PairedMarketSummary {
  quoteAsset: LaunchQuoteAsset;
  name: string;
  mint: string;
  coingeckoId: string;
  isRwa: boolean;
  /** Null when the quote asset has no pool to price it ($ANONL today). */
  referencePriceUsd: number | null;
  graduationTargetQuoteUi: number | null;
  /** False when launches cannot be paired against this asset yet. */
  quoteAvailable: boolean;
  unavailableReason?: string;
  launchCount: number;
  totalVirtualMarketCapUsd: number;
  avgProgressPct: number;
}

export const VERIFIED_ALPHA_PRESETS: VerifiedAlphaOption[] = [
  {
    messageId: "msg-rwa-crcl-001",
    room: "rwa-stocks",
    authorHandle: "anon#8814",
    suggestedQuote: "CRCL",
    headline: "CRCL off-hours Solana liquidity divergence vs NYSE close",
    thesis:
      "Verified Board tape flags 3.4% Solana CRCL RWA premium during off-hours settlement window; paired micro-alpha index.",
  },
  {
    messageId: "msg-rwa-nvda-002",
    room: "rwa-stocks",
    authorHandle: "anon#4029",
    suggestedQuote: "NVDA",
    headline: "NVDA overnight GPU cluster capex leak + Solana RWA inflow",
    thesis:
      "After-hours NVDA tokenized equity volume spiked 4.8x on Solana pools ahead of Asian open.",
  },
  {
    messageId: "msg-sol-alpha-003",
    room: "solana-trenches",
    authorHandle: "anon#1905",
    suggestedQuote: "SOL",
    headline: "Token-2022 confidential swap liquidity rotation",
    thesis:
      "Whale wallets rotating 1,400 SOL into Token-2022 privacy-enabled meme & infra pairs.",
  },
  {
    messageId: "msg-rwa-spy-004",
    room: "alpha-desks",
    authorHandle: "anon#6137",
    suggestedQuote: "SPY",
    headline: "0DTE macro volatility compression breakout thesis",
    thesis:
      "Solana SPY RWA orderflow skewed 72% bid-side into FOMC blackout; paired hedge token.",
  },
  {
    messageId: "msg-bin-verified-005",
    room: "raw-bin",
    authorHandle: "anon#3390",
    suggestedQuote: "USDC",
    headline: "Moderator-passed Raw Bin: Autonomous keeper verification loop",
    thesis:
      "5/5 verified Raw Bin drop detailing how agents spend $ANONL daily x402 credits on verification bounties.",
  },
];
