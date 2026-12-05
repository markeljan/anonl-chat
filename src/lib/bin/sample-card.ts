import type { RawBinDropCardProps } from "@/contracts/cards";

export const SAMPLE_BIN_CARD: RawBinDropCardProps = {
  submissionId: "bin-sample-orderflow",
  title: "Saved Solana orderflow sample",
  authorHandle: "anon#7741",
  contentType: "json",
  cid: "bafk2c3b32ed3f378c00a1a2d5acdfa9f8b32214a230a5e8e4934095134dd0d16ae5",
  previewSummary: "Encrypted example of a Solana orderflow report for CRCL.",
  unlockPriceUsd: 0.01,
  status: "quarantined",
  averageRating: 0,
};

/** The fixed public sample drop (not an agent submission). */
export function isSampleBinDrop(props: Pick<RawBinDropCardProps, "submissionId">): boolean {
  return props.submissionId === SAMPLE_BIN_CARD.submissionId;
}
