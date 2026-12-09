"use client";

import React from "react";
import { BarChart3, ExternalLink, Eye, History, Radar, Search } from "lucide-react";
import { POOL_RISK_RULES } from "@/lib/ai/pool-scan-card";
import { formatScoutEventTime, type ScoutLogCardProps, type ScoutLogEvent, type ScoutLogWatched } from "@/lib/ai/scout-log-card";
import { countNoun } from "@/lib/ai/count-noun";
import {
  SCOUT_BAD_FIRST_PRICE_TEXT,
  formatPctChange,
  formatTokenPriceUsd,
  hasBadFirstPriceReading,
  type ScoutOutcomeRow,
  type ScoutOutcomes,
} from "@/lib/ai/scout-outcomes";
import {
  SCORECARD_NO_POOLS,
  formatScorecardTime,
  type ScorecardBucket,
  type ScoutScorecard,
} from "@/lib/ai/scout-scorecard";
import { CardShell, CoinGeckoAttributionFooter, formatUsd } from "./CardChrome";

export interface ScoutLogCardInteractiveProps extends ScoutLogCardProps {
  /** Opens the token dossier (`/token <mint>`). */
  onInspectToken?: (mint: string) => void;
}

const KIND_LABEL: Record<ScoutLogEvent["kind"], string> = {
  new_pool: "New pool",
  flag_change: "Flags changed",
  metric_move: "Liquidity / volume move",
};

// Neutral tones: a finding is a fact, not a signal to act on.
const KIND_TONE: Record<ScoutLogEvent["kind"], string> = {
  new_pool: "border-violet-400/40 bg-violet-500/10 text-violet-200",
  flag_change: "border-amber-400/40 bg-amber-500/10 text-amber-200",
  metric_move: "border-slate-500/50 bg-slate-800/60 text-slate-200",
};

/** Dates are relative to the scan time shown on the card (or now for the saved sample). */
function when(iso: string | null, reference: string | null): string {
  return formatScoutEventTime(iso, reference ?? new Date().toISOString());
}

function InspectButton({ mint, onInspectToken }: { mint: string | null; onInspectToken?: (mint: string) => void }) {
  if (!mint || !onInspectToken) return null;
  return (
    <button
      type="button"
      onClick={() => onInspectToken(mint)}
      aria-label="Inspect token dossier"
      className="inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-md border border-violet-400/40 bg-violet-500/10 px-3 py-2 text-xs font-medium text-violet-200 hover:border-violet-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-400"
    >
      <Search className="h-3.5 w-3.5" aria-hidden="true" />
      Inspect
    </button>
  );
}

function EventRow({
  event,
  reference,
  onInspectToken,
}: {
  event: ScoutLogEvent;
  reference: string | null;
  onInspectToken?: (mint: string) => void;
}) {
  return (
    <li className="rounded-lg border border-slate-800 bg-slate-900/60 p-2.5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${KIND_TONE[event.kind]}`} title="App-computed — not a CoinGecko field.">
              {KIND_LABEL[event.kind]}*
            </span>
            <time dateTime={event.at} title={event.at} className="font-mono text-[10px] text-slate-400">
              {when(event.at, reference)}
            </time>
          </div>
          <p className="mt-1 break-words text-sm text-white">{event.pool}</p>
          <p className="font-mono text-[11px] text-slate-400">{event.mint}</p>
          <ul className="mt-1 space-y-0.5">
            {event.notes.map((note, i) => (
              <li key={i} className="break-words text-xs text-slate-300">
                {note}
              </li>
            ))}
          </ul>
        </div>
        <InspectButton mint={event.tokenMint} onInspectToken={onInspectToken} />
      </div>
    </li>
  );
}

function WatchedRow({ row, saved }: { row: ScoutLogWatched; saved: boolean }) {
  return (
    <li className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 border-b border-slate-800/70 py-1.5 last:border-b-0">
      <span className="min-w-0 break-words text-xs text-slate-200">
        {row.pool} <span className="font-mono text-[11px] text-slate-400">{row.mint}</span>
      </span>
      <span className="font-mono text-[11px] text-slate-400">
        {saved
          ? "sample · no figures"
          : `age ${row.age} · liq ${formatUsd(row.liquidityUsd, true).replace("—", "n/a")} · vol ${formatUsd(row.volume24hUsd, true).replace("—", "n/a")} · ${row.tag}*`}
      </span>
      {row.note ? <span className="w-full text-[11px] leading-snug text-amber-200">{row.note}</span> : null}
    </li>
  );
}

function money(value: number | null): string {
  return formatUsd(value, true).replace("—", "n/a");
}

const price = formatTokenPriceUsd;

function changeTone(pct: number | null): string {
  if (pct === null) return "text-slate-400";
  return pct <= -50 ? "text-amber-200" : "text-slate-200";
}

function OutcomeRow({ row, reference }: { row: ScoutOutcomeRow; reference: string | null }) {
  const awaiting = row.status === "awaiting_check";
  // A price "gain" no pool makes (see isImplausibleScoutPriceChange): the figure is never printed.
  const badFirstPrice = hasBadFirstPriceReading(row);
  return (
    <li data-testid="scout-outcome-row" data-status={row.status} className="border-b border-slate-800/70 py-1.5 last:border-b-0">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
        <span className="min-w-0 break-words text-xs text-slate-200">
          {row.pool} <span className="font-mono text-[11px] text-slate-400">{row.mint}</span>
        </span>
        <span className="font-mono text-[11px] text-slate-400">
          first seen {row.age} ago · {row.firstTag} then*
        </span>
      </div>
      {awaiting ? (
        <p className="font-mono text-[11px] text-slate-400">
          then liq {money(row.liquidityThenUsd)} · price {price(row.priceThenUsd)} · {row.statusText}
        </p>
      ) : (
        <p className="font-mono text-[11px] text-slate-300">
          liq {money(row.liquidityThenUsd)} → {money(row.liquidityNowUsd)}{" "}
          <span className={changeTone(row.liquidityChangePct)}>({formatPctChange(row.liquidityChangePct)}*)</span> ·{" "}
          {badFirstPrice ? (
            <span data-testid="scout-outcome-bad-price">
              price now {price(row.priceNowUsd)} <span className="text-amber-200">({SCOUT_BAD_FIRST_PRICE_TEXT}*)</span>
            </span>
          ) : (
            <>
              price {price(row.priceThenUsd)} → {price(row.priceNowUsd)}{" "}
              <span className={changeTone(row.priceChangePct)}>({formatPctChange(row.priceChangePct)}*)</span>
            </>
          )}
        </p>
      )}
      {!awaiting && row.status !== "tracked" ? <p className="text-[11px] leading-snug text-amber-200">{row.statusText}</p> : null}
      {row.lastCheckedAt ? (
        <p className="font-mono text-[10px] text-slate-400">checked {formatScoutEventTime(row.lastCheckedAt, reference ?? row.lastCheckedAt)}</p>
      ) : null}
    </li>
  );
}

function OutcomesSection({ outcomes, reference }: { outcomes: ScoutOutcomes; reference: string | null }) {
  return (
    <section data-testid="scout-outcomes" data-state={outcomes.state} aria-label="Then vs now">
      <h3 className="mt-3 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-400">
        <History className="h-3.5 w-3.5" aria-hidden="true" />
        Then vs now
      </h3>
      {outcomes.summary ? <p className="mt-1 text-xs font-medium text-slate-200">{outcomes.summary}*</p> : null}
      {outcomes.rows.length > 0 ? (
        <ul className="mt-1">
          {outcomes.rows.map((row) => (
            <OutcomeRow key={row.poolAddress} row={row} reference={reference} />
          ))}
        </ul>
      ) : null}
      <p className="mt-1 text-[11px] leading-snug text-slate-400">{outcomes.note}</p>
    </section>
  );
}

function BucketRow({ bucket }: { bucket: ScorecardBucket }) {
  const medians = [
    bucket.medianLiquidityChangePct !== null ? `median liq ${formatPctChange(bucket.medianLiquidityChangePct)}*` : null,
    bucket.medianPriceChangePct !== null ? `median price ${formatPctChange(bucket.medianPriceChangePct)}*` : null,
  ].filter(Boolean);
  const share = bucket.goneOrLostHalfPct === null ? "" : ` (${Math.round(bucket.goneOrLostHalfPct)}%*)`;
  return (
    <li data-testid="scout-scorecard-bucket" data-bucket={bucket.id} className="border-b border-slate-800/70 py-1 last:border-b-0">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <span className="text-xs text-slate-200">{bucket.label}</span>
        {bucket.smallSample && bucket.followed > 0 ? (
          <span className="font-mono text-[10px] text-slate-400">small sample: counts only</span>
        ) : null}
      </div>
      <p className="font-mono text-[11px] text-slate-300">
        {bucket.followed} followed · {bucket.rechecked} re-checked
        {bucket.rechecked > 0 ? (
          <>
            {" "}
            · liquidity gone {bucket.liquidityGone} · down more than half {bucket.lostMoreThanHalf} · together {bucket.goneOrLostHalf} of {bucket.rechecked}
            {share}
          </>
        ) : null}
      </p>
      {medians.length > 0 ? <p className="font-mono text-[11px] text-slate-300">{medians.join(" · ")}</p> : null}
    </li>
  );
}

function ScorecardSection({ scorecard }: { scorecard: ScoutScorecard }) {
  const observed = scorecard.state === "observed";
  return (
    <section data-testid="scout-scorecard" data-state={scorecard.state} aria-label="Scorecard">
      <h3 className="mt-3 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-400">
        <BarChart3 className="h-3.5 w-3.5" aria-hidden="true" />
        Scorecard
      </h3>
      {observed ? (
        <>
          {scorecard.headline ? <p className="mt-1 text-xs font-medium text-slate-200">{scorecard.headline}*</p> : null}
          <p className="mt-1 font-mono text-[11px] text-slate-400">
            {scorecard.followed} followed · {scorecard.rechecked} re-checked · window {formatScorecardTime(scorecard.window.firstSeenFrom)} to{" "}
            {formatScorecardTime(scorecard.window.lastCheckedTo)}
          </p>
          <h4 className="mt-2 text-[11px] font-medium text-slate-300">By flags at first sight</h4>
          <ul>
            {scorecard.byFlags.map((b) => (
              <BucketRow key={b.id} bucket={b} />
            ))}
          </ul>
          <h4 className="mt-2 text-[11px] font-medium text-slate-300">By the token&apos;s GT Score at first sight</h4>
          <ul>
            {scorecard.byGtScore.map((b) => (
              <BucketRow key={b.id} bucket={b} />
            ))}
          </ul>
        </>
      ) : scorecard.state !== "newest_feed_only" ? (
        <p className="mt-1 text-xs text-slate-300">{SCORECARD_NO_POOLS}.</p>
      ) : null}
      <p className="mt-1 text-[11px] leading-snug text-slate-400">{scorecard.note}</p>
      <p className="mt-1 flex flex-wrap items-center gap-x-2 text-[11px] text-slate-400">
        <a
          href={scorecard.attributionUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-6 items-center gap-1 font-medium text-emerald-300/90 underline decoration-emerald-500/40 underline-offset-2 hover:text-emerald-200 max-lg:min-h-10"
        >
          {scorecard.attribution}
          <ExternalLink className="h-3 w-3" aria-hidden="true" />
        </a>
        <span>* {scorecard.computedDisclaimer}</span>
      </p>
    </section>
  );
}

export function ScoutLogCard({ onInspectToken, ...props }: ScoutLogCardInteractiveProps) {
  const saved = props.dataFreshness === "saved_sample";
  const live = props.dataFreshness === "live";
  const freshness = saved ? "Saved sample · not live" : live ? "Live" : "Partly saved";
  const subtitle = saved
    ? `Saved sample${props.asOf ? ` from ${props.asOf.slice(0, 16).replace("T", " ")} UTC` : ""} · no live CoinGecko pool data · nothing compared`
    : `CoinGecko onchain · scan ${when(props.asOf, props.asOf)} · watching since ${when(props.watchingSince, props.asOf)} · ${countNoun(props.scansCompared, "scan")} compared`;
  return (
    <CardShell
      badge="Scout"
      badgeTone="violet"
      title={props.title}
      subtitleWrap
      subtitle={subtitle}
      rightSlot={
        <span
          className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
            live ? "border-emerald-400/40 bg-emerald-500/10 text-emerald-200" : "border-amber-400/50 bg-amber-500/15 text-amber-200"
          }`}
        >
          {freshness}
        </span>
      }
    >
      {props.staleNote ? (
        <p role="status" className="mb-2 rounded-md border border-amber-400/50 bg-amber-500/15 px-2.5 py-1.5 text-xs font-medium text-amber-100">
          {props.staleNote}
        </p>
      ) : null}
      <p className="text-[11px] leading-snug text-slate-300">{props.note}</p>

      <h3 className="mt-3 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-400">
        <Radar className="h-3.5 w-3.5" aria-hidden="true" />
        Findings
      </h3>
      {props.events.length === 0 ? (
        <p className="mt-1 text-xs text-slate-400">
          {props.status === "not_live"
            ? "No live scans compared yet."
            : props.scansCompared > 0
              ? "No findings logged yet."
              : "No findings yet: later scans are compared with this one."}
        </p>
      ) : (
        <ul className="mt-1.5 flex flex-col gap-2">
          {props.events.map((event, i) => (
            <EventRow key={`${event.at}-${event.mint}-${event.kind}-${i}`} event={event} reference={props.asOf} onInspectToken={onInspectToken} />
          ))}
        </ul>
      )}

      {props.watched.length > 0 ? (
        <>
          <h3 className="mt-3 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-400">
            <Eye className="h-3.5 w-3.5" aria-hidden="true" />
            {saved ? "Sample pools (not watched)" : "Watching now"}
          </h3>
          <ul className="mt-1">
            {props.watched.map((row, i) => (
              <WatchedRow key={`${row.mint}-${i}`} row={row} saved={saved} />
            ))}
          </ul>
        </>
      ) : null}

      {props.outcomes ? <OutcomesSection outcomes={props.outcomes} reference={props.asOf} /> : null}
      {props.scorecard ? <ScorecardSection scorecard={props.scorecard} /> : null}

      <p className="mt-2.5 text-[11px] leading-snug text-slate-400">{props.readOnlyNote}</p>
      <p className="mt-1 text-[11px] leading-snug text-slate-300">
        * Findings, flags, moves and then-vs-now changes: {props.computedDisclaimer} {POOL_RISK_RULES} Pool names are quoted as data; names that read
        like advice or instructions are withheld. Not investment advice.
      </p>
      <CoinGeckoAttributionFooter attribution={props.attribution} disclaimer={props.computedDisclaimer} />
    </CardShell>
  );
}
