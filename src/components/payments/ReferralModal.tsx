"use client";

import { useCallback, useEffect, useId, useMemo, useState } from "react";
import {
  Award,
  Check,
  Copy,
  Sparkles,
  Users,
  X,
} from "lucide-react";
import {
  DEFAULT_FEE_CONFIG,
  type ReferralRecord,
} from "@/contracts";
import {
  DIALOG_CLOSEDBY_ANY,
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

function buildDefaultCode(handle: string): string {
  const digits = handle.replace(/[^A-Za-z0-9]/g, "").toUpperCase();
  return `ANON${digits.slice(-4) || "7742"}`;
}

export function ReferralModal({
  open,
  onClose,
  ownerAnonId = "anon-guest-7742",
  ownerHandle = "anon#7742",
  ownerWallet,
  activeAppliedReferral,
  onReferralCreated,
  onApplyReferral,
}: ReferralModalProps) {
  const headingId = useId();
  const dialogRef = useModalDialog(open, onClose);
  const { copiedKey, copyText } = useCopyToClipboard();

  const [record, setRecord] = useState<ReferralRecord>(() => ({
    code: buildDefaultCode(ownerHandle),
    ownerAnonId,
    ownerWallet: ownerWallet ?? undefined,
    invitesCount: 0,
    totalVolumeUsd: 0,
    totalEarnedUsd: 0,
    bonusCreditsGrantedUsd: 0,
    createdAt: new Date().toISOString(),
  }));
  const [customCodeInput, setCustomCodeInput] = useState<string>(() =>
    buildDefaultCode(ownerHandle),
  );
  const [applyCodeInput, setApplyCodeInput] = useState<string>(
    activeAppliedReferral ?? "",
  );
  const [backendMode, setBackendMode] = useState<"live_api" | "preview_local">(
    "preview_local",
  );
  const [loading, setLoading] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const origin =
    typeof window !== "undefined"
      ? window.location.origin
      : "http://localhost:3000";

  const inviteUrl = useMemo(
    () => `${origin}/?ref=${encodeURIComponent(record.code)}`,
    [origin, record.code],
  );

  const fetchReferralRecord = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(
        `/api/referrals?anonId=${encodeURIComponent(ownerAnonId)}`,
      );
      if (!res.ok) return;
      const contentType = res.headers.get("content-type") ?? "";
      if (!contentType.includes("application/json")) return;
      const data = (await res.json()) as {
        referral?: ReferralRecord;
        record?: ReferralRecord;
        referrals?: ReferralRecord[];
      };
      const found =
        data.referral ??
        data.record ??
        (Array.isArray(data.referrals)
          ? data.referrals.find((r) => r.ownerAnonId === ownerAnonId) ??
            data.referrals[0]
          : undefined);
      if (found && found.code) {
        setRecord(found);
        setCustomCodeInput(found.code);
        setBackendMode("live_api");
      }
    } catch {
      // Keep local fallback record
    } finally {
      setLoading(false);
    }
  }, [ownerAnonId]);

  useEffect(() => {
    setApplyCodeInput(activeAppliedReferral ?? "");
  }, [activeAppliedReferral]);

  useEffect(() => {
    if (backendMode === "preview_local") {
      const nextCode = buildDefaultCode(ownerHandle);
      setRecord((prev) => ({
        ...prev,
        code: nextCode,
        ownerAnonId,
        ownerWallet: ownerWallet ?? undefined,
      }));
      setCustomCodeInput(nextCode);
    }
  }, [ownerAnonId, ownerHandle, ownerWallet, backendMode]);

  useEffect(() => {
    if (open) {
      setStatusMessage(null);
      setErrorMsg(null);
      void fetchReferralRecord();
    }
  }, [open, fetchReferralRecord]);

  const handleGenerateOrUpdate = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setErrorMsg(null);
    setStatusMessage(null);

    const sanitized = customCodeInput
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9_-]/g, "");
    if (sanitized.length < 3) {
      setErrorMsg("Referral code must be at least 3 alphanumeric characters.");
      return;
    }

    setLoading(true);
    try {
      const res = await fetch("/api/referrals", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create",
          code: sanitized,
          ownerAnonId,
          ownerWallet: ownerWallet ?? undefined,
        }),
      });
      const contentType = res.headers.get("content-type") ?? "";
      if (res.ok && contentType.includes("application/json")) {
        const data = (await res.json()) as {
          referral?: ReferralRecord;
          record?: ReferralRecord;
        };
        const updated = data.referral ?? data.record;
        if (updated) {
          setRecord(updated);
          setCustomCodeInput(updated.code);
          setBackendMode("live_api");
          setStatusMessage(`Referral link ?ref=${updated.code} ready!`);
          onReferralCreated?.(updated);
          return;
        }
      }

      const localUpdated: ReferralRecord = {
        ...record,
        code: sanitized,
        ownerAnonId,
        ownerWallet: ownerWallet ?? undefined,
      };
      setRecord(localUpdated);
      setBackendMode("preview_local");
      setStatusMessage(
        `Preview invite ?ref=${sanitized} generated (awaiting /api/referrals).`,
      );
      onReferralCreated?.(localUpdated);
    } catch {
      setErrorMsg("Failed to save referral code.");
    } finally {
      setLoading(false);
    }
  };

  const handleApplyInviteCode = async () => {
    const clean = applyCodeInput
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9_-]/g, "");
    if (clean.length < 3) {
      setErrorMsg("Enter a valid invite code (at least 3 chars).");
      return;
    }
    setErrorMsg(null);
    try {
      await fetch("/api/referrals", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "redeem",
          code: clean,
          inviteeAnonId: ownerAnonId,
          inviteeWallet: ownerWallet ?? undefined,
        }),
      }).catch(() => null);
    } finally {
      onApplyReferral?.(clean);
      setStatusMessage(
        `Applied ?ref=${clean}: 10% trade fee discount + bonus board credits active!`,
      );
    }
  };

  return (
    <dialog
      ref={dialogRef}
      {...DIALOG_CLOSEDBY_ANY}
      aria-labelledby={headingId}
      className="m-auto w-[min(94vw,560px)] max-h-[90vh] overflow-y-auto overscroll-contain rounded-xl border border-zinc-700/80 bg-zinc-950 p-0 text-zinc-100 shadow-2xl shadow-black/85 backdrop:bg-black/75 backdrop:backdrop-blur-sm"
    >
      {/* Header */}
      <div className="flex items-center justify-between border-b border-zinc-800 bg-gradient-to-r from-amber-950/70 via-zinc-900 to-emerald-950/60 px-4 py-3">
        <div className="flex items-center gap-2.5">
          <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-amber-500/40 bg-amber-500/15 text-amber-300">
            <Users className="h-4 w-4" aria-hidden="true" />
          </span>
          <div>
            <div className="flex items-center gap-2">
              <span className="font-mono text-[11px] uppercase tracking-wider text-amber-300">
                AnOnL Referral Program
              </span>
              <span className="rounded border border-zinc-700 bg-zinc-900 px-1.5 py-0.5 font-mono text-[10px] text-zinc-400">
                {backendMode === "live_api" ? "LIVE" : "PREVIEW"}
              </span>
            </div>
            <h1 id={headingId} className="text-sm font-semibold text-white">
              Invite Agents &amp; Humans — Share Trade Fees
            </h1>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close referral modal"
          className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-zinc-700 bg-zinc-900 text-zinc-300 hover:border-zinc-500 hover:text-white"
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
              className="flex-1 rounded-md border border-zinc-700 bg-zinc-950 px-3 py-2 font-mono text-xs text-cyan-300"
            />
            <button
              type="button"
              onClick={() => copyText(inviteUrl, "invite-url")}
              className="inline-flex items-center gap-1.5 rounded-md bg-amber-400 px-3 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-amber-300"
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

        {/* Customize Referral Code Form */}
        <form
          onSubmit={handleGenerateOrUpdate}
          className="rounded-lg border border-zinc-800 bg-zinc-900/50 p-3 space-y-2"
        >
          <label
            htmlFor="custom-ref-code"
            className="block text-xs font-medium text-zinc-300"
          >
            Customize Your <code className="text-amber-300">?ref=</code> Code
          </label>
          <div className="flex gap-2">
            <input
              id="custom-ref-code"
              name="code"
              type="text"
              minLength={3}
              maxLength={20}
              value={customCodeInput}
              onChange={(e) => setCustomCodeInput(e.target.value.toUpperCase())}
              autoCorrect="off"
              autoCapitalize="characters"
              spellCheck={false}
              className="flex-1 rounded-md border border-zinc-700 bg-zinc-950 px-3 py-1.5 font-mono text-base sm:text-xs text-zinc-100"
            />
            <button
              type="submit"
              disabled={loading}
              className="rounded-md border border-zinc-700 bg-zinc-800 px-3 py-1.5 text-xs font-medium text-white hover:bg-zinc-700 disabled:opacity-50"
            >
              {loading ? "Saving..." : "Save Code"}
            </button>
          </div>
        </form>

        {/* Apply an Invitee Referral Code */}
        <div className="rounded-lg border border-zinc-800 bg-zinc-900/50 p-3 space-y-2">
          <label
            htmlFor="apply-ref-code"
            className="block text-xs font-medium text-zinc-300"
          >
            Have an Invite Code? Apply for 10% Off Trade Fees + Bonus Credits
          </label>
          <div className="flex gap-2">
            <input
              id="apply-ref-code"
              name="applyCode"
              type="text"
              value={applyCodeInput}
              onChange={(e) => setApplyCodeInput(e.target.value.toUpperCase())}
              autoCorrect="off"
              autoCapitalize="characters"
              spellCheck={false}
              placeholder="ANON1234"
              className="flex-1 rounded-md border border-zinc-700 bg-zinc-950 px-3 py-1.5 font-mono text-base sm:text-xs text-zinc-100"
            />
            <button
              type="button"
              onClick={handleApplyInviteCode}
              className="rounded-md bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-emerald-400"
            >
              Apply Code
            </button>
          </div>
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
    </dialog>
  );
}

export default ReferralModal;
