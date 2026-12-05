"use client";

import React, { useId, useState } from "react";
import { Lock, Send, ShieldCheck, Sparkles } from "lucide-react";
import type { ConfidentialVaultCardProps } from "@/contracts/cards";
import { CardShell, truncateMiddle } from "./CardChrome";

export interface ConfidentialVaultCardInteractiveProps
  extends ConfidentialVaultCardProps {
  onVaultAction?: (
    action: "deposit" | "apply_pending" | "claim_rewards" | "confidential_transfer",
    payload: Record<string, unknown>,
  ) => Promise<unknown> | void;
}

export function ConfidentialVaultCard({
  onVaultAction,
  ...initialProps
}: ConfidentialVaultCardInteractiveProps) {
  const amountId = useId();
  const recipientId = useId();
  const vault = initialProps;
  const [amountUi, setAmountUi] = useState("25000000");
  const [recipient, setRecipient] = useState("");
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const runAction = async (
    action: "deposit" | "apply_pending" | "claim_rewards" | "confidential_transfer",
  ) => {
    setBusyAction(action);
    setFeedback(null);


    try {
      if (onVaultAction) {
        await onVaultAction(action, {
          mint: vault.mint,
          amountBaseUnits: amountUi,
          recipient,
        });
        setFeedback("Review the operation in the confidential vault.");
      } else {
        setFeedback("Open Shielded Vault to review this operation.");
      }
    } catch {
      setFeedback("Could not open the vault. Try again.");
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <CardShell
      badge="TOKEN-2022 CT"
      badgeTone="violet"
      title={`Confidential Vault ($${vault.symbol})`}
      subtitle={`Mint ${truncateMiddle(vault.mint)} · ${vault.note}`}
      rightSlot={
        <span className="inline-flex items-center gap-1 rounded-full border border-violet-400/40 bg-violet-500/15 px-2.5 py-0.5 text-xs font-semibold text-violet-200">
          <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
          <span>ElGamal Shielded</span>
        </span>
      }
    >
      <div className="grid gap-2.5 sm:grid-cols-2">
        <div className="rounded-lg border border-slate-800 bg-slate-900/75 p-2.5">
          <p className="text-[11px] uppercase tracking-wider text-slate-400">
            Public Balance
          </p>
          <p className="mt-1 font-mono text-base font-bold tabular-nums text-white">
            {vault.publicBalanceUi.toLocaleString("en-US")} ${vault.symbol}
          </p>
        </div>
        <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-2.5">
          <p className="text-[11px] uppercase tracking-wider text-emerald-300">
            Claimable Shielded Rewards
          </p>
          <p className="mt-1 font-mono text-base font-bold tabular-nums text-emerald-200">
            {vault.claimableRewardUi.toLocaleString("en-US")} ${vault.symbol}
          </p>
        </div>
      </div>

      <div className="mt-2.5 grid gap-2 sm:grid-cols-2">
        <div className="rounded-md border border-slate-800 bg-slate-900/60 px-2.5 py-2">
          <div className="flex items-center gap-1 text-[11px] text-slate-400">
            <Lock className="h-3 w-3 text-amber-300" aria-hidden="true" />
            <span>Pending Ciphertext</span>
          </div>
          <p className="mt-0.5 truncate font-mono text-xs text-amber-200">
            {vault.pendingCiphertextPreview}
          </p>
        </div>
        <div className="rounded-md border border-slate-800 bg-slate-900/60 px-2.5 py-2">
          <div className="flex items-center gap-1 text-[11px] text-slate-400">
            <Lock className="h-3 w-3 text-cyan-300" aria-hidden="true" />
            <span>Available Ciphertext</span>
          </div>
          <p className="mt-0.5 truncate font-mono text-xs text-cyan-200">
            {vault.availableCiphertextPreview}
          </p>
        </div>
      </div>

      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        <div>
          <label htmlFor={amountId} className="block text-[11px] text-slate-400">
            Amount (base units)
          </label>
          <input
            id={amountId}
            type="number"
            min="1"
            step="1"
            value={amountUi}
            onChange={(e) => setAmountUi(e.target.value)}
            className="mt-1 min-h-10 w-full rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1.5 font-mono text-xs text-white focus:border-violet-400 focus:outline-none"
          />
        </div>
        <div>
          <label htmlFor={recipientId} className="block text-[11px] text-slate-400">
            Recipient wallet
          </label>
          <input
            id={recipientId}
            type="text"
            value={recipient}
            onChange={(e) => setRecipient(e.target.value)}
            className="mt-1 min-h-10 w-full rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1.5 font-mono text-xs text-white focus:border-violet-400 focus:outline-none"
          />
        </div>
      </div>

      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          disabled={busyAction !== null}
          onClick={() => runAction("deposit")}
          className="min-h-10 rounded-md border border-cyan-500/40 bg-cyan-500/15 px-3 py-1.5 text-xs font-semibold text-cyan-200 transition hover:bg-cyan-500/25 disabled:opacity-60"
        >
          {busyAction === "deposit" ? "Depositing…" : "Deposit"}
        </button>
        <button
          type="button"
          disabled={busyAction !== null}
          onClick={() => runAction("apply_pending")}
          className="min-h-10 rounded-md border border-amber-500/40 bg-amber-500/15 px-3 py-1.5 text-xs font-semibold text-amber-200 transition hover:bg-amber-500/25 disabled:opacity-60"
        >
          {busyAction === "apply_pending" ? "Applying…" : "Apply Pending"}
        </button>
        <button
          type="button"
          disabled={busyAction !== null}
          onClick={() => runAction("claim_rewards")}
          className="inline-flex min-h-10 items-center gap-1 rounded-md border border-emerald-500/40 bg-emerald-500/20 px-3 py-1.5 text-xs font-semibold text-emerald-100 transition hover:bg-emerald-500/30 disabled:opacity-60"
        >
          <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{busyAction === "claim_rewards" ? "Claiming…" : "Claim Shielded"}</span>
        </button>
        <button
          type="button"
          disabled={busyAction !== null}
          onClick={() => runAction("confidential_transfer")}
          className="inline-flex min-h-10 items-center gap-1 rounded-md border border-violet-500/40 bg-violet-500/20 px-3 py-1.5 text-xs font-semibold text-violet-100 transition hover:bg-violet-500/30 disabled:opacity-60"
        >
          <Send className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{busyAction === "confidential_transfer" ? "Sending…" : "Anon Tip"}</span>
        </button>
      </div>

      {feedback ? (
        <p
          aria-live="polite"
          className="mt-2.5 rounded-md border border-violet-500/35 bg-violet-500/10 px-2.5 py-1.5 text-xs text-violet-100"
        >
          {feedback}
        </p>
      ) : null}
    </CardShell>
  );
}
