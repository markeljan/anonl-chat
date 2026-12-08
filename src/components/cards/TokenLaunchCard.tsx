"use client";

import React, { useId, useState } from "react";
import { Rocket, Zap } from "lucide-react";
import type { TokenLaunchCardProps } from "@/contracts/cards";
import {
  CardShell,
  CoinGeckoAttributionFooter,
  CopyPillButton,
  formatUsd,
  truncateMiddle,
} from "./CardChrome";
import { LAUNCH_CREDIT_SCOPE } from "@/lib/launchpad/attribution";
import { estimateLaunchBuyUsd, launchBuyUnpricedReason } from "@/lib/launchpad/buy-preview";

/** What the launch card's CoinGecko credit covers: only the saved quote price under the curve math. */
export const TOKEN_LAUNCH_CREDIT_SCOPE = LAUNCH_CREDIT_SCOPE;

export interface TokenLaunchCardInteractiveProps extends TokenLaunchCardProps {
  onBuyLaunch?: (launch: TokenLaunchCardProps, amount: number) => Promise<unknown> | void;
}

const BUY_PRESETS = [0.1, 0.5, 1];

/**
 * Why the buy preview is off. `blinkUrl` is empty only when the server found no saved launch plan for
 * the symbol (fetchTokenLaunchProps in src/lib/ai/data-sources.ts) and drew an illustrative card instead.
 */
export function unlistedLaunchReason(symbol: string): string {
  return `No saved launch plan was found for $${symbol}, so there is no buy flow to preview; open Launchpad → Launch Feed for the saved plans, or send /launch CRCLGAP.`;
}

export function TokenLaunchCard({
  onBuyLaunch,
  ...props
}: TokenLaunchCardInteractiveProps) {
  const [buyAmount, setBuyAmount] = useState<number>(0.5);
  const [buying, setBuying] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const reasonId = useId();

  const clampedPct = Math.min(100, Math.max(0, props.bondingCurveProgressPct));

  const listed = Boolean(props.blinkUrl);
  // Dollar value of the chosen amount at the saved quote price; null when the app has no price for the pair.
  const estimate = estimateLaunchBuyUsd(props.quoteAsset, buyAmount);
  const disabledReason = !listed
    ? unlistedLaunchReason(props.symbol)
    : !estimate
      ? launchBuyUnpricedReason(props.quoteAsset)
      : null;

  const handleBuy = async () => {
    if (!estimate) return;
    setBuying(true);
    setFeedback(null);
    try {
      if (onBuyLaunch) {
        await onBuyLaunch(props, buyAmount);
        setFeedback(`Opened the payment preview for ${estimate.amountLabel} of $${props.symbol}. Nothing was bought.`);
        return;
      }
      // No pay dialog on this surface: state the estimate and send nothing anywhere.
      setFeedback(`Preview only: ${estimate.derivation} at the saved quote price for $${props.symbol}. Nothing was bought or sent.`);
    } finally {
      setBuying(false);
    }
  };

  return (
    <CardShell
      badge="TOKEN LAUNCH PREVIEW"
      badgeTone="emerald"
      title={`${props.name} ($${props.symbol})`}
      subtitle={`Creator ${props.creatorHandle} · Mint ${truncateMiddle(props.mintAddress)}`}
      rightSlot={
        <div className="flex items-center gap-1.5">
          <span className="rounded-full border border-cyan-400/40 bg-cyan-500/15 px-2 py-0.5 text-xs font-semibold text-cyan-200">
            Paired: {props.quoteAsset}
          </span>
          {/* Launches do not trade: the curve figure is an illustrative example, not a market cap. */}
          <span
            className="rounded-full border border-emerald-400/40 bg-emerald-500/15 px-2 py-0.5 font-mono text-xs font-bold tabular-nums text-emerald-200"
            title="Illustrative bonding-curve virtual market cap, not a market value"
          >
            Curve example {formatUsd(props.virtualMarketCapUsd, true)}
          </span>
        </div>
      }
    >
      <div className="rounded-lg border border-slate-800 bg-slate-900/75 p-3">
        <div className="mb-1.5 flex items-center justify-between text-xs">
          <span className="inline-flex items-center gap-1.5 font-semibold text-slate-200">
            <Rocket className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
            <span>Bonding Curve Graduation</span>
          </span>
          <span className="font-mono font-bold tabular-nums text-emerald-300">
            {clampedPct.toFixed(1)}%
          </span>
        </div>
        <div
          role="progressbar"
          aria-label="Bonding curve graduation progress"
          aria-valuenow={Math.round(clampedPct)}
          aria-valuemin={0}
          aria-valuemax={100}
          className="h-2.5 w-full overflow-hidden rounded-full bg-slate-800"
        >
          <div
            className="h-full rounded-full bg-gradient-to-r from-cyan-400 to-emerald-400 transition-all"
            style={{ width: `${clampedPct}%` }}
          />
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          {/* Amount presets only do something when there is a buy preview to open. */}
          {!disabledReason && BUY_PRESETS.map((preset) => (
            <button
              key={preset}
              type="button"
              aria-pressed={buyAmount === preset}
              onClick={() => setBuyAmount(preset)}
              className={`min-h-10 rounded-md border px-2.5 py-1 font-mono text-xs font-semibold tabular-nums transition ${
                buyAmount === preset
                  ? "border-emerald-400/60 bg-emerald-500/20 text-emerald-200"
                  : "border-slate-700 bg-slate-900 text-slate-400 hover:text-slate-200"
              }`}
            >
              {preset} {props.quoteAsset}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded border border-amber-400/40 bg-amber-500/10 px-2 py-0.5 text-[11px] font-semibold text-amber-200">
            Sample launch · preview
          </span>
          {props.blinkUrl && <CopyPillButton absoluteUrl value={props.blinkUrl} label="Copy Blink" />}
          <button
            type="button"
            disabled={buying || Boolean(disabledReason)}
            aria-describedby={disabledReason ? reasonId : undefined}
            onClick={handleBuy}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-md bg-gradient-to-r from-emerald-400 to-cyan-400 px-3 py-1.5 text-xs font-bold text-slate-950 transition hover:brightness-110 disabled:opacity-60"
          >
            <Zap className="h-3.5 w-3.5" aria-hidden="true" />
            <span>
              {!listed ? "Unlisted launch preview" : !estimate ? "Buy preview unavailable" : buying ? "Opening…" : `Preview buy flow · ${buyAmount} ${props.quoteAsset}`}
            </span>
          </button>
        </div>
      </div>

      {disabledReason ? (
        <p id={reasonId} data-testid="launch-buy-disabled-reason" className="mt-2 text-xs text-slate-300">
          {disabledReason}
        </p>
      ) : estimate ? (
        <p data-testid="launch-buy-estimate" className="mt-2 text-xs text-slate-300">
          {/* The card footer under this line carries the CoinGecko credit and the app-computed disclaimer. */}
          Estimated value: {estimate.derivation} at the saved 2026-12-05 quote price.
        </p>
      ) : null}

      {feedback ? (
        <p
          aria-live="polite"
          className="mt-2.5 rounded-md border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-1.5 text-xs text-emerald-200"
        >
          {feedback}
        </p>
      ) : null}

      {/* The curve figure is the app's bonding-curve math (src/lib/launchpad/bonding-curve.ts) over a
          fixed quote price saved from CoinGecko on 2026-12-05: credit that input, say it is saved. */}
      <CoinGeckoAttributionFooter scope={TOKEN_LAUNCH_CREDIT_SCOPE} disclaimer="App-computed — not a CoinGecko field." />
    </CardShell>
  );
}
