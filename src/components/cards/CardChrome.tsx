"use client";

import React, { useState } from "react";
import { Check, Copy, ExternalLink } from "lucide-react";

export function formatUsd(value: number | null | undefined, compact = false): string {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return "—";
  }
  if (compact) {
    if (Math.abs(value) >= 1_000_000_000) {
      return `$${(value / 1_000_000_000).toFixed(2)}B`;
    }
    if (Math.abs(value) >= 1_000_000) {
      return `$${(value / 1_000_000).toFixed(2)}M`;
    }
    if (Math.abs(value) >= 1_000) {
      return `$${(value / 1_000).toFixed(1)}K`;
    }
  }
  if (Math.abs(value) > 0 && Math.abs(value) < 0.01) {
    return `$${value.toPrecision(4)}`;
  }
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: Math.abs(value) < 1 ? 4 : 2,
  }).format(value);
}

export function formatSignedPct(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return "—";
  }
  const sign = value > 0 ? "+" : "";
  return `${sign}${value.toFixed(2)}%`;
}

export function truncateMiddle(value: string, head = 6, tail = 4): string {
  if (!value) return "";
  if (value.length <= head + tail + 3) return value;
  return `${value.slice(0, head)}…${value.slice(-tail)}`;
}

export function CopyPillButton({
  value,
  label,
  copiedLabel = "Copied",
  className = "",
  onCopy,
  absoluteUrl,
}: {
  value: string;
  label: string;
  copiedLabel?: string;
  className?: string;
  onCopy?: () => void;
  absoluteUrl?: boolean;
}) {
  const [copied, setCopied] = useState(false);

  const [manualValue, setManualValue] = useState("");
  const handleCopy = async () => {
    const text = absoluteUrl ? new URL(value, window.location.origin).href : value;
    try {
      await navigator.clipboard.writeText(text);
      setManualValue("");
      setCopied(true);
      onCopy?.();
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setManualValue(text);
      setCopied(false);
    }
  };

  if (manualValue) return <label className="grid text-xs text-slate-300">Copy manually<input className="mt-1 min-h-10 w-full rounded border border-slate-600 bg-slate-900 px-2 font-mono text-xs text-slate-100" readOnly value={manualValue} onFocus={(event) => event.target.select()} /></label>;

  return (
    <button
      type="button"
      onClick={handleCopy}
      className={`inline-flex min-h-10 items-center gap-1.5 rounded-md border border-slate-600/80 bg-slate-900/90 px-2.5 py-1 text-xs font-medium text-slate-200 transition hover:border-cyan-400/60 hover:text-cyan-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-400 ${className}`}
    >
      {copied ? (
        <Check className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
      ) : (
        <Copy className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
      )}
      <span>{copied ? copiedLabel : label}</span>
      <span className="sr-only" aria-live="polite">
        {copied ? `${label} copied to clipboard` : ""}
      </span>
    </button>
  );
}

/**
 * Freshness pill in a card header, same wording and colours as the scan and dossier cards:
 * green "Live" or amber "Saved sample · not live".
 */
export function FreshnessBadge({ freshness, testId }: { freshness: "live" | "saved_sample"; testId?: string }) {
  const saved = freshness === "saved_sample";
  return (
    <span
      data-testid={testId}
      className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
        saved ? "border-amber-400/50 bg-amber-500/15 text-amber-200" : "border-emerald-400/40 bg-emerald-500/10 text-emerald-200"
      }`}
    >
      {saved ? "Saved sample · not live" : "Live"}
    </span>
  );
}

function CoinGeckoLink({ label }: { label: string }) {
  return (
    <a
      href="https://www.coingecko.com"
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex min-h-10 items-center gap-1 font-medium text-emerald-300/90 underline decoration-emerald-500/40 underline-offset-2 hover:text-emerald-200"
    >
      <span>{label}</span>
      <ExternalLink className="h-3 w-3" aria-hidden="true" />
    </a>
  );
}

const DISCLAIMER_CHIP = "rounded border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 text-[10px] text-amber-200";

/** Footer for a card that shows no CoinGecko data: no credit, only what the card itself says. */
export function NoCoinGeckoFooter({ note, disclaimer }: { note: string; disclaimer?: string }) {
  return (
    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/90 pt-2.5 text-[11px] text-slate-400">
      <span data-testid="card-source-note" className="inline-flex min-h-10 items-center">{note}</span>
      {disclaimer ? <span className={DISCLAIMER_CHIP}>{disclaimer}</span> : null}
    </div>
  );
}

export function CoinGeckoAttributionFooter({
  attribution = "Data by CoinGecko API",
  disclaimer,
  scope,
}: {
  attribution?: string;
  disclaimer?: string;
  /** What on the card the credit covers, read before the link (e.g. "Cited context"). */
  scope?: string;
}) {
  const label = attribution.startsWith("Powered by CoinGecko API") ? "Powered by CoinGecko API" : "Data by CoinGecko API";

  return (
    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/90 pt-2.5 text-[11px] text-slate-400">
      {scope ? (
        <span data-testid="coingecko-credit-scope" className="inline-flex min-w-0 flex-wrap items-center gap-x-1">
          <span>{scope}:</span>
          <CoinGeckoLink label={label} />
        </span>
      ) : (
        <CoinGeckoLink label={label} />
      )}
      {attribution.includes("saved sample") && <span>Saved sample</span>}
      {attribution.includes("partly saved") && <span>Partly saved</span>}
      {disclaimer ? (
        <span className={DISCLAIMER_CHIP}>{disclaimer}</span>
      ) : null}
    </div>
  );
}

export function CardShell({
  badge,
  badgeTone = "cyan",
  title,
  subtitle,
  subtitleWrap = false,
  rightSlot,
  children,
}: {
  badge: string;
  badgeTone?: "cyan" | "emerald" | "amber" | "violet" | "rose";
  title: string;
  subtitle?: string;
  /** Wrap a long subtitle instead of truncating it (narrow screens). */
  subtitleWrap?: boolean;
  rightSlot?: React.ReactNode;
  children: React.ReactNode;
}) {
  const toneClasses: Record<typeof badgeTone, string> = {
    cyan: "border-cyan-400/40 bg-cyan-500/15 text-cyan-200",
    emerald: "border-emerald-400/40 bg-emerald-500/15 text-emerald-200",
    amber: "border-amber-400/40 bg-amber-500/15 text-amber-200",
    violet: "border-violet-400/40 bg-violet-500/15 text-violet-200",
    rose: "border-rose-400/40 bg-rose-500/15 text-rose-200",
  };

  return (
    <section
      aria-label={title}
      className="w-full min-w-0 overflow-hidden rounded-xl border border-slate-700/80 bg-slate-950/95 text-slate-100 shadow-lg [color-scheme:dark]"
    >
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 bg-gradient-to-r from-[#0e1c40] via-[#132654] to-[#0d1730] px-3.5 py-2.5">
        <div className="min-w-0 flex-auto sm:flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center rounded border px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider ${toneClasses[badgeTone]}`}
            >
              {badge}
            </span>
            <h2 className="break-words text-sm font-semibold text-white">{title}</h2>
          </div>
          {subtitle ? (
            <p className={`mt-0.5 text-xs text-slate-300 ${subtitleWrap ? "break-words" : "truncate"}`}>{subtitle}</p>
          ) : null}
        </div>
        {rightSlot ? <div className="shrink-0">{rightSlot}</div> : null}
      </header>
      <div className="min-w-0 p-3.5">{children}</div>
    </section>
  );
}
