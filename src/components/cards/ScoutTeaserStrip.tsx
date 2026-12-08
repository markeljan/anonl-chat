"use client";

import React from "react";
import { Radar } from "lucide-react";
import type { ScoutTeaser } from "@/lib/ai/scout-teaser";

export const SCOUT_TEASER_SCAN_PROMPT = "/scan new solana pools";
export const SCOUT_TEASER_LOG_PROMPT = "/scout";

/**
 * Compact first-screen strip: what the long-tail scout last saw, from the stored Scout log or the
 * recorded saved sample (never a fresh CoinGecko call), with its scan time in UTC.
 */
export function ScoutTeaserStrip({
  teaser,
  onRun,
  disabled = false,
}: {
  teaser: ScoutTeaser;
  onRun: (prompt: string) => void;
  disabled?: boolean;
}) {
  const sample = teaser.source === "saved_sample";
  const counts = [
    `${teaser.pools} newest Solana pool${teaser.pools === 1 ? "" : "s"}`,
    `${teaser.flagged} flagged*`,
    teaser.findings !== null && teaser.scansCompared !== null
      ? `${teaser.findings} finding${teaser.findings === 1 ? "" : "s"} in ${teaser.scansCompared} scan${teaser.scansCompared === 1 ? "" : "s"}`
      : null,
  ].filter(Boolean);
  return (
    <section
      aria-label="Latest from the scout"
      data-testid="scout-teaser"
      data-source={teaser.source}
      className="rounded-lg border border-violet-500/40 bg-slate-950/95 px-2.5 py-1 text-[11px] leading-snug text-slate-200"
    >
      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
        <Radar className="h-3.5 w-3.5 shrink-0 text-violet-300" aria-hidden="true" />
        <span className="font-semibold text-white">Latest from the scout</span>
        <span
          data-testid="scout-teaser-freshness"
          className={`rounded border px-1 py-px text-[10px] font-semibold ${
            sample ? "border-amber-400/50 bg-amber-500/15 text-amber-200" : "border-emerald-400/40 bg-emerald-500/10 text-emerald-200"
          }`}
        >
          {sample ? "Saved sample" : "Stored scout log"}
        </span>
        <time dateTime={teaser.scanAt} data-testid="scout-teaser-time" className="font-mono text-[10px] text-slate-300">
          {sample ? `captured ${teaser.scanLabel}` : `last scan ${teaser.scanLabel}`}
          {teaser.ageNote ? ` · ${teaser.ageNote}` : ""}
        </time>
      </div>
      <p className="mt-0.5 text-slate-300">
        {counts.join(" · ")}
        {teaser.latest ? <span className="hidden sm:inline"> · {teaser.latest}</span> : null}
      </p>
      {teaser.scorecard && !sample ? (
        // Hidden below sm: at 390 px the counts line already fills the width and the composer must not move.
        <p data-testid="scout-teaser-scorecard" className="mt-0.5 hidden text-slate-300 sm:block">
          {teaser.scorecard}*
        </p>
      ) : null}
      <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
        <button
          type="button"
          disabled={disabled}
          onClick={() => onRun(SCOUT_TEASER_SCAN_PROMPT)}
          className="ui-chip min-h-10 py-0.5 text-[11px] font-semibold lg:min-h-7"
        >
          Run /scan pools
        </button>
        <button
          type="button"
          disabled={disabled}
          onClick={() => onRun(SCOUT_TEASER_LOG_PROMPT)}
          className="ui-chip min-h-10 py-0.5 text-[11px] lg:min-h-7"
        >
          Open /scout log
        </button>
        <a
          href="https://www.coingecko.com"
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-6 min-w-6 items-center text-[10px] text-emerald-300 underline decoration-emerald-500/60 underline-offset-2 max-lg:min-h-10"
        >
          Data by CoinGecko API
        </a>
        <span className="text-[10px] text-amber-200">
          * <span>App-computed — not a CoinGecko field.</span>
        </span>
      </div>
    </section>
  );
}
