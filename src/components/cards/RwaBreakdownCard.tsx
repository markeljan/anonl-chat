"use client";

import { formatUtcTime } from "@/lib/utc-time";
import React, { useEffect, useLayoutEffect, useState } from "react";
import { Building2, Clock3, Pause, Radio } from "lucide-react";
import type { RwaBreakdownCardProps } from "@/contracts/cards";
import { rwaCardSnapshotKey, rwaSnapshotCard, rwaSolanaMintAvailabilityCopy } from "@/lib/ai/rwa-card";
import { RWA_TRACKED_ASSETS, type RwaAnalyticsSnapshot } from "@/contracts/coingecko";
import { figuresFreshness, type SeededCardFreshness } from "@/lib/ai/seeded-card-label";
import {
  CardShell,
  CoinGeckoAttributionFooter,
  formatSignedPct,
  formatUsd,
  truncateMiddle,
} from "./CardChrome";
import {
  LIVE_TRADE_TAPE_ROWS,
  useRwaLiveTrades,
  type RwaLivePauseReason,
  type RwaLiveTradeState,
} from "./useRwaLiveTrades";

export interface RwaBreakdownCardInteractiveProps extends RwaBreakdownCardProps {
  onSwitchAsset?: (assetId: string) => void;
  /** Set only on a room's seeded card: reports whether its figures and trade tape are live. */
  onSeededFreshness?: (patch: Partial<SeededCardFreshness>) => void;
}

export function RwaBreakdownCard({
  onSwitchAsset,
  onSeededFreshness,
  ...incoming
}: RwaBreakdownCardInteractiveProps) {
  const [state, setState] = useState<RwaBreakdownCardProps>(incoming);
  const incomingKey = rwaCardSnapshotKey(incoming);
  const [appliedKey, setAppliedKey] = useState(incomingKey);
  if (incomingKey !== appliedKey) {
    setAppliedKey(incomingKey);
    setState(incoming);
  }
  const coingeckoFigures = figuresFreshness(state.attribution);
  // Before paint, so the line above the card cannot say live while these figures are still the sample.
  useLayoutEffect(() => {
    onSeededFreshness?.({ coingeckoFigures });
  }, [onSeededFreshness, coingeckoFigures]);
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
      subtitle={`${state.issuerCount} issuers · ${rwaSolanaMintAvailabilityCopy(state.solanaIssuerCount, state.attribution)}`}
      rightSlot={
        <div className="flex items-center gap-2">
          <span className="font-mono text-base font-bold tabular-nums text-white" data-testid="rwa-spot-price">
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
        data-testid="rwa-issuer-tabs"
        className="mb-3 flex min-w-0 flex-wrap items-center gap-1.5"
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
              className={`min-h-10 min-w-10 rounded-md border px-2.5 py-2 text-[11px] font-semibold transition ${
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
            <span className="font-normal text-[10px] text-slate-400">last 30 days, cumulative</span>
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
        data-testid="rwa-issuer-table"
        className="min-w-0 max-w-full overflow-x-hidden rounded-lg border border-slate-800"
      >
        <table className="w-full table-fixed border-collapse text-left text-xs">
          <caption className="sr-only">
            Top tokenized issuers for {state.name} ({state.symbol})
          </caption>
          <thead className="bg-slate-900/95 text-[11px] uppercase tracking-wider text-slate-400">
            <tr>
              <th scope="col" className="w-[40%] min-w-0 px-1.5 py-2 font-medium">
                Issuer
              </th>
              <th scope="col" className="w-[16%] min-w-0 px-1.5 py-2 font-medium">
                Token
              </th>
              <th scope="col" className="w-[22%] min-w-0 px-1.5 py-2 text-right font-medium">
                Mcap
              </th>
              <th scope="col" className="w-[22%] min-w-0 px-1.5 py-2 text-right font-medium">
                Chain
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/80 bg-slate-950/70">
            {state.topIssuers.map((row) => (
              <tr key={`${row.issuer}-${row.symbol}`}>
                <th scope="row" className="min-w-0 px-1.5 py-2 font-medium text-slate-100">
                  <span className="flex min-w-0 items-center gap-1.5">
                    <Building2 className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
                    <span className="truncate">{row.issuer}</span>
                  </span>
                </th>
                <td className="min-w-0 truncate px-1.5 py-2 font-mono text-slate-200">{row.symbol}</td>
                <td className="min-w-0 truncate px-1.5 py-2 text-right font-mono tabular-nums text-slate-200">
                  {formatUsd(row.marketCapUsd, true)}
                </td>
                <td className="min-w-0 px-1.5 py-2 text-right">
                  {row.hasSolanaMint ? (
                    <span className="inline-flex max-w-full truncate rounded border border-cyan-400/40 bg-cyan-500/15 px-1 py-0.5 text-[10px] font-semibold text-cyan-200">
                      Solana
                    </span>
                  ) : (
                    <span className="inline-flex max-w-full truncate rounded border border-slate-700 bg-slate-900 px-1 py-0.5 text-[10px] text-slate-400">
                      Other
                    </span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {failure && <p role="status">{failure}</p>}
      <RwaLiveTradeTape
        assetId={state.assetId}
        hasSolanaMint={state.solanaIssuerCount > 0}
        onSeededFreshness={onSeededFreshness}
      />
      <CoinGeckoAttributionFooter attribution={state.attribution} />
    </CardShell>
  );
}

function pauseLabel(reason: RwaLivePauseReason): string {
  if (reason === "hidden") return "Paused · tab hidden";
  if (reason === "idle") return "Paused · idle 3 min";
  return "Paused · shared rate cap";
}

/** Trade and update times are UTC and labelled, like every other card ("17:04:04 UTC"). */
export function formatTradeTime(timestamp: string): string {
  return formatUtcTime(timestamp, { seconds: true });
}

function tapeIsLive(tape: RwaLiveTradeState): boolean {
  return tape.status === "polling" && tape.lastPollLive;
}

function lastUpdatedLabel(tape: RwaLiveTradeState): string {
  return tape.lastUpdatedAt ? formatTradeTime(tape.lastUpdatedAt) : "—";
}

function rankingPhrase(tape: RwaLiveTradeState): string {
  return tape.rankedBySavedMarketCaps ? "ranked by saved market caps" : "top issuer mint";
}

function tapeHeading(tape: RwaLiveTradeState): string {
  if (tape.status === "paused") return `Paused · last updated ${lastUpdatedLabel(tape)}`;
  if (tape.status === "retrying") return `Retrying · last updated ${lastUpdatedLabel(tape)}`;
  if (tapeIsLive(tape) && !tape.rankedBySavedMarketCaps) return `Live Solana tape · ${rankingPhrase(tape)}`;
  return `Solana tape · ${rankingPhrase(tape)}`;
}

function tapeAriaLabel(tape: RwaLiveTradeState): string {
  if (tape.status === "paused") return `Solana trade tape, paused, last updated ${lastUpdatedLabel(tape)}`;
  if (tape.status === "retrying") return `Solana trade tape, retrying, last updated ${lastUpdatedLabel(tape)}`;
  if (tapeIsLive(tape) && !tape.rankedBySavedMarketCaps) return "Live Solana trade tape";
  if (tape.rankedBySavedMarketCaps) return "Solana trade tape, ranked by saved market caps";
  return "Solana trade tape";
}

function tapePollHint(tape: RwaLiveTradeState): string {
  if (tape.status === "paused") {
    if (tape.pauseReason === "hidden") return "paused · this tab is hidden";
    if (tape.pauseReason === "idle") return "paused · idle 3 min";
    if (tape.pauseReason === "rate_cap") return "paused · two-asset poll cap";
    return "paused";
  }
  if (tape.status === "retrying") return "retrying · pauses when this tab is hidden or idle 3 min";
  if (tape.status === "empty") {
    if (tape.dataFreshness === "saved_sample") return "";
    return "no Solana mint to poll";
  }
  return "5s poll · pauses when this tab is hidden or idle 3 min";
}

/** The tape's freshness as its own heading states it: live only while the latest poll was live. */
export function tapeFreshness(tape: RwaLiveTradeState): NonNullable<SeededCardFreshness["coingeckoTape"]> {
  if (tapeIsLive(tape) && !tape.rankedBySavedMarketCaps) return "live";
  if (tape.dataFreshness === "saved_sample") return "saved";
  return "idle";
}

function RwaLiveTradeTape({
  assetId,
  hasSolanaMint,
  onSeededFreshness,
}: {
  assetId: string;
  hasSolanaMint: boolean;
  onSeededFreshness?: (patch: Partial<SeededCardFreshness>) => void;
}) {
  const tape: RwaLiveTradeState = useRwaLiveTrades(assetId, hasSolanaMint);
  const coingeckoTape = tapeFreshness(tape);
  useEffect(() => {
    onSeededFreshness?.({ coingeckoTape });
  }, [onSeededFreshness, coingeckoTape]);
  const [tapeExpanded, setTapeExpanded] = useState(false);
  const paused = tape.status === "paused";
  const retrying = tape.status === "retrying";
  const sample = tape.dataFreshness === "saved_sample";
  const partlySaved = tape.dataFreshness === "partly_saved";
  const visibleTrades = tapeExpanded ? tape.trades : tape.trades.slice(0, LIVE_TRADE_TAPE_ROWS);
  const hiddenTradeCount = Math.max(0, tape.trades.length - LIVE_TRADE_TAPE_ROWS);
  const pollHint = tapePollHint(tape);

  return (
    <section
      data-testid="rwa-live-tape"
      data-status={tape.status}
      data-freshness={tape.dataFreshness ?? ""}
      data-live={tapeIsLive(tape) ? "true" : "false"}
      aria-label={tapeAriaLabel(tape)}
      className="mt-3 min-w-0 max-w-full overflow-x-hidden rounded-lg border border-slate-800 bg-slate-900/60 p-2.5"
    >
      <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="inline-flex items-center gap-1.5 font-medium text-slate-200">
          <Radio className="h-3.5 w-3.5 text-cyan-300" aria-hidden="true" />
          <span data-testid="rwa-live-tape-heading">{tapeHeading(tape)}</span>
        </span>
        <div className="flex flex-wrap items-center gap-1.5">
          {paused && tape.pauseReason ? (
            <span
              data-testid="rwa-live-tape-paused"
              className="inline-flex items-center gap-1 rounded border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-amber-200"
            >
              <Pause className="h-3 w-3" aria-hidden="true" />
              {pauseLabel(tape.pauseReason)}
            </span>
          ) : null}
          {retrying ? (
            <span
              data-testid="rwa-live-tape-retrying"
              className="inline-flex items-center gap-1 rounded border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-amber-200"
            >
              Retrying
            </span>
          ) : null}
          {partlySaved ? (
            <span
              data-testid="rwa-live-tape-partly-saved"
              className="rounded border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 text-[10px] text-amber-200"
            >
              Partly saved
            </span>
          ) : null}
          {sample ? (
            <span className="rounded border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 text-[10px] text-amber-200">
              Saved sample, not live
            </span>
          ) : null}
        </div>
      </div>

      {tape.solanaMint ? (
        <p className="mb-1.5 font-mono text-[10px] text-slate-400">
          {tape.rankedBySavedMarketCaps
            ? `Mint ${truncateMiddle(tape.solanaMint)} · ranked by saved market caps`
            : `Mint ${truncateMiddle(tape.solanaMint)} · CoinGecko token trades on the highest-market-cap Solana issuer`}
        </p>
      ) : null}

      {!hasSolanaMint || tape.status === "empty" ? (
        <p data-testid="rwa-live-tape-empty" className="text-xs text-slate-300">
          {tape.note || "No Solana-minted issuer token for this asset. Live tape skipped."}
        </p>
      ) : tape.trades.length === 0 ? (
        <p className="text-xs text-slate-400">Waiting for CoinGecko trades on the top Solana pool…</p>
      ) : (
        <ol
          data-testid="rwa-live-tape-list"
          data-visible-rows={LIVE_TRADE_TAPE_ROWS}
          className={`space-y-1 overflow-x-hidden font-mono text-[11px] ${
            tapeExpanded ? "max-h-[10.5rem] overflow-y-auto" : ""
          }`}
        >
          {visibleTrades.map((trade, i) => (
            <li
              key={`${trade.txHash}-${i}`}
              className="flex min-w-0 flex-wrap items-center justify-between gap-2 rounded border border-slate-800/80 bg-slate-950/70 px-2 py-0.5"
            >
              <span className="text-slate-400">{formatTradeTime(trade.timestamp)}</span>
              <span
                className={
                  trade.kind === "buy" ? "font-semibold text-emerald-300" : "font-semibold text-rose-300"
                }
              >
                {trade.kind.toUpperCase()}
              </span>
              <span className="tabular-nums text-slate-100">{formatUsd(trade.amountUsd)}</span>
              <span className="text-slate-500">{trade.poolDex || "pool"}</span>
            </li>
          ))}
        </ol>
      )}
      {hiddenTradeCount > 0 ? (
        <button
          type="button"
          data-testid="rwa-live-tape-more"
          onClick={() => setTapeExpanded((open) => !open)}
          className="mt-1.5 text-[11px] font-medium text-cyan-300 hover:text-cyan-200 max-lg:min-h-10"
        >
          {tapeExpanded ? "Show less" : `Show more (${hiddenTradeCount})`}
        </button>
      ) : null}

      <p className="mt-2 text-[10px] text-slate-500 max-lg:flex max-lg:flex-wrap max-lg:items-center max-lg:gap-x-1">
        <a
          href="https://www.coingecko.com"
          target="_blank"
          rel="noopener noreferrer"
          className="font-medium text-emerald-300/90 underline decoration-emerald-500/40 underline-offset-2 max-lg:inline-flex max-lg:min-h-10 max-lg:items-center"
        >
          Data by CoinGecko API
        </a>
        {pollHint ? <span data-testid="rwa-live-tape-hint">{` · ${pollHint}`}</span> : null}
      </p>
    </section>
  );
}
