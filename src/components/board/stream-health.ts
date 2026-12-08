import type { BoardStreamEvent, DataSourceHealth } from "@/contracts";

const STATUSES: readonly DataSourceHealth["status"][] = ["live", "cached", "degraded"];

/** The status a `stream_tick` event states for its source, or undefined if it states none. */
export function tickStatus(evt: BoardStreamEvent): DataSourceHealth["status"] | undefined {
  const status = evt.payload?.status;
  return STATUSES.includes(status as DataSourceHealth["status"])
    ? (status as DataSourceHealth["status"])
    : undefined;
}

/**
 * Apply one SSE `stream_tick` to the panel's rows. The row takes the status the event
 * carries (the same value `/api/board/health` and the terminal `streams` command report).
 * A tick that states no status keeps the row's previous status: receiving a tick is never
 * proof that the source is live.
 */
export function applyStreamTick(
  rows: DataSourceHealth[],
  evt: BoardStreamEvent,
): DataSourceHealth[] {
  const sourceId = evt.payload?.sourceId;
  if (evt.kind !== "stream_tick" || typeof sourceId !== "string") return rows;
  const status = tickStatus(evt);
  return rows.map((s) =>
    s.id === sourceId
      ? {
          ...s,
          ticksPerMin:
            typeof evt.payload?.ticksPerMin === "number" ? evt.payload.ticksPerMin : s.ticksPerMin + 1,
          lastEventAt: evt.timestamp,
          status: status ?? s.status,
        }
      : s,
  );
}
