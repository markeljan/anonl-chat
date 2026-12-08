"use client";

import { formatUtcTime } from "@/lib/utc-time";
import React, { useMemo } from "react";
import { ArrowLeftRight, ExternalLink, ListChecks, ShieldAlert, ShieldQuestion } from "lucide-react";
import { SWAP_ASSETS } from "@/lib/ai/swap-assets";
import {
  GOOD_GT_SCORE_FLOOR,
  LOW_HOLDER_COUNT,
  POOL_RISK_RULES,
  formatGtScore,
  formatPoolRiskTag,
  gtScoreStatus,
  type AuthorityStatus,
  type PoolRiskTag,
} from "@/lib/ai/pool-scan-card";
import {
  HONEYPOT_FLAG,
  type DossierCandle,
  type DossierHolderPoint,
  type DossierHoldersTraders,
  type DossierTrade,
  type HoldersPartStatus,
  PART_NOT_ON_PLAN_TEXT,
  TRADERS_NOT_COVERED_TEXT,
  type TokenDossierCardProps,
} from "@/lib/ai/token-dossier-card";
import { isAnonlSwapWithoutLiquidity } from "@/lib/solana/anonl-token";
import { CardShell, CoinGeckoAttributionFooter, CopyPillButton, formatSignedPct, formatUsd, truncateMiddle } from "./CardChrome";
import { DossierQuotePreview } from "./DossierQuotePreview";
import { formatPoolAge, formatScanUsd } from "./PoolScanCard";

export interface TokenDossierCardInteractiveProps extends TokenDossierCardProps {
  onBuildBlink?: (info: { symbol: string; coinId: string; solanaMint?: string }) => void;
}

const RISK_TONE: Record<PoolRiskTag, string> = {
  // Neutral on purpose: zero flags is a count, not an endorsement.
  no_flags: "border-slate-500/50 bg-slate-800/60 text-slate-200",
  caution: "border-amber-400/40 bg-amber-500/10 text-amber-200",
  high_risk: "border-rose-400/40 bg-rose-500/10 text-rose-200",
  unchecked: "border-slate-500/50 bg-slate-800/60 text-slate-300",
};

function RiskIcon({ tag }: { tag: PoolRiskTag }) {
  const cls = "h-3.5 w-3.5";
  if (tag === "no_flags") return <ListChecks className={cls} aria-hidden="true" />;
  if (tag === "unchecked") return <ShieldQuestion className={cls} aria-hidden="true" />;
  return <ShieldAlert className={cls} aria-hidden="true" />;
}

function authorityText(status: AuthorityStatus, checked: boolean): { value: string; tone: string } {
  if (!checked) return { value: "Not checked", tone: "text-slate-400" };
  return status === "revoked" ? { value: "Revoked", tone: "text-emerald-300" } : { value: "Not reported", tone: "text-amber-300" };
}

function Fact({ label, value, tone = "text-slate-100" }: { label: string; value: string; tone?: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-[10px] uppercase tracking-wide text-slate-400">{label}</dt>
      <dd className={`truncate font-mono text-xs ${tone}`}>{value}</dd>
    </div>
  );
}

/**
 * The token's own GT Score as CoinGecko token info returned it (a CoinGecko field, covered by the
 * card's CoinGecko attribution, not the app-computed label); amber when below the good_gt_score floor.
 */
function gtScoreFact(props: Pick<TokenDossierCardProps, "gtScore" | "gtScoreStatus" | "riskTag">): { value: string; tone: string } {
  switch (props.gtScoreStatus ?? gtScoreStatus(props)) {
    case "meets_floor":
      return { value: formatGtScore(props.gtScore), tone: "text-slate-100" };
    case "below_floor":
      return { value: `${formatGtScore(props.gtScore)} < ${GOOD_GT_SCORE_FLOOR}`, tone: "text-amber-300" };
    case "missing":
      return { value: "Not returned", tone: "text-amber-300" };
    case "info_unavailable":
      return { value: "Info unavailable", tone: "text-amber-300" };
    default:
      return { value: "Not in sample", tone: "text-slate-400" };
  }
}

const CHART_W = 400;
const CHART_H = 140;
const PAD_Y = 8;

/** OHLC candles in USD. Scales to the card width; no axis claims beyond the high/low shown. */
export function DossierCandles({ candles, timeframe }: { candles: DossierCandle[]; timeframe: string }) {
  const shapes = useMemo(() => {
    if (candles.length === 0) return null;
    const lo = Math.min(...candles.map((c) => c.l));
    const hi = Math.max(...candles.map((c) => c.h));
    const span = hi - lo || Math.max(hi * 0.01, 1e-12);
    const y = (v: number) => PAD_Y + (1 - (v - lo) / span) * (CHART_H - PAD_Y * 2);
    const slot = CHART_W / candles.length;
    const body = Math.max(1, slot * 0.6);
    return {
      lo,
      hi,
      items: candles.map((c, i) => {
        const x = i * slot + slot / 2;
        const up = c.c >= c.o;
        const top = y(Math.max(c.o, c.c));
        const bottom = y(Math.min(c.o, c.c));
        return { key: c.t, x, up, wickTop: y(c.h), wickBottom: y(c.l), top, height: Math.max(1, bottom - top), body };
      }),
    };
  }, [candles]);

  if (!shapes) return null;
  const first = candles[0];
  const last = candles[candles.length - 1];
  return (
    <figure className="m-0">
      <svg
        viewBox={`0 0 ${CHART_W} ${CHART_H}`}
        preserveAspectRatio="none"
        className="block h-36 w-full rounded-md border border-slate-800 bg-slate-900/70"
        role="img"
        aria-label={`${candles.length} ${timeframe} price candles in USD, low ${formatUsd(shapes.lo)}, high ${formatUsd(shapes.hi)}`}
      >
        {shapes.items.map((s, i) => (
          <g key={`${s.key}-${i}`} className={s.up ? "text-emerald-400" : "text-rose-400"}>
            <line x1={s.x} x2={s.x} y1={s.wickTop} y2={s.wickBottom} stroke="currentColor" strokeWidth={1} vectorEffect="non-scaling-stroke" />
            <rect x={s.x - s.body / 2} y={s.top} width={s.body} height={s.height} fill="currentColor" />
          </g>
        ))}
      </svg>
      <figcaption className="mt-1 flex flex-wrap justify-between gap-x-3 text-[10px] text-slate-400">
        <span>
          {candles.length} × {timeframe} candles (USD) · {new Date(first.t * 1000).toISOString().slice(5, 16).replace("T", " ")}–
          {new Date(last.t * 1000).toISOString().slice(5, 16).replace("T", " ")} UTC
        </span>
        <span className="font-mono">
          L {formatUsd(shapes.lo)} · H {formatUsd(shapes.hi)}
        </span>
      </figcaption>
    </figure>
  );
}

function TradeRow({ trade, saved }: { trade: DossierTrade; saved: boolean }) {
  return (
    <li className="grid grid-cols-[3rem_1fr_auto] items-center gap-2 py-1 text-xs">
      <span className={`font-semibold uppercase ${trade.side === "buy" ? "text-emerald-300" : "text-rose-300"}`}>{trade.side}</span>
      <span className="truncate font-mono text-slate-200">
        {formatScanUsd(trade.volumeUsd, saved)} @ {trade.priceUsd === null ? "n/a" : formatUsd(trade.priceUsd)}
      </span>
      <span className="font-mono text-[11px] text-slate-400">{formatUtcTime(trade.timestamp)}</span>
    </li>
  );
}


/** https only, deduplicated; handles must match the platform's pattern. */
export function socialLinks(socials: TokenDossierCardProps["socials"]): Array<{ href: string; label: string }> {
  const links = new Map<string, string>();
  const addHttps = (raw: string, label?: string) => {
    try {
      const url = new URL(raw);
      if (url.protocol === "https:" && !url.username && !url.password && !links.has(url.href)) {
        links.set(url.href, label ?? url.hostname.replace(/^www\./, ""));
      }
    } catch {
      // Dropped: not a URL.
    }
  };
  for (const site of socials.websites) addHttps(site);
  if (socials.twitterHandle && /^[A-Za-z0-9_]{1,15}$/.test(socials.twitterHandle)) addHttps(`https://x.com/${socials.twitterHandle}`, `@${socials.twitterHandle}`);
  if (socials.telegramHandle && /^[A-Za-z0-9_]{5,32}$/.test(socials.telegramHandle)) addHttps(`https://t.me/${socials.telegramHandle}`, `t.me/${socials.telegramHandle}`);
  if (socials.discordUrl) addHttps(socials.discordUrl, "Discord");
  return [...links].map(([href, label]) => ({ href, label }));
}

const MISSING_TEXT: Record<TokenDossierCardProps["missing"][number], string> = {
  token_info: "Token info unavailable",
  pool: "No pool returned",
  candles: "Candles unavailable",
  trades: "Trades unavailable",
  holders: "Top holders unavailable right now",
  top_traders: "Top traders unavailable right now",
  holders_chart: "Holders chart unavailable right now",
};

/** Signed compact USD for CoinGecko PnL fields, shown as given. */
export function formatSignedUsd(value: number | null): string {
  if (value === null) return "n/a";
  const sign = value > 0 ? "+" : value < 0 ? "−" : "";
  return `${sign}${formatUsd(Math.abs(value), true)}`;
}

function pnlTone(value: number | null): string {
  if (value === null) return "text-slate-400";
  return value > 0 ? "text-emerald-300" : value < 0 ? "text-rose-300" : "text-slate-300";
}

/** CoinGecko's own address label, quoted as theirs. We never label an address ourselves. */
function CoinGeckoLabel({ label }: { label: string | null }) {
  if (!label) return null;
  return (
    <span className="min-w-0 max-w-full rounded border border-slate-600 px-1 text-[10px] text-slate-300 [overflow-wrap:anywhere]" title="Address label from CoinGecko">
      CoinGecko label: {label}
    </span>
  );
}

const TREND_W = 400;
const TREND_H = 48;

/** Holder count line from CoinGecko's holders chart. */
export function HoldersTrend({ points }: { points: DossierHolderPoint[] }) {
  if (points.length < 2) return null;
  const counts = points.map((p) => p.count);
  const lo = Math.min(...counts);
  const hi = Math.max(...counts);
  const span = hi - lo || 1;
  const path = points
    .map((p, i) => `${i === 0 ? "M" : "L"}${((i / (points.length - 1)) * TREND_W).toFixed(1)},${(4 + (1 - (p.count - lo) / span) * (TREND_H - 8)).toFixed(1)}`)
    .join(" ");
  const first = points[0];
  const last = points[points.length - 1];
  return (
    <figure className="m-0">
      <svg
        viewBox={`0 0 ${TREND_W} ${TREND_H}`}
        preserveAspectRatio="none"
        className="block h-12 w-full rounded-md border border-slate-800 bg-slate-900/70 text-cyan-300"
        role="img"
        aria-label={`Holder count from ${first.count.toLocaleString("en-US")} to ${last.count.toLocaleString("en-US")}`}
      >
        <path d={path} fill="none" stroke="currentColor" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
      </svg>
      <figcaption className="mt-1 flex flex-wrap justify-between gap-x-3 text-[10px] text-slate-400">
        <span>
          Holders {first.count.toLocaleString("en-US")} → {last.count.toLocaleString("en-US")} · {first.t.slice(5, 16).replace("T", " ")}–
          {last.t.slice(5, 16).replace("T", " ")} UTC
        </span>
        <span>CoinGecko holders chart</span>
      </figcaption>
    </figure>
  );
}

/** "7h 11m", "2d 4h", "45m": the span the holder change is measured over. */
export function formatChartWindow(minutes: number): string {
  const d = Math.floor(minutes / 1440);
  const h = Math.floor((minutes % 1440) / 60);
  const m = minutes % 60;
  if (d > 0) return `${d}d ${h}h`;
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

const PART_NAME = { holders: "Top holders", topTraders: "Top traders", holdersChart: "Holders chart" } as const;
const PART_SECTION = { holders: "holders", topTraders: "top_traders", holdersChart: "holders_chart" } as const;

/** Why a part has no rows. "unavailable" is a gap (amber); the others are neutral facts. */
function PartNotice({ part, status }: { part: keyof typeof PART_NAME; status: HoldersPartStatus }) {
  if (status === "ok") return null;
  if (status === "unavailable") return <p className="mt-2 text-[11px] text-amber-200">{MISSING_TEXT[PART_SECTION[part]]}</p>;
  const text = status === "not_covered" ? TRADERS_NOT_COVERED_TEXT : `${PART_NAME[part]}: ${PART_NOT_ON_PLAN_TEXT}.`;
  return <p className="mt-2 text-[11px] text-slate-400">{text}</p>;
}

export function HoldersTradersSection({ data, disclaimer }: { data: DossierHoldersTraders | null; disclaimer: string }) {
  if (!data) return null;
  const { holders, traders, holdersTrend: trend, computed, status } = data;
  return (
    <section aria-label="Holders and traders" className="mt-3 min-w-0 rounded-lg border border-slate-800 bg-slate-900/60 p-2.5">
      <h3 className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Holders and traders · CoinGecko onchain (beta)</h3>

      {trend.length >= 2 ? (
        <div className="mt-2">
          <HoldersTrend points={trend} />
          {computed.holderChangePct !== null && computed.holderChangeWindowMinutes !== null ? (
            <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-300">
              <span>
                Holders {formatSignedPct(computed.holderChangePct)} over the last {formatChartWindow(computed.holderChangeWindowMinutes)} of
                CoinGecko&apos;s holders chart
              </span>
              <span className="rounded border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 text-[10px] text-amber-200">{disclaimer}</span>
            </div>
          ) : null}
        </div>
      ) : status.holdersChart === "ok" ? (
        <p className="mt-2 text-xs text-slate-400">CoinGecko returned too few holders chart points to draw.</p>
      ) : (
        <PartNotice part="holdersChart" status={status.holdersChart} />
      )}

      {holders.length > 0 ? (
        <div className="mt-2">
          <p className="text-[10px] text-slate-400">
            Top holders · share of total supply
            {data.holdersUpdatedAt ? ` · updated ${data.holdersUpdatedAt.slice(0, 16).replace("T", " ")} UTC` : ""}
          </p>
          <ol aria-label="Top holders" className="divide-y divide-slate-800">
            {holders.map((h) => (
              <li key={`${h.rank}-${h.address}`} className="grid grid-cols-[1.5rem_minmax(0,1fr)_auto] items-center gap-2 py-1 text-xs">
                <span className="font-mono text-slate-400">#{h.rank}</span>
                <span className="flex min-w-0 flex-wrap items-center gap-x-1.5">
                  <span className="shrink-0 font-mono text-slate-200" title={h.address}>
                    {truncateMiddle(h.address, 4, 4)}
                  </span>
                  <CoinGeckoLabel label={h.label} />
                </span>
                <span className="text-right font-mono tabular-nums text-slate-100">
                  {h.sharePct === null ? "n/a" : `${h.sharePct.toFixed(2)}%`}
                  <span className="ml-1.5 text-[11px] text-slate-400">{formatUsd(h.valueUsd, true)}</span>
                </span>
              </li>
            ))}
          </ol>
        </div>
      ) : status.holders === "ok" ? (
        <p className="mt-2 text-xs text-slate-400">CoinGecko returned no top holders.</p>
      ) : (
        <PartNotice part="holders" status={status.holders} />
      )}

      {traders.length > 0 ? (
        <div className="mt-2">
          <p className="text-[10px] text-slate-400">Top traders · CoinGecko order (realized PnL, highest first) · PnL in USD as given</p>
          <ol aria-label="Top traders" className="divide-y divide-slate-800">
            {traders.map((t, i) => (
              <li key={`${t.address}-${i}`} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 py-1 text-xs">
                <span className="flex min-w-0 flex-wrap items-center gap-x-1.5">
                  <span className="shrink-0 font-mono text-slate-200" title={t.address}>
                    {truncateMiddle(t.address, 4, 4)}
                  </span>
                  <CoinGeckoLabel label={t.label} />
                </span>
                <span className="text-right font-mono text-[11px] tabular-nums">
                  <span className={pnlTone(t.realizedPnlUsd)}>R {formatSignedUsd(t.realizedPnlUsd)}</span>
                  <span className={`ml-1.5 ${pnlTone(t.unrealizedPnlUsd)}`}>U {formatSignedUsd(t.unrealizedPnlUsd)}</span>
                </span>
                <span className="col-span-2 text-[10px] text-slate-400">
                  {t.buyCount ?? "n/a"} buys · {t.sellCount ?? "n/a"} sells
                </span>
              </li>
            ))}
          </ol>
          <p className="mt-0.5 text-[10px] text-slate-400">R = realized PnL, U = unrealized PnL (CoinGecko fields).</p>
        </div>
      ) : status.topTraders === "ok" ? (
        <p className="mt-2 text-xs text-slate-400">CoinGecko returned no top traders.</p>
      ) : (
        <PartNotice part="topTraders" status={status.topTraders} />
      )}

      {holders.length > 0 || traders.length > 0 ? (
        <p className="mt-2 text-[10px] text-slate-400">Addresses are shortened here; full addresses are in the anonl_token_dossier JSON.</p>
      ) : null}
    </section>
  );
}

export function TokenDossierCard({ onBuildBlink, ...props }: TokenDossierCardInteractiveProps) {
  const saved = props.dataFreshness === "saved_sample";
  // The saved sample stands in for a different mint than the one asked about.
  const substitute = saved && props.requestedMint !== props.mint;
  const live = props.dataFreshness === "live";
  const checked = props.riskTag !== "unchecked";
  const pool = props.pool;
  // Re-check on the client: live data and a mint the verified Blink path already supports.
  const canSwap = Boolean(
    onBuildBlink && live && props.swapSymbol && SWAP_ASSETS[props.swapSymbol]?.mint === props.mint && !props.flags.includes(HONEYPOT_FLAG),
  );
  const canPreview = live && !props.swapSymbol && !Object.values(SWAP_ASSETS).some((asset) => asset.mint === props.mint)
    && !isAnonlSwapWithoutLiquidity({ outputMint: props.mint, outputSymbol: props.symbol });
  const links = socialLinks(props.socials);
  // Holders and traders list their own gaps inside their section.
  const coreMissing = props.missing.filter((m) => m !== "holders" && m !== "top_traders" && m !== "holders_chart");
  // Live data with sections CoinGecko did not return reads "Partly live", not a plain green "Live".
  const partial = !saved && (props.dataFreshness === "partly_saved" || props.missing.length > 0);
  const freshness = saved ? "Saved sample · not live" : partial ? "Partly live" : "Live";

  return (
    <CardShell
      badge="Dossier"
      badgeTone="violet"
      title={props.title}
      subtitleWrap
      subtitle={
        saved
          ? `Saved ${props.symbol} capture from ${props.asOf?.slice(0, 16).replace("T", " ") ?? "—"} UTC${substitute ? ` · not data for the requested mint` : ""}`
          : `${props.name ? `${props.name} · ` : ""}CoinGecko onchain${props.asOf ? ` · as of ${props.asOf.slice(0, 16).replace("T", " ")} UTC` : ""}`
      }
      rightSlot={
        <span
          className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
            saved || partial ? "border-amber-400/50 bg-amber-500/15 text-amber-200" : "border-emerald-400/40 bg-emerald-500/10 text-emerald-200"
          }`}
        >
          {freshness}
        </span>
      }
    >
      {substitute ? (
        // Keyless or CoinGecko down: say first, before any figure, that the asked-for mint was not looked up.
        <div role="note" aria-label="Requested mint not looked up" className="mb-2 rounded-md border border-amber-400/50 bg-amber-500/10 p-2 text-[11px] text-amber-100">
          <p className="font-semibold">Requested mint not looked up</p>
          <p className="mt-0.5 break-all font-mono text-amber-50">{props.requestedMint}</p>
          <p className="mt-1 leading-snug">
            Live CoinGecko data is unavailable, so nothing was fetched for this address. Everything below is a saved {props.symbol} sample
            {props.asOf ? ` from ${props.asOf.slice(0, 16).replace("T", " ")} UTC` : ""}, not data for this mint.
          </p>
        </div>
      ) : null}
      <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
        <span className="font-mono text-slate-300" title={props.mint}>
          {substitute ? `Sample mint (${props.symbol})` : "Mint"} {truncateMiddle(props.mint, 6, 6)}
        </span>
        <CopyPillButton value={props.mint} label={substitute ? `Copy ${props.symbol} sample mint` : "Copy mint"} className="min-h-10" />
      </div>

      <div className="mt-3 flex flex-wrap items-baseline justify-between gap-2">
        <p className="min-w-0 break-words text-sm font-semibold text-white">
          {pool ? pool.name : "No pool"}
          {pool?.dexName ? <span className="ml-1 text-xs font-normal text-slate-400">· {pool.dexName}</span> : null}
        </p>
        {pool?.priceUsd != null ? (
          <p className="font-mono text-sm tabular-nums text-white">
            {formatUsd(pool.priceUsd)}
            {pool.priceChange24hPct !== null ? (
              <span className={`ml-1.5 text-xs ${pool.priceChange24hPct >= 0 ? "text-emerald-300" : "text-rose-300"}`}>
                {formatSignedPct(pool.priceChange24hPct)} 24h
              </span>
            ) : null}
          </p>
        ) : null}
      </div>

      {pool && props.poolPick.skipped > 0 ? (
        <p className="mt-1 text-[10px] leading-snug text-slate-400">
          {props.poolPick.skipped === 1 ? "Skipped 1 earlier pool" : `Skipped ${props.poolPick.skipped} earlier pools`} in CoinGecko&apos;s order that state over
          $10M liquidity but traded under 1% of it in 24h.{" "}
          <span className="whitespace-nowrap rounded border border-amber-500/30 bg-amber-500/10 px-1 text-amber-200">{props.computedDisclaimer}</span>
        </p>
      ) : null}

      <div className="mt-2">
        {props.candles.length > 0 ? (
          <DossierCandles candles={props.candles} timeframe={props.candleTimeframe} />
        ) : (
          <p className="rounded-md border border-dashed border-slate-700 px-3 py-6 text-center text-xs text-slate-400">
            {pool ? "No candles returned for this pool" : "No pool, so no candles"}
          </p>
        )}
      </div>

      <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 sm:grid-cols-4">
        <Fact label="Liquidity" value={formatScanUsd(pool?.liquidityUsd ?? null, saved)} tone={pool?.liquidityUsd == null ? "text-slate-400" : undefined} />
        <Fact label="24h volume" value={formatScanUsd(pool?.volume24hUsd ?? null, saved)} tone={pool?.volume24hUsd == null ? "text-slate-400" : undefined} />
        <Fact label="FDV" value={formatScanUsd(pool?.fdvUsd ?? null, saved)} tone={pool?.fdvUsd == null ? "text-slate-400" : undefined} />
        <Fact label="Pool age" value={pool?.createdAt ? formatPoolAge(pool.createdAt, props.asOf) : "n/a"} />
        <Fact label="Mint auth" {...authorityText(props.mintAuthority, checked)} />
        <Fact label="Freeze auth" {...authorityText(props.freezeAuthority, checked)} />
        <Fact
          label="Top-10 share"
          value={props.top10HoldersPct === null ? "Not checked" : `${props.top10HoldersPct.toFixed(1)}%`}
          tone={props.top10HoldersPct === null ? "text-slate-400" : "text-slate-100"}
        />
        <Fact
          label="Holders"
          value={props.holdersCount === null ? "Not checked" : props.holdersCount.toLocaleString("en-US")}
          tone={props.holdersCount === null ? "text-slate-400" : props.holdersCount < LOW_HOLDER_COUNT ? "text-rose-300" : "text-slate-100"}
        />
        <Fact label="GT Score (CoinGecko)" {...gtScoreFact(props)} />
      </dl>
      {props.gtScoreNote ? (
        <p className="mt-1.5 text-[11px] leading-snug text-amber-200" role="note">
          {props.gtScoreNote}
        </p>
      ) : null}

      <section aria-label="Red flags" className="mt-3 rounded-lg border border-slate-800 bg-slate-900/60 p-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-xs font-semibold ${RISK_TONE[props.riskTag]}`}>
            <RiskIcon tag={props.riskTag} />
            {formatPoolRiskTag(props)}
          </span>
          <span className="rounded border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 text-[10px] text-amber-200">
            {props.computedDisclaimer}
          </span>
        </div>
        {props.flags.length > 0 ? (
          <ul className="mt-2 flex flex-wrap gap-1">
            {props.flags.map((flag) => (
              <li key={flag} className="rounded bg-rose-500/10 px-1.5 py-0.5 text-[11px] text-rose-200">
                {flag}
              </li>
            ))}
          </ul>
        ) : null}
        <p className="mt-2 text-[11px] leading-snug text-slate-400">{POOL_RISK_RULES}</p>
      </section>

      <section aria-label="Recent trades" className="mt-3">
        <h3 className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Recent trades (all pools)</h3>
        {props.trades.length > 0 ? (
          <ul className="divide-y divide-slate-800">
            {props.trades.map((trade, i) => (
              <TradeRow key={`${trade.txHash ?? "tx"}-${i}`} trade={trade} saved={saved} />
            ))}
          </ul>
        ) : (
          <p className="text-xs text-slate-400">No recent trades returned.</p>
        )}
      </section>

      <HoldersTradersSection data={props.holdersTraders ?? null} disclaimer={props.computedDisclaimer} />

      {links.length > 0 ? (
        <section aria-label="Deployer links" className="mt-3">
        <p className="text-[10px] font-semibold uppercase tracking-wide text-amber-200/90">Links supplied by the token deployer · unverified</p>
        <ul className="mt-1 flex flex-wrap gap-1.5">
          {links.map((link) => (
            <li key={link.href}>
              <a
                href={link.href}
                target="_blank"
                rel="noopener noreferrer nofollow"
                className="inline-flex min-h-10 items-center gap-1 rounded-md border border-dashed border-slate-600 px-2.5 text-xs text-slate-300 hover:border-amber-300/60"
              >
                {link.label}
                <ExternalLink className="h-3 w-3" aria-hidden="true" />
              </a>
            </li>
          ))}
        </ul>
        </section>
      ) : null}

      {coreMissing.length > 0 ? (
        <p className="mt-2 text-[11px] text-amber-200">{coreMissing.map((m) => MISSING_TEXT[m]).join(" · ")}</p>
      ) : null}

      {canSwap && props.swapSymbol ? (
        <button
          type="button"
          onClick={() => onBuildBlink?.({ symbol: props.swapSymbol as string, coinId: "", solanaMint: props.mint })}
          className="mt-3 inline-flex min-h-10 items-center gap-1.5 rounded-md border border-cyan-500/40 bg-cyan-500/10 px-3 py-2 text-xs font-medium text-cyan-200 hover:border-cyan-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-400"
        >
          <ArrowLeftRight className="h-3.5 w-3.5" aria-hidden="true" />
          Build {props.swapSymbol} swap Blink
        </button>
      ) : null}

      {canPreview ? <DossierQuotePreview key={props.mint} mint={props.mint} symbol={props.symbol} /> : null}

      <p className="mt-2.5 text-[11px] leading-snug text-slate-400">{props.note}</p>
      <CoinGeckoAttributionFooter attribution={props.attribution} disclaimer={props.computedDisclaimer} />
    </CardShell>
  );
}
