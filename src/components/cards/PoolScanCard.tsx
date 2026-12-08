"use client";

import React from "react";
import { ArrowLeftRight, ListChecks, Radar, Search, ShieldAlert, ShieldQuestion } from "lucide-react";
import { SWAP_ASSETS } from "@/lib/ai/swap-assets";
import {
  GOOD_GT_SCORE_FLOOR,
  LOW_HOLDER_COUNT,
  POOL_RISK_RULES,
  formatGtScore,
  gtScoreRowNote,
  gtScoreStatus,
  formatPoolAge,
  formatPoolRiskTag,
  type AuthorityStatus,
  type PoolRiskTag,
  type PoolScanCardProps,
  type PoolScanRow,
} from "@/lib/ai/pool-scan-card";
import { CardShell, CoinGeckoAttributionFooter, formatUsd, truncateMiddle } from "./CardChrome";

export interface PoolScanCardInteractiveProps extends PoolScanCardProps {
  onBuildBlink?: (info: { symbol: string; coinId: string; solanaMint?: string }) => void;
  /** Opens the token dossier (`/token <mint>`) for a row's long-tail token. */
  onInspectToken?: (mint: string) => void;
  /** Opens the scout log (`/scout`): what changed between scans. */
  onOpenScoutLog?: (mode: PoolScanCardProps["mode"]) => void;
}

export { formatPoolAge };

/** The one token mint that has a saved sample dossier in keyless mode (different from the scanned rows). */
export const SAVED_DOSSIER_SAMPLE_MINT = SWAP_ASSETS.WIF.mint;
export const SAVED_DOSSIER_SAMPLE_SYMBOL = "WIF" as const;

const AUTHORITY_LABEL: Record<AuthorityStatus, string> = {
  revoked: "Revoked",
  unknown: "Not reported",
};

const AUTHORITY_TONE: Record<AuthorityStatus, string> = {
  revoked: "text-emerald-300",
  unknown: "text-amber-300",
};

/** "Not checked" when no token info came back; otherwise the reported status. */
function authorityFact(status: AuthorityStatus, checked: boolean): { value: string; tone: string } {
  return checked
    ? { value: AUTHORITY_LABEL[status], tone: AUTHORITY_TONE[status] }
    : { value: "Not checked", tone: "text-slate-400" };
}

/** Missing live values read "n/a" (never "$0"); missing saved-sample values read "sample". */
export function formatScanUsd(value: number | null, saved: boolean): string {
  if (value === null) return saved ? "sample" : "n/a";
  return formatUsd(value, true);
}

const RISK_TONE: Record<PoolRiskTag, string> = {
  // Neutral on purpose: zero flags is a count, not an endorsement.
  no_flags: "border-slate-500/50 bg-slate-800/60 text-slate-200",
  caution: "border-amber-400/40 bg-amber-500/10 text-amber-200",
  high_risk: "border-rose-400/40 bg-rose-500/10 text-rose-200",
  unchecked: "border-slate-500/50 bg-slate-800/60 text-slate-300",
};

function RiskIcon({ tag }: { tag: PoolRiskTag }) {
  const cls = "h-3 w-3";
  if (tag === "no_flags") return <ListChecks className={cls} aria-hidden="true" />;
  if (tag === "unchecked") return <ShieldQuestion className={cls} aria-hidden="true" />;
  return <ShieldAlert className={cls} aria-hidden="true" />;
}

function Fact({ label, value, tone = "text-slate-100" }: { label: string; value: string; tone?: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-[10px] uppercase tracking-wide text-slate-400">{label}</dt>
      <dd className={`truncate font-mono text-xs ${tone}`}>{value}</dd>
    </div>
  );
}

/** The token's own GT Score as CoinGecko token info returned it; amber when it does not meet the good_gt_score floor. */
function gtFact(row: PoolScanRow, saved: boolean): { value: string; tone: string } {
  switch (gtScoreStatus(row)) {
    case "meets_floor":
      return { value: formatGtScore(row.gtScore), tone: "text-slate-100" };
    case "below_floor":
      return { value: `${formatGtScore(row.gtScore)} < ${GOOD_GT_SCORE_FLOOR}`, tone: "text-amber-300" };
    case "missing":
      return { value: "Not returned", tone: "text-amber-300" };
    case "info_unavailable":
      return { value: "Info unavailable", tone: "text-amber-300" };
    default:
      return { value: saved ? "Not in sample" : "n/a", tone: "text-slate-400" };
  }
}

function PoolRow({
  row,
  asOf,
  saved,
  keylessSample,
  onBuildBlink,
  onInspectToken,
}: {
  row: PoolScanRow;
  asOf: string | null;
  saved: boolean;
  keylessSample: boolean;
  onBuildBlink?: PoolScanCardInteractiveProps["onBuildBlink"];
  onInspectToken?: PoolScanCardInteractiveProps["onInspectToken"];
}) {
  const checked = row.riskTag !== "unchecked";
  const inspectNeedsLive = keylessSample && row.tokenMint !== SAVED_DOSSIER_SAMPLE_MINT;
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
            {[
              row.dexName || null,
              row.poolCreatedAt ? `age ${formatPoolAge(row.poolCreatedAt, asOf)}` : saved ? "age: sample" : "age n/a",
            ]
              .filter(Boolean)
              .join(" · ")}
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
          {formatPoolRiskTag(row)}*
        </span>
      </div>
      <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1.5 sm:grid-cols-4">
        <Fact label="Liquidity" value={formatScanUsd(row.liquidityUsd, saved)} tone={row.liquidityUsd === null ? "text-slate-400" : undefined} />
        <Fact label="24h volume" value={formatScanUsd(row.volume24hUsd, saved)} tone={row.volume24hUsd === null ? "text-slate-400" : undefined} />
        <Fact label="Mint auth" {...authorityFact(row.mintAuthority, checked)} />
        <Fact label="Freeze auth" {...authorityFact(row.freezeAuthority, checked)} />
        <Fact
          label="Top 10 hold"
          value={row.top10HoldersPct === null ? "Not checked" : `${row.top10HoldersPct.toFixed(1)}%`}
          tone={row.top10HoldersPct === null ? "text-slate-400" : "text-slate-100"}
        />
        <Fact
          label="Holders"
          value={row.holdersCount === null ? "Not checked" : row.holdersCount.toLocaleString("en-US")}
          tone={
            row.holdersCount === null
              ? "text-slate-400"
              : row.holdersCount < LOW_HOLDER_COUNT
                ? "text-rose-300"
                : "text-slate-100"
          }
        />
        <Fact label="Token GT Score" {...gtFact(row, saved)} />
      </dl>
      {gtScoreRowNote(row) ? (
        <p className="mt-1.5 text-[11px] leading-snug text-amber-200" role="note">
          {gtScoreRowNote(row)}
        </p>
      ) : null}
      {row.flags.length > 0 ? (
        <ul className="mt-2 flex flex-wrap gap-1">
          {row.flags.map((flag) => (
            <li key={flag} className="rounded bg-rose-500/10 px-1.5 py-0.5 text-[10px] text-rose-200">
              {flag}
            </li>
          ))}
        </ul>
      ) : null}
      {onInspectToken && row.tokenMint ? (
        inspectNeedsLive ? (
          <button
            type="button"
            disabled
            aria-label={`Inspect · needs live CoinGecko data (${row.tokenSymbol} token dossier)`}
            title="Inspecting this scanned mint needs live CoinGecko data"
            className="mt-2 mr-2 inline-flex min-h-10 cursor-not-allowed items-center gap-1.5 rounded-md border border-slate-700 bg-slate-900/70 px-3 py-2 text-xs font-medium text-slate-400"
          >
            <Search className="h-3.5 w-3.5" aria-hidden="true" />
            Inspect · needs live CoinGecko data
          </button>
        ) : (
          <button
            type="button"
            onClick={() => onInspectToken(row.tokenMint as string)}
            aria-label={`Inspect ${row.tokenSymbol} token dossier`}
            className="mt-2 mr-2 inline-flex min-h-10 items-center gap-1.5 rounded-md border border-violet-400/40 bg-violet-500/10 px-3 py-2 text-xs font-medium text-violet-200 hover:border-violet-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-400"
          >
            <Search className="h-3.5 w-3.5" aria-hidden="true" />
            Inspect
          </button>
        )
      ) : null}
      {canSwap && row.swapSymbol && row.tokenMint ? (
        <button
          type="button"
          onClick={() => onBuildBlink?.({ symbol: row.swapSymbol as string, coinId: "", solanaMint: row.tokenMint as string })}
          className="mt-2 inline-flex min-h-7 items-center gap-1.5 rounded-md border border-cyan-500/40 bg-cyan-500/10 px-2.5 py-1 text-xs font-medium text-cyan-200 hover:border-cyan-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-400 max-lg:min-h-10"
        >
          <ArrowLeftRight className="h-3.5 w-3.5" aria-hidden="true" />
          Build {row.swapSymbol} Blink
        </button>
      ) : null}
    </li>
  );
}

export function PoolScanCard({ onBuildBlink, onInspectToken, onOpenScoutLog, ...props }: PoolScanCardInteractiveProps) {
  const saved = props.dataFreshness === "saved_sample";
  const keylessSample = saved && props.liveLookups === "no_key";
  const freshness = saved ? "Saved sample · not live" : props.dataFreshness === "partly_saved" ? "Partly saved" : "Live";
  return (
    <CardShell
      badge="Long tail"
      badgeTone="violet"
      title={props.title}
      subtitleWrap
      subtitle={
        saved
          ? props.asOf
            ? `Saved scan capture from ${props.asOf.slice(0, 16).replace("T", " ")} UTC`
            : "Saved sample · no live CoinGecko pool data"
          : `CoinGecko onchain · checks=${props.checksUsed} · as of ${props.asOf ? props.asOf.slice(0, 16).replace("T", " ") : "—"} UTC`
      }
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
            <PoolRow key={`${row.poolAddress ?? row.tokenMint ?? row.pair}-${i}`} row={row} asOf={props.asOf} saved={saved} keylessSample={keylessSample} onBuildBlink={onBuildBlink} onInspectToken={onInspectToken} />
          ))}
        </ul>
      )}
      {props.note ? <p className="mt-2.5 text-[11px] leading-snug text-slate-400">{props.note}</p> : null}
      {keylessSample && onInspectToken ? (
        <p className="mt-2 text-[11px] leading-snug text-amber-200" role="note">
          Row inspection needs live CoinGecko data. Only {SAVED_DOSSIER_SAMPLE_SYMBOL} (a different token, not these rows) has a saved sample dossier.
        </p>
      ) : null}
      {(keylessSample && onInspectToken) || onOpenScoutLog ? (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          {keylessSample && onInspectToken ? (
            <button
              type="button"
              onClick={() => onInspectToken(SAVED_DOSSIER_SAMPLE_MINT)}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-md border border-amber-400/50 bg-amber-500/15 px-3 py-2 text-xs font-semibold text-amber-100 hover:bg-amber-500/25 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-300"
            >
              <Search className="h-3.5 w-3.5" aria-hidden="true" />
              Open saved {SAVED_DOSSIER_SAMPLE_SYMBOL} dossier sample (different token)
            </button>
          ) : null}
          {onOpenScoutLog ? (
            <button
              type="button"
              onClick={() => onOpenScoutLog(props.mode)}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-md border border-violet-400/40 bg-violet-500/10 px-3 py-2 text-xs font-medium text-violet-200 hover:border-violet-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-400"
            >
              <Radar className="h-3.5 w-3.5" aria-hidden="true" />
              {saved ? "Open scout log (saved sample)" : "Open scout log"}
            </button>
          ) : null}
        </div>
      ) : null}
      <p className="mt-1 text-[11px] leading-snug text-slate-300">
        * Risk tags: {props.computedDisclaimer} {POOL_RISK_RULES}
      </p>
      <p className="mt-1 text-[11px] leading-snug text-slate-400">
        Token GT Score is each token&apos;s own score from CoinGecko token info. checks=good_gt_score is CoinGecko&apos;s filter on the pool list and asks for at least {GOOD_GT_SCORE_FLOOR}; a row says so when its token&apos;s score is below that, not returned, or unknown because token info was unavailable.
      </p>
      <CoinGeckoAttributionFooter attribution={props.attribution} disclaimer={props.computedDisclaimer} />
    </CardShell>
  );
}
