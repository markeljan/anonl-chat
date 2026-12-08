import { describe, expect, mock, test } from "bun:test";

mock.module("server-only", () => ({}));

const { closeDialogThenConnect } = await import("./ModalDialogShell");
const {
  canConnectFromPaymentTab,
  canRefreshX402Challenge,
  creditsPrimaryButtonLabel,
  creditsRemainingDisplay,
  cryptoPrimaryButtonLabel,
  shouldShowX402ErrorNote,
  x402BrowserSignerNote,
  x402EmptyAcceptsNote,
  x402PrimaryButtonLabel,
  x402RefreshDisabledTitle,
} = await import("./UniversalPayModal");
const { referralGenerateButtonLabel, referralSignedOutNote } = await import("./ReferralModal");
const {
  registrationWalletCopyMeta,
  registrationWalletPendingNote,
} = await import("@/components/onboarding/AgentOnboardModal");

describe("closeDialogThenConnect clears the native <dialog> top layer before opening Privy", () => {
  test("closes an open native <dialog> before calling connect so Privy is not trapped behind it", () => {
    const events: string[] = [];
    let closed = false;
    const dialog = {
      get open() {
        return !closed;
      },
      close() {
        closed = true;
        events.push("dialog.close");
      },
    };

    closeDialogThenConnect(
      dialog,
      () => events.push("onClose"),
      () => events.push("connect"),
    );

    expect(events).toEqual(["dialog.close", "connect"]);
    expect(closed).toBe(true);
  });

  test("falls back to onClose before connect when the dialog element is null or already closed", () => {
    const events: string[] = [];
    closeDialogThenConnect(
      { open: false, close: () => events.push("dialog.close") },
      () => events.push("onClose"),
      () => events.push("connect"),
    );
    expect(events).toEqual(["onClose", "connect"]);

    const nullEvents: string[] = [];
    closeDialogThenConnect(
      null,
      () => nullEvents.push("onClose"),
      () => nullEvents.push("connect"),
    );
    expect(nullEvents).toEqual(["onClose", "connect"]);
  });
});

describe("UniversalPayModal signed-out states on Privy-configured vs keyless servers", () => {
  test("canConnectFromPaymentTab enables wallet connect only when signed out, configured, live, and not preview-only", () => {
    expect(
      canConnectFromPaymentTab({
        walletAddress: null,
        walletAvailable: true,
        previewOnly: false,
        paymentsPaused: false,
        hasConnectHandler: true,
      }),
    ).toBe(true);

    // Keyless build must keep buttons disabled (wallet sign-in unavailable).
    expect(
      canConnectFromPaymentTab({
        walletAddress: null,
        walletAvailable: false,
        previewOnly: false,
        paymentsPaused: false,
        hasConnectHandler: true,
      }),
    ).toBe(false);

    // Preview-only launch samples never unlock settlement even with a wallet.
    expect(
      canConnectFromPaymentTab({
        walletAddress: null,
        walletAvailable: true,
        previewOnly: true,
        paymentsPaused: false,
        hasConnectHandler: true,
      }),
    ).toBe(false);

    // Paused payments or an already connected wallet must not turn the CTA into a connect button.
    expect(
      canConnectFromPaymentTab({
        walletAddress: null,
        walletAvailable: true,
        previewOnly: false,
        paymentsPaused: true,
        hasConnectHandler: true,
      }),
    ).toBe(false);
    expect(
      canConnectFromPaymentTab({
        walletAddress: "So11111111111111111111111111111111111111112",
        walletAvailable: true,
        previewOnly: false,
        paymentsPaused: false,
        hasConnectHandler: true,
      }),
    ).toBe(false);
  });

  test("creditsRemainingDisplay reports Preview only on preview samples and keeps configured/keyless labels accurate", () => {
    expect(
      creditsRemainingDisplay({
        remainingCreditUsd: null,
        walletAddress: null,
        walletAvailable: true,
        previewOnly: true,
      }),
    ).toBe("Preview only");
    expect(
      creditsRemainingDisplay({
        remainingCreditUsd: null,
        walletAddress: null,
        walletAvailable: true,
        previewOnly: false,
      }),
    ).toBe("Connect wallet");
    expect(
      creditsRemainingDisplay({
        remainingCreditUsd: null,
        walletAddress: null,
        walletAvailable: false,
        previewOnly: false,
      }),
    ).toBe("Keyless session");
  });

  test("connecting state shows Opening wallet… on configured signed-out CTAs without overriding keyless or preview copy", () => {
    expect(
      cryptoPrimaryButtonLabel({
        submitting: false,
        previewOnly: false,
        walletAddress: null,
        walletAvailable: true,
        connecting: true,
      }),
    ).toBe("Opening wallet…");
    expect(
      cryptoPrimaryButtonLabel({
        submitting: false,
        previewOnly: false,
        walletAddress: null,
        walletAvailable: false,
        connecting: true,
      }),
    ).toBe("Connect a wallet to pay (needs Privy config)");
    expect(
      creditsPrimaryButtonLabel({
        submitting: false,
        previewOnly: false,
        walletAddress: null,
        walletAvailable: true,
        chargeUsd: 0.01,
        connecting: true,
      }),
    ).toBe("Opening wallet…");
    expect(
      x402PrimaryButtonLabel({
        submitting: false,
        reason: "swap_without_wallet",
        hasSigner: false,
        chargeUsd: null,
        networkChoice: "svm",
        connecting: true,
      }),
    ).toBe("Opening wallet…");
  });

  test("x402BrowserSignerNote explains why Use a signed header below is disabled only when live accepts are loaded without a browser signer", () => {
    const note = x402BrowserSignerNote("available", false);
    expect(note).not.toBeNull();
    expect(note).toContain("PAYMENT-REQUIRED");
    expect(note).toContain("PAYMENT-SIGNATURE");
    expect(note).not.toMatch(/keyless|not configured/i);

    expect(x402BrowserSignerNote("available", true)).toBeNull();
    for (const reason of [
      "preview_only",
      "loading",
      "paused",
      "swap_without_wallet",
      "no_payout_config",
      "no_live_challenge",
    ] as const) {
      expect(x402BrowserSignerNote(reason, false)).toBeNull();
    }
  });

  test("x402 deduplicates errorNote and disables Refresh on preview_only and swap_without_wallet", () => {
    expect(shouldShowX402ErrorNote("swap_without_wallet", "Connect a wallet...")).toBe(false);
    expect(shouldShowX402ErrorNote("preview_only", "Saved sample...")).toBe(false);
    expect(shouldShowX402ErrorNote("paused", "Paused")).toBe(false);
    expect(shouldShowX402ErrorNote("no_live_challenge", "Endpoint returned HTTP 500")).toBe(true);

    expect(canRefreshX402Challenge("preview_only", false)).toBe(false);
    expect(canRefreshX402Challenge("swap_without_wallet", false)).toBe(false);
    expect(canRefreshX402Challenge("paused", false)).toBe(true);
    expect(canRefreshX402Challenge("no_payout_config", false)).toBe(true);
    expect(canRefreshX402Challenge("available", false)).toBe(true);
    expect(canRefreshX402Challenge("available", true)).toBe(false);

    expect(x402RefreshDisabledTitle("preview_only")).toContain("Preview only");
    expect(x402RefreshDisabledTitle("swap_without_wallet")).toContain("Connect a wallet");
    expect(x402RefreshDisabledTitle("available")).toBeUndefined();

    // Signed-out swap x402 note explains what remains readable without connecting.
    const swapNote = x402EmptyAcceptsNote("swap_without_wallet") ?? "";
    expect(swapNote).toContain("Connect a Solana wallet");
    expect(swapNote).toContain("Blink URL");
  });
});

describe("AgentOnboardModal and ReferralModal signed-out copy on Privy-configured servers", () => {
  test("AgentOnboardModal never claims Privy is unconfigured when walletAvailable is true", () => {
    const configured = registrationWalletCopyMeta(true, false, true);
    expect(configured.label).toBe("No wallet yet");
    expect(configured.label).not.toContain("Needs Privy");
    expect(configured.ariaLabel).not.toContain("Needs Privy");
    expect(configured.title).not.toMatch(/Privy configured|keyless/i);

    const configuredNote = registrationWalletPendingNote(true);
    expect(configuredNote).toContain("placeholder wallet binding");
    expect(configuredNote).toContain("session key above works now");
    expect(configuredNote).not.toMatch(/until Privy is configured|keyless/i);

    // Keyless mode (walletAvailable = false) stays exact.
    const keyless = registrationWalletCopyMeta(true, false, false);
    expect(keyless.label).toBe("Needs Privy");
    expect(registrationWalletPendingNote(false)).toContain("until Privy is configured on the server");

    // External Solana wallet keeps Copy / Copied in both modes.
    expect(registrationWalletCopyMeta(false, false, true).label).toBe("Copy");
    expect(registrationWalletCopyMeta(false, true, true).label).toBe("Copied");
  });

  test("ReferralModal shows honest signed-out guidance without claiming keyless on Privy-configured servers", () => {
    const configuredNote = referralSignedOutNote(true);
    expect(configuredNote).toContain("invite code below");
    expect(configuredNote).not.toMatch(/keyless|NEXT_PUBLIC_PRIVY_APP_ID/i);

    const keylessNote = referralSignedOutNote(false);
    expect(keylessNote).toContain("keyless session");
    expect(keylessNote).toContain("NEXT_PUBLIC_PRIVY_APP_ID");

    expect(
      referralGenerateButtonLabel({ ownerWallet: null, walletAvailable: true, connecting: true }),
    ).toBe("Opening wallet…");
  });
});
