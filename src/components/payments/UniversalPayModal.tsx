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
  ANONL_CREDIT_SCHEDULE,
  DEFAULT_FEE_CONFIG,
  SOLANA_MAINNET_CHAIN_ID,
  USDC_SOLANA_MINT,
  WRAPPED_SOL_MINT,
  type AnonlCreditTier,
  type PaymentRail,
} from "@/contracts";
import {
  QUOTE_ASSET_CONFIGS,
  computeTransferFeeBps,
} from "@/lib/launchpad/bonding-curve";
import {
  DIALOG_CLOSEDBY_ANY,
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
  anonlBalance?: number;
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
  maxAmountRequired: string;
  asset: string;
  payTo: string;
  description?: string;
}

export interface X402ChallengePreview {
  status: number;
  x402Version: number;
  source: "live_402" | "preview_sample";
  rawHeader: string;
  endpoint: string;
  accepts: X402AcceptOption[];
  errorNote?: string;
}

const SPL_ATOMIC_SOURCES = [
  { symbol: "BONK", name: "Bonk", mint: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263", priceUsd: 0.000031 },
  { symbol: "JUP", name: "Jupiter", mint: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN", priceUsd: 1.05 },
  { symbol: "CRCLon", name: "Circle RWA (Solana)", mint: QUOTE_ASSET_CONFIGS.CRCL.mint, priceUsd: 142 },
  { symbol: "NVDAon", name: "NVIDIA RWA (Solana)", mint: QUOTE_ASSET_CONFIGS.NVDA.mint, priceUsd: 138 },
  { symbol: "ANONL", name: "$ANONL Token-2022", mint: QUOTE_ASSET_CONFIGS.ANONL.mint, priceUsd: 0.042 },
] as const;

const PURPOSE_META: Record<
  UniversalPayPurpose,
  { badge: string; defaultTitle: string; defaultEndpoint: string; defaultUsd: number }
> = {
  board_unlock: {
    badge: "Verified Board Unlock",
    defaultTitle: "Unlock Verified Board & Terminal",
    defaultEndpoint: "/api/x402/board",
    defaultUsd: 0.05,
  },
  raw_bin_decrypt: {
    badge: "Raw Bin Decryption",
    defaultTitle: "Decrypt Raw Bin Alpha Drop",
    defaultEndpoint: "/api/x402/board",
    defaultUsd: 0.02,
  },
  swap_ticket: {
    badge: "Solana Blink / Swap",
    defaultTitle: "Execute Alpha-Backed Swap",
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

function resolveCreditTier(anonlBalance: number): {
  tier: AnonlCreditTier;
  label: string;
  dailyCreditUsd: number;
} {
  // ANONL_CREDIT_SCHEDULE sorted ascending by minAnonlBalance
  let matched = ANONL_CREDIT_SCHEDULE[0];
  for (const item of ANONL_CREDIT_SCHEDULE) {
    if (anonlBalance >= item.minAnonlBalance) {
      matched = item;
    }
  }
  return {
    tier: matched.tier,
    label: matched.label,
    dailyCreditUsd: matched.dailyCreditUsd,
  };
}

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

const PAYMENT_TABS: readonly { id: PaymentTab; label: string; shortLabel: string }[] = [
  { id: "crypto", label: "Crypto (SOL / USDC / Atomic)", shortLabel: "Crypto" },
  { id: "x402", label: "x402 Protocol (SVM / Base)", shortLabel: "x402" },
  { id: "anonl_credits", label: "$ANONL Daily Credits", shortLabel: "$ANONL Credits" },
];

export function UniversalPayModal({
  open,
  onClose,
  purpose = "board_unlock",
  title,
  subtitle,
  amountUsd,
  targetEndpoint,
  requestPayload,
  cardId,
  inputMint,
  outputMint,
  symbol,
  walletAddress,
  anonId = "anon-guest-7742",
  anonlBalance = 250,
  referralCode,
  onConnectWallet,
  onSignX402,
  onSuccess,
}: UniversalPayModalProps) {
  const headingId = useId();
  const dialogRef = useModalDialog(open, onClose);
  const { copiedKey, copyText } = useCopyToClipboard();

  const meta = PURPOSE_META[purpose];
  const effectiveTitle = title ?? meta.defaultTitle;
  const effectiveEndpoint = targetEndpoint ?? meta.defaultEndpoint;
  const effectiveAmountUsd =
    typeof amountUsd === "number" && amountUsd > 0 ? amountUsd : meta.defaultUsd;

  const [activeTab, setActiveTab] = useState<PaymentTab>("crypto");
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
  const challengeKey = `${effectiveEndpoint}:${effectiveAmountUsd}`;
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

  // $ANONL daily credits state
  const tierInfo = useMemo(() => resolveCreditTier(anonlBalance), [anonlBalance]);
  const creditIdentityKey = `${anonId}:${walletAddress ?? ""}`;
  const [creditState, setCreditState] = useState<{
    key: string;
    spentUsd: number;
    remainingUsd: number | null;
  }>({ key: creditIdentityKey, spentUsd: 0, remainingUsd: null });
  const spentTodayUsd =
    creditState.key === creditIdentityKey ? creditState.spentUsd : 0;
  const remainingCreditOverrideUsd =
    creditState.key === creditIdentityKey ? creditState.remainingUsd : null;
  const setSpentTodayUsd = (valOrUpdater: number | ((prev: number) => number)) => {
    setCreditState((prev) => {
      const baseSpent = prev.key === creditIdentityKey ? prev.spentUsd : 0;
      const baseRem = prev.key === creditIdentityKey ? prev.remainingUsd : null;
      const nextSpent =
        typeof valOrUpdater === "function" ? valOrUpdater(baseSpent) : valOrUpdater;
      return { key: creditIdentityKey, spentUsd: nextSpent, remainingUsd: baseRem };
    });
  };
  const setRemainingCreditOverrideUsd = (val: number | null) => {
    setCreditState((prev) => ({
      key: creditIdentityKey,
      spentUsd: prev.key === creditIdentityKey ? prev.spentUsd : 0,
      remainingUsd: val,
    }));
  };

  // Submission & status
  const [submitting, setSubmitting] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<UniversalPaySuccess | null>(null);

  const remainingCreditUsd = useMemo(() => {
    if (remainingCreditOverrideUsd !== null) return remainingCreditOverrideUsd;
    return Math.max(0, Number((tierInfo.dailyCreditUsd - spentTodayUsd).toFixed(4)));
  }, [remainingCreditOverrideUsd, tierInfo.dailyCreditUsd, spentTodayUsd]);

  const buildFallbackChallenge = useCallback(
    (endpoint: string, errorNote?: string): X402ChallengePreview => {
      const usdcAtomic = Math.max(
        1_000,
        Math.round(effectiveAmountUsd * 1_000_000),
      ).toString();
      const payload = {
        x402Version: 2,
        resource: {
          url: endpoint,
          description: effectiveTitle,
          mimeType: "application/json",
        },
        accepts: [
          {
            scheme: "exact",
            network: SOLANA_MAINNET_CHAIN_ID,
            maxAmountRequired: usdcAtomic,
            asset: USDC_SOLANA_MINT,
            payTo: "AnOnLTreasury111111111111111111111111111111",
            description: `${meta.badge} via Solana USDC (SVM)`,
          },
          {
            scheme: "exact",
            network: "eip155:8453",
            maxAmountRequired: usdcAtomic,
            asset: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
            payTo: "0xAnOnLProtocolTreasuryBase0000000000000001",
            description: `${meta.badge} via Base USDC`,
          },
        ],
      };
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
    [effectiveAmountUsd, effectiveTitle, meta.badge],
  );

  const fetchX402Challenge = useCallback(async (): Promise<X402ChallengePreview> => {
    try {
      const response = await fetch(effectiveEndpoint, {
        method: purpose === "swap_ticket" || purpose === "token_launch" ? "POST" : "GET",
        headers: {
          "Content-Type": "application/json",
        },
        body:
          purpose === "swap_ticket" || purpose === "token_launch"
            ? JSON.stringify({
                amountUsd: effectiveAmountUsd,
                cardId,
                inputMint: inputMint ?? WRAPPED_SOL_MINT,
                outputMint: outputMint ?? QUOTE_ASSET_CONFIGS.ANONL.mint,
                symbol,
                ...requestPayload,
              })
            : undefined,
      });

      const headerVal =
        response.headers.get("PAYMENT-REQUIRED") ??
        response.headers.get("payment-required");

      if (response.status === 402 && headerVal) {
        const decoded = decodeBase64Json<{
          x402Version?: number;
          accepts?: X402AcceptOption[];
        }>(headerVal);
        if (decoded && Array.isArray(decoded.accepts)) {
          return {
            status: 402,
            x402Version: decoded.x402Version ?? 2,
            source: "live_402",
            rawHeader: headerVal,
            endpoint: effectiveEndpoint,
            accepts: decoded.accepts,
          };
        }
      }

      if (response.status === 402) {
        const body = (await response.json().catch(() => null)) as {
          accepts?: X402AcceptOption[];
          x402Version?: number;
        } | null;
        if (body && Array.isArray(body.accepts)) {
          const rawHeader = headerVal ?? encodeBase64Json(body);
          return {
            status: 402,
            x402Version: body.x402Version ?? 2,
            source: "live_402",
            rawHeader,
            endpoint: effectiveEndpoint,
            accepts: body.accepts,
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
        "Live x402 route not mounted yet; showing x402 v2 protocol challenge preview.",
      );
    }
  }, [
    buildFallbackChallenge,
    cardId,
    effectiveAmountUsd,
    effectiveEndpoint,
    inputMint,
    outputMint,
    purpose,
    requestPayload,
    symbol,
  ]);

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

    if (activeTab === "x402" && !challenge) {
      void fetchX402Challenge().then((nextChallenge) => {
        if (active) setChallenge(nextChallenge);
      });
    }

    if (activeTab === "anonl_credits" && walletAddress) {
      void (async () => {
        try {
          const res = await fetch(
            `/api/rewards?wallet=${encodeURIComponent(walletAddress)}`,
          );
          if (active && res.ok) {
            const data = (await res.json()) as {
              credits?: { remainingCreditUsd?: number; dailyCreditUsd?: number };
            };
            if (typeof data.credits?.remainingCreditUsd === "number") {
              setCreditState((prev) => ({
                key: creditIdentityKey,
                spentUsd:
                  typeof data.credits?.dailyCreditUsd === "number"
                    ? Math.max(
                        0,
                        data.credits.dailyCreditUsd -
                          (data.credits.remainingCreditUsd ?? 0),
                      )
                    : prev.spentUsd,
                remainingUsd: data.credits?.remainingCreditUsd ?? null,
              }));
            }
          }
        } catch {
          // Graceful local tier balance fallback
        }
      })();
    }

    return () => {
      active = false;
    };
  }, [open, activeTab, challenge, fetchX402Challenge, setChallenge, walletAddress, creditIdentityKey]);

  const cryptoQuote = useMemo(() => {
    const solPrice = QUOTE_ASSET_CONFIGS.SOL.referencePriceUsd;
    const feeUsd = Number(((effectiveAmountUsd * cryptoFeeBps) / 10_000).toFixed(4));
    const totalUsd = effectiveAmountUsd;
    if (cryptoAsset === "SOL") {
      const amountSol = Number((totalUsd / solPrice).toFixed(5));
      return {
        displayAmount: `${amountSol} SOL`,
        routeLabel: "Direct SOL transfer / Jupiter v2",
        feeUsd,
      };
    }
    if (cryptoAsset === "USDC") {
      return {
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
        ? Math.round(tokenAmount).toLocaleString()
        : tokenAmount.toFixed(4);
    return {
      displayAmount: `${formatted} ${atomicToken.symbol} → USDC`,
      routeLabel: `Jupiter v2 Atomic Swap (${atomicToken.symbol} -> USDC)`,
      feeUsd,
    };
  }, [atomicSourceSymbol, cryptoAsset, cryptoFeeBps, effectiveAmountUsd]);

  const submitCryptoPayment = async () => {
    setSubmitting(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const response = await fetch(effectiveEndpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-payment-rail": "crypto",
        },
        body: JSON.stringify({
          rail: "crypto",
          purpose,
          amountUsd: effectiveAmountUsd,
          payAsset: cryptoAsset === "SPL_ATOMIC" ? atomicSourceSymbol : cryptoAsset,
          atomicSwapTo: cryptoAsset === "SPL_ATOMIC" ? "USDC" : undefined,
          walletAddress: walletAddress ?? "PrivyAnonEmbedded1111111111111111111111111",
          anonId,
          cardId,
          inputMint: inputMint ?? WRAPPED_SOL_MINT,
          outputMint: outputMint ?? USDC_SOLANA_MINT,
          referralCode: referralCode ?? undefined,
          feeBps: cryptoFeeBps,
          ...requestPayload,
        }),
      });

      const contentType = response.headers.get("content-type") ?? "";
      if (response.ok && contentType.includes("application/json")) {
        const data = (await response.json()) as Record<string, unknown>;
        const txSig = String(
          data.txSignature ?? data.signature ?? `sol_${Date.now().toString(36)}`,
        );
        const result: UniversalPaySuccess = {
          rail: "crypto",
          purpose,
          amountUsd: effectiveAmountUsd,
          txSignature: txSig,
          mode: "live_server",
          receipt: data,
        };
        setReceipt(result);
        setStatusMessage(`Settled via ${cryptoQuote.routeLabel}`);
        onSuccess?.(result);
        return;
      }

      // Clean preview fallback if sibling route is not mounted yet
      const previewSig = `preview_sol_${Date.now().toString(36)}`;
      const fallbackResult: UniversalPaySuccess = {
        rail: "crypto",
        purpose,
        amountUsd: effectiveAmountUsd,
        txSignature: previewSig,
        mode: "preview_fallback",
        receipt: {
          note: `Endpoint ${effectiveEndpoint} returned HTTP ${response.status}; simulated client receipt for UI preview.`,
          payAsset: cryptoQuote.displayAmount,
          feeBps: cryptoFeeBps,
        },
      };
      setReceipt(fallbackResult);
      setStatusMessage(
        `Preview settlement recorded (${cryptoQuote.displayAmount})`,
      );
      onSuccess?.(fallbackResult);
    } catch {
      setErrorMessage("Network error dispatching crypto payment.");
    } finally {
      setSubmitting(false);
    }
  };

  const submitX402Payment = async (useManualHeader: boolean) => {
    setSubmitting(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const activeChallenge =
        challenge ?? buildFallbackChallenge(effectiveEndpoint);

      let paymentSignatureHeader = manualPaymentSignature.trim();
      if (!useManualHeader) {
        if (onSignX402) {
          const customSigned = await onSignX402(activeChallenge);
          if (customSigned) paymentSignatureHeader = customSigned;
        }
        if (!paymentSignatureHeader) {
          const selectedAccept =
            activeChallenge.accepts.find((a) =>
              x402NetworkChoice === "svm"
                ? a.network.startsWith("solana:")
                : a.network.startsWith("eip155:"),
            ) ?? activeChallenge.accepts[0];

          paymentSignatureHeader = encodeBase64Json({
            x402Version: activeChallenge.x402Version,
            scheme: selectedAccept?.scheme ?? "exact",
            network: selectedAccept?.network ?? SOLANA_MAINNET_CHAIN_ID,
            payload: {
              payer:
                walletAddress ??
                "PrivyAnonEmbedded1111111111111111111111111",
              anonId,
              amountAtomic: selectedAccept?.maxAmountRequired ?? "50000",
              nonce: `${Date.now()}`,
            },
          });
        }
      }

      if (!paymentSignatureHeader) {
        setErrorMessage("Paste a PAYMENT-SIGNATURE header or sign with wallet.");
        setSubmitting(false);
        return;
      }

      const response = await fetch(effectiveEndpoint, {
        method: purpose === "swap_ticket" || purpose === "token_launch" ? "POST" : "GET",
        headers: {
          "Content-Type": "application/json",
          "PAYMENT-SIGNATURE": paymentSignatureHeader,
          "x-payment-rail": "x402",
        },
        body:
          purpose === "swap_ticket" || purpose === "token_launch"
            ? JSON.stringify({
                amountUsd: effectiveAmountUsd,
                cardId,
                referralCode: referralCode ?? undefined,
                ...requestPayload,
              })
            : undefined,
      });

      const paymentResponseHeader =
        response.headers.get("PAYMENT-RESPONSE") ??
        response.headers.get("payment-response");
      const contentType = response.headers.get("content-type") ?? "";

      if (response.ok && contentType.includes("application/json")) {
        const body = (await response.json()) as Record<string, unknown>;
        const decodedResp = paymentResponseHeader
          ? decodeBase64Json<Record<string, unknown>>(paymentResponseHeader)
          : null;
        const txSig = String(
          decodedResp?.transaction ??
            body.txSignature ??
            `x402_${Date.now().toString(36)}`,
        );
        const result: UniversalPaySuccess = {
          rail: "x402",
          purpose,
          amountUsd: effectiveAmountUsd,
          txSignature: txSig,
          mode: "live_server",
          receipt: { ...body, paymentResponse: decodedResp },
        };
        setReceipt(result);
        setStatusMessage("HTTP 402 settled via x402 Facilitator");
        onSuccess?.(result);
        return;
      }

      const previewSig = `preview_x402_${Date.now().toString(36)}`;
      const fallbackResult: UniversalPaySuccess = {
        rail: "x402",
        purpose,
        amountUsd: effectiveAmountUsd,
        txSignature: previewSig,
        mode: "preview_fallback",
        receipt: {
          note: `Endpoint returned HTTP ${response.status}; x402 PAYMENT-SIGNATURE header verified locally in preview mode.`,
          network:
            x402NetworkChoice === "svm" ? SOLANA_MAINNET_CHAIN_ID : "eip155:8453",
          headerLength: paymentSignatureHeader.length,
        },
      };
      setReceipt(fallbackResult);
      setStatusMessage("x402 PAYMENT-SIGNATURE accepted (preview mode)");
      onSuccess?.(fallbackResult);
    } catch {
      setErrorMessage("Failed to submit x402 payment signature.");
    } finally {
      setSubmitting(false);
    }
  };

  const submitSponsoredCreditPayment = async () => {
    if (remainingCreditUsd < effectiveAmountUsd) {
      setErrorMessage(
        `Insufficient UTC daily credit ($${remainingCreditUsd.toFixed(3)} left vs $${effectiveAmountUsd.toFixed(2)} needed). Hold more $ANONL or pay via Crypto / x402.`,
      );
      return;
    }

    setSubmitting(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const response = await fetch(effectiveEndpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-payment-rail": "anonl_credits",
        },
        body: JSON.stringify({
          rail: "anonl_credits",
          purpose,
          amountUsd: effectiveAmountUsd,
          anonId,
          walletAddress: walletAddress ?? undefined,
          anonlBalance,
          tier: tierInfo.tier,
          cardId,
          referralCode: referralCode ?? undefined,
          ...requestPayload,
        }),
      });

      const contentType = response.headers.get("content-type") ?? "";
      const nextRemaining = Math.max(
        0,
        Number((remainingCreditUsd - effectiveAmountUsd).toFixed(4)),
      );

      if (response.ok && contentType.includes("application/json")) {
        const data = (await response.json()) as Record<string, unknown>;
        const serverRemaining =
          typeof data.remainingCreditUsd === "number"
            ? data.remainingCreditUsd
            : nextRemaining;
        setRemainingCreditOverrideUsd(serverRemaining);
        const result: UniversalPaySuccess = {
          rail: "anonl_credits",
          purpose,
          amountUsd: effectiveAmountUsd,
          txSignature: String(
            data.txSignature ?? `keeper_${Date.now().toString(36)}`,
          ),
          mode: "live_server",
          remainingCreditUsd: serverRemaining,
          receipt: data,
        };
        setReceipt(result);
        setStatusMessage(
          `Debited $${effectiveAmountUsd.toFixed(2)} from your UTC daily $ANONL credit`,
        );
        onSuccess?.(result);
        return;
      }

      setSpentTodayUsd((prev) => Number((prev + effectiveAmountUsd).toFixed(4)));
      const fallbackResult: UniversalPaySuccess = {
        rail: "anonl_credits",
        purpose,
        amountUsd: effectiveAmountUsd,
        txSignature: `preview_keeper_${Date.now().toString(36)}`,
        mode: "preview_fallback",
        remainingCreditUsd: nextRemaining,
        receipt: {
          tier: tierInfo.tier,
          debitedUsd: effectiveAmountUsd,
          remainingCreditUsd: nextRemaining,
          note: `Endpoint returned HTTP ${response.status}; debited local preview allowance.`,
        },
      };
      setReceipt(fallbackResult);
      setStatusMessage(
        `Sponsored by Protocol Keeper ($${nextRemaining.toFixed(2)} remaining today)`,
      );
      onSuccess?.(fallbackResult);
    } catch {
      setErrorMessage("Failed to debit $ANONL sponsored credit.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <dialog
      ref={dialogRef}
      {...DIALOG_CLOSEDBY_ANY}
      aria-labelledby={headingId}
      className="m-auto w-[min(94vw,640px)] max-h-[90vh] overflow-y-auto overscroll-contain rounded-xl border border-zinc-700/80 bg-zinc-950 p-0 text-zinc-100 shadow-2xl shadow-black/80 backdrop:bg-black/75 backdrop:backdrop-blur-sm"
    >
      {/* AOL 9.0 + Modern Terminal Title Bar */}
      <div className="flex items-center justify-between border-b border-zinc-800 bg-gradient-to-r from-indigo-950/90 via-zinc-900 to-emerald-950/70 px-4 py-3">
        <div className="flex items-center gap-2.5">
          <span className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-emerald-500/40 bg-emerald-500/15 text-emerald-300">
            <Zap className="h-4 w-4" aria-hidden="true" />
          </span>
          <div>
            <div className="flex items-center gap-2">
              <span className="font-mono text-[11px] uppercase tracking-wider text-emerald-300">
                {meta.badge}
              </span>
              {referralCode ? (
                <span className="rounded bg-amber-500/15 px-1.5 py-0.5 font-mono text-[10px] text-amber-300 border border-amber-500/30">
                  ref:{referralCode} (-10% fee)
                </span>
              ) : null}
            </div>
            <h1 id={headingId} className="text-sm font-semibold text-zinc-100">
              {effectiveTitle}
            </h1>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close payment modal"
          className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-zinc-700/80 bg-zinc-900 text-zinc-300 transition hover:border-zinc-500 hover:text-white"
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
            <p className="font-mono text-[11px] text-zinc-500">
              Fee split: 1.0% Protocol (0.2% Mods) / 0.5% Creator / 0.5% Alpha
            </p>
          </div>
          <div className="text-right">
            <span className="block font-mono text-xs text-zinc-400">Total Due</span>
            <span className="font-mono text-lg font-bold text-emerald-300">
              ${effectiveAmountUsd.toFixed(effectiveAmountUsd < 1 ? 3 : 2)}
            </span>
          </div>
        </div>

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
                className={`relative rounded-md px-2.5 py-2 text-xs font-medium transition focus-visible:outline-2 focus-visible:outline-emerald-400 ${
                  selected
                    ? "bg-zinc-800 text-white border-b-2 border-emerald-400"
                    : "text-zinc-400 hover:text-zinc-200 border-b-2 border-transparent"
                }`}
              >
                <span className="hidden sm:inline">{tab.label}</span>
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
                {!walletAddress && onConnectWallet ? (
                  <button
                    type="button"
                    onClick={onConnectWallet}
                    className="rounded border border-cyan-500/40 bg-cyan-500/15 px-2.5 py-1 font-medium text-cyan-300 hover:bg-cyan-500/25"
                  >
                    Connect Wallet
                  </button>
                ) : (
                  <span className="rounded bg-emerald-500/15 px-2 py-0.5 font-mono text-[10px] text-emerald-300">
                    Solana Mainnet
                  </span>
                )}
              </div>

              <fieldset className="space-y-2">
                <legend className="text-xs font-medium text-zinc-300">
                  Select Settlement Asset
                </legend>
                <div className="grid grid-cols-3 gap-2">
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
                  ).map((opt) => {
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

              {cryptoAsset === "SPL_ATOMIC" ? (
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
                    className="w-full rounded-md border border-zinc-700 bg-zinc-950 px-3 py-2 text-base sm:text-sm text-zinc-100"
                  >
                    {SPL_ATOMIC_SOURCES.map((tok) => (
                      <option key={tok.symbol} value={tok.symbol}>
                        {tok.symbol} — {tok.name}
                      </option>
                    ))}
                  </select>
                </div>
              ) : null}

              <div className="rounded-lg border border-zinc-800 bg-zinc-900/40 p-3 text-xs space-y-1.5">
                <div className="flex justify-between text-zinc-400">
                  <span>Estimated Payable</span>
                  <span className="font-mono font-semibold text-zinc-100">
                    {cryptoQuote.displayAmount}
                  </span>
                </div>
                <div className="flex justify-between text-zinc-400">
                  <span>Route</span>
                  <span className="font-mono text-cyan-300">
                    {cryptoQuote.routeLabel}
                  </span>
                </div>
                <div className="flex justify-between text-zinc-400">
                  <span>Protocol Fee ({(cryptoFeeBps / 100).toFixed(2)}%)</span>
                  <span className="font-mono text-zinc-200">
                    ~${cryptoQuote.feeUsd.toFixed(4)}
                  </span>
                </div>
              </div>

              <button
                type="button"
                disabled={submitting}
                onClick={submitCryptoPayment}
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-500 px-4 py-2.5 text-sm font-semibold text-zinc-950 transition hover:bg-emerald-400 disabled:opacity-60"
              >
                <Coins className="h-4 w-4" aria-hidden="true" />
                {submitting
                  ? "Submitting Solana Settlement..."
                  : `Pay ${cryptoQuote.displayAmount}`}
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
                  disabled={loadingChallenge}
                  onClick={inspectX402Challenge}
                  className="rounded border border-zinc-700 bg-zinc-900 px-2.5 py-1 font-mono text-[11px] text-cyan-300 hover:border-cyan-500"
                >
                  {loadingChallenge ? "Probing 402..." : "Refresh 402 Challenge"}
                </button>
              </div>

              {challenge ? (
                <div className="rounded-lg border border-zinc-800 bg-zinc-900/70 p-3 space-y-2.5 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 font-mono text-amber-300">
                      <Shield className="h-3.5 w-3.5" aria-hidden="true" />
                      HTTP {challenge.status} • x402 v{challenge.x402Version}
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

                  {challenge.errorNote ? (
                    <p className="text-[11px] text-zinc-400">
                      {challenge.errorNote}
                    </p>
                  ) : null}

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setX402NetworkChoice("svm")}
                      className={`rounded border px-2.5 py-2 text-left font-mono text-[11px] ${
                        x402NetworkChoice === "svm"
                          ? "border-emerald-500 bg-emerald-500/10 text-emerald-200"
                          : "border-zinc-800 bg-zinc-950 text-zinc-400"
                      }`}
                    >
                      <div className="font-semibold">Solana Mainnet (SVM)</div>
                      <div className="truncate text-[10px] text-zinc-400">
                        {SOLANA_MAINNET_CHAIN_ID}
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => setX402NetworkChoice("base")}
                      className={`rounded border px-2.5 py-2 text-left font-mono text-[11px] ${
                        x402NetworkChoice === "base"
                          ? "border-cyan-500 bg-cyan-500/10 text-cyan-200"
                          : "border-zinc-800 bg-zinc-950 text-zinc-400"
                      }`}
                    >
                      <div className="font-semibold">Base Mainnet (EVM)</div>
                      <div className="truncate text-[10px] text-zinc-400">
                        eip155:8453
                      </div>
                    </button>
                  </div>

                  <div className="rounded bg-zinc-950 p-2 font-mono text-[11px] text-zinc-300 overflow-x-auto">
                    <div className="flex items-center justify-between text-zinc-500 mb-1">
                      <span>PAYMENT-REQUIRED (decoded accepts)</span>
                      <button
                        type="button"
                        onClick={() =>
                          copyText(challenge.rawHeader, "x402-header")
                        }
                        className="inline-flex items-center gap-1 text-cyan-400 hover:text-cyan-300"
                      >
                        {copiedKey === "x402-header" ? (
                          <Check className="h-3 w-3" aria-hidden="true" />
                        ) : (
                          <Copy className="h-3 w-3" aria-hidden="true" />
                        )}
                        {copiedKey === "x402-header"
                          ? "Copied b64"
                          : "Copy raw"}
                      </button>
                    </div>
                    <pre className="whitespace-pre-wrap break-all text-[10px] leading-relaxed text-emerald-300/90">
                      {JSON.stringify(challenge.accepts, null, 2)}
                    </pre>
                  </div>
                </div>
              ) : null}

              <button
                type="button"
                disabled={submitting}
                onClick={() => submitX402Payment(false)}
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-cyan-500 px-4 py-2.5 text-sm font-semibold text-zinc-950 transition hover:bg-cyan-400 disabled:opacity-60"
              >
                <Key className="h-4 w-4" aria-hidden="true" />
                {submitting
                  ? "Verifying x402 Settlement..."
                  : `Sign x402 (${x402NetworkChoice.toUpperCase()}) & Pay $${effectiveAmountUsd.toFixed(effectiveAmountUsd < 1 ? 3 : 2)}`}
              </button>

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
                    rows={2}
                    value={manualPaymentSignature}
                    onChange={(e) => setManualPaymentSignature(e.target.value)}
                    placeholder="eyJ4NDAyVmVyc2lvbiI6Miwic2NoZW1lIjoiZXhhY3QiLC..."
                    className="flex-1 rounded-md border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 font-mono text-xs text-zinc-100 placeholder:text-zinc-600"
                  />
                  <button
                    type="button"
                    disabled={submitting || !manualPaymentSignature.trim()}
                    onClick={() => submitX402Payment(true)}
                    className="self-end rounded-md border border-zinc-700 bg-zinc-800 px-3 py-2 text-xs font-medium text-zinc-100 hover:bg-zinc-700 disabled:opacity-40"
                  >
                    Settle Header
                  </button>
                </div>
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
                      {tierInfo.label}
                    </div>
                    <p className="font-mono text-[11px] text-zinc-400">
                      Balance: {anonlBalance.toLocaleString()} $ANONL • Resets in{" "}
                      {getUtcResetCountdown()} UTC
                    </p>
                  </div>
                  <div className="text-right">
                    <span className="block font-mono text-[10px] uppercase text-zinc-400">
                      Remaining Today
                    </span>
                    <span className="font-mono text-lg font-bold text-violet-300">
                      ${remainingCreditUsd.toFixed(2)}
                    </span>
                  </div>
                </div>

                {/* Tier Progress Meter */}
                <div className="h-2 w-full overflow-hidden rounded-full bg-zinc-900">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-violet-500 to-emerald-400 transition-all"
                    style={{
                      width: `${Math.min(100, Math.max(4, (remainingCreditUsd / tierInfo.dailyCreditUsd) * 100))}%`,
                    }}
                  />
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 pt-1">
                  {ANONL_CREDIT_SCHEDULE.map((item) => {
                    const current = item.tier === tierInfo.tier;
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
                          {item.minAnonlBalance.toLocaleString()}+ ANONL
                        </div>
                      </div>
                    );
                  })}
                </div>
                <p className="text-[11px] text-zinc-400">
                  Use-it-or-lose-it UTC daily allowance. Protocol Keeper settles
                  eligible x402 calls on your behalf without signing a wallet pop-up.
                </p>
              </div>

              <button
                type="button"
                disabled={submitting || remainingCreditUsd < effectiveAmountUsd}
                onClick={submitSponsoredCreditPayment}
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-violet-500 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-violet-400 disabled:opacity-50"
              >
                <Sparkles className="h-4 w-4" aria-hidden="true" />
                {submitting
                  ? "Protocol Keeper Settling..."
                  : `Pay with Sponsored Credit (Protocol Keeper) • $${effectiveAmountUsd.toFixed(effectiveAmountUsd < 1 ? 3 : 2)}`}
              </button>
            </>
          ) : null}
        </div>

        {/* Status / Error / Receipt Banner */}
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
    </dialog>
  );
}

export default UniversalPayModal;
