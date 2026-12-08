"use client";

import React, { useEffect, useId, useState } from "react";
import { ArrowRightLeft, Ban, Sparkles, Zap } from "lucide-react";
import {
  blinkDisplayedSymbol,
  isExecutableSolanaMint,
  isTrackedRwaTicker,
  swapCardIsActionable,
} from "@/lib/ai/swap-assets";
import { readBlinkOutput } from "@/lib/ai/blink-quote";
import { useSeedLiveQuote } from "./useSeedLiveQuote";
import type { BlinkSwapCardProps } from "@/contracts/cards";
import type { SeededCardFreshness } from "@/lib/ai/seeded-card-label";
import type { PaymentRail } from "@/contracts/rewards";
import {
  ANONL_NO_LIQUIDITY_MESSAGE,
  isAnonlSwapWithoutLiquidity,
} from "@/lib/solana/anonl-token";
import {
  CardShell,
  CoinGeckoAttributionFooter,
  CopyPillButton,
  NoCoinGeckoFooter,
  truncateMiddle,
} from "./CardChrome";

/**
 * What on a shareable swap card is CoinGecko data. The quote never is (Jupiter or a saved Jupiter
 * sample); a cited source tagged "coingecko" is, and so is an RWA leg's mint (picked from live
 * CoinGecko RWA data, see pickTopSolanaIssuerToken). Null when nothing on the card is.
 */
export function swapCoinGeckoCreditScope(
  card: Pick<BlinkSwapCardProps, "contextSources" | "inputSymbol" | "outputSymbol">,
): string | null {
  const context = card.contextSources.some((src) => src.sourceType === "coingecko");
  const rwaMint = isTrackedRwaTicker(card.inputSymbol) || isTrackedRwaTicker(card.outputSymbol);
  if (context && rwaMint) return "Cited context and RWA token mint";
  if (context) return "Cited context";
  if (rwaMint) return "RWA token mint";
  return null;
}

export const SWAP_NO_COINGECKO_NOTE = "No CoinGecko data on this card";

export interface BlinkSwapCardInteractiveProps extends BlinkSwapCardProps {
  onExecuteSwap?: (
    card: BlinkSwapCardProps,
    amount: number,
    rail: PaymentRail,
  ) => Promise<unknown> | void;
  onCopyBlink?: (blinkUrl: string) => void;
  /** Set only on a room's seeded card: reports whether it holds a live Jupiter quote. */
  onSeededFreshness?: (patch: Partial<SeededCardFreshness>) => void;
}

const AMOUNT_PRESETS = [0.1, 0.5, 1, 2.5];
// Jupiter's Metis quote returns a fraction. Percent formatting scales it once.
const jupiterImpact = new Intl.NumberFormat("en-US", { style: "percent", maximumSignificantDigits: 3 });

export function BlinkSwapCard({
  onExecuteSwap,
  onCopyBlink,
  onSeededFreshness,
  ...cardProps
}: BlinkSwapCardInteractiveProps) {
  // The seeded sample card switches to a live Jupiter quote when the server can get one.
  const props = useSeedLiveQuote(cardProps);
  // At the card's own amount: a visitor-scaled estimate still comes from that live quote.
  const holdsLiveQuote = readBlinkOutput(props).origin === "jupiter_live";
  useEffect(() => {
    onSeededFreshness?.({ jupiterQuote: holdsLiveQuote });
  }, [onSeededFreshness, holdsLiveQuote]);
  const amountInputId = useId();
  const [amountText, setAmountText] = useState(String(props.suggestedAmount));
  const amount = Number(amountText);
  const validAmount = Number.isFinite(amount) && amount >= 0.001;
  const [rail, setRail] = useState<PaymentRail>("crypto");
  const [submitting, setSubmitting] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const shareable = swapCardIsActionable(props);
  const creditScope = swapCoinGeckoCreditScope(props);

  const estimate = readBlinkOutput(props, amount);
  const paySymbol = blinkDisplayedSymbol(props.title, "input", props.inputSymbol);
  const outSymbol = blinkDisplayedSymbol(props.title, "output", props.outputSymbol);

  const handleExecute = async () => {
    if (!onExecuteSwap || !shareable || !validAmount) return;
    setSubmitting(true);
    try {
      await onExecuteSwap(props, amount, rail);
      setStatusMessage(`Opened payment options for ${amount} ${paySymbol} via ${rail.replace("_", " ")}.`);
    } catch {
      setStatusMessage("Could not open payment options. Try again.");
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

  if (!shareable) {
    const rwaPair = isTrackedRwaTicker(props.inputSymbol) || isTrackedRwaTicker(props.outputSymbol);
    const unregisteredMint =
      rwaPair &&
      isExecutableSolanaMint(props.inputMint) &&
      isExecutableSolanaMint(props.outputMint);
    if (rwaPair) {
      return (
        <CardShell badge="SWAP PREVIEW" badgeTone="amber" title="Swap details unavailable">
          {unregisteredMint ? (
            <p className="text-sm text-amber-100">Indicative estimate · source unknown, not a quote</p>
          ) : (
            <>
              <p className="text-sm text-amber-100">
                Preview only · No route available for {props.inputSymbol} to {props.outputSymbol}.
              </p>
              <p className="mt-2 text-xs text-slate-300">
                CoinGecko has no live Solana-minted issuer token for this pair, or the upstream is
                unavailable. No made-up mint is used.
              </p>
              <CoinGeckoAttributionFooter attribution="Data by CoinGecko API" />
            </>
          )}
        </CardShell>
      );
    }
    return (
      <CardShell badge="SWAP PREVIEW" badgeTone="amber" title={props.title}>
        <p className="text-sm text-amber-100">
          Preview only · No route available for {props.inputSymbol} to {props.outputSymbol}.
        </p>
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
          <div className="flex flex-wrap items-center justify-between gap-1 text-xs text-slate-400">
            <label htmlFor={amountInputId} className="font-medium text-slate-300">
              Pay ({paySymbol})
            </label>
            <div className="flex items-center gap-1">
              {AMOUNT_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  aria-pressed={amount === preset}
                  onClick={() => setAmountText(String(preset))}
                  className={`min-h-10 min-w-10 rounded px-1.5 text-[11px] font-medium tabular-nums transition ${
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
            value={amountText}
            aria-invalid={!validAmount}
            onChange={(e) => setAmountText(e.target.value)}
            className="mt-1.5 min-h-10 w-full rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 font-mono text-sm font-semibold tabular-nums text-white focus:border-cyan-400 focus:outline-none"
          />
        </div>

        <div className="flex flex-col justify-between rounded-lg border border-slate-800 bg-slate-900/75 p-2.5">
          <div className="flex items-center justify-between text-xs text-slate-400 max-lg:flex-wrap max-lg:gap-x-2">
            <span className="max-lg:whitespace-nowrap">Estimated Out ({outSymbol})</span>
            {estimate.showImpact && <span className="tabular-nums text-slate-300">
              Jupiter price impact {jupiterImpact.format(props.priceImpactPct)}
            </span>}
          </div>
          <div className="mt-1.5 flex items-center gap-2 font-mono text-base font-bold tabular-nums text-emerald-300">
            <ArrowRightLeft className="h-4 w-4 text-cyan-400" aria-hidden="true" />
            <span>{validAmount ? estimate.output : "—"}</span>
          </div>
          <p data-testid="blink-quote-source" className="mt-1 text-xs leading-snug text-slate-300" title={estimate.label}>{estimate.label}</p>
          <span
            data-testid="blink-quote-origin"
            className={`mt-1.5 inline-flex w-fit max-w-full rounded border px-1.5 py-0.5 text-[10px] font-semibold leading-snug ${
              estimate.origin === "jupiter_live" || estimate.origin === "jupiter_scaled"
                ? "border-cyan-400/40 bg-cyan-500/10 text-cyan-100"
                : "border-amber-400/50 bg-amber-500/15 text-amber-100"
            }`}
          >
            {estimate.originLabel}
          </span>
          {estimate.scaledFromJupiter &&
            <p className="text-xs text-slate-400">Scaled locally from the original Jupiter quote.</p>}
        </div>
      </div>

      <div className="mt-3 rounded-lg border border-slate-800/90 bg-slate-900/50 px-3 py-2 text-xs text-slate-300">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-medium text-slate-200">
            Blink fee split ({(props.feeBps / 100).toFixed(2)}%)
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
              className={`min-h-10 rounded-md border px-2 py-1 text-[11px] font-medium transition ${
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
            absoluteUrl
            label="Copy Blink URL"
            onCopy={() => onCopyBlink?.(props.blinkUrl)}
          />
          <button
            type="button"
            disabled={submitting || !validAmount || !shareable || !onExecuteSwap}
            onClick={handleExecute}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-md bg-gradient-to-r from-cyan-500 to-emerald-500 px-3 py-1.5 text-xs font-bold text-slate-950 shadow transition hover:brightness-110 disabled:opacity-60"
          >
            <Zap className="h-3.5 w-3.5" aria-hidden="true" />
            <span>
              {submitting ? "Opening options…" : "Review swap options"}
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
        </div>
      ) : null}

      {/* The CoinGecko credit names what it covers, so it cannot be read as crediting the Jupiter quote. */}
      {creditScope ? (
        <CoinGeckoAttributionFooter scope={creditScope} disclaimer="App-computed — not a CoinGecko field." />
      ) : (
        <NoCoinGeckoFooter note={SWAP_NO_COINGECKO_NOTE} disclaimer="App-computed — not a CoinGecko field." />
      )}
    </CardShell>
  );
}
