import { describe, expect, mock, test } from "bun:test";

mock.module("server-only", () => ({}));

const {
  creditsPrimaryButtonLabel,
  creditsRemainingDisplay,
  cryptoPrimaryButtonLabel,
  resolveX402AvailabilityReason,
  x402EmptyAcceptsNote,
  x402ManualHeaderHint,
  x402NetworkFallbackLabel,
  x402PrimaryButtonLabel,
} = await import("./UniversalPayModal");
const { referralGenerateButtonLabel } = await import("./ReferralModal");
const { registrationWalletCopyMeta } = await import("@/components/onboarding/AgentOnboardModal");

const LIVE_ACCEPT = [
  {
    scheme: "exact",
    network: "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp",
    amount: "10000",
    asset: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
    payTo: "11111111111111111111111111111111",
  },
];

describe("UniversalPayModal x402 reason state machine and labels", () => {
  test("resolveX402AvailabilityReason classifies every state and reports no_payout_config only on a loaded live 402 with empty accepts", () => {
    expect(
      resolveX402AvailabilityReason({
        previewOnly: true,
        loadingChallenge: false,
        challenge: null,
        swapWithoutWallet: false,
      }),
    ).toBe("preview_only");

    expect(
      resolveX402AvailabilityReason({
        previewOnly: false,
        loadingChallenge: false,
        challenge: null,
        swapWithoutWallet: true,
      }),
    ).toBe("swap_without_wallet");

    expect(
      resolveX402AvailabilityReason({
        previewOnly: false,
        loadingChallenge: false,
        challenge: null,
        swapWithoutWallet: false,
      }),
    ).toBe("loading");

    // Re-probing while a previous empty-accepts challenge is displayed must read as loading, not unconfigured.
    expect(
      resolveX402AvailabilityReason({
        previewOnly: false,
        loadingChallenge: true,
        challenge: { source: "live_402", accepts: [], paymentAvailable: true },
        swapWithoutWallet: false,
      }),
    ).toBe("loading");

    expect(
      resolveX402AvailabilityReason({
        previewOnly: false,
        loadingChallenge: false,
        challenge: { source: "live_402", accepts: [], paymentAvailable: false },
        swapWithoutWallet: false,
      }),
    ).toBe("paused");

    expect(
      resolveX402AvailabilityReason({
        previewOnly: false,
        loadingChallenge: false,
        challenge: { source: "preview_sample", accepts: [] },
        swapWithoutWallet: false,
      }),
    ).toBe("no_live_challenge");

    expect(
      resolveX402AvailabilityReason({
        previewOnly: false,
        loadingChallenge: false,
        challenge: { source: "live_402", accepts: [], paymentAvailable: true },
        swapWithoutWallet: false,
      }),
    ).toBe("no_payout_config");

    expect(
      resolveX402AvailabilityReason({
        previewOnly: false,
        loadingChallenge: false,
        challenge: { source: "live_402", accepts: LIVE_ACCEPT, paymentAvailable: true },
        swapWithoutWallet: false,
      }),
    ).toBe("available");
  });

  test("only no_payout_config claims missing server payout config, X402_PAY_TO_SOLANA, or Not configured; none claim keyless server", () => {
    const nonConfigReasons = [
      "preview_only",
      "loading",
      "paused",
      "swap_without_wallet",
      "no_live_challenge",
      "available",
    ] as const;

    for (const reason of nonConfigReasons) {
      const surfaces = [
        x402PrimaryButtonLabel({ submitting: false, reason, hasSigner: false, chargeUsd: 0.01, networkChoice: "svm" }),
        x402EmptyAcceptsNote(reason) ?? "",
        x402NetworkFallbackLabel(reason),
        x402ManualHeaderHint(reason) ?? "",
      ].join(" | ");
      expect(surfaces).not.toContain("needs server payout config");
      expect(surfaces).not.toContain("X402_PAY_TO_SOLANA");
      expect(surfaces).not.toContain("Not configured");
      expect(surfaces).not.toMatch(/keyless/i);
    }

    // no_payout_config gives the payout-config copy without claiming the server is "keyless".
    expect(
      x402PrimaryButtonLabel({
        submitting: false,
        reason: "no_payout_config",
        hasSigner: false,
        chargeUsd: 0.01,
        networkChoice: "svm",
      }),
    ).toBe("x402 settlement needs server payout config");
    const emptyNote = x402EmptyAcceptsNote("no_payout_config") ?? "";
    expect(emptyNote).toContain("X402_PAY_TO_SOLANA");
    expect(emptyNote).not.toMatch(/keyless/i);
    expect(x402NetworkFallbackLabel("no_payout_config")).toBe("Not configured");
    expect(x402ManualHeaderHint("no_payout_config")).toContain("X402_PAY_TO_SOLANA");
  });

  test("each non-available reason produces distinct honest copy across all four x402 surfaces", () => {
    expect(
      x402PrimaryButtonLabel({ submitting: false, reason: "loading", hasSigner: false, chargeUsd: 0.01, networkChoice: "svm" }),
    ).toBe("Loading x402 quote…");
    expect(x402EmptyAcceptsNote("loading")).toContain("Loading");
    expect(x402NetworkFallbackLabel("loading")).toBe("Loading…");
    expect(x402ManualHeaderHint("loading")).toBe("Loading x402 quote…");

    expect(
      x402PrimaryButtonLabel({ submitting: false, reason: "paused", hasSigner: false, chargeUsd: 0.01, networkChoice: "svm" }),
    ).toContain("paused");
    expect(x402EmptyAcceptsNote("paused")).toContain("paused");
    expect(x402NetworkFallbackLabel("paused")).toBe("Paused");
    expect(x402ManualHeaderHint("paused")).toContain("paused");

    expect(
      x402PrimaryButtonLabel({ submitting: false, reason: "swap_without_wallet", hasSigner: false, chargeUsd: null, networkChoice: "svm" }),
    ).toBe("Connect a wallet to request a swap quote");
    expect(x402EmptyAcceptsNote("swap_without_wallet")).toContain("Connect a Solana wallet");
    expect(x402NetworkFallbackLabel("swap_without_wallet")).toBe("Connect wallet");
    expect(x402ManualHeaderHint("swap_without_wallet")).toContain("Connect a wallet");

    expect(
      x402PrimaryButtonLabel({ submitting: false, reason: "no_live_challenge", hasSigner: false, chargeUsd: 0.01, networkChoice: "svm" }),
    ).toBe("x402 quote unavailable right now");
    expect(x402EmptyAcceptsNote("no_live_challenge")).toContain("Refresh the 402 challenge");
    expect(x402NetworkFallbackLabel("no_live_challenge")).toBe("Unavailable");
    expect(x402ManualHeaderHint("no_live_challenge")).toContain("live HTTP 402 quote");

    expect(
      x402PrimaryButtonLabel({ submitting: false, reason: "preview_only", hasSigner: false, chargeUsd: 10, networkChoice: "svm" }),
    ).toBe("Preview only — x402 settlement disabled");
    expect(x402EmptyAcceptsNote("preview_only")).toContain("saved launch samples");
    expect(x402NetworkFallbackLabel("preview_only")).toBe("Preview only");
    expect(x402ManualHeaderHint("preview_only")).toContain("Preview only");
  });

  test("available reason preserves live/configured labels unchanged", () => {
    expect(
      x402PrimaryButtonLabel({
        submitting: false,
        reason: "available",
        hasSigner: false,
        chargeUsd: 0.01,
        networkChoice: "svm",
      }),
    ).toBe("Use a signed header below");

    expect(
      x402PrimaryButtonLabel({
        submitting: false,
        reason: "available",
        hasSigner: true,
        chargeUsd: 0.01,
        networkChoice: "svm",
      }),
    ).toBe("Sign x402 (SVM) & Pay $0.0100");

    expect(x402EmptyAcceptsNote("available")).toBeNull();
    expect(x402NetworkFallbackLabel("available")).toBe("Unavailable");
    expect(x402ManualHeaderHint("available")).toBeNull();
  });

  test("Crypto and $ANONL Credits labels explain keyless mode and keep configured/connected labels unchanged", () => {
    expect(
      cryptoPrimaryButtonLabel({ submitting: false, previewOnly: false, walletAddress: null, walletAvailable: false }),
    ).toBe("Connect a wallet to pay (needs Privy config)");
    expect(
      cryptoPrimaryButtonLabel({ submitting: false, previewOnly: true, walletAddress: null, walletAvailable: false }),
    ).toBe("Preview only — settlement disabled");
    expect(
      cryptoPrimaryButtonLabel({ submitting: false, previewOnly: false, walletAddress: null, walletAvailable: true }),
    ).toBe("Connect a wallet to pay");
    expect(
      cryptoPrimaryButtonLabel({ submitting: false, previewOnly: false, walletAddress: "So11111111111111111111111111111111111111112", walletAvailable: true }),
    ).toBe("Verify finalized transfer");

    expect(
      creditsRemainingDisplay({ remainingCreditUsd: null, walletAddress: null, walletAvailable: false }),
    ).toBe("Keyless session");
    expect(
      creditsRemainingDisplay({ remainingCreditUsd: null, walletAddress: null, walletAvailable: true }),
    ).toBe("Connect wallet");
    expect(
      creditsRemainingDisplay({ remainingCreditUsd: 0.25, walletAddress: "So11111111111111111111111111111111111111112", walletAvailable: true }),
    ).toBe("$0.25");

    expect(
      creditsPrimaryButtonLabel({ submitting: false, previewOnly: false, walletAddress: null, walletAvailable: false, chargeUsd: 0.01 }),
    ).toBe("Connect a wallet to use credits (needs Privy config)");
    expect(
      creditsPrimaryButtonLabel({ submitting: false, previewOnly: false, walletAddress: null, walletAvailable: true, chargeUsd: 0.01 }),
    ).toBe("Connect a wallet to use credits");
    expect(
      creditsPrimaryButtonLabel({ submitting: false, previewOnly: false, walletAddress: "So11111111111111111111111111111111111111112", walletAvailable: true, chargeUsd: 0.01 }),
    ).toBe("Pay with Sponsored Credit • $0.010");
  });
});

describe("ReferralModal and AgentOnboardModal keyless vs configured labels", () => {
  test("referralGenerateButtonLabel explains keyless wallet sign-in and keeps configured/connected labels", () => {
    expect(referralGenerateButtonLabel({ ownerWallet: null, walletAvailable: false })).toBe(
      "Generate referral link — needs wallet sign-in",
    );
    expect(referralGenerateButtonLabel({ ownerWallet: null, walletAvailable: true })).toBe(
      "Connect a wallet to generate a referral link",
    );
    expect(referralGenerateButtonLabel({ ownerWallet: "So11111111111111111111111111111111111111112", walletAvailable: true })).toBe(
      "Generate referral link",
    );
  });

  test("registrationWalletCopyMeta labels placeholder wallets Needs Privy and keeps exact Copy for live Privy wallets", () => {
    const placeholder = registrationWalletCopyMeta(true, false);
    expect(placeholder.label).toBe("Needs Privy");
    expect(placeholder.ariaLabel).toBe("Needs Privy wallet to copy address");
    expect(placeholder.title).toContain("Privy configured on the server");

    const live = registrationWalletCopyMeta(false, false);
    expect(live.label).toBe("Copy");
    expect(live.ariaLabel).toBeUndefined();
    expect(registrationWalletCopyMeta(false, true).label).toBe("Copied");
  });
});
