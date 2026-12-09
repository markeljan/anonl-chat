"use client";

import React, { useEffect, useRef, useState } from "react";
import { z } from "zod";
import { QUOTE_ORIGIN_LABELS } from "@/lib/ai/blink-quote";
import { formatUtcDateTime } from "@/lib/utc-time";

const quoteSchema = z.object({
  routeFound: z.literal(true),
  amountSol: z.number(),
  expectedOut: z.string().nullable(),
  minOut: z.string().nullable(),
  outAmountBaseUnits: z.string(),
  minOutAmountBaseUnits: z.string().nullable(),
  slippageBps: z.number(),
  priceImpactPct: z.number().nullable(),
  routeLabels: z.array(z.string()),
  quotedAt: z.iso.datetime(),
});
const noRouteSchema = z.object({ routeFound: z.literal(false), reason: z.literal("no_route") });
const amounts = ["0.1", "0.5", "1"];

type Quote = z.infer<typeof quoteSchema>;
type QuoteResult = { quote: Quote } | { message: string; retryAt?: number };

function retryDeadline(header: string | null): number | undefined {
  if (!header) return undefined;
  const now = Date.now();
  const deadline = /^\d+$/.test(header) ? now + Number(header) * 1_000 : Date.parse(header);
  return Number.isFinite(deadline) && deadline > now ? deadline : undefined;
}

export async function requestDossierQuote(mint: string, amountSol: string): Promise<QuoteResult> {
  const query = new URLSearchParams({ mint, amountSol });
  let response: Response;
  try {
    response = await fetch(`/api/agents/quote-preview?${query}`);
  } catch {
    return { message: "Could not reach the quote service. Check your connection and retry." };
  }

  if (response.status === 429 || response.status === 503) {
    return {
      message: response.status === 429
        ? "Too many quote requests. Please wait before trying again."
        : "The Jupiter quote service is temporarily unavailable. Please retry.",
      retryAt: retryDeadline(response.headers.get("Retry-After")),
    };
  }
  if (response.status === 400) return { message: "The quote service rejected this mint or SOL amount." };

  if (response.ok) {
    const body: unknown = await response.json().catch(() => null);
    const parsed = quoteSchema.safeParse(body);
    if (parsed.success) return { quote: parsed.data };
    if (noRouteSchema.safeParse(body).success) {
      return { message: "Jupiter found no route from SOL to this mint at this amount." };
    }
  }
  return { message: "The quote service returned no usable quote. Please retry." };
}

function QuoteFact({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-[11px] text-slate-400">{label}</dt>
      <dd className="font-mono text-xs tabular-nums text-slate-100 [overflow-wrap:anywhere]">{value}</dd>
    </div>
  );
}

export function DossierQuoteResult({ result, symbol }: { result: QuoteResult; symbol: string }) {
  if ("message" in result) return <p className="text-xs text-slate-200">{result.message}</p>;

  const { quote } = result;
  const baseUnits = quote.expectedOut === null;
  const expected = baseUnits ? `${quote.outAmountBaseUnits} base units` : `${quote.expectedOut} ${symbol}`;
  const minimum = baseUnits
    ? quote.minOutAmountBaseUnits && `${quote.minOutAmountBaseUnits} base units`
    : quote.minOut && `${quote.minOut} ${symbol}`;

  return (
    <>
      <dl className="grid grid-cols-2 gap-x-3 gap-y-2">
        <QuoteFact label={`Expected output for ${quote.amountSol} SOL`} value={expected} />
        <QuoteFact label={`Minimum after ${quote.slippageBps / 100}% slippage`} value={minimum ?? "Unavailable"} />
        <QuoteFact label="Price impact" value={quote.priceImpactPct === null ? "Unavailable" : `${quote.priceImpactPct}%`} />
        <QuoteFact label="Route venues" value={quote.routeLabels.join(" · ") || "Unavailable"} />
      </dl>
      {baseUnits ? <p className="mt-2 text-[11px] text-slate-300">Token decimals could not be read. Amounts are shown in base units.</p> : null}
      <p className="mt-2 text-[11px] text-slate-400">
        Quoted at <time dateTime={quote.quotedAt}>{formatUtcDateTime(quote.quotedAt, { seconds: true })}</time>
      </p>
      <span className="mt-1.5 inline-flex w-fit max-w-full rounded border border-cyan-400/40 bg-cyan-500/10 px-1.5 py-0.5 text-[10px] font-semibold leading-snug text-cyan-100">
        {QUOTE_ORIGIN_LABELS.jupiter_live}
      </span>
    </>
  );
}

const controlClass = "min-h-10 rounded-md border px-2.5 text-xs focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-400 disabled:opacity-60";

export function DossierQuotePreview({ mint, symbol }: { mint: string; symbol: string }) {
  const [amount, setAmount] = useState(amounts[0]);
  const [result, setResult] = useState<QuoteResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [retryAt, setRetryAt] = useState<number>();
  const inFlight = useRef(false);

  useEffect(() => {
    if (retryAt === undefined) return;
    const timer = setTimeout(() => setRetryAt(undefined), Math.max(0, retryAt - Date.now()));
    return () => clearTimeout(timer);
  }, [retryAt]);

  async function preview() {
    if (inFlight.current || (retryAt !== undefined && Date.now() < retryAt)) return;
    inFlight.current = true;
    setLoading(true);
    setResult(null);
    try {
      const answer = await requestDossierQuote(mint, amount);
      setResult(answer);
      setRetryAt("message" in answer ? answer.retryAt : undefined);
    } finally {
      inFlight.current = false;
      setLoading(false);
    }
  }

  return (
    <section aria-label="Jupiter quote preview" className="mt-3 min-w-0 rounded-lg border border-slate-800 bg-slate-900/60 p-2.5">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={preview}
          disabled={loading || retryAt !== undefined}
          className={`${controlClass} border-cyan-500/40 bg-cyan-500/10 font-medium text-cyan-200 enabled:hover:border-cyan-300`}
        >
          Preview a quote
        </button>
        <select
          aria-label="Quote amount in SOL"
          value={amount}
          disabled={loading}
          onChange={(event) => {
            setAmount(event.target.value);
            if (retryAt === undefined) setResult(null);
          }}
          className={`${controlClass} border-slate-600 bg-slate-900 text-slate-100 [color-scheme:dark]`}
        >
          {amounts.map((value) => <option key={value} value={value}>{value} SOL</option>)}
        </select>
      </div>
      <p className="mt-2 text-[11px] leading-snug text-slate-400">
        Preview only. AnOnL.fun builds no transaction for unlisted mints and charges no fee for this preview.
      </p>
      <div aria-live="polite" aria-atomic="true">
        {loading || result ? (
          <div className="mt-2 border-t border-slate-800 pt-2">
            {loading ? <p className="text-xs text-slate-300">Getting a quote from Jupiter…</p> : null}
            {result ? <DossierQuoteResult result={result} symbol={symbol} /> : null}
            {retryAt !== undefined ? (
              <p className="mt-1 text-[11px] text-slate-400">
                Try again after <time dateTime={new Date(retryAt).toISOString()}>{formatUtcDateTime(retryAt, { seconds: true })}</time>.
              </p>
            ) : null}
          </div>
        ) : null}
      </div>
    </section>
  );
}
