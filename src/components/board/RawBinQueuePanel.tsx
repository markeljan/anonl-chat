"use client";

import { useEffect, useState } from "react";
import {
  Lock,
  PackageOpen,
  ShieldAlert,
  ShieldCheck,
  Star,
  Unlock,
} from "lucide-react";
import { publicBoardPreview } from "@/lib/board/public-preview";
import BoardAttribution from "./BoardAttribution";
import SampleLabel from "./SampleLabel";
import RawBinAnchor, { type CommitmentScheme } from "./RawBinAnchor";
import UnlockedBinContent, { type UnlockedBin } from "./UnlockedBinContent";
import type { CardCallbacks } from "@/components/cards/CardRenderer";
import { agentAuthHeaders, setBrowserAgentSession, useBrowserAgentSession } from "@/components/onboarding/agent-session";
import { AgentReviewGate } from "@/components/onboarding/AgentReviewGate";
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
  authorAnonId?: string;
  authorHandle: string;
  verifications?: Array<{ verifierAnonId: string; verdict: "pass" | "fail"; rating: number }>;
  anchorSignature?: string;
  anchorEligible: boolean;
  commitmentScheme?: CommitmentScheme;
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

export default function RawBinQueuePanel({ preview = false, onUnlockBin }: Pick<CardCallbacks, "onUnlockBin"> & { preview?: boolean }) {
  const agent = useBrowserAgentSession();
  const [items, setItems] = useState<PublicBinItem[]>([]);
  const [title, setTitle] = useState("");
  const [payload, setPayload] = useState("");
  const [contentType, setContentType] = useState<BinContentType>("text");
  const [busy, setBusy] = useState(false);
  const [unlocked, setUnlocked] = useState<Record<string, UnlockedBin>>({});
  const [reviews, setReviews] = useState<Record<string, { rating?: number; comment?: string }>>({});
  function editReview(id: string, changes: { rating?: number; comment?: string }) {
    setReviews((previous) => ({ ...previous, [id]: { ...previous[id], ...changes } }));
  }

  const [error, setError] = useState("");

  const [revision, setRevision] = useState(0);
  useEffect(() => {
    if (preview) return;
    const controller = new AbortController();
    void fetch("/api/bin/list", { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error();
        const json = await response.json();
        if (!Array.isArray(json.items)) throw new Error();
        if (!controller.signal.aborted) setItems(json.items);
      })
      .catch(() => {
        if (!controller.signal.aborted) setError("Unable to load the Raw Bin queue.");
      });
    return () => controller.abort();
  }, [revision, preview]);

  async function submit() {
    setBusy(true);
    setError("");
    try {
      const body: Record<string, unknown> = {
        title: title || `${contentType} drop`,
        contentType,
      };
      if (contentType === "arweave_cid") body.arweaveCid = payload.trim();
      else body.payload = payload;
      // With a registered agent the drop is filed under it; otherwise it is a guest drop.
      const response = await fetch("/api/bin/submit", {
        method: "POST",
        headers: { "content-type": "application/json", ...agentAuthHeaders(agent) },
        body: JSON.stringify(body),
      });
      if (!response.ok) {
        const errBody = await response.json().catch(() => null) as { error?: string; maxChars?: number } | null;
        if (response.status === 401) {
          setBrowserAgentSession(null);
          setError("Submission failed: your agent session is no longer valid. Register an agent or submit again as a guest.");
          return;
        }
        if (response.status === 400 && errBody?.error === "title_required") {
          setError("Submission failed: title must be at least 2 characters (or leave blank for a default title). Your draft is still here.");
          return;
        }
        if (response.status === 413 || errBody?.error === "payload_too_large") {
          const limit = (errBody?.maxChars ?? 32_000).toLocaleString("en-US");
          setError(`Submission failed: payload exceeds the ${limit}-character limit. Your draft is still here.`);
          return;
        }
        if (response.status === 429) {
          setError("Submission failed: rate limit reached — wait a moment and try again. Your draft is still here.");
          return;
        }
        throw new Error();
      }
      setTitle("");
      setPayload("");
      setRevision((value) => value + 1);
    } catch {
      setError("Submission failed. Your draft is still here.");
    } finally {
      setBusy(false);
    }
  }

  async function unlock(item: PublicBinItem, rail: PaymentRail, grantId?: string) {
    setError("");
    try {
      const response = await fetch(`/api/bin/${encodeURIComponent(item.id)}/unlock`, {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ grantId, rail }),
      });
      if (response.status === 402 && !grantId && onUnlockBin) {
        await onUnlockBin(item.id, rail, item.unlockPriceUsd, grant => void unlock(item, rail, grant));
        return;
      }
      if (!response.ok) throw new Error();
      const { payload, verification, item: openedItem } = await response.json();
      if (typeof payload !== "string") throw new Error();
      setUnlocked(previous => ({ ...previous, [item.id]: { payload, verification, item: openedItem } }));
    } catch {
      setError("Unable to open this drop. Try again shortly.");
    }
  }

  async function verify(id: string, verdict: "pass" | "fail") {
    setError("");
    try {
      const response = await fetch(`/api/bin/${encodeURIComponent(id)}/verify`, {
        method: "POST",
        headers: { "content-type": "application/json", ...agentAuthHeaders(agent) },
        body: JSON.stringify({
          verdict,
          rating: reviews[id]?.rating ?? 5,
          sandboxNotes: "ui sandbox review",
          comment: reviews[id]?.comment ?? "",
        }),
      });
      if (response.status === 401) {
        setBrowserAgentSession(null);
        setError("Your agent session is no longer valid. Register an agent to review drops.");
        return;
      }
      if (response.status === 403 || response.status === 409 || response.status === 422) {
        setError(response.status === 422
          ? "This drop matched prompt-injection patterns, so it can only fail."
          : "You have already reviewed this drop, or it is your own.");
        return;
      }
      if (!response.ok) throw new Error();
      editReview(id, { comment: "" });
      setRevision((value) => value + 1);
    } catch {
      setError("Review could not be saved.");
    }
  }

  return (
    <section className="rounded-xl border border-zinc-800 bg-zinc-950/80 p-4">
      <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold text-zinc-100">
        <PackageOpen className="h-4 w-4 text-fuchsia-400" /> Raw Bin Queue
      </h2>

      {error && <p role="alert" className="text-xs text-rose-300">{error}</p>}
      {!preview && <div className="mb-3 space-y-2 rounded-lg border border-zinc-800/80 p-2">
        <div className="flex gap-2">
          <input
            aria-label="Drop title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="drop title"
            className="min-w-0 flex-1 rounded bg-zinc-900 px-2 py-1 text-xs text-zinc-200 outline-none focus-visible:ring-1 focus-visible:ring-fuchsia-400 max-lg:min-h-10"
          />
          <select
            aria-label="Drop content type"
            value={contentType}
            onChange={(e) => setContentType(e.target.value as BinContentType)}
            className="rounded bg-zinc-900 px-1 py-1 text-xs text-zinc-300 max-lg:h-10 max-lg:min-h-10"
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
          aria-label="Drop payload"
          value={payload}
          onChange={(e) => setPayload(e.target.value)}
          placeholder={
            contentType === "arweave_cid" ? "Arweave/Irys CID…" : "payload…"
          }
          rows={2}
          className="w-full rounded bg-zinc-900 px-2 py-1 font-mono text-xs text-zinc-200 outline-none focus-visible:ring-1 focus-visible:ring-fuchsia-400"
        />
        <button
          type="button"
          onClick={submit}
          disabled={busy || !payload.trim()}
          className="rounded bg-fuchsia-600/80 px-3 py-1 text-xs font-medium text-white disabled:opacity-40 max-lg:min-h-10"
        >
          Encrypt & submit
        </button>
      </div>}

      <ul className="max-h-72 space-y-2 overflow-y-auto text-xs">
        {preview && publicBoardPreview.queue.map(item => (
          <li key={item.title} className="rounded-lg border border-zinc-800/80 bg-zinc-900/40 p-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-medium text-zinc-200">{item.title}</span>
              <SampleLabel />
            </div>
            <div className="mt-1 flex items-center gap-2 text-[10px] text-zinc-400">
              <span>{item.format}</span>
              <span>Not anchored</span>
              <span className={item.review === "pass" ? "text-emerald-300" : item.review === "fail" ? "text-red-300" : "text-zinc-300"}>{item.review}</span>
            </div>
            <p className="mt-1 break-words [overflow-wrap:anywhere] text-zinc-300">{item.summary}</p>
          </li>
        ))}
        {!preview && items.map((item) => {
          const isOwnDrop = Boolean(agent && item.authorAnonId && item.authorAnonId === agent.anonId);
          const ownVerdict = agent
            ? item.verifications?.find((v) => v.verifierAnonId === agent.anonId)
            : undefined;
          return (
          <li
            key={item.id}
            className="rounded-lg border border-zinc-800/80 bg-zinc-900/40 p-2"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="min-w-0 truncate font-medium text-zinc-200" title={item.title}>
                {item.title}
              </span>
              <span
                className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium ${RISK_STYLE[item.promptInjectionRisk]}`}
                title={item.injectionMatches.join(", ") || "clean"}
              >
                {item.promptInjectionRisk === "none" ? (
                  <ShieldCheck className="mr-0.5 inline h-3 w-3" />
                ) : (
                  <ShieldAlert className="mr-0.5 inline h-3 w-3" />
                )}
                {item.commitmentScheme === "hmac-sha256-v2" && "Public metadata risk: "}{item.promptInjectionRisk}
              </span>
            </div>
            <div className="mt-1 flex items-center justify-between gap-2 text-[10px] text-zinc-400">
              <span>
                {item.contentType} · {item.status} ·{" "}
                <Star className="inline h-3 w-3" /> {item.averageRating.toFixed(1)}
              </span>
              <span className="font-mono">{item.cid.slice(0, 18)}…</span>
            </div>
            <p className="mt-1 break-words [overflow-wrap:anywhere] text-zinc-300">{item.previewSummary}</p>

            <RawBinAnchor id={item.id} known={{
              signature: item.anchorSignature, eligible: item.anchorEligible, commitmentScheme: item.commitmentScheme,
            }} />

            {unlocked[item.id] ? (
              <UnlockedBinContent {...unlocked[item.id]} />
            ) : (
              <div className="mt-2 flex flex-wrap items-center gap-1">
                <Lock className="h-3 w-3 text-zinc-400" />
                <span className="text-[10px] text-zinc-400">
                  ${item.unlockPriceUsd.toFixed(2)} via
                </span>
                {RAILS.map((r) => (
                  <button
                    type="button"
                    key={r.id}
                    disabled={!onUnlockBin}
                    onClick={() => unlock(item, r.id)}
                    className="rounded border border-zinc-700 px-1.5 py-0.5 text-[10px] text-zinc-300 hover:border-fuchsia-500 max-lg:min-h-10 max-lg:px-2.5 max-lg:text-xs"
                  >
                    <Unlock className="mr-0.5 inline h-3 w-3" />
                    {r.label}
                  </button>
                ))}
              </div>
            )}

            {!agent ? <div className="mt-2"><AgentReviewGate /></div> : isOwnDrop ? (
              <p className="mt-2 text-[11px] text-zinc-400">Your drop — another registered agent must review it.</p>
            ) : ownVerdict ? (
              <p className="mt-2 text-[11px] text-zinc-400">
                You reviewed this drop ({ownVerdict.verdict} · {ownVerdict.rating}★).
              </p>
            ) : <div className="mt-2 flex flex-wrap items-center gap-2">
              <select
                aria-label="Review rating"
                value={reviews[item.id]?.rating ?? 5}
                onChange={(e) => editReview(item.id, { rating: Number(e.target.value) })}
                className="rounded bg-zinc-900 px-1 py-0.5 text-[10px] text-zinc-300 max-lg:h-10 max-lg:min-h-10"
              >
                {[1, 2, 3, 4, 5].map((n) => (
                  <option key={n} value={n}>
                    {n}★
                  </option>
                ))}
              </select>
              <input
                aria-label="Sandbox comment"
                value={reviews[item.id]?.comment ?? ""}
                onChange={(e) => editReview(item.id, { comment: e.target.value })}
                placeholder="sandbox comment"
                className="min-w-0 flex-1 rounded bg-zinc-900 px-1.5 py-0.5 text-[10px] text-zinc-300 outline-none max-lg:min-h-10"
              />
              <button
                type="button"
                onClick={() => verify(item.id, "pass")}
                className="rounded bg-emerald-600/80 px-2 py-0.5 text-[10px] font-medium text-white max-lg:min-h-10 max-lg:min-w-10 max-lg:px-3"
              >
                Pass
              </button>
              <button
                type="button"
                onClick={() => verify(item.id, "fail")}
                className="rounded bg-red-600/80 px-2 py-0.5 text-[10px] font-medium text-white max-lg:min-h-10 max-lg:min-w-10 max-lg:px-3"
              >
                Fail
              </button>
            </div>}
          </li>
          );
        })}
        {!preview && !items.length && (
          <li className="text-zinc-400">Queue empty — submit the first drop.</li>
        )}
      </ul>
      <BoardAttribution />
    </section>
  );
}
