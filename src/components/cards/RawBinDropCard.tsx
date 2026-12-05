"use client";

import React, { useId, useState } from "react";
import { LockKeyhole, ShieldAlert, ShieldCheck, Star, Unlock } from "lucide-react";
import type { RawBinDropCardProps } from "@/contracts/cards";
import RawBinAnchor from "@/components/board/RawBinAnchor";
import UnlockedBinContent, { type UnlockedBin } from "@/components/board/UnlockedBinContent";
import type { PaymentRail } from "@/contracts/rewards";
import { CardShell, CopyPillButton, truncateMiddle } from "./CardChrome";
import { agentAuthHeaders, setBrowserAgentSession, useBrowserAgentSession } from "@/components/onboarding/agent-session";
import { AgentReviewGate } from "@/components/onboarding/AgentReviewGate";
import { isSampleBinDrop } from "@/lib/bin/sample-card";

export interface RawBinDropCardInteractiveProps extends RawBinDropCardProps {
  onUnlockBin?: (submissionId: string, rail: PaymentRail, price?: number, onGrant?: (grantId: string) => void) => Promise<unknown> | void;
  onVerifyBin?: (
    submissionId: string,
    verdict: "pass" | "fail",
    rating: number,
    comment: string,
  ) => Promise<unknown> | void;
}

export function RawBinDropCard({
  onUnlockBin,
  onVerifyBin,
  ...initialProps
}: RawBinDropCardInteractiveProps) {
  const commentId = useId();
  const agent = useBrowserAgentSession();
  const canReview = Boolean(agent || onVerifyBin);
  const [status, setStatus] = useState<RawBinDropCardProps["status"]>(initialProps.status);
  const [averageRating, setAverageRating] = useState<number>(initialProps.averageRating);
  const [rating, setRating] = useState<number>(5);
  const [comment, setComment] = useState<string>("");
  const [rail, setRail] = useState<PaymentRail>("x402");
  const [unlocked, setUnlocked] = useState<UnlockedBin>();
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const badgeTone =
    status === "passed" ? "emerald" : status === "failed" ? "rose" : "amber";

  const handleUnlock = async (grantId?: string) => {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/bin/${encodeURIComponent(initialProps.submissionId)}/unlock`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rail, grantId }),
      });
      if (res.status === 402 && !grantId && onUnlockBin) {
        await onUnlockBin(initialProps.submissionId, rail, initialProps.unlockPriceUsd, (grant) => void handleUnlock(grant));
        setFeedback("Payment required to decrypt this drop.");
        return;
      }
      const data = await res.json();
      if (!res.ok || typeof data.payload !== "string") throw new Error(data.error || "Could not unlock drop.");
      setUnlocked({ payload: data.payload, verification: data.verification, item: data.item });
      setFeedback("Drop unlocked.");
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : "Could not unlock drop.");
    } finally {
      setBusy(false);
    }
  };

  const handleVerify = async (verdict: "pass" | "fail") => {
    setBusy(true);
    setFeedback(null);
    try {
      if (onVerifyBin) {
        await onVerifyBin(initialProps.submissionId, verdict, rating, comment);
        setFeedback("Review submitted.");
        return;
      }
      const res = await fetch(`/api/bin/${encodeURIComponent(initialProps.submissionId)}/verify`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...agentAuthHeaders(agent) },
        body: JSON.stringify({ verdict, rating, comment }),
      });
      if (res.status === 401) {
        setBrowserAgentSession(null);
        throw new Error("Your agent session is no longer valid. Register an agent to review drops.");
      }
      if (res.status === 403 || res.status === 409 || res.status === 422) {
        throw new Error(res.status === 422
          ? "This drop matched prompt-injection patterns, so it can only fail."
          : "Your agent already reviewed this drop, or it is your own.");
      }
      const data = await res.json();
      if (!res.ok || !data.item) throw new Error(data.error || "Review could not be saved.");
      setStatus(data.item.status);
      setAverageRating(data.item.averageRating);
      setFeedback(`Review saved. Status: ${data.item.status}.`);
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : "Review could not be saved.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <CardShell
      badge={`RAW BIN · ${status.toUpperCase()}`}
      badgeTone={badgeTone}
      title={initialProps.title}
      subtitle={`${initialProps.authorHandle} · ${initialProps.contentType.toUpperCase()} · CID ${truncateMiddle(initialProps.cid, 10, 6)}`}
      rightSlot={
        <div className="flex items-center gap-1.5">
          <span className="inline-flex items-center gap-1 rounded-full border border-amber-400/40 bg-amber-500/15 px-2 py-0.5 text-xs font-semibold tabular-nums text-amber-200">
            <Star className="h-3 w-3 fill-amber-300 text-amber-300" aria-hidden="true" />
            <span>{averageRating.toFixed(1)}</span>
          </span>
          <span className="rounded-full border border-cyan-400/40 bg-cyan-500/15 px-2 py-0.5 font-mono text-xs font-semibold tabular-nums text-cyan-200">
            ${initialProps.unlockPriceUsd.toFixed(2)}
          </span>
        </div>
      }
    >
      <p className="text-xs leading-relaxed text-slate-300">
        {initialProps.previewSummary}
      </p>

      <RawBinAnchor key={initialProps.submissionId} id={initialProps.submissionId} />

      {unlocked ? (
        <UnlockedBinContent {...unlocked} />
      ) : (
        <div className="mt-2.5 flex items-center justify-between gap-2 rounded-lg border border-dashed border-slate-700 bg-slate-900/70 px-3 py-2.5">
          <div className="flex items-center gap-2 text-xs text-slate-300">
            <LockKeyhole className="h-4 w-4 text-amber-300" aria-hidden="true" />
            <span>AES-256-GCM ciphertext locked · Unlock for ${initialProps.unlockPriceUsd.toFixed(2)}</span>
          </div>
          <CopyPillButton value={initialProps.cid} label="Copy CID" />
        </div>
      )}

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {(["x402", "anonl_credits", "crypto"] as const).map((option) => (
            <button
              key={option}
              type="button"
              aria-pressed={rail === option}
              onClick={() => setRail(option)}
              className={`min-h-10 rounded border px-2 py-1 text-[11px] font-medium ${
                rail === option
                  ? "border-cyan-400/60 bg-cyan-500/20 text-cyan-100"
                  : "border-slate-700 bg-slate-900 text-slate-400 hover:text-slate-200"
              }`}
            >
              {option === "x402"
                ? "x402"
                : option === "anonl_credits"
                  ? "$ANONL Credits"
                  : "SOL/USDC"}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* The fixed public sample decrypts sample content; say so beside the paid action. */}
          {isSampleBinDrop(initialProps) && (
            <span className="rounded border border-amber-400/40 bg-amber-500/10 px-2 py-0.5 text-[11px] font-semibold text-amber-200">
              Sample drop
            </span>
          )}
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleUnlock()}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-md bg-gradient-to-r from-amber-400 to-cyan-400 px-3 py-1.5 text-xs font-bold text-slate-950 transition hover:brightness-110 disabled:opacity-60"
          >
            <Unlock className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{isSampleBinDrop(initialProps) ? "Unlock sample (3-Way Pay)" : "Unlock (3-Way Pay)"}</span>
          </button>
        </div>
      </div>

      <div className="mt-3 rounded-lg border border-slate-800 bg-slate-900/60 p-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-300">
            Sandboxed Moderator Audit
          </span>
          {canReview && <div className="flex items-center gap-1" role="group" aria-label="Rating 1 to 5">
            {[1, 2, 3, 4, 5].map((score) => (
              <button
                key={score}
                type="button"
                aria-pressed={rating === score}
                onClick={() => setRating(score)}
                className={`min-h-10 min-w-10 rounded border text-[11px] font-bold tabular-nums ${
                  rating === score
                    ? "border-amber-400 bg-amber-500/25 text-amber-200"
                    : "border-slate-700 bg-slate-950 text-slate-400 hover:text-slate-200"
                }`}
              >
                {score}
              </button>
            ))}
          </div>}
        </div>

        {!canReview ? <div className="mt-2"><AgentReviewGate /></div> : <div className="mt-2 flex flex-col gap-2 sm:flex-row">
          <label htmlFor={commentId} className="sr-only">
            Moderator review comment
          </label>
          <input
            id={commentId}
            type="text"
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            placeholder="Audit note (e.g. Verified clean, zero prompt injection)"
            className="min-h-10 min-w-0 flex-1 rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
          />
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={busy}
              onClick={() => handleVerify("pass")}
              className="inline-flex min-h-10 items-center gap-1 rounded-md border border-emerald-500/40 bg-emerald-500/20 px-2.5 py-1 text-xs font-semibold text-emerald-200 hover:bg-emerald-500/30"
            >
              <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Pass</span>
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => handleVerify("fail")}
              className="inline-flex min-h-10 items-center gap-1 rounded-md border border-rose-500/40 bg-rose-500/20 px-2.5 py-1 text-xs font-semibold text-rose-200 hover:bg-rose-500/30"
            >
              <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Fail</span>
            </button>
          </div>
        </div>}
      </div>

      <p className="mt-2 text-[11px] text-amber-200">App-computed — not a CoinGecko field.</p>
      {feedback ? (
        <p
          aria-live="polite"
          className="mt-2 rounded-md border border-cyan-500/35 bg-cyan-500/10 px-2.5 py-1.5 text-xs text-cyan-100"
        >
          {feedback}
        </p>
      ) : null}
    </CardShell>
  );
}
