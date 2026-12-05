"use client";

import React, { useId, useMemo, useState } from "react";
import { ArrowRightLeft, Ban, ExternalLink, Sparkles, Zap } from "lucide-react";
import type { BlinkSwapCardProps } from "@/contracts/cards";
import type { PaymentRail } from "@/contracts/rewards";
import {
  ANONL_NO_LIQUIDITY_MESSAGE,
  isAnonlSwapWithoutLiquidity,
} from "@/lib/solana/anonl-token";
import {
  CardShell,
  CoinGeckoAttributionFooter,
  CopyPillButton,
  truncateMiddle,
} from "./CardChrome";

export interface BlinkSwapCardInteractiveProps extends BlinkSwapCardProps {
  onExecuteSwap?: (
    card: BlinkSwapCardProps,
    amount: number,
    rail: PaymentRail,
  ) => Promise<unknown> | void;
  onCopyBlink?: (blinkUrl: string) => void;
}

const AMOUNT_PRESETS = [0.1, 0.5, 1, 2.5];

export function BlinkSwapCard({
  onExecuteSwap,
  onCopyBlink,
  ...props
}: BlinkSwapCardInteractiveProps) {
  const amountInputId = useId();
  const [amount, setAmount] = useState<number>(props.suggestedAmount || 0.5);
  const [rail, setRail] = useState<PaymentRail>("crypto");
  const [submitting, setSubmitting] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [txLink, setTxLink] = useState<string | null>(null);

  const scaledOutUi = useMemo(() => {
    const match = props.estimatedOutUi.match(/^([\d,.]+)\s*(.*)$/);
    if (!match) return props.estimatedOutUi;
    const baseNumeric = Number(match[1].replace(/,/g, ""));
    const suffix = match[2] || props.outputSymbol;
    if (!Number.isFinite(baseNumeric) || props.suggestedAmount <= 0) {
      return props.estimatedOutUi;
    }
    const scaled = (baseNumeric / props.suggestedAmount) * amount;
    return `${scaled.toFixed(scaled >= 10 ? 2 : 4)} ${suffix}`;
  }, [amount, props.estimatedOutUi, props.outputSymbol, props.suggestedAmount]);

  const handleExecute = async () => {
    setSubmitting(true);
    setStatusMessage(null);
    setTxLink(null);

    try {
      if (onExecuteSwap) {
        await onExecuteSwap(props, amount, rail);
        setStatusMessage(
          `Dispatched ${amount} ${props.inputSymbol} -> ${props.outputSymbol} via ${rail.replace("_", " ")}.`,
        );
        return;
      }

      const endpoint = `/api/actions/blink/${encodeURIComponent(props.cardId)}?amount=${encodeURIComponent(
        String(amount),
      )}&rail=${encodeURIComponent(rail)}`;
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          account: "AnonPrivySolanaWallet11111111111111111111111",
          amount,
          rail,
        }),
      });

      const payload = (await res.json().catch(() => ({}))) as {
        message?: string;
        transaction?: string;
        signature?: string;
        explorerUrl?: string;
        error?: string;
      };

      if (!res.ok) {
        setStatusMessage(
          payload.error ||
            `Blink endpoint returned ${res.status}. Ready for Privy wallet signing.`,
        );
      } else {
        setStatusMessage(
          payload.message ||
            `Solana Blink transaction built (${amount} ${props.inputSymbol} -> ~${scaledOutUi}).`,
        );
        if (payload.explorerUrl) {
          setTxLink(payload.explorerUrl);
        }
      }
    } catch {
      setStatusMessage(
        `Staged local Blink preview for ${amount} ${props.inputSymbol} -> ~${scaledOutUi}.`,
      );
    } finally {
      setSubmitting(false);
    }
  };

  if (isAnonlSwapWithoutLiquidity(props)) {
    // Honest state: $ANONL has no pool, so there is no quote, no Blink, and no swap button.
    return (
      <CardShell
        badge="NO LIQUIDITY YET"
        badgeTone="amber"
        title={`${props.inputSymbol} -> ${props.outputSymbol}: no liquidity pool yet`}
        subtitle={`$ANONL mint ${truncateMiddle(props.inputSymbol === "ANONL" ? props.inputMint : props.outputMint)}`}
      >
        <div
          data-testid="anonl-no-liquidity"
          className="flex items-start gap-2 rounded-lg border border-amber-500/35 bg-amber-500/10 px-3 py-2.5 text-xs text-amber-100"
        >
          <Ban className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{ANONL_NO_LIQUIDITY_MESSAGE}</span>
        </div>
        <div className="mt-3 flex justify-end">
          <CopyPillButton
            value={props.inputSymbol === "ANONL" ? props.inputMint : props.outputMint}
            label="Copy $ANONL Mint"
          />
        </div>
      </CardShell>
    );
  }

  return (
    <CardShell
      badge="SOLANA BLINK"
      badgeTone="cyan"
      title={props.title}
      subtitle={`Creator ${props.creatorHandle} · Mint ${truncateMiddle(props.outputMint)}`}
      rightSlot={
        <div className="flex flex-wrap items-center gap-1.5">
          {props.referralApplied ? (
            <span className="rounded-full border border-emerald-400/40 bg-emerald-500/15 px-2 py-0.5 text-[11px] font-semibold text-emerald-200">
              10% Referral Discount
            </span>
          ) : null}
          <span className="rounded-full border border-cyan-400/40 bg-cyan-500/15 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-cyan-200">
            {(props.feeBps / 100).toFixed(1)}% Fee Split
          </span>
        </div>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="rounded-lg border border-slate-800 bg-slate-900/75 p-2.5">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <label htmlFor={amountInputId} className="font-medium text-slate-300">
              Pay ({props.inputSymbol})
            </label>
            <div className="flex items-center gap-1">
              {AMOUNT_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setAmount(preset)}
                  className={`min-h-6 rounded px-1.5 text-[11px] font-medium tabular-nums transition ${
                    amount === preset
                      ? "bg-cyan-500/25 text-cyan-200"
                      : "bg-slate-800 text-slate-400 hover:text-slate-200"
                  }`}
                >
                  {preset}
                </button>
              ))}
            </div>
          </div>
          <input
            id={amountInputId}
            type="number"
            min="0.001"
            step="any"
            value={amount}
            onChange={(e) => setAmount(Math.max(0.001, Number(e.target.value) || 0.01))}
            className="mt-1.5 w-full rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 font-mono text-sm font-semibold tabular-nums text-white focus:border-cyan-400 focus:outline-none"
          />
        </div>

        <div className="flex flex-col justify-between rounded-lg border border-slate-800 bg-slate-900/75 p-2.5">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Estimated Out ({props.outputSymbol})</span>
            <span className="tabular-nums text-slate-300">
              Impact {props.priceImpactPct.toFixed(2)}%
            </span>
          </div>
          <div className="mt-1.5 flex items-center gap-2 font-mono text-base font-bold tabular-nums text-emerald-300">
            <ArrowRightLeft className="h-4 w-4 text-cyan-400" aria-hidden="true" />
            <span>{scaledOutUi}</span>
          </div>
        </div>
      </div>

      <div className="mt-3 rounded-lg border border-slate-800/90 bg-slate-900/50 px-3 py-2 text-xs text-slate-300">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-medium text-slate-200">
            Jupiter v2 Fee Split ({(props.feeBps / 100).toFixed(2)}%)
          </span>
          <span className="font-mono text-[11px] tabular-nums text-cyan-200">
            {(props.protocolBps / 100).toFixed(2)}% Protocol /{" "}
            {(props.creatorBps / 100).toFixed(2)}% Creator /{" "}
            {(props.alphaBps / 100).toFixed(2)}% Alpha Context
          </span>
        </div>
      </div>

      {props.contextSources.length > 0 ? (
        <div className="mt-3">
          <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-violet-300">
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Cited Alpha Contributors ({props.contextSources.length})</span>
          </div>
          <ul className="flex flex-wrap gap-1.5">
            {props.contextSources.map((src) => (
              <li
                key={src.messageId}
                className="inline-flex items-center gap-1.5 rounded-md border border-violet-500/35 bg-violet-500/10 px-2 py-1 text-[11px] text-violet-100"
              >
                <span className="font-semibold">
                  {src.authorHandle || src.authorAnonId}
                </span>
                <span className="rounded bg-violet-950/80 px-1 py-0.5 text-[10px] uppercase text-violet-300">
                  {src.sourceType}
                </span>
                <span className="font-mono tabular-nums text-violet-200">
                  {Math.round(src.weight * 100)}%
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {(["crypto", "x402", "anonl_credits"] as const).map((option) => (
            <button
              key={option}
              type="button"
              aria-pressed={rail === option}
              onClick={() => setRail(option)}
              className={`min-h-7 rounded-md border px-2 py-1 text-[11px] font-medium transition ${
                rail === option
                  ? "border-cyan-400/60 bg-cyan-500/20 text-cyan-100"
                  : "border-slate-700 bg-slate-900 text-slate-400 hover:text-slate-200"
              }`}
            >
              {option === "crypto"
                ? "Crypto (SOL/USDC)"
                : option === "x402"
                  ? "x402 SVM"
                  : "$ANONL Credits"}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <CopyPillButton
            value={props.blinkUrl}
            label="Copy Blink URL"
            onCopy={() => onCopyBlink?.(props.blinkUrl)}
          />
          <button
            type="button"
            disabled={submitting}
            onClick={handleExecute}
            className="inline-flex min-h-8 items-center gap-1.5 rounded-md bg-gradient-to-r from-cyan-500 to-emerald-500 px-3 py-1.5 text-xs font-bold text-slate-950 shadow transition hover:brightness-110 disabled:opacity-60"
          >
            <Zap className="h-3.5 w-3.5" aria-hidden="true" />
            <span>
              {submitting ? "Building Blink…" : "Swap via Privy / 3-Way Pay"}
            </span>
          </button>
        </div>
      </div>

      {statusMessage ? (
        <div
          aria-live="polite"
          className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-md border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-1.5 text-xs text-emerald-200"
        >
          <span>{statusMessage}</span>
          {txLink ? (
            <a
              href={txLink}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 underline"
            >
              <span>Solana Explorer</span>
              <ExternalLink className="h-3 w-3" aria-hidden="true" />
            </a>
          ) : null}
        </div>
      ) : null}

      <CoinGeckoAttributionFooter disclaimer="App-computed — not a CoinGecko field." />
    </CardShell>
  );
}
