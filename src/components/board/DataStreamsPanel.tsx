"use client";

import { useEffect, useState } from "react";
import { Activity, Radio, WifiOff } from "lucide-react";
import { publicBoardPreview } from "@/lib/board/public-preview";
import BoardAttribution from "./BoardAttribution";
import SampleLabel from "./SampleLabel";
import type { BoardStreamEvent, DataSourceHealth } from "@/contracts";

const STATUS_STYLE: Record<DataSourceHealth["status"], string> = {
  live: "text-emerald-400",
  cached: "text-amber-400",
  degraded: "text-red-400",
};

export default function DataStreamsPanel({ preview = false }: { preview?: boolean }) {
  const [streams, setStreams] = useState<DataSourceHealth[]>([]);
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    if (preview) return;
    const es = new EventSource("/api/board/stream?replay=0");
    es.addEventListener("health", (e) => {
      try {
        setStreams(JSON.parse((e as MessageEvent).data));
        setConnected(true);
      } catch {
        // ignore malformed event
      }
    });
    es.addEventListener("board", (e) => {
      try {
        const evt: BoardStreamEvent = JSON.parse((e as MessageEvent).data);
        const sourceId = evt.payload?.sourceId as string | undefined;
        if (evt.kind === "stream_tick" && sourceId) {
          setConnected(true);
          setStreams((prev) =>
            prev.map((s) =>
              s.id === sourceId
                ? {
                    ...s,
                    ticksPerMin:
                      typeof evt.payload?.ticksPerMin === "number"
                        ? evt.payload.ticksPerMin
                        : s.ticksPerMin + 1,
                    lastEventAt: evt.timestamp,
                    status: "live",
                  }
                : s,
            ),
          );
        }
      } catch {
        // ignore malformed event
      }
    });
    es.onerror = () => setConnected(false);
    return () => es.close();
  }, [preview]);

  const totalTicks = streams.reduce((a, s) => a + s.ticksPerMin, 0);

  return (
    <section className="rounded-xl border border-zinc-800 bg-zinc-950/80 p-4">
      <header className="mb-3 flex items-center justify-between">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
          <Activity className="h-4 w-4 text-emerald-400" /> Data Streams
        </h2>
        {!preview && <span
          className={`flex items-center gap-1 text-xs ${connected ? "text-emerald-400" : "text-zinc-500"}`}
        >
          {connected ? <Radio className="h-3 w-3" /> : <WifiOff className="h-3 w-3" />}
          {connected ? "live" : "connecting"}
        </span>}
      </header>
      <ul className="space-y-1.5 text-xs">
        {preview && publicBoardPreview.telemetry.map(metric => (
          <li key={metric.label} className="flex items-center justify-between gap-2">
            <span className="text-zinc-300">{metric.label}</span>
            <span className="flex items-center gap-2 text-zinc-300">
              <span className="tabular-nums">{metric.value} {metric.unit}</span> <SampleLabel />
            </span>
          </li>
        ))}
        {!preview && streams.map((s) => (
          <li key={s.id} className="flex items-center justify-between gap-2">
            <span className="truncate text-zinc-300" title={s.endpoint}>
              {s.label}
            </span>
            <span className="flex items-center gap-2 whitespace-nowrap">
              <span className="tabular-nums text-zinc-500">{s.ticksPerMin}/min</span>
              <span className={`font-medium ${STATUS_STYLE[s.status]}`}>{s.status}</span>
            </span>
          </li>
        ))}
        {!preview && !streams.length && (
          <li className="text-zinc-500">Waiting for stream health…</li>
        )}
      </ul>
      {!preview && <p className="mt-2 text-[11px] text-zinc-400">{totalTicks} ticks/min total</p>}
      <BoardAttribution />
    </section>
  );
}
