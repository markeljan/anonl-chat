"use client";

import React, { useState } from "react";
import { MessageSquareQuote, Sparkles } from "lucide-react";
import type { NewsTweetCardProps } from "@/contracts/cards";
import {
  CardShell,
  CoinGeckoAttributionFooter,
  formatSignedPct,
  truncateMiddle,
} from "./CardChrome";

export interface NewsTweetCardInteractiveProps extends NewsTweetCardProps {
  onCiteAlpha?: (item: NewsTweetCardProps) => void;
}

export function NewsTweetCard({
  onCiteAlpha,
  ...props
}: NewsTweetCardInteractiveProps) {
  const [citedAck, setCitedAck] = useState(false);

  const delta = props.priceDeltaSincePostPct;
  const deltaPositive = (delta ?? 0) >= 0;
  const computedDisclaimer =
    props.disclaimer ||
    "Sentiment/conviction scores are app-computed, not CoinGecko fields.";

  const handleCite = () => {
    setCitedAck(true);
    if (onCiteAlpha) {
      onCiteAlpha(props);
    } else if (typeof window !== "undefined") {
      window.dispatchEvent(
        new CustomEvent("anonl:cite-alpha", {
          detail: props,
        }),
      );
    }
  };

  return (
    <CardShell
      badge="ALPHA WIRE"
      badgeTone="violet"
      title={props.authorLabel}
      subtitle={`${props.handle} · ${new Date(props.publishedAt).toLocaleString()}`}
      rightSlot={
        <div className="flex flex-wrap items-center gap-1.5">
          {delta !== null && delta !== undefined ? (
            <span
              className={`rounded-full border px-2 py-0.5 text-xs font-semibold tabular-nums ${
                deltaPositive
                  ? "border-emerald-400/40 bg-emerald-500/15 text-emerald-300"
                  : "border-rose-400/40 bg-rose-500/15 text-rose-300"
              }`}
            >
              {formatSignedPct(delta)} since post
            </span>
          ) : null}
          {typeof props.convictionScore === "number" ? (
            <span className="rounded-full border border-violet-400/40 bg-violet-500/15 px-2 py-0.5 text-xs font-semibold tabular-nums text-violet-200">
              Conviction {Math.round(props.convictionScore)}/100
            </span>
          ) : null}
        </div>
      }
    >
      <div className="space-y-2.5">
        <h4 className="text-sm font-semibold leading-snug text-white">
          {props.headline}
        </h4>
        <p className="text-xs leading-relaxed text-slate-300">{props.body}</p>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="flex flex-wrap items-center gap-1.5">
            {props.symbol ? (
              <span className="rounded border border-cyan-500/40 bg-cyan-500/15 px-2 py-0.5 font-mono text-[11px] font-semibold text-cyan-200">
                ${props.symbol}
              </span>
            ) : null}
            {props.solanaMint ? (
              <span className="rounded border border-slate-700 bg-slate-900 px-2 py-0.5 font-mono text-[10px] text-slate-300">
                Mint {truncateMiddle(props.solanaMint)}
              </span>
            ) : null}
            {props.relatedCoinIds.map((coinId) => (
              <span
                key={coinId}
                className="rounded border border-slate-800 bg-slate-900/90 px-2 py-0.5 text-[11px] text-slate-300"
              >
                #{coinId}
              </span>
            ))}
          </div>

          <button
            type="button"
            onClick={handleCite}
            className="inline-flex min-h-8 items-center gap-1.5 rounded-md border border-violet-400/50 bg-violet-500/20 px-3 py-1.5 text-xs font-semibold text-violet-100 transition hover:bg-violet-500/30"
          >
            <MessageSquareQuote className="h-3.5 w-3.5" aria-hidden="true" />
            <span>
              {citedAck ? "Cited for Blink" : "Cite as Alpha & Build Blink"}
            </span>
          </button>
        </div>

        <div className="flex items-center gap-1.5 rounded-md border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-200">
          <Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{computedDisclaimer}</span>
        </div>
      </div>

      <CoinGeckoAttributionFooter attribution="Market deltas by CoinGecko API" />
    </CardShell>
  );
}
