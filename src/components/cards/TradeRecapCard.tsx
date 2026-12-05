"use client";

import React from "react";
import { CheckCircle2, ExternalLink, ReceiptText } from "lucide-react";
import type { TradeRecapCardProps } from "@/contracts/cards";
import {
  CardShell,
  CoinGeckoAttributionFooter,
  CopyPillButton,
  formatUsd,
  truncateMiddle,
} from "./CardChrome";

export function TradeRecapCard(props: TradeRecapCardProps) {
  const hasSignature = /^[1-9A-HJ-NP-Za-km-z]{64,88}$/.test(props.txSignature);
  const hasPnl = typeof props.realizedPnlUsd === "number";
  const pnlPositive = (props.realizedPnlUsd ?? 0) >= 0;

  return (
    <CardShell
      badge="TRADE RECAP"
      badgeTone="emerald"
      title={`${props.pair} ${hasSignature ? "Executed" : "Sample Recap"}`}
      subtitle={hasSignature ? `Trader ${props.traderHandle} · Tx ${truncateMiddle(props.txSignature, 8, 6)}` : "Illustrative swap and fee distribution"}
      rightSlot={
        hasPnl ? (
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
            Swapped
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
            Total Fee Paid
          </p>
          <p className="font-mono text-sm font-bold tabular-nums text-white">
            {formatUsd(props.feePaidUsd)}
          </p>
        </div>
      </div>

      <div className="mt-3">
        <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-300">
          <ReceiptText className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
          <span>Fee Distribution Receipt</span>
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

      {hasSignature && <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/80 pt-2.5">
        <CopyPillButton value={props.txSignature} label="Copy Signature" />
        <a
          href={props.explorerUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-7 items-center gap-1.5 rounded-md border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1 text-xs font-semibold text-emerald-200 transition hover:bg-emerald-500/25"
        >
          <span>View on Solana Explorer</span>
          <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
        </a>
      </div>}

      <CoinGeckoAttributionFooter disclaimer="App-computed — not a CoinGecko field." />
    </CardShell>
  );
}
