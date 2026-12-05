"use client";

import React, { useState } from "react";
import { Building2, Clock3 } from "lucide-react";
import type { RwaBreakdownCardProps } from "@/contracts/cards";
import { rwaSnapshotCard } from "@/lib/ai/rwa-card";
import { RWA_TRACKED_ASSETS, type RwaAnalyticsSnapshot } from "@/contracts/coingecko";
import {
  CardShell,
  CoinGeckoAttributionFooter,
  formatSignedPct,
  formatUsd,
} from "./CardChrome";

export interface RwaBreakdownCardInteractiveProps extends RwaBreakdownCardProps {
  onSwitchAsset?: (assetId: string) => void;
}

export function RwaBreakdownCard({
  onSwitchAsset,
  ...initialProps
}: RwaBreakdownCardInteractiveProps) {
  const [state, setState] = useState<RwaBreakdownCardProps>(initialProps);
  const [failure, setFailure] = useState("");
  const [loadingId, setLoadingId] = useState<string | null>(null);

  const handleSelectAsset = async (assetId: string) => {
    if (assetId === state.assetId) return;
    onSwitchAsset?.(assetId);
    setLoadingId(assetId);

    setFailure("");
    try {
      const res = await fetch(`/api/rwa/${encodeURIComponent(assetId)}`);
      if (!res.ok) throw new Error();
      const data: RwaAnalyticsSnapshot = await res.json();
      setState(rwaSnapshotCard(data));
    } catch {
      setFailure("Could not load this asset. Try again.");
    } finally {
      setLoadingId(null);
    }
  };

  const changePositive = (state.change24hPct ?? 0) >= 0;

  return (
    <CardShell
      badge="TOKENIZED RWA"
      badgeTone="amber"
      title={`${state.name} (${state.symbol})`}
      subtitle={`${state.issuerCount} issuers · ${state.solanaIssuerCount} live on Solana`}
      rightSlot={
        <div className="flex items-center gap-2">
          <span className="font-mono text-base font-bold tabular-nums text-white">
            {formatUsd(state.priceUsd)}
          </span>
          <span
            className={`rounded-full border px-2 py-0.5 text-xs font-semibold tabular-nums ${
              changePositive
                ? "border-emerald-400/40 bg-emerald-500/15 text-emerald-300"
                : "border-rose-400/40 bg-rose-500/15 text-rose-300"
            }`}
          >
            {formatSignedPct(state.change24hPct)}
          </span>
        </div>
      }
    >
      <div
        role="tablist"
        aria-label="Tracked RWA assets"
        className="mb-3 flex flex-wrap items-center gap-1.5"
      >
        {RWA_TRACKED_ASSETS.map((asset) => {
          const selected = state.assetId === asset.id;
          return (
            <button
              key={asset.id}
              type="button"
              role="tab"
              aria-selected={selected}
              disabled={loadingId !== null}
              onClick={() => handleSelectAsset(asset.id)}
              className={`min-h-7 rounded-md border px-2 py-1 text-[11px] font-semibold transition ${
                selected
                  ? "border-amber-400/60 border-b-2 bg-amber-500/20 text-amber-100"
                  : "border-slate-800 bg-slate-900 text-slate-400 hover:text-slate-200"
              }`}
            >
              {loadingId === asset.id ? `${asset.ticker}…` : asset.ticker}
            </button>
          );
        })}
      </div>

      <div className="mb-3 grid grid-cols-3 gap-2">
        <div className="rounded-lg border border-slate-800 bg-slate-900/70 px-2.5 py-2">
          <p className="text-[11px] text-slate-400">Tokenized Mcap</p>
          <p className="mt-0.5 font-mono text-xs font-bold tabular-nums text-white">
            {formatUsd(state.totalMarketCapUsd, true)}
          </p>
        </div>
        <div className="rounded-lg border border-slate-800 bg-slate-900/70 px-2.5 py-2">
          <p className="text-[11px] text-slate-400">Solana Mints</p>
          <p className="mt-0.5 font-mono text-xs font-bold tabular-nums text-cyan-300">
            {state.solanaIssuerCount} / {state.issuerCount}
          </p>
        </div>
        <div className="rounded-lg border border-slate-800 bg-slate-900/70 px-2.5 py-2">
          <p className="text-[11px] text-slate-400">24h Delta</p>
          <p
            className={`mt-0.5 font-mono text-xs font-bold tabular-nums ${
              changePositive ? "text-emerald-300" : "text-rose-300"
            }`}
          >
            {formatSignedPct(state.change24hPct)}
          </p>
        </div>
      </div>

      <div className="mb-3 rounded-lg border border-slate-800 bg-slate-900/60 p-2.5">
        <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="inline-flex items-center gap-1.5 font-medium text-slate-200">
            <Clock3 className="h-3.5 w-3.5 text-amber-300" aria-hidden="true" />
            <span>NYSE Session Return Split</span>
          </span>
          <span className="rounded border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 text-[10px] text-amber-200">
            App-computed — not a CoinGecko field.
          </span>
        </div>
        <div className="grid grid-cols-2 gap-2 text-xs">
          <div className="rounded border border-slate-800 bg-slate-950/80 px-2.5 py-1.5">
            <span className="text-[11px] text-slate-400">Regular (09:30–16:00 ET)</span>
            <p className="font-mono font-semibold tabular-nums text-slate-100">
              {formatSignedPct(state.nyseRegularPct)}
            </p>
          </div>
          <div className="rounded border border-slate-800 bg-slate-950/80 px-2.5 py-1.5">
            <span className="text-[11px] text-slate-400">24/7 Solana Off-Hours</span>
            <p className="font-mono font-semibold tabular-nums text-cyan-200">
              {formatSignedPct(state.nyseOffHoursPct)}
            </p>
          </div>
        </div>
      </div>

      <div
        tabIndex={0}
        role="region"
        aria-label={`Top tokenized ${state.symbol} issuers`}
        className="overflow-x-auto rounded-lg border border-slate-800"
      >
        <table className="w-full border-collapse text-left text-xs">
          <caption className="sr-only">
            Top tokenized issuers for {state.name} ({state.symbol})
          </caption>
          <thead className="bg-slate-900/95 text-[11px] uppercase tracking-wider text-slate-400">
            <tr>
              <th scope="col" className="px-2.5 py-2 font-medium">
                Issuer
              </th>
              <th scope="col" className="px-2.5 py-2 font-medium">
                Token
              </th>
              <th scope="col" className="px-2.5 py-2 text-right font-medium">
                Mcap
              </th>
              <th scope="col" className="px-2.5 py-2 text-right font-medium">
                Chain
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/80 bg-slate-950/70">
            {state.topIssuers.map((row) => (
              <tr key={`${row.issuer}-${row.symbol}`}>
                <th scope="row" className="px-2.5 py-2 font-medium text-slate-100">
                  <span className="inline-flex items-center gap-1.5">
                    <Building2 className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                    <span>{row.issuer}</span>
                  </span>
                </th>
                <td className="px-2.5 py-2 font-mono text-slate-200">{row.symbol}</td>
                <td className="px-2.5 py-2 text-right font-mono tabular-nums text-slate-200">
                  {formatUsd(row.marketCapUsd, true)}
                </td>
                <td className="px-2.5 py-2 text-right">
                  {row.hasSolanaMint ? (
                    <span className="inline-flex rounded border border-cyan-400/40 bg-cyan-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-cyan-200">
                      Solana SPL
                    </span>
                  ) : (
                    <span className="inline-flex rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 text-[10px] text-slate-400">
                      Other EVM
                    </span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {failure && <p role="status">{failure}</p>}
      {state.solanaIssuerCount === 0 && <p>No Solana issuers for this asset.</p>}
      <CoinGeckoAttributionFooter attribution={state.attribution} />
    </CardShell>
  );
}
