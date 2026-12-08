"use client";

import React from "react";
import { BadgeCheck, Fingerprint, Search, TriangleAlert } from "lucide-react";
import { formatPoolAge } from "@/lib/ai/pool-scan-card";
import type { TokenSearchCandidate, TokenSearchCardProps } from "@/lib/ai/token-search-card";
import { CardShell, CoinGeckoAttributionFooter, CopyPillButton, formatUsd, truncateMiddle } from "./CardChrome";

export interface TokenSearchCardInteractiveProps extends TokenSearchCardProps {
  /** Opens the token dossier (`/token <mint>`) for the chosen candidate. */
  onInspectToken?: (mint: string) => void;
}

function Fact({ label, value, tone = "text-slate-100" }: { label: string; value: string; tone?: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-[10px] uppercase tracking-wide text-slate-400">{label}</dt>
      <dd className={`truncate font-mono text-xs ${tone}`}>{value}</dd>
    </div>
  );
}

function CandidateRow({
  candidate,
  index,
  asOf,
  onInspectToken,
}: {
  candidate: TokenSearchCandidate;
  index: number;
  asOf: string;
  onInspectToken?: (mint: string) => void;
}) {
  return (
    <li className="rounded-lg border border-slate-800 bg-slate-900/60 p-2.5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="break-words text-sm font-semibold text-white">
            <span className="mr-1.5 text-xs font-normal text-slate-400">{index + 1}.</span>
            {candidate.symbol}
            {candidate.name && candidate.name !== candidate.symbol ? (
              <span className="ml-1.5 text-xs font-normal text-slate-300">{candidate.name}</span>
            ) : null}
          </p>
          <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-[11px] text-slate-400">
            <Fingerprint className="h-3 w-3 text-cyan-300" aria-hidden="true" />
            <span className="font-mono text-cyan-100" title={candidate.mint}>
              Mint {truncateMiddle(candidate.mint, 6, 6)}
            </span>
          </p>
        </div>
        <div className="flex flex-wrap gap-1">
          {candidate.coingeckoCoinId ? (
            <span
              className="inline-flex items-center gap-1 rounded border border-emerald-400/40 bg-emerald-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-200"
              title={`CoinGecko coin id: ${candidate.coingeckoCoinId}`}
            >
              <BadgeCheck className="h-3 w-3" aria-hidden="true" />
              Listed on CoinGecko
            </span>
          ) : null}
          {candidate.sameTickerCount > 1 ? (
            <span
              className="inline-flex items-center rounded border border-amber-400/40 bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-amber-200"
              title="App-computed — not a CoinGecko field."
            >
              Ticker shared by {candidate.sameTickerCount}*
            </span>
          ) : null}
        </div>
      </div>
      <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1.5 sm:grid-cols-4">
        <Fact
          label="Liquidity"
          value={formatUsd(candidate.liquidityUsd, true)}
          tone={candidate.liquidityUnbacked ? "text-amber-300" : undefined}
        />
        <Fact label="24h volume" value={formatUsd(candidate.volume24hUsd, true)} />
        <Fact label="Pool age" value={candidate.poolCreatedAt ? formatPoolAge(candidate.poolCreatedAt, asOf) : "n/a"} />
        <Fact label="Pools found" value={String(candidate.poolsInResults)} />
      </dl>
      <p className="mt-1 truncate text-[11px] text-slate-400" title={candidate.poolAddress}>
        Deepest pool: {candidate.poolName || "—"} · {candidate.dexId}
      </p>
      {candidate.liquidityUnbacked ? (
        <p className="mt-1.5 flex items-start gap-1 text-[11px] leading-snug text-amber-200" role="note">
          <TriangleAlert className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" />
          {candidate.liquidityUsd > 10_000_000 && candidate.volume24hUsd < candidate.liquidityUsd * 0.01
            ? "States over $10M liquidity but traded under 1% of it in 24h.*"
            : "States $100K or more liquidity but traded under 0.01% of it in 24h.*"}
        </p>
      ) : null}
      <div className="mt-2 flex flex-wrap gap-2">
        {onInspectToken ? (
          <button
            type="button"
            onClick={() => onInspectToken(candidate.mint)}
            aria-label={`Inspect ${candidate.symbol} (${candidate.mint}) token dossier`}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-md border border-violet-400/40 bg-violet-500/10 px-3 py-2 text-xs font-medium text-violet-200 hover:border-violet-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-400"
          >
            <Search className="h-3.5 w-3.5" aria-hidden="true" />
            Inspect
          </button>
        ) : null}
        <CopyPillButton value={candidate.mint} label="Copy mint" />
      </div>
    </li>
  );
}

export function TokenSearchCard({ onInspectToken, ...props }: TokenSearchCardInteractiveProps) {
  const shown = props.candidates.length;
  return (
    <CardShell
      badge="Name search"
      badgeTone="violet"
      title={props.title}
      subtitleWrap
      subtitle={`CoinGecko onchain search · Solana · as of ${props.asOf.slice(0, 16).replace("T", " ")} UTC · ${
        props.totalCandidates > shown ? `top ${shown} of ${props.totalCandidates} tokens` : `${shown} token${shown === 1 ? "" : "s"}`
      }`}
      rightSlot={
        <span className="rounded border border-emerald-400/40 bg-emerald-500/10 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-emerald-200">
          Live
        </span>
      }
    >
      <p
        className="mb-2.5 flex items-start gap-1.5 rounded-md border border-amber-400/40 bg-amber-500/10 px-2.5 py-2 text-xs leading-snug text-amber-100"
        role="note"
      >
        <Fingerprint className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>{props.identityNote}</span>
      </p>
      <ul className="flex flex-col gap-2">
        {props.candidates.map((candidate, i) => (
          <CandidateRow key={candidate.mint} candidate={candidate} index={i} asOf={props.asOf} onInspectToken={onInspectToken} />
        ))}
      </ul>
      <p className="mt-2.5 text-[11px] leading-snug text-slate-400">{props.note}</p>
      <p className="mt-1 text-[11px] leading-snug text-slate-300">
        * Order, shared-ticker counts and the low-trading mark: {props.computedDisclaimer} {props.rankingRule}
      </p>
      <p className="mt-1 text-[11px] leading-snug text-slate-400">
        Names, tickers and pool names are {props.untrustedText.note.charAt(0).toLowerCase() + props.untrustedText.note.slice(1)}
      </p>
      <CoinGeckoAttributionFooter attribution={props.attribution} disclaimer={props.computedDisclaimer} />
    </CardShell>
  );
}
