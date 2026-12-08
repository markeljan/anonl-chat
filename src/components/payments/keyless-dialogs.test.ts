import { describe, expect, mock, test } from "bun:test";

mock.module("server-only", () => ({}));

const {
  creditsPrimaryButtonLabel,
  creditsRemainingDisplay,
  cryptoPrimaryButtonLabel,
  x402EmptyAcceptsNote,
  x402PrimaryButtonLabel,
} = await import("./UniversalPayModal");
const { referralGenerateButtonLabel } = await import("./ReferralModal");
const { registrationWalletCopyMeta } = await import("@/components/onboarding/AgentOnboardModal");

describe("UniversalPayModal keyless vs configured labels", () => {
  test("x402 button never steers to signed header when no settlement networks are configured or in previewOnly", () => {
    expect(
      x402PrimaryButtonLabel({
        submitting: false,
        previewOnly: false,
        x402Available: false,
        hasSigner: false,
        chargeUsd: 0.01,
        networkChoice: "svm",
      }),
    ).toBe("x402 settlement needs server payout config");

    expect(
      x402PrimaryButtonLabel({
        submitting: false,
        previewOnly: true,
        x402Available: false,
        hasSigner: false,
        chargeUsd: 10,
        networkChoice: "svm",
      }),
    ).toBe("Preview only — x402 settlement disabled");
  });

  test("x402 button preserves live/configured labels when settlement networks exist", () => {
    expect(
      x402PrimaryButtonLabel({
        submitting: false,
        previewOnly: false,
        x402Available: true,
        hasSigner: false,
        chargeUsd: 0.01,
        networkChoice: "svm",
      }),
    ).toBe("Use a signed header below");

    expect(
      x402PrimaryButtonLabel({
        submitting: false,
        previewOnly: false,
        x402Available: true,
        hasSigner: true,
        chargeUsd: 0.01,
        networkChoice: "svm",
      }),
    ).toBe("Sign x402 (SVM) & Pay $0.0100");
  });

  test("x402 empty accepts note distinguishes keyless server config, previewOnly, paused, and swap without wallet", () => {
    expect(
      x402EmptyAcceptsNote({ previewOnly: false, paymentsPaused: false, swapWithoutWallet: false }),
    ).toContain("X402_PAY_TO_SOLANA");
    expect(
      x402EmptyAcceptsNote({ previewOnly: true, paymentsPaused: false, swapWithoutWallet: false }),
    ).toContain("saved launch samples");
    expect(
      x402EmptyAcceptsNote({ previewOnly: false, paymentsPaused: true, swapWithoutWallet: false }),
    ).toContain("paused");
    expect(
      x402EmptyAcceptsNote({ previewOnly: false, paymentsPaused: false, swapWithoutWallet: true }),
    ).toContain("Connect a Solana wallet");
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
