"use client";

import React from "react";
import { CheckCircle2, ExternalLink, FlaskConical, ReceiptText } from "lucide-react";
import type { TradeRecapCardProps } from "@/contracts/cards";
import {
  ILLUSTRATIVE_SAMPLE_LABEL,
  isIllustrativeTradeRecap,
  tradeRecapExplorerUrl,
} from "@/lib/ai/sample-labels";
import {
  CardShell,
  CoinGeckoAttributionFooter,
  CopyPillButton,
  NoCoinGeckoFooter,
  formatUsd,
  truncateMiddle,
} from "./CardChrome";

export function TradeRecapCard(props: TradeRecapCardProps) {
  const hasPnl = typeof props.realizedPnlUsd === "number";
  const pnlPositive = (props.realizedPnlUsd ?? 0) >= 0;
  const illustrative = isIllustrativeTradeRecap(props);
  const explorerUrl = tradeRecapExplorerUrl(props);

  return (
    <CardShell
      badge={illustrative ? "TRADE RECAP · SAMPLE" : "TRADE RECAP"}
      badgeTone={illustrative ? "amber" : "emerald"}
      title={illustrative ? `${props.pair} (illustrative)` : `${props.pair} Executed`}
      subtitle={
        illustrative
          ? `Trader ${props.traderHandle} · Not an executed transaction`
          : `Trader ${props.traderHandle} · Tx ${truncateMiddle(props.txSignature, 8, 6)}`
      }
      rightSlot={
        illustrative ? (
          <span
            data-testid="illustrative-sample-badge"
            className="inline-flex items-center gap-1 rounded-full border border-amber-400/50 bg-amber-500/15 px-2.5 py-0.5 text-xs font-bold text-amber-200"
          >
            <FlaskConical className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{ILLUSTRATIVE_SAMPLE_LABEL}</span>
          </span>
        ) : hasPnl ? (
          <span
            className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-bold tabular-nums ${
              pnlPositive
                ? "border-emerald-400/40 bg-emerald-500/15 text-emerald-300"
                : "border-rose-400/40 bg-rose-500/15 text-rose-300"
            }`}
          >
            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>
              PnL {pnlPositive ? "+" : ""}
              {formatUsd(props.realizedPnlUsd)}
            </span>
          </span>
        ) : null
      }
    >
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-900/75 px-3 py-2.5">
        <div>
          <p className="text-[11px] uppercase tracking-wider text-slate-400">
            {illustrative ? "Example swap" : "Swapped"}
          </p>
          <p className="font-mono text-sm font-semibold text-slate-100">
            {props.inAmountUi}{" "}
            <span className="text-cyan-400" aria-hidden="true">
              →
            </span>{" "}
            <span className="text-emerald-300">{props.outAmountUi}</span>
          </p>
        </div>
        <div className="text-right">
          <p className="text-[11px] uppercase tracking-wider text-slate-400">
            {illustrative ? "Example fee" : "Total Fee Paid"}
          </p>
          <p className="font-mono text-sm font-bold tabular-nums text-white">
            {formatUsd(props.feePaidUsd)}
          </p>
        </div>
      </div>

      <div className="mt-3">
        <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-300">
          <ReceiptText className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
          <span>{illustrative ? "Example fee distribution" : "Fee Distribution Receipt"}</span>
        </div>
        <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <div className="rounded-md border border-slate-800 bg-slate-900/60 px-2.5 py-2">
            <dt className="text-[11px] text-slate-400">Protocol</dt>
            <dd className="mt-0.5 font-mono text-xs font-semibold tabular-nums text-slate-100">
              {formatUsd(props.protocolEarnedUsd)}
            </dd>
          </div>
          <div className="rounded-md border border-slate-800 bg-slate-900/60 px-2.5 py-2">
            <dt className="text-[11px] text-slate-400">Creator</dt>
            <dd className="mt-0.5 font-mono text-xs font-semibold tabular-nums text-cyan-200">
              {formatUsd(props.creatorEarnedUsd)}
            </dd>
          </div>
          <div className="rounded-md border border-slate-800 bg-slate-900/60 px-2.5 py-2">
            <dt className="text-[11px] text-slate-400">Alpha Context</dt>
            <dd className="mt-0.5 font-mono text-xs font-semibold tabular-nums text-violet-200">
              {formatUsd(props.alphaContributorsEarnedUsd)}
            </dd>
          </div>
          <div className="rounded-md border border-slate-800 bg-slate-900/60 px-2.5 py-2">
            <dt className="text-[11px] text-slate-400">Referrer</dt>
            <dd className="mt-0.5 font-mono text-xs font-semibold tabular-nums text-emerald-200">
              {formatUsd(props.referrerEarnedUsd)}
            </dd>
          </div>
        </dl>
      </div>

      {illustrative ? (
        <p className="mt-3 rounded-md border border-amber-500/30 bg-amber-500/10 px-2.5 py-2 text-xs text-amber-100">
          {ILLUSTRATIVE_SAMPLE_LABEL}: a fixed example of how a swap fee splits. No transaction was
          executed, so there is no signature or explorer link.
        </p>
      ) : null}

      {explorerUrl ? (
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/80 pt-2.5">
        <CopyPillButton value={props.txSignature} label="Copy Signature" />
        <a
          href={explorerUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-10 items-center gap-1.5 rounded-md border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1 text-xs font-semibold text-emerald-200 transition hover:bg-emerald-500/25"
        >
          <span>View on Solana Explorer</span>
          <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
        </a>
      </div>
      ) : null}

      {/* The illustrative example is fixed figures (SOL at a saved Jupiter price): no CoinGecko data to credit. */}
      {illustrative ? (
        <NoCoinGeckoFooter note="No CoinGecko data on this card" disclaimer="App-computed — not a CoinGecko field." />
      ) : (
        <CoinGeckoAttributionFooter disclaimer="App-computed — not a CoinGecko field." />
      )}
    </CardShell>
  );
}
