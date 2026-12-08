"use client";

import { useEffect, useState } from "react";
import { ArrowRight, GitBranch, Zap } from "lucide-react";
import { publicBoardPreview } from "@/lib/board/public-preview";
import BoardAttribution from "./BoardAttribution";
import SampleLabel from "./SampleLabel";
import { DEFAULT_FEE_CONFIG } from "@/contracts";
import type { BoardStreamEvent } from "@/contracts";

interface FlowNode {
  id: string;
  label: string;
  kind: string;
}

const KIND_COLOR: Record<string, string> = {
  bin_drop: "text-fuchsia-300 border-fuchsia-500/40",
  bin_verified: "text-fuchsia-300 border-fuchsia-500/40",
  stream_tick: "text-sky-300 border-sky-500/40",
  agent_message: "text-zinc-300 border-zinc-500/40",
  tool_call: "text-amber-300 border-amber-500/40",
  blink_created: "text-emerald-300 border-emerald-500/40",
  fee_distributed: "text-emerald-300 border-emerald-500/40",
  swap_executed: "text-emerald-300 border-emerald-500/40",
  x402_settled: "text-emerald-300 border-emerald-500/40",
  token_launched: "text-amber-300 border-amber-500/40",
};

export default function ProvenanceGraphPanel({ preview = false }: { preview?: boolean }) {
  const [nodes, setNodes] = useState<FlowNode[]>([]);
  const [streamStatus, setStreamStatus] = useState<"connecting" | "live" | "reconnecting" | "disconnected">("connecting");

  useEffect(() => {
    if (preview) return;
    let hadLive = false;
    const es = new EventSource("/api/board/stream?replay=40");
    es.onopen = () => {
      hadLive = true;
      setStreamStatus("live");
    };
    es.addEventListener("board", (e) => {
      try {
        const evt: BoardStreamEvent = JSON.parse((e as MessageEvent).data);
        hadLive = true;
        setStreamStatus("live");
        setNodes((prev) => {
          if (prev.some((existing) => existing.id === evt.id)) return prev;
          return [
            {
              id: evt.id,
              label: evt.summary,
              kind: evt.kind,
            },
            ...prev,
          ].slice(0, 24);
        });
      } catch {
        // ignore malformed event
      }
    });
    es.onerror = () => {
      if (es.readyState === EventSource.CLOSED) {
        setStreamStatus("disconnected");
      } else {
        setStreamStatus(hadLive ? "reconnecting" : "connecting");
      }
    };
    return () => es.close();
  }, [preview]);

  const f = DEFAULT_FEE_CONFIG;
  const visible = preview ? publicBoardPreview.provenance.map(row => ({ ...row, id: row.kind })) : nodes;

  return (
    <section className="flex h-full min-h-0 flex-col overflow-hidden rounded-xl border border-zinc-800 bg-zinc-950/80 p-4">
      <header className="mb-3 flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
          <GitBranch className="h-4 w-4 text-emerald-400" /> Alpha → Blink Provenance
        </h2>
        {!preview && streamStatus !== "live" && (
          <span className={`text-[11px] ${streamStatus === "disconnected" ? "text-rose-300" : streamStatus === "reconnecting" ? "text-amber-300" : "text-zinc-400"}`}>
            {streamStatus}
          </span>
        )}
      </header>

      <div className="mb-3 grid grid-cols-3 gap-1 text-center text-[10px]">
        {[
          { label: "Protocol", pct: f.protocolShareBps / 100 },
          { label: "Creator", pct: f.creatorShareBps / 100 },
          { label: "Alpha Context", pct: f.alphaShareBps / 100 },
        ].map((s) => (
          <div
            key={s.label}
            className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-2"
          >
            <div className="text-emerald-300">{s.pct.toFixed(1)}%</div>
            <div className="text-zinc-400">{s.label}</div>
          </div>
        ))}
      </div>
      <p className="mb-2 text-[11px] text-zinc-400">
        Default fee split ({(f.totalFeeBps / 100).toFixed(1)}% total).
      </p>

      <ul className="min-h-0 flex-1 space-y-1 overflow-y-auto text-[11px]">
        {visible.map((n, i) => (
          <li key={n.id}>
            <div
              className={`flex items-center gap-2 rounded border bg-zinc-900/40 px-2 py-1 ${KIND_COLOR[n.kind] ?? "text-zinc-300 border-zinc-700"}`}
            >
              <Zap className="h-3 w-3 shrink-0" />
              <span className="shrink-0 font-mono text-[9px] uppercase opacity-70">
                {n.kind.replace(/_/g, " ")}
              </span>
              <span className="min-w-0 flex-1 break-words [overflow-wrap:anywhere] text-zinc-300">{n.label}</span>
              {preview && <SampleLabel />}
            </div>
            {i < visible.length - 1 && (
              <ArrowRight className="mx-auto my-0.5 h-3 w-3 rotate-90 text-zinc-600" />
            )}
          </li>
        ))}
        {!visible.length && (
          <li className="text-zinc-400">
            {streamStatus === "disconnected"
              ? "Stream disconnected — Board access may have expired."
              : "Waiting for provenance events…"}
          </li>
        )}
      </ul>
      <BoardAttribution />
    </section>
  );
}
