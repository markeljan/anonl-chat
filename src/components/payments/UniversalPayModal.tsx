"use client";

import { useCallback, useEffect, useId, useMemo, useState } from "react";
import {
  ArrowRightLeft,
  Check,
  Coins,
  Copy,
  Key,
  Shield,
  Sparkles,
  Wallet,
  X,
  Zap,
} from "lucide-react";
import {
  BoardAccessGrantSchema,
  ANONL_CREDIT_SCHEDULE,
  DEFAULT_FEE_CONFIG,
  USDC_SOLANA_MINT,
  type PaymentRail,
} from "@/contracts";
import {
  QUOTE_ASSET_CONFIGS,
  computeTransferFeeBps,
} from "@/lib/launchpad/bonding-curve";
import { PreparedSwapReceipt } from "./PreparedSwapReceipt";
import { useAnonWallet } from "@/components/wallet/PrivySolanaProvider";
import {
  DIALOG_CLOSEDBY_ANY,
  closeDialogThenConnect,
  handleTablistKeyDown,
  useCopyToClipboard,
  useModalDialog,
} from "./ModalDialogShell";

export type UniversalPayPurpose =
  | "board_unlock"
  | "raw_bin_decrypt"
  | "swap_ticket"
  | "token_launch";

export interface UniversalPaySuccess {
  rail: PaymentRail;
  purpose: UniversalPayPurpose;
  amountUsd: number;
  txSignature: string;
  mode: "live_server" | "preview_fallback";
  remainingCreditUsd?: number;
  receipt?: Record<string, unknown>;
}

export interface UniversalPayModalProps {
  open: boolean;
  onClose: () => void;
  initialRail?: PaymentRail;
  purpose?: UniversalPayPurpose;
  title?: string;
  subtitle?: string;
  amountUsd?: number;
  targetEndpoint?: string;
  requestPayload?: Record<string, unknown>;
  cardId?: string;
  inputMint?: string;
  outputMint?: string;
  symbol?: string;
  walletAddress?: string | null;
  anonId?: string;
  previewOnly?: boolean;
  referralCode?: string | null;
  onConnectWallet?: () => void;
  onSignX402?: (challenge: X402ChallengePreview) => Promise<string | null>;
  onSuccess?: (result: UniversalPaySuccess) => void;
}

type PaymentTab = "crypto" | "x402" | "anonl_credits";
type CryptoAssetOption = "SOL" | "USDC" | "SPL_ATOMIC";

interface X402AcceptOption {
  scheme: string;
  network: string;
  amount: string;
  asset: string;
  payTo: string;
  description?: string;
}

export interface X402ChallengePreview {
  status: number;
  x402Version: number;
  source: "live_402" | "preview_sample";
  priceUsd?: number;
  paymentAvailable?: boolean;
  crypto?: Array<{asset: string; amount: string; decimals: number; payTo: string; memo: string}>;
  walletProofScope?: string;
  rawHeader: string;
  endpoint: string;
  accepts: X402AcceptOption[];
  errorNote?: string;
}

const SPL_ATOMIC_SOURCES = [
  { symbol: "BONK", name: "Bonk", mint: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263", priceUsd: 0.00000171 },
  { symbol: "JUP", name: "Jupiter", mint: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN", priceUsd: 0.182719 },
  { symbol: "CRCLon", name: "Circle RWA (Solana)", mint: QUOTE_ASSET_CONFIGS.CRCL.mint, priceUsd: 41 },
  { symbol: "NVDAon", name: "NVIDIA RWA (Solana)", mint: QUOTE_ASSET_CONFIGS.NVDA.mint, priceUsd: 133 },
] as const;

const PURPOSE_META: Record<
  UniversalPayPurpose,
  { badge: string; defaultTitle: string; defaultEndpoint: string; defaultUsd: number }
> = {
  board_unlock: {
    badge: "Verified Board Unlock",
    defaultTitle: "Unlock Verified Board & Terminal",
    defaultEndpoint: "/api/x402/board",
    defaultUsd: 0.01,
  },
  raw_bin_decrypt: {
    badge: "Raw Bin Decryption",
    defaultTitle: "Decrypt Raw Bin Alpha Drop",
    defaultEndpoint: "/api/x402/board",
    defaultUsd: 0.02,
  },
  swap_ticket: {
    badge: "Solana Blink / Swap",
    defaultTitle: "Prepare a Blink swap",
    defaultEndpoint: "/api/x402/swap",
    defaultUsd: 2.5,
  },
  token_launch: {
    badge: "Token-2022 Launchpad",
    defaultTitle: "Seed & Buy Launchpad Token",
    defaultEndpoint: "/api/x402/swap",
    defaultUsd: 10.0,
  },
};

function decodeBase64Json<T>(raw: string): T | null {
  try {
    const binary = atob(raw.trim());
    const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
    const text = new TextDecoder().decode(bytes);
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

function encodeBase64Json(value: unknown): string {
  const json = JSON.stringify(value);
  const bytes = new TextEncoder().encode(json);
  let binary = "";
  for (const b of bytes) {
    binary += String.fromCharCode(b);
  }
  return btoa(binary);
}

function getUtcResetCountdown(): string {
  const now = new Date();
  const nextUtc = Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate() + 1,
    0,
    0,
    0,
  );
  const diffMin = Math.max(1, Math.floor((nextUtc - now.getTime()) / 60_000));
  const hrs = Math.floor(diffMin / 60);
  const mins = diffMin % 60;
  return `${hrs}h ${String(mins).padStart(2, "0")}m`;
}

export type X402AvailabilityReason =
  | "available"
  | "preview_only"
  | "loading"
  | "paused"
  | "swap_without_wallet"
  | "no_payout_config"
  | "no_live_challenge";

/**
 * Classifies x402 settlement availability from loaded challenge state so every x402 UI surface
 * (primary CTA, network tile sublabels, empty-accepts note, manual header hint) agrees.
 * Only returns `"no_payout_config"` when a live HTTP 402 challenge has finished loading with
 * empty `accepts`, payments are not paused, and it is not preview-only or a swap without a wallet.
 */
export function resolveX402AvailabilityReason(options: {
  previewOnly: boolean;
  loadingChallenge: boolean;
  challenge: Pick<X402ChallengePreview, "source" | "accepts" | "paymentAvailable"> | null;
  swapWithoutWallet: boolean;
}): X402AvailabilityReason {
  if (options.previewOnly) return "preview_only";
  if (options.swapWithoutWallet) return "swap_without_wallet";
  if (options.challenge === null || options.loadingChallenge) return "loading";
  if (options.challenge.paymentAvailable === false) return "paused";
  if (options.challenge.source !== "live_402") return "no_live_challenge";
  if (options.challenge.accepts.length === 0) return "no_payout_config";
  return "available";
}

export function x402PrimaryButtonLabel(options: {
  submitting: boolean;
  reason: X402AvailabilityReason;
  hasSigner: boolean;
  chargeUsd: number | null;
  networkChoice: "svm" | "base";
  connecting?: boolean;
}): string {
  if (options.submitting) return "Verifying x402 Settlement...";
  switch (options.reason) {
    case "preview_only":
      return "Preview only — x402 settlement disabled";
    case "loading":
      return "Loading x402 quote…";
    case "paused":
      return "x402 payments are temporarily paused";
    case "swap_without_wallet":
      return options.connecting ? "Opening wallet…" : "Connect a wallet to request a swap quote";
    case "no_payout_config":
      return "x402 settlement needs server payout config";
    case "no_live_challenge":
      return "x402 quote unavailable right now";
    case "available":
      if (!options.hasSigner) return "Use a signed header below";
      if (options.chargeUsd === null) return "Awaiting payment quote";
      return `Sign x402 (${options.networkChoice.toUpperCase()}) & Pay $${options.chargeUsd.toFixed(options.chargeUsd < 1 ? 4 : 2)}`;
  }
}

export function x402EmptyAcceptsNote(reason: X402AvailabilityReason): string | null {
  switch (reason) {
    case "preview_only":
      return "Preview only — saved launch samples do not return live settlement addresses.";
    case "loading":
      return "Loading x402 settlement networks…";
    case "paused":
      return "Settlement networks are paused until payment receipt storage is available.";
    case "swap_without_wallet":
      return "Connect a Solana wallet to request an account-specific swap quote. Signed out, you can still inspect the Blink URL and live Jupiter quote on the swap card.";
    case "no_payout_config":
      return "No settlement networks are configured on this server (set X402_PAY_TO_SOLANA to enable live x402 payouts).";
    case "no_live_challenge":
      return "No live x402 quote was returned. Refresh the 402 challenge to try again.";
    case "available":
      return null;
  }
}

export function x402BrowserSignerNote(
  reason: X402AvailabilityReason,
  hasSigner: boolean,
): string | null {
  if (reason === "available" && !hasSigner) {
    return "In-browser x402 signing is not built in here — inspect or copy the live PAYMENT-REQUIRED header above for an x402 agent/CLI client, paste a signed PAYMENT-SIGNATURE header below, or switch to Crypto or $ANONL Credits.";
  }
  return null;
}

export function shouldShowX402ErrorNote(
  reason: X402AvailabilityReason,
  errorNote?: string,
): boolean {
  return Boolean(errorNote) && reason !== "paused" && reason !== "preview_only" && reason !== "swap_without_wallet";
}

export function canRefreshX402Challenge(
  reason: X402AvailabilityReason,
  loadingChallenge: boolean,
): boolean {
  return !loadingChallenge && reason !== "preview_only" && reason !== "swap_without_wallet";
}

export function x402RefreshDisabledTitle(reason: X402AvailabilityReason): string | undefined {
  if (reason === "preview_only") return "Preview only — saved launch samples do not query a live 402 endpoint";
  if (reason === "swap_without_wallet") return "Connect a wallet first to request an account-specific swap quote";
  return undefined;
}

export function canConnectFromPaymentTab(options: {
  walletAddress?: string | null;
  walletAvailable: boolean;
  previewOnly: boolean;
  paymentsPaused: boolean;
  hasConnectHandler: boolean;
}): boolean {
  return Boolean(
    !options.walletAddress &&
    options.walletAvailable &&
    !options.previewOnly &&
    !options.paymentsPaused &&
    options.hasConnectHandler,
  );
}

export function x402NetworkFallbackLabel(reason: X402AvailabilityReason): string {
  switch (reason) {
    case "preview_only":
      return "Preview only";
    case "loading":
      return "Loading…";
    case "paused":
      return "Paused";
    case "swap_without_wallet":
      return "Connect wallet";
    case "no_payout_config":
      return "Not configured";
    case "no_live_challenge":
    case "available":
      return "Unavailable";
  }
}

export function x402ManualHeaderHint(reason: X402AvailabilityReason): string | null {
  switch (reason) {
    case "available":
      return null;
    case "preview_only":
      return "Preview only: saved launch samples do not settle headers.";
    case "loading":
      return "Loading x402 quote…";
    case "paused":
      return "Settle Header is paused while payment receipt storage is unavailable.";
    case "swap_without_wallet":
      return "Connect a wallet to request a swap quote before settling a header.";
    case "no_payout_config":
      return "Settle Header stays disabled until X402_PAY_TO_SOLANA is configured on the server.";
    case "no_live_challenge":
      return "Settle Header needs a live HTTP 402 quote. Refresh the challenge and try again.";
  }
}

/**
 * Formats a server crypto offer (`amount` in base units) for display, so the Crypto tab shows the
 * amount the HTTP 402 body quoted instead of an estimate from the app's fixed reference price.
 */
export function cryptoOfferDisplayAmount(offer: { amount: string; decimals: number }, symbol: string): string {
  if (!/^\d+$/.test(offer.amount) || !Number.isInteger(offer.decimals) || offer.decimals < 0) return `${offer.amount} base units`;
  const digits = offer.amount.padStart(offer.decimals + 1, "0");
  const whole = digits.slice(0, digits.length - offer.decimals).replace(/^0+(?=\d)/, "");
  const fraction = digits.slice(digits.length - offer.decimals).replace(/0+$/, "");
  return `${fraction ? `${whole}.${fraction}` : whole} ${symbol}`;
}

/** Only a header the server actually sent may be labelled HTTP 402 / PAYMENT-REQUIRED or copied. */
export function x402ChallengeStatusLabel(challenge: Pick<X402ChallengePreview, "source" | "status" | "x402Version">): string {
  return challenge.source === "live_402"
    ? `HTTP ${challenge.status} • x402 v${challenge.x402Version}`
    : `No 402 header received • x402 v${challenge.x402Version}`;
}

export function x402AcceptsCaption(source: X402ChallengePreview["source"]): string {
  return source === "live_402" ? "PAYMENT-REQUIRED (decoded accepts)" : "Preview accepts (not sent by the server)";
}

export function canCopyX402Header(source: X402ChallengePreview["source"]): boolean {
  return source === "live_402";
}

/**
 * The network tiles only choose which network an in-browser signer signs for. Without a signer
 * (no `onSignX402`), they are read-only labels of the networks the server offered.
 */
export function x402NetworkTilesSelectable(hasSigner: boolean): boolean {
  return hasSigner;
}

export function cryptoPrimaryButtonLabel(options: {
  submitting: boolean;
  previewOnly: boolean;
  walletAddress?: string | null;
  walletAvailable: boolean;
  connecting?: boolean;
}): string {
  if (options.submitting) return "Submitting Solana Settlement...";
  if (options.previewOnly) return "Preview only — settlement disabled";
  if (options.walletAddress) return "Verify finalized transfer";
  if (!options.walletAvailable) return "Connect a wallet to pay (needs Privy config)";
  if (options.connecting) return "Opening wallet…";
  return "Connect a wallet to pay";
}

export function creditsPrimaryButtonLabel(options: {
  submitting: boolean;
  previewOnly: boolean;
  walletAddress?: string | null;
  walletAvailable: boolean;
  chargeUsd: number | null;
  connecting?: boolean;
}): string {
  if (options.submitting) return "Applying credit…";
  if (options.previewOnly) return "Preview only — credits disabled";
  if (!options.walletAddress) {
    if (!options.walletAvailable) return "Connect a wallet to use credits (needs Privy config)";
    if (options.connecting) return "Opening wallet…";
    return "Connect a wallet to use credits";
  }
  return `Pay with Sponsored Credit • $${options.chargeUsd?.toFixed(3) ?? "—"}`;
}

export function creditsRemainingDisplay(options: {
  remainingCreditUsd: number | null;
  walletAddress?: string | null;
  walletAvailable: boolean;
  previewOnly?: boolean;
}): string {
  if (options.remainingCreditUsd !== null) {
    return `$${options.remainingCreditUsd.toFixed(2)}`;
  }
  if (options.previewOnly) {
    return "Preview only";
  }
  if (!options.walletAddress) {
    return options.walletAvailable ? "Connect wallet" : "Keyless session";
  }
  return "Unavailable";
}

const PAYMENT_TABS: readonly { id: PaymentTab; label: string; shortLabel: string }[] = [
  { id: "crypto", label: "Crypto (SOL / USDC / Atomic)", shortLabel: "Crypto" },
  { id: "x402", label: "x402 Protocol (SVM / Base)", shortLabel: "x402" },
  { id: "anonl_credits", label: "$ANONL Daily Credits", shortLabel: "$ANONL Credits" },
];

export function UniversalPayModal({
  open,
  onClose,
  initialRail = "crypto",
  purpose = "board_unlock",
  title,
  subtitle,
  amountUsd,
  targetEndpoint,
  requestPayload,
  cardId,
  inputMint,
  outputMint,
  walletAddress,
  previewOnly = false,
  referralCode,
  onConnectWallet,
  onSignX402,
  onSuccess,
}: UniversalPayModalProps) {
  const wallet = useAnonWallet();
  const [transferSignature, setTransferSignature] = useState("");
  const headingId = useId();
  const dialogRef = useModalDialog(open, onClose);
  const { copiedKey, copyText, copyError } = useCopyToClipboard();

  const meta = PURPOSE_META[purpose];
  const effectiveTitle = title ?? meta.defaultTitle;
  const effectiveEndpoint = targetEndpoint ?? meta.defaultEndpoint;
  const effectiveAmountUsd =
    typeof amountUsd === "number" && amountUsd > 0 ? amountUsd : meta.defaultUsd;

  const [activeTab, setActiveTab] = useState<PaymentTab>(initialRail);
  const [cryptoAsset, setCryptoAsset] = useState<CryptoAssetOption>("SOL");
  const [atomicSourceSymbol, setAtomicSourceSymbol] = useState<string>("BONK");
  const cryptoFeeBps = computeTransferFeeBps(
    DEFAULT_FEE_CONFIG.totalFeeBps,
    referralCode ? DEFAULT_FEE_CONFIG.inviteeDiscountPct : 0,
  );

  // x402 state
  const [challengeState, setChallengeState] = useState<{
    key: string;
    challenge: X402ChallengePreview;
  } | null>(null);
  const challengeKey = JSON.stringify([effectiveEndpoint, effectiveAmountUsd, walletAddress, inputMint, outputMint, cardId, referralCode, requestPayload]);
  const challenge =
    challengeState?.key === challengeKey ? challengeState.challenge : null;
  const setChallenge = useCallback(
    (next: X402ChallengePreview | null) => {
      setChallengeState(next ? { key: challengeKey, challenge: next } : null);
    },
    [challengeKey],
  );
  const [loadingChallenge, setLoadingChallenge] = useState(false);
  const [manualPaymentSignature, setManualPaymentSignature] = useState("");
  const [x402NetworkChoice, setX402NetworkChoice] = useState<"svm" | "base">("svm");

  const credits = wallet.address === walletAddress ? wallet.credits : null;
  const tierInfo = ANONL_CREDIT_SCHEDULE.find(item => item.tier === credits?.tier);
  const remainingCreditUsd = credits?.remainingCreditUsd ?? null;
  const swap = purpose === "swap_ticket" || purpose === "token_launch";
  const method = swap ? "POST" : "GET";
  const body = swap ? JSON.stringify({
    account: walletAddress, inputMint, outputMint, cardId, ref: referralCode ?? undefined, ...requestPayload,
  }) : undefined;

  // Submission & status
  const [submitting, setSubmitting] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<UniversalPaySuccess | null>(null);

  const buildFallbackChallenge = useCallback(
    (endpoint: string, errorNote?: string): X402ChallengePreview => {
      const payload = { x402Version: 2, resource: { url: endpoint }, accepts: [] };
      return {
        status: 402,
        x402Version: 2,
        source: "preview_sample",
        rawHeader: encodeBase64Json(payload),
        endpoint,
        accepts: payload.accepts,
        errorNote,
      };
    },
    [],
  );

  const fetchX402Challenge = useCallback(async (): Promise<X402ChallengePreview> => {
    try {
      if (previewOnly) return buildFallbackChallenge(effectiveEndpoint, "This saved sample provides a quote preview only.");
      if (swap && !walletAddress) {
        return buildFallbackChallenge(effectiveEndpoint, "Connect a wallet for an account-specific swap preparation quote.");
      }
      const response = await fetch(effectiveEndpoint, {
        method, body, headers: { "Content-Type": "application/json" },
      });

      const headerVal =
        response.headers.get("PAYMENT-REQUIRED") ??
        response.headers.get("payment-required");

      if (response.status === 402 && headerVal) {
        const decoded = decodeBase64Json<{ x402Version?: number; accepts?: X402AcceptOption[] }>(headerVal);
        const details = await response.json();
        if (decoded?.x402Version === 2 && Array.isArray(decoded.accepts)) {
          return {
            status: 402, x402Version: 2, source: "live_402", rawHeader: headerVal,
            endpoint: effectiveEndpoint, accepts: decoded.accepts, priceUsd: details.priceUsd,
            crypto: details.crypto, walletProofScope: details.credits?.walletProofScope,
            paymentAvailable: details.paymentAvailable,
            errorNote: details.paymentAvailable === false
              ? (typeof details.error === "string" ? details.error : "Payments are temporarily unavailable.")
              : undefined,
          };
        }
      }

      return buildFallbackChallenge(
        effectiveEndpoint,
        `Endpoint returned HTTP ${response.status}; showing x402 v2 protocol challenge preview.`,
      );
    } catch {
      return buildFallbackChallenge(
        effectiveEndpoint,
        "The payment service is unavailable. You can still inspect the quote preview.",
      );
    }
  }, [walletAddress, previewOnly, swap, buildFallbackChallenge, effectiveEndpoint, method, body]);

  const inspectX402Challenge = useCallback(async () => {
    setLoadingChallenge(true);
    setErrorMessage(null);
    try {
      setChallenge(await fetchX402Challenge());
    } finally {
      setLoadingChallenge(false);
    }
  }, [fetchX402Challenge, setChallenge]);

  // Fetch credit balance and x402 challenge when modal opens
  useEffect(() => {
    if (!open) return;
    let active = true;

    if (!challenge) {
      void fetchX402Challenge().then((nextChallenge) => {
        if (active) setChallenge(nextChallenge);
      });
    }

    return () => {
      active = false;
    };
  }, [open, challenge, fetchX402Challenge, setChallenge]);

  const paymentsPaused = challenge?.paymentAvailable === false;
  const x402Reason = resolveX402AvailabilityReason({
    previewOnly,
    loadingChallenge,
    challenge,
    swapWithoutWallet: swap && !walletAddress,
  });
  const x402Available = x402Reason === "available";
  const emptyAcceptsNote = x402EmptyAcceptsNote(x402Reason);
  const browserSignerNote = x402BrowserSignerNote(x402Reason, Boolean(onSignX402));
  const networkFallbackLabel = x402NetworkFallbackLabel(x402Reason);
  const manualHeaderHint = x402ManualHeaderHint(x402Reason);
  const connectHandler = onConnectWallet ?? (wallet.available ? wallet.connect : undefined);
  const canConnect = canConnectFromPaymentTab({
    walletAddress,
    walletAvailable: wallet.available,
    previewOnly,
    paymentsPaused,
    hasConnectHandler: Boolean(connectHandler),
  });
  const triggerConnectWallet = () => {
    if (!connectHandler) return;
    closeDialogThenConnect(dialogRef.current, onClose, connectHandler);
  };
  const x402ConnectMode = x402Reason === "swap_without_wallet" && canConnect;
  const chargeUsd = challenge?.priceUsd ?? (swap ? null : effectiveAmountUsd);
  const cryptoOffer = cryptoAsset === "SPL_ATOMIC" ? undefined : challenge?.crypto?.find(
    offer => cryptoAsset === "SOL" ? offer.decimals === 9 && offer.asset !== USDC_SOLANA_MINT : offer.asset === USDC_SOLANA_MINT,
  );
  const cryptoQuote = useMemo(() => {
    const solPrice = QUOTE_ASSET_CONFIGS.SOL.referencePriceUsd;
    const feeUsd = Number(((effectiveAmountUsd * cryptoFeeBps) / 10_000).toFixed(4));
    const totalUsd = effectiveAmountUsd;
    if (cryptoOffer) {
      return {
        label: "Server quote",
        displayAmount: cryptoOfferDisplayAmount(cryptoOffer, cryptoAsset),
        routeLabel: cryptoAsset === "SOL" ? "Direct SOL transfer" : "Direct SPL USDC settlement",
        feeUsd,
      };
    }
    if (cryptoAsset === "SOL") {
      const amountSol = Number((totalUsd / solPrice).toFixed(5));
      return {
        label: "Reference estimate",
        displayAmount: `${amountSol} SOL`,
        routeLabel: "Direct SOL transfer / Jupiter v2",
        feeUsd,
      };
    }
    if (cryptoAsset === "USDC") {
      return {
        label: "Reference estimate",
        displayAmount: `${totalUsd.toFixed(2)} USDC`,
        routeLabel: "Direct SPL USDC settlement",
        feeUsd,
      };
    }
    const atomicToken =
      SPL_ATOMIC_SOURCES.find((t) => t.symbol === atomicSourceSymbol) ??
      SPL_ATOMIC_SOURCES[0];
    const tokenAmount = totalUsd / atomicToken.priceUsd;
    const formatted =
      tokenAmount >= 1000
        ? Math.round(tokenAmount).toLocaleString("en-US")
        : tokenAmount.toFixed(4);
    return {
      label: "Reference estimate",
      displayAmount: `${formatted} ${atomicToken.symbol} → USDC`,
      routeLabel: `Jupiter v2 Atomic Swap (${atomicToken.symbol} -> USDC)`,
      feeUsd,
    };
  }, [atomicSourceSymbol, cryptoAsset, cryptoFeeBps, cryptoOffer, effectiveAmountUsd]);

  async function submitPayment(rail: PaymentRail, useManualHeader = false) {
    setSubmitting(true);
    setReceipt(null);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      if (paymentsPaused || previewOnly || challenge?.source !== "live_402" || chargeUsd === null || (rail === "x402" && !x402Available)) throw new Error("A live quote is required.");
      const headers: Record<string, string> = { "Content-Type": "application/json", "x-payment-rail": rail };
      if (rail === "x402") {
        const signature = useManualHeader ? manualPaymentSignature.trim() :
          challenge && onSignX402 ? await onSignX402(challenge) : null;
        if (!signature) throw new Error("Provide a signed PAYMENT-SIGNATURE header.");
        headers["PAYMENT-SIGNATURE"] = signature;
      } else {
        if (!walletAddress) throw new Error("Connect a Solana wallet before making a payment.");
        const scope = challenge.walletProofScope;
        if (typeof scope !== "string") throw new Error("Payment quote unavailable.");
        if (rail === "crypto") {
          if (!transferSignature.trim()) throw new Error("Enter the finalized transfer signature.");
          headers["x-solana-signature"] = transferSignature.trim();
        }
        Object.assign(headers, await wallet.authorize(scope));
      }

      const response = await fetch(effectiveEndpoint, { method, headers, body });
      const data = await response.json().catch(() => null);
      const grant = BoardAccessGrantSchema.safeParse(data?.grant);
      if (!response.ok || !grant.success || !grant.data.unlocked || grant.data.rail !== rail) {
        throw new Error(typeof data?.error === "string" ? data.error : "Payment could not be verified.");
      }
      const result: UniversalPaySuccess = {
        rail, purpose, amountUsd: chargeUsd, txSignature: grant.data.grantId, mode: "live_server",
        remainingCreditUsd: grant.data.remainingCreditUsd, receipt: data,
      };
      setReceipt(result);
      if (rail === "anonl_credits") wallet.refreshCredits();
      setStatusMessage(swap ? "Swap preparation fee settled. Wallet approval is required to trade." : "Payment verified.");
      onSuccess?.(result);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Payment could not be verified.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <dialog
      ref={dialogRef}
      {...DIALOG_CLOSEDBY_ANY}
      aria-labelledby={headingId}
      className="m-auto w-[min(94vw,640px)] max-h-[90vh] overflow-y-auto overscroll-contain rounded-xl border border-zinc-700/80 bg-zinc-950 p-0 text-zinc-100 shadow-2xl shadow-black/80 backdrop:bg-black/75 backdrop:backdrop-blur-sm"
    >
      {/* AOL 9.0 + Modern Terminal Title Bar */}
      <div className="flex items-center justify-between gap-2 border-b border-zinc-800 bg-gradient-to-r from-indigo-950/90 via-zinc-900 to-emerald-950/70 px-4 py-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-emerald-500/40 bg-emerald-500/15 text-emerald-300">
            <Zap className="h-4 w-4" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-[11px] uppercase tracking-wider text-emerald-300">
                {meta.badge}
              </span>
              {referralCode ? (
                <span className="rounded bg-amber-500/15 px-1.5 py-0.5 font-mono text-[10px] text-amber-300 border border-amber-500/30">
                  ref:{referralCode} (-10% fee)
                </span>
              ) : null}
            </div>
            <h2 id={headingId} className="text-sm font-semibold text-zinc-100">
              {effectiveTitle}
            </h2>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close payment modal"
          className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-md border border-zinc-700/80 bg-zinc-900 text-zinc-300 transition hover:border-zinc-500 hover:text-white"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      <div className="space-y-4 p-4 sm:p-5">
        {/* Price & Endpoint Summary Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-zinc-800 bg-zinc-900/70 px-3.5 py-2.5">
          <div>
            <p className="text-xs text-zinc-400">
              {subtitle ?? `Target: ${effectiveEndpoint}`}
            </p>

          </div>
          {purpose !== "swap_ticket" && <div className="text-right">
            <span className="block font-mono text-xs text-zinc-400">{swap ? "Estimated trade value" : "Total due"}</span>
            <span className="font-mono text-lg font-bold text-emerald-300">
              ${effectiveAmountUsd.toFixed(effectiveAmountUsd < 1 ? 3 : 2)}
            </span>
          </div>}
        </div>

        {paymentsPaused && <p role="alert" className="text-sm text-amber-200">{challenge?.errorNote}</p>}
        {previewOnly && <p className="text-sm text-amber-200">Saved sample · payment preview only.</p>}
        {swap && !previewOnly && <p className="text-xs text-zinc-300">
          Swap preparation fee: {chargeUsd === null ? "connect a wallet for a live quote" : `$${chargeUsd.toFixed(4)}`}
        </p>}
        {/* 3-Way Accessible Tablist */}
        <div
          role="tablist"
          aria-label="Universal 3-way payment rails"
          onKeyDown={(e) =>
            handleTablistKeyDown(
              e,
              PAYMENT_TABS.map((t) => t.id),
              activeTab,
              (next) => setActiveTab(next as PaymentTab),
            )
          }
          className="grid grid-cols-3 gap-1 rounded-lg border border-zinc-800 bg-zinc-900/80 p-1"
        >
          {PAYMENT_TABS.map((tab) => {
            const selected = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                id={`pay-tab-${tab.id}`}
                aria-selected={selected}
                tabIndex={selected ? 0 : -1}
                onClick={() => setActiveTab(tab.id)}
                className={`relative max-lg:min-h-10 rounded-md px-2.5 py-2 text-xs font-medium transition focus-visible:outline-2 focus-visible:outline-emerald-400 ${
                  selected
                    ? "bg-zinc-800 text-white border-b-2 border-emerald-400"
                    : "text-zinc-400 hover:text-zinc-200 border-b-2 border-transparent"
                }`}
              >
                <span className="hidden sm:inline">{purpose === "swap_ticket" && tab.id === "crypto" ? "Crypto (SOL / USDC)" : tab.label}</span>
                <span className="sm:hidden">{tab.shortLabel}</span>
              </button>
            );
          })}
        </div>

        {/* Tab 1: Crypto (SOL / USDC / Atomic Swap) */}
        <div
          role="tabpanel"
          aria-labelledby="pay-tab-crypto"
          hidden={activeTab !== "crypto"}
          className="space-y-3"
        >
          {activeTab === "crypto" ? (
            <>
              <div className="flex items-center justify-between rounded-lg border border-zinc-800 bg-zinc-900/50 px-3 py-2 text-xs">
                <div className="flex items-center gap-2 text-zinc-300">
                  <Wallet className="h-4 w-4 text-cyan-400" aria-hidden="true" />
                  <span>
                    {walletAddress
                      ? `Wallet: ${walletAddress.slice(0, 6)}...${walletAddress.slice(-4)}`
                      : "Privy Embedded / External Solana Wallet"}
                  </span>
                </div>
                {!walletAddress && !previewOnly && connectHandler && wallet.available ? (
                  <button
                    type="button"
                    disabled={wallet.connecting}
                    aria-busy={wallet.connecting || undefined}
                    onClick={triggerConnectWallet}
                    onPointerEnter={wallet.preload}
                    onFocus={wallet.preload}
                    onTouchStart={wallet.preload}
                    className="min-h-10 rounded border border-cyan-500/40 bg-cyan-500/15 px-2.5 py-1 font-medium text-cyan-300 hover:bg-cyan-500/25 disabled:opacity-60"
                  >
                    {wallet.connecting ? "Opening wallet…" : "Connect Wallet"}
                  </button>
                ) : (
                  <span
                    className={`rounded px-2 py-0.5 font-mono text-[10px] ${
                      walletAddress
                        ? "bg-emerald-500/15 text-emerald-300"
                        : "border border-zinc-700 bg-zinc-800/80 text-zinc-300"
                    }`}
                  >
                    {walletAddress
                      ? "Solana wallet"
                      : previewOnly
                        ? "Preview only"
                        : wallet.available
                          ? "Wallet disconnected"
                          : "Keyless session"}
                  </span>
                )}
              </div>
              {previewOnly ? (
                <p className="text-[11px] text-zinc-400">
                  Saved sample — inspect the reference estimate and fee split below; connecting a wallet does not enable sample settlement.
                </p>
              ) : !walletAddress && !wallet.available ? (
                <p className="text-[11px] text-amber-200/90">
                  Wallet sign-in is off in this keyless session (set NEXT_PUBLIC_PRIVY_APP_ID to connect a Solana wallet). You can still inspect the fee estimate and quote preview.
                </p>
              ) : !walletAddress && purpose === "swap_ticket" ? (
                <p className="text-[11px] text-zinc-400">
                  Select SOL or USDC for the preparation fee once connected. Signed out, you can still inspect the live Jupiter quote, fee split, and Blink URL on the swap card.
                </p>
              ) : null}

              <fieldset className="space-y-2">
                <legend className="text-xs font-medium text-zinc-300">
                  Select Settlement Asset
                </legend>
                <div className={`grid gap-2 ${purpose === "swap_ticket" ? "grid-cols-2" : "grid-cols-3"}`}>
                  {(
                    [
                      { id: "SOL", title: "SOL", sub: "Native Solana" },
                      { id: "USDC", title: "USDC", sub: "SPL Stablecoin" },
                      {
                        id: "SPL_ATOMIC",
                        title: "Any SPL",
                        sub: "Atomic Swap",
                      },
                    ] as const
                  ).filter(opt => opt.id !== "SPL_ATOMIC" || purpose !== "swap_ticket").map((opt) => {
                    const active = cryptoAsset === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setCryptoAsset(opt.id)}
                        aria-pressed={active}
                        className={`rounded-lg border p-2.5 text-left transition ${
                          active
                            ? "border-emerald-500 bg-emerald-500/10 text-white"
                            : "border-zinc-800 bg-zinc-900/50 text-zinc-400 hover:border-zinc-700"
                        }`}
                      >
                        <div className="font-mono text-xs font-semibold">
                          {opt.title}
                        </div>
                        <div className="text-[11px] text-zinc-400">{opt.sub}</div>
                      </button>
                    );
                  })}
                </div>
              </fieldset>

              {purpose !== "swap_ticket" && cryptoAsset === "SPL_ATOMIC" ? (
                <div className="rounded-lg border border-zinc-800 bg-zinc-900/60 p-3 space-y-2">
                  <label
                    htmlFor="atomic-spl-select"
                    className="flex items-center gap-1.5 text-xs font-medium text-zinc-300"
                  >
                    <ArrowRightLeft
                      className="h-3.5 w-3.5 text-violet-400"
                      aria-hidden="true"
                    />
                    Atomic Swap Source SPL Token (via Jupiter v2)
                  </label>
                  <select
                    id="atomic-spl-select"
                    name="atomicSourceSymbol"
                    value={atomicSourceSymbol}
                    onChange={(e) => setAtomicSourceSymbol(e.target.value)}
                    className="h-10 min-h-10 w-full rounded-md border border-zinc-700 bg-zinc-950 px-3 py-2 text-base sm:text-sm text-zinc-100"
                  >
                    {SPL_ATOMIC_SOURCES.map((tok) => (
                      <option key={tok.symbol} value={tok.symbol}>
                        {tok.symbol} — {tok.name}
                      </option>
                    ))}
                  </select>
                </div>
              ) : null}

              {purpose !== "swap_ticket" && <div className="rounded-lg border border-zinc-800 bg-zinc-900/40 p-3 text-xs space-y-1.5">
                <div className="flex flex-wrap justify-between gap-x-2 text-zinc-400">
                  <span>{cryptoQuote.label}</span>
                  <span className="font-mono font-semibold text-zinc-100">
                    {cryptoQuote.displayAmount}
                  </span>
                </div>
                <div className="flex flex-wrap justify-between gap-x-2 text-zinc-400">
                  <span>Route</span>
                  <span className="font-mono text-cyan-300">
                    {cryptoQuote.routeLabel}
                  </span>
                </div>
                {swap && <div className="flex flex-wrap justify-between gap-x-2 text-zinc-400">
                  <span>Estimated trade fee ({(cryptoFeeBps / 100).toFixed(2)}%)</span>
                  <span className="font-mono text-zinc-200">
                    ~${cryptoQuote.feeUsd.toFixed(4)}
                  </span>
                </div>}
                {cryptoAsset === "SPL_ATOMIC" && !walletAddress && (
                  <p className="pt-1 text-[11px] text-zinc-400">
                    Reference Jupiter swap estimate only — direct settlement accepts SOL or USDC.
                  </p>
                )}
              </div>}

              {cryptoOffer && <div className="space-y-1 break-all text-xs">
                <p>Transfer {cryptoOffer.amount} base units of {cryptoOffer.asset} to {cryptoOffer.payTo}.</p>
                <p>Required memo: {cryptoOffer.memo}</p>
                {!walletAddress && (
                  <p className="break-normal text-[11px] text-amber-200/90">
                    Connect a wallet before sending — verifying a transfer requires a wallet signature. Signed out, you can inspect the fee estimate and memo.
                  </p>
                )}
              </div>}
              {walletAddress && !cryptoOffer && <p className="text-xs">Direct settlement is unavailable for this asset.</p>}
              {walletAddress && cryptoOffer && <label className="grid gap-1 text-xs">Finalized transfer signature
                <input value={transferSignature} onChange={(event) => setTransferSignature(event.target.value)}
                  className="min-w-0 rounded border bg-zinc-950 p-2" />
              </label>}
              <button
                type="button"
                disabled={
                  canConnect
                    ? Boolean(wallet.connecting)
                    : submitting || paymentsPaused || previewOnly || !walletAddress || !cryptoOffer || !transferSignature.trim()
                }
                aria-busy={canConnect && wallet.connecting ? true : undefined}
                onClick={() => (canConnect ? triggerConnectWallet() : void submitPayment("crypto"))}
                onPointerEnter={canConnect ? wallet.preload : undefined}
                onFocus={canConnect ? wallet.preload : undefined}
                onTouchStart={canConnect ? wallet.preload : undefined}
                className="flex min-h-10 w-full items-center justify-center gap-2 rounded-lg bg-emerald-500 px-4 py-2.5 text-sm font-semibold text-zinc-950 transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-45"
              >
                <Coins className="h-4 w-4" aria-hidden="true" />
                {cryptoPrimaryButtonLabel({
                  submitting,
                  previewOnly,
                  walletAddress,
                  walletAvailable: wallet.available,
                  connecting: canConnect ? wallet.connecting : false,
                })}
              </button>
            </>
          ) : null}
        </div>

        {/* Tab 2: x402 Protocol */}
        <div
          role="tabpanel"
          aria-labelledby="pay-tab-x402"
          hidden={activeTab !== "x402"}
          className="space-y-3"
        >
          {activeTab === "x402" ? (
            <>
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-zinc-300">
                  HTTP 402 Challenge ({effectiveEndpoint})
                </span>
                <button
                  type="button"
                  disabled={!canRefreshX402Challenge(x402Reason, loadingChallenge)}
                  title={x402RefreshDisabledTitle(x402Reason)}
                  onClick={inspectX402Challenge}
                  className="max-lg:min-h-10 rounded border border-zinc-700 bg-zinc-900 px-2.5 py-1 font-mono text-[11px] text-cyan-300 hover:enabled:border-cyan-500 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {loadingChallenge ? "Probing 402..." : "Refresh 402 Challenge"}
                </button>
              </div>

              {challenge ? (
                <div className="rounded-lg border border-zinc-800 bg-zinc-900/70 p-3 space-y-2.5 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 font-mono text-amber-300">
                      <Shield className="h-3.5 w-3.5" aria-hidden="true" />
                      {x402ChallengeStatusLabel(challenge)}
                    </span>
                    <span
                      className={`rounded px-2 py-0.5 font-mono text-[10px] ${
                        challenge.source === "live_402"
                          ? "bg-emerald-500/15 text-emerald-300 border border-emerald-500/30"
                          : "bg-zinc-800 text-zinc-300 border border-zinc-700"
                      }`}
                    >
                      {challenge.source === "live_402"
                        ? "Live PAYMENT-REQUIRED Header"
                        : "Preview Challenge"}
                    </span>
                  </div>

                  {shouldShowX402ErrorNote(x402Reason, challenge.errorNote) ? (
                    <p className="text-[11px] text-zinc-400">
                      {challenge.errorNote}
                    </p>
                  ) : null}

                  {challenge.accepts.length === 0 && emptyAcceptsNote ? (
                    <p className="text-[11px] text-amber-200/90">
                      {emptyAcceptsNote}
                    </p>
                  ) : null}
                  <div className="grid grid-cols-2 gap-2">
                    {([
                      { id: "svm", title: "Solana (SVM)", prefix: "solana:", active: "border-emerald-500 bg-emerald-500/10 text-emerald-200" },
                      { id: "base", title: "Base (EVM)", prefix: "eip155:", active: "border-cyan-500 bg-cyan-500/10 text-cyan-200" },
                    ] as const).map((tile) => {
                      const network = challenge.accepts.find((offer) => offer.network.startsWith(tile.prefix))?.network;
                      const body = (
                        <>
                          <div className="font-semibold">{tile.title}</div>
                          <div className="truncate text-[10px] text-zinc-400" title={network}>
                            {network ?? networkFallbackLabel}
                          </div>
                        </>
                      );
                      if (!x402NetworkTilesSelectable(Boolean(onSignX402))) {
                        return (
                          <div
                            key={tile.id}
                            className={`min-h-10 min-w-0 rounded border px-2.5 py-2 text-left font-mono text-[11px] ${
                              network ? "border-zinc-700 bg-zinc-900 text-zinc-200" : "border-zinc-800 bg-zinc-950 text-zinc-400 opacity-50"
                            }`}
                          >
                            {body}
                          </div>
                        );
                      }
                      return (
                        <button
                          key={tile.id}
                          type="button"
                          disabled={!network}
                          aria-pressed={x402NetworkChoice === tile.id && Boolean(network)}
                          onClick={() => setX402NetworkChoice(tile.id)}
                          className={`min-h-10 min-w-0 rounded border px-2.5 py-2 text-left font-mono text-[11px] disabled:cursor-not-allowed disabled:opacity-50 ${
                            x402NetworkChoice === tile.id && network ? tile.active : "border-zinc-800 bg-zinc-950 text-zinc-400"
                          }`}
                        >
                          {body}
                        </button>
                      );
                    })}
                  </div>

                  <div className="rounded bg-zinc-950 p-2 font-mono text-[11px] text-zinc-300 overflow-x-auto">
                    <div className="flex items-center justify-between text-zinc-500 mb-1">
                      <span>{x402AcceptsCaption(challenge.source)}</span>
                      {canCopyX402Header(challenge.source) && <button
                        type="button"
                        onClick={() =>
                          copyText(challenge.rawHeader, "x402-header")
                        }
                        className="inline-flex max-lg:min-h-10 max-lg:px-2 items-center gap-1 text-cyan-400 hover:text-cyan-300"
                      >
                        {copiedKey === "x402-header" ? (
                          <Check className="h-3 w-3" aria-hidden="true" />
                        ) : (
                          <Copy className="h-3 w-3" aria-hidden="true" />
                        )}
                        {copiedKey === "x402-header"
                          ? "Copied b64"
                          : "Copy raw"}
                      </button>}
                    </div>
                    <pre className="whitespace-pre-wrap break-all text-[10px] leading-relaxed text-emerald-300/90">
                      {JSON.stringify(challenge.accepts, null, 2)}
                    </pre>
                  </div>
                </div>
              ) : null}

              <button
                type="button"
                disabled={
                  x402ConnectMode
                    ? Boolean(wallet.connecting)
                    : submitting || previewOnly || !onSignX402 || !x402Available || chargeUsd === null
                }
                aria-busy={x402ConnectMode && wallet.connecting ? true : undefined}
                onClick={() => (x402ConnectMode ? triggerConnectWallet() : void submitPayment("x402"))}
                onPointerEnter={x402ConnectMode ? wallet.preload : undefined}
                onFocus={x402ConnectMode ? wallet.preload : undefined}
                onTouchStart={x402ConnectMode ? wallet.preload : undefined}
                className="flex min-h-10 w-full items-center justify-center gap-2 rounded-lg bg-cyan-500 px-4 py-2.5 text-sm font-semibold text-zinc-950 transition hover:bg-cyan-400 disabled:cursor-not-allowed disabled:opacity-45"
              >
                <Key className="h-4 w-4" aria-hidden="true" />
                {x402PrimaryButtonLabel({
                  submitting,
                  reason: x402Reason,
                  hasSigner: Boolean(onSignX402),
                  chargeUsd,
                  networkChoice: x402NetworkChoice,
                  connecting: x402ConnectMode ? wallet.connecting : false,
                })}
              </button>
              {browserSignerNote ? (
                <p className="text-[11px] text-zinc-400">
                  {browserSignerNote}
                </p>
              ) : null}

              <div className="space-y-1.5 pt-1">
                <label
                  htmlFor="manual-payment-sig"
                  className="block text-xs text-zinc-400"
                >
                  Or paste external agent PAYMENT-SIGNATURE header (base64):
                </label>
                <div className="flex gap-2">
                  <textarea
                    id="manual-payment-sig"
                    name="paymentSignature"
                    disabled={paymentsPaused}
                    rows={2}
                    value={manualPaymentSignature}
                    onChange={(e) => setManualPaymentSignature(e.target.value)}
                    placeholder="eyJ4NDAyVmVyc2lvbiI6Miwic2NoZW1lIjoiZXhhY3QiLC..."
                    className="flex-1 rounded-md border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 font-mono text-xs text-zinc-100 placeholder:text-zinc-600"
                  />
                  <button
                    type="button"
                    disabled={submitting || previewOnly || !x402Available || !manualPaymentSignature.trim()}
                    onClick={() => void submitPayment("x402", true)}
                    className="min-h-10 self-end rounded-md border border-zinc-700 bg-zinc-800 px-3 py-2 text-xs font-medium text-zinc-100 hover:bg-zinc-700 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    Settle Header
                  </button>
                </div>
                {manualHeaderHint ? (
                  <p className="text-[11px] text-zinc-400">
                    {manualHeaderHint}
                  </p>
                ) : null}
              </div>
            </>
          ) : null}
        </div>

        {/* Tab 3: $ANONL Daily Sponsored Credits */}
        <div
          role="tabpanel"
          aria-labelledby="pay-tab-anonl_credits"
          hidden={activeTab !== "anonl_credits"}
          className="space-y-3"
        >
          {activeTab === "anonl_credits" ? (
            <>
              <div className="rounded-lg border border-violet-500/30 bg-violet-950/20 p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-violet-200">
                      <Sparkles
                        className="h-4 w-4 text-violet-400"
                        aria-hidden="true"
                      />
                      {tierInfo?.label ?? "Wallet credit allowance"}
                    </div>
                    <p className="font-mono text-[11px] text-zinc-400">
                      Resets in{" "}
                      {getUtcResetCountdown()} UTC
                    </p>
                  </div>
                  <div className="text-right">
                    <span className="block font-mono text-[10px] uppercase text-zinc-400">
                      Remaining Today
                    </span>
                    <span
                      className={`font-mono font-bold ${
                        remainingCreditUsd === null
                          ? "text-sm text-zinc-300"
                          : "text-lg text-violet-300"
                      }`}
                    >
                      {creditsRemainingDisplay({
                        remainingCreditUsd,
                        walletAddress,
                        walletAvailable: wallet.available,
                        previewOnly,
                      })}
                    </span>
                  </div>
                </div>

                {/* Tier Progress Meter */}
                <div className="h-2 w-full overflow-hidden rounded-full bg-zinc-900">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-violet-500 to-emerald-400 transition-all"
                    style={{
                      width: `${Math.min(100, ((remainingCreditUsd ?? 0) / (credits?.dailyCreditUsd || 1)) * 100)}%`,
                    }}
                  />
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 pt-1">
                  {ANONL_CREDIT_SCHEDULE.map((item) => {
                    const current = item.tier === tierInfo?.tier;
                    return (
                      <div
                        key={item.tier}
                        className={`rounded border px-2 py-1.5 text-[11px] ${
                          current
                            ? "border-violet-400 bg-violet-500/15 text-white"
                            : "border-zinc-800 bg-zinc-900/60 text-zinc-400"
                        }`}
                      >
                        <div className="font-mono font-semibold">
                          ${item.dailyCreditUsd}/d
                        </div>
                        <div className="truncate text-[10px]">
                          {item.minAnonlBalance.toLocaleString("en-US")}+ ANONL
                        </div>
                      </div>
                    );
                  })}
                </div>
                <p className="text-[11px] text-zinc-400">
                  {!walletAddress && previewOnly
                    ? "Daily credits reset at midnight UTC. Preview only — saved launch samples do not spend credits; tier thresholds above are shown for reference."
                    : !walletAddress && !wallet.available
                      ? "Daily credits reset at midnight UTC. Wallet sign-in is off in this keyless session (set NEXT_PUBLIC_PRIVY_APP_ID to check or spend $ANONL credits)."
                      : !walletAddress
                        ? "Daily credits reset at midnight UTC. You can inspect the tier schedule above signed out; connect a wallet to check your balance or apply credits."
                        : "Daily credits reset at midnight UTC. Authorize your wallet to apply available credit to the fee."}
                </p>
              </div>

              <button
                type="button"
                disabled={
                  canConnect
                    ? Boolean(wallet.connecting)
                    : submitting || paymentsPaused || previewOnly || !walletAddress || remainingCreditUsd === null || chargeUsd === null || !challenge?.walletProofScope || remainingCreditUsd < chargeUsd
                }
                aria-busy={canConnect && wallet.connecting ? true : undefined}
                onClick={() => (canConnect ? triggerConnectWallet() : void submitPayment("anonl_credits"))}
                onPointerEnter={canConnect ? wallet.preload : undefined}
                onFocus={canConnect ? wallet.preload : undefined}
                onTouchStart={canConnect ? wallet.preload : undefined}
                className="flex min-h-10 w-full items-center justify-center gap-2 rounded-lg bg-violet-500 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-violet-400 disabled:cursor-not-allowed disabled:opacity-45"
              >
                <Sparkles className="h-4 w-4" aria-hidden="true" />
                {creditsPrimaryButtonLabel({
                  submitting,
                  previewOnly,
                  walletAddress,
                  walletAvailable: wallet.available,
                  chargeUsd,
                  connecting: canConnect ? wallet.connecting : false,
                })}
              </button>
            </>
          ) : null}
        </div>

        {/* Status / Error / Receipt Banner */}
        {!walletAddress && wallet.connectFailed ? (
          <div
            role="status"
            className="rounded-lg border border-amber-500/40 bg-amber-950/30 px-3 py-2 text-xs text-amber-200"
          >
            Wallet could not load. Check your connection and try again.
          </div>
        ) : null}

        {errorMessage ? (
          <div
            role="alert"
            className="rounded-lg border border-rose-500/40 bg-rose-950/40 px-3 py-2 text-xs text-rose-200"
          >
            {errorMessage}
          </div>
        ) : null}

        {receipt ? (
          <div
            role="status"
            aria-live="polite"
            className="rounded-lg border border-emerald-500/40 bg-emerald-950/30 p-3 text-xs space-y-1.5"
          >
            <div className="flex items-center justify-between font-semibold text-emerald-300">
              <span>{statusMessage ?? "Payment Completed"}</span>
              <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[10px]">
                {receipt.mode === "live_server" ? "LIVE SETTLED" : "PREVIEW RECEIPT"}
              </span>
            </div>
            {swap && <PreparedSwapReceipt delivery={receipt.receipt} />}
            <div className="flex items-center justify-between font-mono text-[11px] text-zinc-300">
              <span>Ref: {receipt.txSignature}</span>
              <button
                type="button"
                onClick={() => copyText(receipt.txSignature, "tx-sig")}
                className="text-cyan-300 hover:underline"
              >
                {copiedKey === "tx-sig" ? "Copied" : "Copy ref"}
              </button>
            </div>
          </div>
        ) : null}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-800 pt-2 text-[10px] text-zinc-400">
          <a
            href="https://www.coingecko.com"
            target="_blank"
            rel="noopener noreferrer"
            className="text-emerald-300 hover:underline"
          >
            Data by CoinGecko API
          </a>
          <span>Quote/fee estimates: App-computed — not a CoinGecko field.</span>
        </div>
      </div>
      {copyError && <p role="alert" className="px-4 pb-3 text-xs text-amber-200">{copyError}</p>}
    </dialog>
  );
}

export default UniversalPayModal;
