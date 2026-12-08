"use client";

import { useEffect, useId, useMemo, useState } from "react";
import {
  Award,
  Check,
  Copy,
  Sparkles,
  Users,
  X,
} from "lucide-react";
import { useAnonWallet } from "@/components/wallet/PrivySolanaProvider";
import {
  DEFAULT_FEE_CONFIG,
  type ReferralRecord,
} from "@/contracts";
import {
  DIALOG_CLOSEDBY_ANY,
  closeDialogThenConnect,
  useCopyToClipboard,
  useModalDialog,
} from "./ModalDialogShell";

export interface ReferralModalProps {
  open: boolean;
  onClose: () => void;
  ownerAnonId?: string;
  ownerHandle?: string;
  ownerWallet?: string | null;
  activeAppliedReferral?: string | null;
  onReferralCreated?: (record: ReferralRecord) => void;
  onApplyReferral?: (code: string) => void;
}

/** Referral codes are 3–32 letters or digits; Apply stays disabled until the input is one. */
export function isApplicableInviteCode(input: string): boolean {
  return /^[a-z0-9]{3,32}$/.test(input.trim().toLowerCase());
}

export function referralGenerateButtonLabel(options: {
  ownerWallet?: string | null;
  walletAvailable: boolean;
  connecting?: boolean;
}): string {
  if (options.ownerWallet) return "Generate referral link";
  if (!options.walletAvailable) return "Generate referral link — needs wallet sign-in";
  if (options.connecting) return "Opening wallet…";
  return "Connect a wallet to generate a referral link";
}

export function referralSignedOutNote(walletAvailable: boolean): string {
  if (!walletAvailable) {
    return "Wallet sign-in is off in this keyless session (set NEXT_PUBLIC_PRIVY_APP_ID to create your own referral link). You can still test an invite code below.";
  }
  return "Creating your own link needs a connected wallet; signed out you can still review the fee split above or apply an invite code below.";
}

export function ReferralModal({
  open,
  onClose,
  ownerAnonId = "anon-guest-7742",
  ownerWallet,
  activeAppliedReferral,
  onReferralCreated,
  onApplyReferral,
}: ReferralModalProps) {
  const wallet = useAnonWallet();
  const headingId = useId();
  const dialogRef = useModalDialog(open, onClose);
  const { copiedKey, copyText, copyError } = useCopyToClipboard();

  const [liveRecord, setLiveRecord] = useState<ReferralRecord | null>(null);
  const savedRecord = ownerWallet && liveRecord?.ownerWallet === ownerWallet ? liveRecord : null;
  const record: ReferralRecord = savedRecord ?? {
    code: "",
    ownerAnonId,
    ownerWallet: ownerWallet ?? undefined,
    invitesCount: 0,
    totalVolumeUsd: 0,
    totalEarnedUsd: 0,
    bonusCreditsGrantedUsd: 0,
    createdAt: "",
  };
  const [applyCodeOverride, setApplyCodeOverride] = useState<string | null>(null);
  const applyCodeInput = applyCodeOverride ?? activeAppliedReferral ?? "";
  const setApplyCodeInput = (v: string) => setApplyCodeOverride(v);
  const backendMode: "live_api" | "preview_local" = savedRecord ? "live_api" : "preview_local";
  const [loading, setLoading] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const origin =
    open && typeof window !== "undefined"
      ? window.location.origin
      : "";

  const inviteUrl = useMemo(
    () => record.code ? `${origin}/?ref=${encodeURIComponent(record.code)}` : "",
    [origin, record.code],
  );

  useEffect(() => {
    if (!open || !ownerWallet) return;
    const abort = new AbortController();
    void fetch(`/api/referrals?wallet=${encodeURIComponent(ownerWallet)}`, { signal: abort.signal })
      .then(async (res) => {
        if (!res.ok) throw new Error();
        const data = await res.json();
        if (!abort.signal.aborted) setLiveRecord(data.referral ?? null);
      })
      .catch(() => { if (!abort.signal.aborted) setErrorMsg("Could not load referral information."); });
    return () => abort.abort();
  }, [open, ownerWallet]);

  async function generateInvite() {
    if (!ownerWallet) return;
    setLoading(true);
    setErrorMsg(null);
    setStatusMessage(null);
    try {
      const ref = activeAppliedReferral?.toLowerCase();
      const auth = await wallet.authorize(`referrals:${ref ?? ""}`);
      const res = await fetch("/api/referrals", {
        method: "POST", headers: { ...auth, "Content-Type": "application/json" },
        body: JSON.stringify({ ref }),
      });
      if (!res.ok) throw new Error();
      const data = await res.json();
      if (data.referral?.ownerWallet !== ownerWallet || !data.referral.code) throw new Error();
      setLiveRecord(data.referral);
      onReferralCreated?.(data.referral);
      wallet.refreshCredits();
      setStatusMessage("Your referral link is ready.");
    } catch {
      setErrorMsg("Could not register this referral link.");
    } finally {
      setLoading(false);
    }
  }

  async function handleApplyInviteCode() {
    const clean = applyCodeInput.trim().toLowerCase();
    setErrorMsg(null);
    setStatusMessage(null);
    if (!isApplicableInviteCode(clean)) {
      setErrorMsg("Enter a referral code with 3–32 letters or digits.");
      return;
    }
    setLoading(true);
    try {
      const res = await fetch(`/api/referrals?code=${encodeURIComponent(clean)}`);
      if (!res.ok) throw new Error();
      const { referral } = await res.json();
      if (referral?.code !== clean || (ownerWallet && referral.ownerWallet === ownerWallet)) {
        setErrorMsg("This invite code is invalid for your session.");
        return;
      }
      onApplyReferral?.(clean);
      setStatusMessage("Invite code applied to trade quotes. Signup credits require wallet registration.");
    } catch {
      setErrorMsg("Could not verify this invite code.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <dialog
      ref={dialogRef}
      {...DIALOG_CLOSEDBY_ANY}
      aria-labelledby={headingId}
      className="m-auto w-[min(94vw,560px)] max-h-[90vh] overflow-y-auto overscroll-contain rounded-xl border border-zinc-700/80 bg-zinc-950 p-0 text-zinc-100 shadow-2xl shadow-black/85 backdrop:bg-black/75 backdrop:backdrop-blur-sm"
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2 border-b border-zinc-800 bg-gradient-to-r from-amber-950/70 via-zinc-900 to-emerald-950/60 px-4 py-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-amber-500/40 bg-amber-500/15 text-amber-300">
            <Users className="h-4 w-4" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-[11px] uppercase tracking-wider text-amber-300">
                AnOnL Referral Program
              </span>
              <span className="rounded border border-zinc-700 bg-zinc-900 px-1.5 py-0.5 font-mono text-[10px] text-zinc-400">
                {backendMode === "live_api" ? "LIVE" : "PREVIEW"}
              </span>
            </div>
            <h2 id={headingId} className="text-sm font-semibold text-white">
              Invite Agents &amp; Humans — Share Trade Fees
            </h2>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close referral modal"
          className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-md border border-zinc-700 bg-zinc-900 text-zinc-300 hover:border-zinc-500 hover:text-white"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      <div className="space-y-4 p-4 sm:p-5">
        {/* Dual-Sided Economics Banner */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div className="rounded-lg border border-amber-500/35 bg-amber-950/20 p-3">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-300">
              <Award className="h-4 w-4" aria-hidden="true" />
              Referrer Earns {DEFAULT_FEE_CONFIG.referrerShareOfFeePct}%
            </div>
            <p className="mt-1 text-xs text-zinc-300">
              Referrer earns <strong>25% of all trade fees</strong> across
              Blinks, Jupiter swaps, and launchpad trades.
            </p>
          </div>
          <div className="rounded-lg border border-emerald-500/35 bg-emerald-950/20 p-3">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-300">
              <Sparkles className="h-4 w-4" aria-hidden="true" />
              Invitee Gets {DEFAULT_FEE_CONFIG.inviteeDiscountPct}% Off + Credits
            </div>
            <p className="mt-1 text-xs text-zinc-300">
              Invitee receives <strong>10% off trade fees</strong> plus bonus
              board &amp; Raw Bin unlock credits.
            </p>
          </div>
        </div>

        {/* Invite Link Copy Box */}
        <div className="rounded-lg border border-zinc-800 bg-zinc-900/70 p-3 space-y-2">
          <span className="block text-xs font-medium text-zinc-300">
            Your Shareable Invite Link
          </span>
          <div className="flex items-center gap-2">
            <input
              type="text"
              readOnly
              aria-label="Referral invite URL"
              value={inviteUrl}
              placeholder="Register a wallet referral link"
              className="min-w-0 flex-1 rounded-md border border-zinc-700 bg-zinc-950 px-3 py-2 font-mono text-xs text-cyan-300"
            />
            <button
              type="button"
              disabled={!inviteUrl}
              title={!inviteUrl ? "Generate a referral link first" : undefined}
              onClick={() => copyText(inviteUrl, "invite-url")}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-md bg-amber-400 px-3 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-amber-300 disabled:cursor-not-allowed disabled:opacity-45"
            >
              {copiedKey === "invite-url" ? (
                <Check className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              {copiedKey === "invite-url" ? "Copied!" : "Copy Link"}
            </button>
          </div>

          <div className="grid grid-cols-4 gap-2 pt-2 font-mono text-center">
            <div className="rounded bg-zinc-950 p-2">
              <span className="block text-[10px] text-zinc-500">Invites</span>
              <span className="text-xs font-bold text-white">
                {record.invitesCount}
              </span>
            </div>
            <div className="rounded bg-zinc-950 p-2">
              <span className="block text-[10px] text-zinc-500">Volume</span>
              <span className="text-xs font-bold text-cyan-300">
                ${record.totalVolumeUsd.toFixed(2)}
              </span>
            </div>
            <div className="rounded bg-zinc-950 p-2">
              <span className="block text-[10px] text-zinc-500">Earned</span>
              <span className="text-xs font-bold text-emerald-300">
                ${record.totalEarnedUsd.toFixed(2)}
              </span>
            </div>
            <div className="rounded bg-zinc-950 p-2">
              <span className="block text-[10px] text-zinc-500">Credits</span>
              <span className="text-xs font-bold text-violet-300">
                ${record.bonusCreditsGrantedUsd.toFixed(2)}
              </span>
            </div>
          </div>
        </div>

        {!savedRecord && (
          <div className="space-y-1.5">
            <button
              type="button"
              disabled={loading || (!ownerWallet && (!wallet.available || Boolean(wallet.connecting)))}
              aria-busy={!ownerWallet && wallet.connecting ? true : undefined}
              aria-describedby={!ownerWallet ? (wallet.available ? "referral-signed-out-note" : "referral-keyless-note") : undefined}
              onClick={() =>
                ownerWallet
                  ? void generateInvite()
                  : closeDialogThenConnect(dialogRef.current, onClose, wallet.connect)
              }
              onPointerEnter={!ownerWallet && wallet.available ? wallet.preload : undefined}
              onFocus={!ownerWallet && wallet.available ? wallet.preload : undefined}
              onTouchStart={!ownerWallet && wallet.available ? wallet.preload : undefined}
              className="min-h-10 rounded-md border border-zinc-700 px-3 py-2 text-xs text-zinc-200 hover:enabled:border-cyan-500/60 hover:enabled:text-white disabled:cursor-not-allowed disabled:opacity-50"
            >
              {referralGenerateButtonLabel({
                ownerWallet,
                walletAvailable: wallet.available,
                connecting: wallet.connecting,
              })}
            </button>
            {!ownerWallet ? (
              <p
                id={wallet.available ? "referral-signed-out-note" : "referral-keyless-note"}
                className={wallet.available ? "text-[11px] text-zinc-400" : "text-[11px] text-amber-200/90"}
              >
                {referralSignedOutNote(wallet.available)}
              </p>
            ) : null}
            {!ownerWallet && wallet.connectFailed ? (
              <p role="status" className="text-[11px] text-amber-200">
                Wallet could not load. Check your connection and try again.
              </p>
            ) : null}
          </div>
        )}
        {/* Apply an Invitee Referral Code */}
        <div className="rounded-lg border border-zinc-800 bg-zinc-900/50 p-3 space-y-2">
          <label
            htmlFor="apply-ref-code"
            className="block text-xs font-medium text-zinc-300"
          >
            Have an Invite Code? Apply for 10% Off Trade Fees + Bonus Credits
          </label>
          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              id="apply-ref-code"
              name="applyCode"
              type="text"
              value={applyCodeInput}
              onChange={(e) => setApplyCodeInput(e.target.value.toUpperCase())}
              autoCorrect="off"
              autoCapitalize="characters"
              spellCheck={false}
              placeholder="Enter invite code"
              aria-describedby="apply-ref-code-hint"
              className="min-w-0 flex-1 rounded-md border border-zinc-700 bg-zinc-950 px-3 py-1.5 font-mono text-base sm:text-xs text-zinc-100"
            />
            <button
              type="button"
              disabled={loading || !isApplicableInviteCode(applyCodeInput)}
              onClick={handleApplyInviteCode}
              className="max-lg:min-h-10 rounded-md bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-emerald-400 disabled:cursor-not-allowed disabled:bg-zinc-800 disabled:text-zinc-500"
            >
              Apply Code
            </button>
          </div>
          <p id="apply-ref-code-hint" className="text-[11px] text-zinc-500">
            {ownerWallet
              ? "Enter a code someone shared with you. It is checked before anything changes."
              : "Enter a code someone shared with you. As a guest it only discounts trade quotes in this session; signup credits need a connected wallet."}
          </p>
        </div>

        {errorMsg ? (
          <div
            role="alert"
            className="rounded-lg border border-rose-500/40 bg-rose-950/40 px-3 py-2 text-xs text-rose-200"
          >
            {errorMsg}
          </div>
        ) : null}

        {statusMessage ? (
          <div
            role="status"
            aria-live="polite"
            className="rounded-lg border border-emerald-500/40 bg-emerald-950/30 px-3 py-2 text-xs text-emerald-200"
          >
            {statusMessage}
          </div>
        ) : null}
      </div>
      {copyError && <p role="alert" className="px-4 pb-3 text-xs text-amber-200">{copyError}</p>}
    </dialog>
  );
}

export default ReferralModal;
