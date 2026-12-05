"use client";

import React from "react";
import { ArrowLeftRight, ShieldAlert, ShieldCheck, ShieldQuestion } from "lucide-react";
import { SWAP_ASSETS } from "@/lib/ai/swap-assets";
import {
  POOL_RISK_TAG_LABELS,
  type AuthorityStatus,
  type PoolRiskTag,
  type PoolScanCardProps,
  type PoolScanRow,
} from "@/lib/ai/pool-scan-card";
import { CardShell, CoinGeckoAttributionFooter, formatUsd, truncateMiddle } from "./CardChrome";

export interface PoolScanCardInteractiveProps extends PoolScanCardProps {
  onBuildBlink?: (info: { symbol: string; coinId: string; solanaMint?: string }) => void;
}

/** Age relative to the scan time (not the viewer's clock) so SSR and hydration agree. */
export function formatPoolAge(createdAt: string | null, asOf: string): string {
  if (!createdAt) return "—";
  const ms = Date.parse(asOf) - Date.parse(createdAt);
  if (!Number.isFinite(ms) || ms < 0) return "—";
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 60) return `${Math.max(1, minutes)}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `${hours}h`;
  const days = Math.floor(hours / 24);
  if (days < 60) return `${days}d`;
  const months = Math.floor(days / 30);
  if (months < 24) return `${months}mo`;
  return `${Math.floor(days / 365)}y`;
}

const AUTHORITY_LABEL: Record<AuthorityStatus, string> = {
  revoked: "Revoked",
  active: "Not revoked",
  unknown: "Not checked",
};

const AUTHORITY_TONE: Record<AuthorityStatus, string> = {
  revoked: "text-emerald-300",
  active: "text-rose-300",
  unknown: "text-slate-400",
};

const RISK_TONE: Record<PoolRiskTag, string> = {
  fewer_flags: "border-emerald-400/40 bg-emerald-500/10 text-emerald-200",
  caution: "border-amber-400/40 bg-amber-500/10 text-amber-200",
  high_risk: "border-rose-400/40 bg-rose-500/10 text-rose-200",
  unchecked: "border-slate-500/50 bg-slate-800/60 text-slate-300",
};

function RiskIcon({ tag }: { tag: PoolRiskTag }) {
  const cls = "h-3 w-3";
  if (tag === "fewer_flags") return <ShieldCheck className={cls} aria-hidden="true" />;
  if (tag === "unchecked") return <ShieldQuestion className={cls} aria-hidden="true" />;
  return <ShieldAlert className={cls} aria-hidden="true" />;
}

function Fact({ label, value, tone = "text-slate-100" }: { label: string; value: string; tone?: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-[10px] uppercase tracking-wide text-slate-500">{label}</dt>
      <dd className={`truncate font-mono text-xs ${tone}`}>{value}</dd>
    </div>
  );
}

function PoolRow({
  row,
  asOf,
  onBuildBlink,
}: {
  row: PoolScanRow;
  asOf: string;
  onBuildBlink?: PoolScanCardInteractiveProps["onBuildBlink"];
}) {
  // Re-check on the client: only mints the verified Blink path already supports get a button.
  const canSwap = Boolean(
    onBuildBlink && row.swapSymbol && row.tokenMint && SWAP_ASSETS[row.swapSymbol]?.mint === row.tokenMint,
  );
  return (
    <li className="rounded-lg border border-slate-800 bg-slate-900/60 p-2.5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="break-words text-sm font-semibold text-white">{row.pair}</p>
          <p className="text-[11px] text-slate-400">
            {row.dexName} · age {formatPoolAge(row.poolCreatedAt, asOf)}
            {row.tokenMint ? (
              <span className="font-mono" title={row.tokenMint}>
                {" "}· {truncateMiddle(row.tokenMint, 4, 4)}
              </span>
            ) : null}
          </p>
        </div>
        <span
          className={`inline-flex shrink-0 items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-semibold ${RISK_TONE[row.riskTag]}`}
          title="App-computed — not a CoinGecko field."
        >
          <RiskIcon tag={row.riskTag} />
          {POOL_RISK_TAG_LABELS[row.riskTag]}*
        </span>
      </div>
      <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1.5 sm:grid-cols-5">
        <Fact label="Liquidity" value={formatUsd(row.liquidityUsd, true)} />
        <Fact label="24h volume" value={formatUsd(row.volume24hUsd, true)} />
        <Fact label="Mint auth" value={AUTHORITY_LABEL[row.mintAuthority]} tone={AUTHORITY_TONE[row.mintAuthority]} />
        <Fact label="Freeze auth" value={AUTHORITY_LABEL[row.freezeAuthority]} tone={AUTHORITY_TONE[row.freezeAuthority]} />
        <Fact
          label="Top 10 hold"
          value={row.top10HoldersPct === null ? "Not checked" : `${row.top10HoldersPct.toFixed(1)}%`}
          tone={row.top10HoldersPct === null ? "text-slate-400" : "text-slate-100"}
        />
      </dl>
      {row.flags.length > 0 ? (
        <ul className="mt-2 flex flex-wrap gap-1">
          {row.flags.map((flag) => (
            <li key={flag} className="rounded bg-rose-500/10 px-1.5 py-0.5 text-[10px] text-rose-200">
              {flag}
            </li>
          ))}
        </ul>
      ) : null}
      {canSwap && row.swapSymbol && row.tokenMint ? (
        <button
          type="button"
          onClick={() => onBuildBlink?.({ symbol: row.swapSymbol as string, coinId: "", solanaMint: row.tokenMint as string })}
          className="mt-2 inline-flex min-h-7 items-center gap-1.5 rounded-md border border-cyan-500/40 bg-cyan-500/10 px-2.5 py-1 text-xs font-medium text-cyan-200 hover:border-cyan-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-400"
        >
          <ArrowLeftRight className="h-3.5 w-3.5" aria-hidden="true" />
          Build {row.swapSymbol} Blink
        </button>
      ) : null}
    </li>
  );
}

export function PoolScanCard({ onBuildBlink, ...props }: PoolScanCardInteractiveProps) {
  const saved = props.dataFreshness === "saved_sample";
  const freshness = saved ? "Saved sample · not live" : props.dataFreshness === "partly_saved" ? "Partly saved" : "Live";
  return (
    <CardShell
      badge="Long tail"
      badgeTone="violet"
      title={props.title}
      subtitle={`CoinGecko onchain · checks=${props.checksUsed} · as of ${props.asOf.slice(0, 16).replace("T", " ")} UTC`}
      rightSlot={
        <span
          className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
            saved ? "border-amber-400/50 bg-amber-500/15 text-amber-200" : "border-emerald-400/40 bg-emerald-500/10 text-emerald-200"
          }`}
        >
          {freshness}
        </span>
      }
    >
      {props.rows.length === 0 ? (
        <p className="text-xs text-slate-400">No Solana pools passed the good_gt_score filter right now.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {props.rows.map((row, i) => (
            <PoolRow key={`${row.poolAddress ?? row.tokenMint ?? row.pair}-${i}`} row={row} asOf={props.asOf} onBuildBlink={onBuildBlink} />
          ))}
        </ul>
      )}
      {props.note ? <p className="mt-2.5 text-[11px] leading-snug text-slate-400">{props.note}</p> : null}
      <p className="mt-1 text-[11px] text-slate-500">* Risk tags count red flags from the facts above.</p>
      <CoinGeckoAttributionFooter attribution={props.attribution} disclaimer={props.computedDisclaimer} />
    </CardShell>
  );
}
