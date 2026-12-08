import { describe, expect, mock, test } from "bun:test";

mock.module("server-only", () => ({}));

const {
  canCopyX402Header,
  cryptoOfferDisplayAmount,
  resolveX402AvailabilityReason,
  x402AcceptsCaption,
  x402ChallengeStatusLabel,
  x402NetworkTilesSelectable,
} = await import("./UniversalPayModal");

// The three offers production (https://anonl.fun/api/x402/board) answered with on 2026-12-08.
const PRODUCTION_ACCEPTS = [
  { scheme: "exact", network: "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp", amount: "10000", asset: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", payTo: "9xhCVzDP9dH2s7zMSdGhNUAMasRGR3LUPEYC3R3Mtdyy" },
  { scheme: "exact", network: "eip155:8453", amount: "10000", asset: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", payTo: "0x46E18AA644CFF035Aec1cb9ca412900aAe78E928" },
  { scheme: "solana-transfer", network: "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp", amount: "169409", asset: "11111111111111111111111111111111", payTo: "9xhCVzDP9dH2s7zMSdGhNUAMasRGR3LUPEYC3R3Mtdyy" },
];

describe("Crypto tab shows the amount the server quoted, not the app's fixed reference price", () => {
  test("formats the production SOL and USDC offers from base units", () => {
    expect(cryptoOfferDisplayAmount({ amount: "169409", decimals: 9 }, "SOL")).toBe("0.000169409 SOL");
    expect(cryptoOfferDisplayAmount({ amount: "10000", decimals: 6 }, "USDC")).toBe("0.01 USDC");
  });

  test("keeps whole amounts, zero and malformed input honest", () => {
    expect(cryptoOfferDisplayAmount({ amount: "1000000000", decimals: 9 }, "SOL")).toBe("1 SOL");
    expect(cryptoOfferDisplayAmount({ amount: "2500000", decimals: 6 }, "USDC")).toBe("2.5 USDC");
    expect(cryptoOfferDisplayAmount({ amount: "0", decimals: 9 }, "SOL")).toBe("0 SOL");
    expect(cryptoOfferDisplayAmount({ amount: "12", decimals: 0 }, "SOL")).toBe("12 SOL");
    expect(cryptoOfferDisplayAmount({ amount: "1e9", decimals: 9 }, "SOL")).toBe("1e9 base units");
  });
});

describe("only a header the server sent is labelled HTTP 402 / PAYMENT-REQUIRED or copyable", () => {
  test("a live production challenge keeps its status, caption and copy button", () => {
    const live = { source: "live_402" as const, status: 402, x402Version: 2 };
    expect(x402ChallengeStatusLabel(live)).toBe("HTTP 402 • x402 v2");
    expect(x402AcceptsCaption("live_402")).toBe("PAYMENT-REQUIRED (decoded accepts)");
    expect(canCopyX402Header("live_402")).toBe(true);
    expect(resolveX402AvailabilityReason({
      previewOnly: false, loadingChallenge: false, swapWithoutWallet: false,
      challenge: { source: "live_402", accepts: PRODUCTION_ACCEPTS, paymentAvailable: undefined },
    })).toBe("available");
  });

  test("a client-built preview (swap signed out, saved launch, failed fetch) claims no 402 and offers no copy", () => {
    const preview = { source: "preview_sample" as const, status: 402, x402Version: 2 };
    expect(x402ChallengeStatusLabel(preview)).toBe("No 402 header received • x402 v2");
    expect(x402ChallengeStatusLabel(preview)).not.toContain("HTTP");
    expect(x402AcceptsCaption("preview_sample")).not.toContain("PAYMENT-REQUIRED");
    expect(canCopyX402Header("preview_sample")).toBe(false);
  });
});

describe("network tiles are toggles only when an in-browser signer uses the choice", () => {
  test("without onSignX402 (every entry point today) the tiles are read-only labels", () => {
    expect(x402NetworkTilesSelectable(false)).toBe(false);
  });

  test("with a signer they stay selectable", () => {
    expect(x402NetworkTilesSelectable(true)).toBe(true);
  });
});
