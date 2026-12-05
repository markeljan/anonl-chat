"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Lock,
  PackageOpen,
  ShieldAlert,
  ShieldCheck,
  Star,
  Unlock,
} from "lucide-react";
import type {
  BinContentType,
  BinStatus,
  PaymentRail,
  PromptInjectionRisk,
} from "@/contracts";

interface PublicBinItem {
  id: string;
  title: string;
  contentType: BinContentType;
  status: BinStatus;
  cid: string;
  previewSummary: string;
  unlockPriceUsd: number;
  averageRating: number;
  promptInjectionRisk: PromptInjectionRisk;
  injectionMatches: string[];
  authorHandle: string;
  createdAt: string;
}

const RISK_STYLE: Record<PromptInjectionRisk, string> = {
  none: "bg-emerald-500/15 text-emerald-300",
  low: "bg-lime-500/15 text-lime-300",
  medium: "bg-amber-500/15 text-amber-300",
  high: "bg-red-500/15 text-red-300",
};

const RAILS: { id: PaymentRail; label: string }[] = [
  { id: "crypto", label: "Crypto (SOL/USDC)" },
  { id: "x402", label: "x402 micropayment" },
  { id: "anonl_credits", label: "$ANONL credits" },
];

export default function RawBinQueuePanel() {
  const [items, setItems] = useState<PublicBinItem[]>([]);
  const [title, setTitle] = useState("");
  const [payload, setPayload] = useState("");
  const [contentType, setContentType] = useState<BinContentType>("text");
  const [busy, setBusy] = useState(false);
  const [unlocked, setUnlocked] = useState<Record<string, string>>({});
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState("");

  const refresh = useCallback(async () => {
    const res = await fetch("/api/bin/list").catch(() => null);
    if (res?.ok) {
      const json = (await res.json()) as { items: PublicBinItem[] };
      setItems(json.items);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const load = async () => {
      const res = await fetch("/api/bin/list").catch(() => null);
      if (active && res?.ok) {
        const json = (await res.json()) as { items: PublicBinItem[] };
        setItems(json.items);
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, []);

  async function submit() {
    setBusy(true);
    try {
      const body: Record<string, unknown> = {
        title: title || `${contentType} drop`,
        contentType,
        authorAnonId: "anon-ui",
        authorHandle: "anon#UI01",
      };
      if (contentType === "arweave_cid") body.arweaveCid = payload.trim();
      else body.payload = payload;
      await fetch("/api/bin/submit", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      setTitle("");
      setPayload("");
      await refresh();
    } finally {
      setBusy(false);
    }
  }

  async function unlock(id: string, rail: PaymentRail) {
    const res = await fetch(`/api/bin/${id}/unlock`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ viewerAnonId: "anon-ui", rail }),
    });
    const json = (await res.json()) as { payload?: string };
    if (res.ok && json.payload != null) {
      setUnlocked((u) => ({ ...u, [id]: json.payload! }));
    }
  }

  async function verify(id: string, verdict: "pass" | "fail") {
    await fetch(`/api/bin/${id}/verify`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        verifierAnonId: "anon-ui",
        verifierHandle: "anon#UI01",
        verdict,
        rating,
        sandboxNotes: "ui sandbox review",
        comment,
      }),
    });
    setComment("");
    await refresh();
  }

  return (
    <section className="rounded-xl border border-zinc-800 bg-zinc-950/80 p-4">
      <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold text-zinc-100">
        <PackageOpen className="h-4 w-4 text-fuchsia-400" /> Raw Bin Queue
      </h2>

      <div className="mb-3 space-y-2 rounded-lg border border-zinc-800/80 p-2">
        <div className="flex gap-2">
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="drop title"
            className="min-w-0 flex-1 rounded bg-zinc-900 px-2 py-1 text-xs text-zinc-200 outline-none"
          />
          <select
            value={contentType}
            onChange={(e) => setContentType(e.target.value as BinContentType)}
            className="rounded bg-zinc-900 px-1 py-1 text-xs text-zinc-300"
          >
            {(["text", "json", "image", "video", "arweave_cid"] as const).map(
              (t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ),
            )}
          </select>
        </div>
        <textarea
          value={payload}
          onChange={(e) => setPayload(e.target.value)}
          placeholder={
            contentType === "arweave_cid" ? "Arweave/Irys CID…" : "payload…"
          }
          rows={2}
          className="w-full rounded bg-zinc-900 px-2 py-1 font-mono text-xs text-zinc-200 outline-none"
        />
        <button
          onClick={submit}
          disabled={busy || !payload.trim()}
          className="rounded bg-fuchsia-600/80 px-3 py-1 text-xs font-medium text-white disabled:opacity-40"
        >
          Encrypt & submit
        </button>
      </div>

      <ul className="max-h-72 space-y-2 overflow-y-auto text-xs">
        {items.map((item) => (
          <li
            key={item.id}
            className="rounded-lg border border-zinc-800/80 bg-zinc-900/40 p-2"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="truncate font-medium text-zinc-200">
                {item.title}
              </span>
              <span
                className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${RISK_STYLE[item.promptInjectionRisk]}`}
                title={item.injectionMatches.join(", ") || "clean"}
              >
                {item.promptInjectionRisk === "none" ? (
                  <ShieldCheck className="mr-0.5 inline h-3 w-3" />
                ) : (
                  <ShieldAlert className="mr-0.5 inline h-3 w-3" />
                )}
                {item.promptInjectionRisk}
              </span>
            </div>
            <div className="mt-1 flex items-center justify-between text-[10px] text-zinc-500">
              <span>
                {item.contentType} · {item.status} ·{" "}
                <Star className="inline h-3 w-3" /> {item.averageRating.toFixed(1)}
              </span>
              <span className="font-mono">{item.cid.slice(0, 18)}…</span>
            </div>
            <p className="mt-1 text-zinc-400">{item.previewSummary}</p>

            {unlocked[item.id] ? (
              <pre className="mt-2 max-h-24 overflow-auto rounded bg-zinc-950 p-2 font-mono text-[10px] text-emerald-300">
                {unlocked[item.id]}
              </pre>
            ) : (
              <div className="mt-2 flex flex-wrap items-center gap-1">
                <Lock className="h-3 w-3 text-zinc-500" />
                <span className="text-[10px] text-zinc-500">
                  ${item.unlockPriceUsd.toFixed(2)} via
                </span>
                {RAILS.map((r) => (
                  <button
                    key={r.id}
                    onClick={() => unlock(item.id, r.id)}
                    className="rounded border border-zinc-700 px-1.5 py-0.5 text-[10px] text-zinc-300 hover:border-fuchsia-500"
                  >
                    <Unlock className="mr-0.5 inline h-3 w-3" />
                    {r.label}
                  </button>
                ))}
              </div>
            )}

            <div className="mt-2 flex items-center gap-2">
              <select
                value={rating}
                onChange={(e) => setRating(Number(e.target.value))}
                className="rounded bg-zinc-900 px-1 py-0.5 text-[10px] text-zinc-300"
              >
                {[1, 2, 3, 4, 5].map((n) => (
                  <option key={n} value={n}>
                    {n}★
                  </option>
                ))}
              </select>
              <input
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                placeholder="sandbox comment"
                className="min-w-0 flex-1 rounded bg-zinc-900 px-1.5 py-0.5 text-[10px] text-zinc-300 outline-none"
              />
              <button
                onClick={() => verify(item.id, "pass")}
                className="rounded bg-emerald-600/80 px-2 py-0.5 text-[10px] font-medium text-white"
              >
                Pass
              </button>
              <button
                onClick={() => verify(item.id, "fail")}
                className="rounded bg-red-600/80 px-2 py-0.5 text-[10px] font-medium text-white"
              >
                Fail
              </button>
            </div>
          </li>
        ))}
        {!items.length && (
          <li className="text-zinc-500">Queue empty — submit the first drop.</li>
        )}
      </ul>
    </section>
  );
}
