import type { PoolScanRow } from "@/lib/ai/pool-scan-card";

/**
 * Saved sample for the long-tail pool scan: one real CoinGecko onchain megafilter + token-info
 * capture of newest Solana pools, taken at POOL_SCAN_SAMPLE_CAPTURED_AT. It is shown only when
 * live data is unavailable, always labelled saved_sample, and never described as live.
 */
export const POOL_SCAN_SAMPLE_CAPTURED_AT = "2026-12-05T18:30:30Z";

export type SampleScanRow = Omit<PoolScanRow, "swapSymbol">;

export const SAMPLE_POOL_SCAN_ROWS: readonly SampleScanRow[] = [
  {
    pair: "ACR / SOL",
    dexName: "PumpSwap",
    poolAddress: "Hqqjq5b2K77keZWy3aXpxNFPkQD2TAjUh2WTiC25GgwY",
    tokenSymbol: "ACR",
    tokenMint: "381E7MMqoA7CTjMty79hceWsZJ8W9oLL93krkd5fpump",
    poolCreatedAt: "2026-12-05T17:39:32Z",
    liquidityUsd: 575023.0638,
    volume24hUsd: 283126.893542552,
    mintAuthority: "revoked",
    freezeAuthority: "revoked",
    top10HoldersPct: 9.965,
    holdersCount: 128,
    riskTag: "no_flags",
    flags: [],
  },
  {
    pair: "QRL / SOL",
    dexName: "PumpSwap",
    poolAddress: "52z5TwdnoNEtVDfR8Rs3UH5Dvo7aN5VQ9JXofKhaZiAU",
    tokenSymbol: "QRL",
    tokenMint: "7zobnBiBZmBZ3wou6s55aiVwz6HpBfRaYfTYaajZRgsG",
    poolCreatedAt: "2026-12-05T17:10:32Z",
    liquidityUsd: 120813.4642,
    volume24hUsd: 7737077.18650569,
    mintAuthority: "revoked",
    freezeAuthority: "revoked",
    top10HoldersPct: 95.9598,
    holdersCount: 260,
    riskTag: "caution",
    flags: ["Top 10 holders own 96.0%"],
  },
  {
    pair: "OTF / SOL",
    dexName: "PumpSwap",
    poolAddress: "4WcSfmmoX8198wuEnHzY7vvDECiLWvBjcYSW5WR7B1TH",
    tokenSymbol: "OTF",
    tokenMint: "2WvyHFDp5nfFoHXBym2Dxb7f6QGjoRzVqMEc75XoCW3o",
    poolCreatedAt: "2026-12-05T16:34:56Z",
    liquidityUsd: 153375.0278,
    volume24hUsd: 11330567.9806106,
    mintAuthority: "revoked",
    freezeAuthority: "revoked",
    top10HoldersPct: 96.8267,
    holdersCount: 1977,
    riskTag: "caution",
    flags: ["Top 10 holders own 96.8%"],
  },
  {
    pair: "QRL / SOL",
    dexName: "PumpSwap",
    poolAddress: "H2kUEjiwn8CKSJsjhp4Wxx72r4tZkmBZfYqprRU9hsBR",
    tokenSymbol: "QRL",
    tokenMint: "bBpCHMY8PKzs7akdkFjDxhzKppyUVxWTCMFczsHpump",
    poolCreatedAt: "2026-12-05T15:06:11Z",
    liquidityUsd: 586502.6596,
    volume24hUsd: 279890.920667851,
    mintAuthority: "revoked",
    freezeAuthority: "revoked",
    top10HoldersPct: 0.7904,
    holdersCount: 2007,
    riskTag: "no_flags",
    flags: [],
  },
  {
    pair: "UOX / SOL",
    dexName: "PumpSwap",
    poolAddress: "DvdWoKRFqEWfST4MRkW5B1znMCZjSMQjKnfvsBxzeK8u",
    tokenSymbol: "UOX",
    tokenMint: "VVhqQYVF7phS6mKa14P7KernLXXRwbMJKyDPJAppump",
    poolCreatedAt: "2026-12-05T04:21:36Z",
    liquidityUsd: 688873.648,
    volume24hUsd: 352188.336787927,
    mintAuthority: "revoked",
    freezeAuthority: "revoked",
    top10HoldersPct: 0.7399,
    holdersCount: 2027,
    riskTag: "no_flags",
    flags: [],
  },
  {
    pair: "FSD / SOL",
    dexName: "PumpSwap",
    poolAddress: "6FCdyXeoQU82J718dbR8vz39edZzQBH15wM1M1X61tF4",
    tokenSymbol: "FSD",
    tokenMint: "6feCrtMtNn13e6Ra8ooQh6rkCXUvWkx1StXnVxtkYPS",
    poolCreatedAt: "2026-12-05T03:28:46Z",
    liquidityUsd: 3876025.3244,
    volume24hUsd: 539868.645041889,
    mintAuthority: "revoked",
    freezeAuthority: "revoked",
    top10HoldersPct: 0.7438,
    holdersCount: 16,
    riskTag: "caution",
    flags: ["16 holders (under 100)"],
  },
];

/** Card / chat label for the capture instant (UTC). */
export function poolScanSampleCaptureLabel(iso = POOL_SCAN_SAMPLE_CAPTURED_AT): string {
  return `${iso.slice(0, 16).replace("T", " ")} UTC`;
}
