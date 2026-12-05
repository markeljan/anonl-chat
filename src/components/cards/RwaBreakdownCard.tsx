"use client";

import React, { useState } from "react";
import { Building2, Clock3 } from "lucide-react";
import type { RwaBreakdownCardProps } from "@/contracts/cards";
import { RWA_TRACKED_ASSETS } from "@/contracts/coingecko";
import {
  CardShell,
  CoinGeckoAttributionFooter,
  formatSignedPct,
  formatUsd,
} from "./CardChrome";

export interface RwaBreakdownCardInteractiveProps extends RwaBreakdownCardProps {
  onSwitchAsset?: (assetId: string) => void;
}

const LOCAL_FALLBACK_SWITCH: Record<string, Partial<RwaBreakdownCardProps>> = {
  "circle-internet-group": {
    name: "Circle Internet Group",
    symbol: "CRCL",
    priceUsd: 86.4,
    change24hPct: 3.85,
    totalMarketCapUsd: 184_500_000,
    issuerCount: 4,
    solanaIssuerCount: 2,
    nyseRegularPct: 1.42,
    nyseOffHoursPct: 2.43,
  },
  nvidia: {
    name: "NVIDIA",
    symbol: "NVDA",
    priceUsd: 138.9,
    change24hPct: 2.41,
    totalMarketCapUsd: 412_000_000,
    issuerCount: 5,
    solanaIssuerCount: 3,
    nyseRegularPct: 1.15,
    nyseOffHoursPct: 1.26,
  },
  tesla: {
    name: "Tesla",
    symbol: "TSLA",
    priceUsd: 356.2,
    change24hPct: -1.18,
    totalMarketCapUsd: 228_400_000,
    issuerCount: 4,
    solanaIssuerCount: 2,
    nyseRegularPct: -1.64,
    nyseOffHoursPct: 0.46,
  },
  "spdr-s-p-500-etf-trust": {
    name: "SPDR S&P 500 ETF Trust",
    symbol: "SPY",
    priceUsd: 604.15,
    change24hPct: 0.72,
    totalMarketCapUsd: 315_600_000,
    issuerCount: 4,
    solanaIssuerCount: 2,
    nyseRegularPct: 0.51,
    nyseOffHoursPct: 0.21,
  },
  "invesco-qqq-etf": {
    name: "Invesco QQQ Trust",
    symbol: "QQQ",
    priceUsd: 518.4,
    change24hPct: 1.15,
    totalMarketCapUsd: 149_200_000,
    issuerCount: 3,
    solanaIssuerCount: 2,
    nyseRegularPct: 0.68,
    nyseOffHoursPct: 0.47,
  },
  gold: {
    name: "Gold",
    symbol: "XAU",
    priceUsd: 2648.3,
    change24hPct: 0.44,
    totalMarketCapUsd: 1_420_000_000,
    issuerCount: 5,
    solanaIssuerCount: 3,
    nyseRegularPct: 0.19,
    nyseOffHoursPct: 0.25,
  },
};

export function RwaBreakdownCard({
  onSwitchAsset,
  ...initialProps
}: RwaBreakdownCardInteractiveProps) {
  const [state, setState] = useState<RwaBreakdownCardProps>(initialProps);
  const [loadingId, setLoadingId] = useState<string | null>(null);

  const handleSelectAsset = async (assetId: string) => {
    if (assetId === state.assetId) return;
    onSwitchAsset?.(assetId);
    setLoadingId(assetId);

    try {
      const res = await fetch(`/api/rwa?assetId=${encodeURIComponent(assetId)}`);
      if (res.ok) {
        const data = (await res.json()) as Partial<RwaBreakdownCardProps> & {
          tokens?: Array<{
            issuer: string;
            symbol: string;
            marketCapUsd: number;
            solanaMint?: string | null;
          }>;
          solTokens?: Array<unknown>;
          nyseSplit?: {
            regularSessionReturnPct?: number;
            offHoursReturnPct?: number;
          } | null;
        };

        const mappedIssuers =
          Array.isArray(data.topIssuers) && data.topIssuers.length > 0
            ? data.topIssuers
            : Array.isArray(data.tokens)
              ? [...data.tokens]
                  .sort((a, b) => b.marketCapUsd - a.marketCapUsd)
                  .slice(0, 5)
                  .map((t) => ({
                    issuer: t.issuer,
                    symbol: t.symbol,
                    marketCapUsd: t.marketCapUsd,
                    hasSolanaMint: Boolean(t.solanaMint),
                  }))
              : state.topIssuers;

        setState((prev) => ({
          ...prev,
          assetId,
          name: data.name ?? prev.name,
          symbol: data.symbol ?? prev.symbol,
          priceUsd: data.priceUsd ?? prev.priceUsd,
          change24hPct: data.change24hPct ?? prev.change24hPct,
          totalMarketCapUsd: data.totalMarketCapUsd ?? prev.totalMarketCapUsd,
          issuerCount: data.issuerCount ?? prev.issuerCount,
          solanaIssuerCount:
            data.solanaIssuerCount ?? data.solTokens?.length ?? prev.solanaIssuerCount,
          topIssuers: mappedIssuers,
          nyseRegularPct:
            data.nyseRegularPct ??
            data.nyseSplit?.regularSessionReturnPct ??
            prev.nyseRegularPct,
          nyseOffHoursPct:
            data.nyseOffHoursPct ??
            data.nyseSplit?.offHoursReturnPct ??
            prev.nyseOffHoursPct,
        }));
        setLoadingId(null);
        return;
      }
    } catch {
      // Use local asset fallback when /api/rwa is unreachable
    }

    const fallback = LOCAL_FALLBACK_SWITCH[assetId];
    if (fallback) {
      const sym = fallback.symbol ?? "CRCL";
      setState((prev) => ({
        ...prev,
        ...fallback,
        assetId,
        topIssuers: [
          {
            issuer: "Backed Finance",
            symbol: `b${sym}`,
            marketCapUsd: Math.round((fallback.totalMarketCapUsd ?? 100_000_000) * 0.52),
            hasSolanaMint: true,
          },
          {
            issuer: "Dinari",
            symbol: `${sym}.d`,
            marketCapUsd: Math.round((fallback.totalMarketCapUsd ?? 100_000_000) * 0.28),
            hasSolanaMint: true,
          },
          {
            issuer: "Ondo Global Markets",
            symbol: `${sym}on`,
            marketCapUsd: Math.round((fallback.totalMarketCapUsd ?? 100_000_000) * 0.2),
            hasSolanaMint: false,
          },
        ],
      }));
    }
    setLoadingId(null);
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

      <CoinGeckoAttributionFooter attribution={state.attribution} />
    </CardShell>
  );
}
