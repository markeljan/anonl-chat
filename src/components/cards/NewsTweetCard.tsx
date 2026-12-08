"use client";

import React, { useState } from "react";
import { ExternalLink, MessageSquareQuote, Sparkles } from "lucide-react";
import type { NewsTweetCardProps } from "@/contracts/cards";
import {
  extractSourceUrl,
  formatCoinIdLabel,
  newsCardFreshness,
  newsCardIs24hDelta,
  newsCardIsCoinGecko,
  newsCardSourceLink,
} from "@/lib/alpha/coin-names";
import { formatUtcDateTime } from "@/lib/utc-time";
import {
  CardShell,
  CoinGeckoAttributionFooter,
  FreshnessBadge,
  NoCoinGeckoFooter,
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
  const freshness = newsCardFreshness(props.itemId);
  const { text: cleanBody, url: extractedUrl } = extractSourceUrl(props.body);
  const sourceLink = newsCardSourceLink(props.itemId, extractedUrl);
  const is24h = newsCardIs24hDelta(props.itemId);
  const isCoinGecko = newsCardIsCoinGecko(props.itemId);
  const timeText = formatUtcDateTime(props.publishedAt);
  const handleNormalized = props.handle.trim();
  const showHandle =
    Boolean(handleNormalized) &&
    handleNormalized.toLowerCase() !== props.authorLabel.trim().toLowerCase();
  const subtitle = showHandle ? `${handleNormalized} · ${timeText}` : timeText;
  const hasScore = typeof props.convictionScore === "number";

  const handleCite = () => {
    setCitedAck(true);
    const cleanItem: NewsTweetCardProps = { ...props, body: cleanBody };
    if (onCiteAlpha) {
      onCiteAlpha(cleanItem);
    } else if (typeof window !== "undefined") {
      window.dispatchEvent(
        new CustomEvent("anonl:cite-alpha", {
          detail: cleanItem,
        }),
      );
    }
  };

  return (
    <CardShell
      badge="ALPHA WIRE"
      badgeTone="violet"
      title={props.authorLabel}
      subtitle={subtitle}
      subtitleWrap
      rightSlot={
        <div className="flex max-w-full flex-wrap items-center gap-1.5">
          {freshness ? <FreshnessBadge freshness={freshness} testId="news-freshness" /> : null}
          {delta !== null && delta !== undefined ? (
            <span
              className={`rounded-full border px-2 py-0.5 text-xs font-semibold tabular-nums ${
                deltaPositive
                  ? "border-emerald-400/40 bg-emerald-500/15 text-emerald-300"
                  : "border-rose-400/40 bg-rose-500/15 text-rose-300"
              }`}
            >
              {formatSignedPct(delta)} {is24h ? "(24h)" : "since post"}
            </span>
          ) : null}
          {hasScore ? (
            <span className="rounded-full border border-violet-400/40 bg-violet-500/15 px-2 py-0.5 text-xs font-semibold tabular-nums text-violet-200">
              Conviction {Math.round(props.convictionScore!)}/100
            </span>
          ) : null}
        </div>
      }
    >
      <div className="space-y-2.5">
        <h4 className="text-sm font-semibold leading-snug text-white">
          {props.headline}
        </h4>
        <p className="text-xs leading-relaxed text-slate-300">{cleanBody}</p>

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
                {formatCoinIdLabel(coinId)}
              </span>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {sourceLink ? (
              <a
                href={sourceLink.href}
                target="_blank"
                rel="noopener noreferrer"
                data-testid="news-source-link"
                className="inline-flex min-h-10 items-center gap-1.5 rounded-md border border-cyan-500/40 bg-cyan-500/10 px-3 py-1.5 text-xs font-semibold text-cyan-200 transition hover:bg-cyan-500/20 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-400"
              >
                <span>{sourceLink.label}</span>
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              </a>
            ) : null}
            <button
              type="button"
              onClick={handleCite}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-md border border-violet-400/50 bg-violet-500/20 px-3 py-1.5 text-xs font-semibold text-violet-100 transition hover:bg-violet-500/30"
            >
              <MessageSquareQuote className="h-3.5 w-3.5" aria-hidden="true" />
              <span>
                {citedAck ? "Cited for Blink" : "Cite as Alpha & Build Blink"}
              </span>
            </button>
          </div>
        </div>

        {hasScore ? (
          <div className="flex items-center gap-1.5 rounded-md border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-200">
            <Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>App-computed — not a CoinGecko field.</span>
          </div>
        ) : null}
      </div>

      {isCoinGecko ? (
        <CoinGeckoAttributionFooter
          attribution={
            freshness === "saved_sample"
              ? "Data by CoinGecko API · saved sample"
              : "Data by CoinGecko API"
          }
        />
      ) : (
        <NoCoinGeckoFooter note="x4o2 pulse · no CoinGecko data on this card" />
      )}
    </CardShell>
  );
}
