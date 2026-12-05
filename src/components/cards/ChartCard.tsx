"use client";

import React, { useId, useMemo, useState } from "react";
import { ArrowUpRight, TrendingDown, TrendingUp } from "lucide-react";
import type { ChartCardProps } from "@/contracts/cards";
import {
  CardShell,
  CoinGeckoAttributionFooter,
  formatSignedPct,
  formatUsd,
  truncateMiddle,
} from "./CardChrome";

const TIMEFRAMES: Array<ChartCardProps["timeframe"]> = ["24h", "7d", "30d", "90d"];

export interface ChartCardInteractiveProps extends ChartCardProps {
  onBuildBlink?: (info: {
    symbol: string;
    coinId: string;
    solanaMint?: string;
  }) => void;
}

export function ChartCard({
  onBuildBlink,
  ...initialProps
}: ChartCardInteractiveProps) {
  const gradientId = useId();
  const [chartState, setChartState] = useState<ChartCardProps>(initialProps);
  const [failure, setFailure] = useState("");
  const [loadingTf, setLoadingTf] = useState<string | null>(null);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const points = useMemo(() => {
    if (chartState.points.length >= 2) return chartState.points;
    const p = chartState.currentPriceUsd;
    const baseTs = chartState.points[0]?.ts ?? 1796400000000;
    return [
      { ts: baseTs - 3600_000, price: p * 0.99 },
      { ts: baseTs, price: p },
    ];
  }, [chartState.points, chartState.currentPriceUsd]);

  const { pathD, areaD, minPrice, maxPrice, coords } = useMemo(() => {
    const width = 420;
    const height = 132;
    const padX = 8;
    const padY = 12;

    const prices = points.map((p) => p.price);
    const min = Math.min(...prices);
    const max = Math.max(...prices);
    const span = max - min || Math.max(min * 0.01, 0.0001);

    const pts = points.map((pt, idx) => {
      const x =
        padX +
        (idx / Math.max(1, points.length - 1)) * (width - padX * 2);
      const y =
        padY +
        (1 - (pt.price - min) / span) * (height - padY * 2);
      return { x, y, ...pt };
    });

    const line = pts
      .map((pt, i) => `${i === 0 ? "M" : "L"}${pt.x.toFixed(1)},${pt.y.toFixed(1)}`)
      .join(" ");
    const area = `${line} L${pts[pts.length - 1].x.toFixed(1)},${height} L${pts[0].x.toFixed(1)},${height} Z`;

    return {
      pathD: line,
      areaD: area,
      minPrice: min,
      maxPrice: max,
      coords: pts,
    };
  }, [points]);

  const isPositive = chartState.changePct >= 0;
  const strokeColor = isPositive ? "#34d399" : "#fb7185";
  const activePoint =
    hoverIdx !== null && coords[hoverIdx] ? coords[hoverIdx] : null;

  const handleSelectTimeframe = async (tf: ChartCardProps["timeframe"]) => {
    if (tf === chartState.timeframe) return;
    setLoadingTf(tf);
    setFailure("");
    try {
      const res = await fetch(`/api/coingecko/chart?coinId=${encodeURIComponent(chartState.coinId)}&timeframe=${tf}`);
      if (!res.ok) throw new Error();
      const next: ChartCardProps = await res.json();
      if (!Array.isArray(next.points) || next.points.length < 2) throw new Error();
      setChartState(next);
      setHoverIdx(null);
    } catch {
      setFailure(`Could not load the ${tf} chart. Try again.`);
    } finally {
      setLoadingTf(null);
    }
  };

  return (
    <CardShell
      badge="MARKET CHART"
      badgeTone={isPositive ? "emerald" : "rose"}
      title={chartState.title}
      subtitle={
        chartState.solanaMint
          ? `Solana Mint: ${truncateMiddle(chartState.solanaMint)}`
          : `CoinGecko ID: ${chartState.coinId}`
      }
      rightSlot={
        <div className="flex items-center gap-2">
          <span className="font-mono text-base font-bold tabular-nums text-white">
            {formatUsd(activePoint ? activePoint.price : chartState.currentPriceUsd)}
          </span>
          <span
            className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-semibold tabular-nums ${
              isPositive
                ? "border-emerald-400/40 bg-emerald-500/15 text-emerald-300"
                : "border-rose-400/40 bg-rose-500/15 text-rose-300"
            }`}
          >
            {isPositive ? (
              <TrendingUp className="h-3 w-3" aria-hidden="true" />
            ) : (
              <TrendingDown className="h-3 w-3" aria-hidden="true" />
            )}
            {formatSignedPct(chartState.changePct)}
          </span>
        </div>
      }
    >
      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
        <div
          role="tablist"
          aria-label="Chart timeframe"
          className="inline-flex items-center gap-1 rounded-lg border border-slate-800 bg-slate-900/90 p-0.5"
        >
          {TIMEFRAMES.map((tf) => {
            const selected = chartState.timeframe === tf;
            return (
              <button
                key={tf}
                type="button"
                role="tab"
                aria-selected={selected}
                disabled={loadingTf !== null}
                onClick={() => handleSelectTimeframe(tf)}
                className={`relative min-h-7 rounded-md px-2.5 py-1 text-xs font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-cyan-400 ${
                  selected
                    ? "border-b-2 border-cyan-400 bg-slate-800 text-cyan-200"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                {loadingTf === tf ? `${tf}…` : tf}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-3 text-[11px] text-slate-400 tabular-nums">
          <span>L: {formatUsd(minPrice)}</span>
          <span>H: {formatUsd(maxPrice)}</span>
          {onBuildBlink && chartState.solanaMint ? (
            <button
              type="button"
              onClick={() =>
                onBuildBlink({
                  symbol: chartState.symbol,
                  coinId: chartState.coinId,
                  solanaMint: chartState.solanaMint,
                })
              }
              className="inline-flex min-h-7 items-center gap-1 rounded-md border border-cyan-500/40 bg-cyan-500/15 px-2.5 py-1 text-xs font-medium text-cyan-200 transition hover:bg-cyan-500/25"
            >
              <span>Swap Blink</span>
              <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
            </button>
          ) : null}
        </div>
      </div>

      <div className="relative rounded-lg border border-slate-800/80 bg-slate-900/60 p-2">
        <svg
          role="img"
          aria-label={`${chartState.title} ${chartState.timeframe} price chart, current price ${formatUsd(chartState.currentPriceUsd)}, change ${formatSignedPct(chartState.changePct)}`}
          viewBox="0 0 420 132"
          className="h-32 w-full overflow-visible"
          onMouseLeave={() => setHoverIdx(null)}
        >
          <title>
            {chartState.title} ({chartState.timeframe}) price history
          </title>
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={strokeColor} stopOpacity="0.34" />
              <stop offset="100%" stopColor={strokeColor} stopOpacity="0.02" />
            </linearGradient>
          </defs>
          <path d={areaD} fill={`url(#${gradientId})`} />
          <path
            d={pathD}
            fill="none"
            stroke={strokeColor}
            strokeWidth="2.25"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          {activePoint ? (
            <g>
              <line
                x1={activePoint.x}
                x2={activePoint.x}
                y1={8}
                y2={128}
                stroke="#94a3b8"
                strokeDasharray="3 3"
                strokeWidth="1"
              />
              <circle
                cx={activePoint.x}
                cy={activePoint.y}
                r="4"
                fill={strokeColor}
                stroke="#020617"
                strokeWidth="1.5"
              />
            </g>
          ) : null}
          {coords.map((pt, idx) => (
            <rect
              key={`${pt.ts}-${idx}`}
              x={Math.max(0, pt.x - 10)}
              y={0}
              width={20}
              height={132}
              fill="transparent"
              onMouseEnter={() => setHoverIdx(idx)}
            />
          ))}
        </svg>
        {activePoint ? (
          <div className="mt-1 flex items-center justify-between text-[11px] text-slate-300 tabular-nums">
            <span>{new Date(activePoint.ts).toLocaleString()}</span>
            <span className="font-mono font-semibold text-white">
              {formatUsd(activePoint.price)}
            </span>
          </div>
        ) : null}
      </div>

      {failure && <p role="status">{failure}</p>}
      <CoinGeckoAttributionFooter
        attribution={chartState.attribution}
        disclaimer="App-computed — not a CoinGecko field."
      />
    </CardShell>
  );
}
