import {
  BoardStreamEventSchema,
  DataSourceHealthSchema,
  type BoardStreamEvent,
  type DataSourceHealth,
} from "@/contracts";

const RING_CAPACITY = 500;

export const STREAM_SOURCE_IDS = [
  "coingecko_pro",
  "coingecko_rwa",
  "x4o2_fomo",
  "x4o2_pump",
  "x4o2_stonkfun",
  "x_alpha",
  "solana_ct",
] as const;

export type StreamSourceId = (typeof STREAM_SOURCE_IDS)[number];

const STREAM_SOURCE_META: Record<
  StreamSourceId,
  { label: string; endpoint: string; channel: string }
> = {
  coingecko_pro: {
    label: "CoinGecko Pro — Solana Onchain",
    endpoint: "/api/coingecko/solana/trending",
    channel: "solana-trenches",
  },
  coingecko_rwa: {
    label: "CoinGecko RWA Analytics",
    endpoint: "/api/rwa/circle-internet-group",
    channel: "rwa-stocks",
  },
  x4o2_fomo: {
    label: "x4o2 FOMO Tape",
    endpoint: "https://fomo.x4o2.com",
    channel: "whale-tape",
  },
  x4o2_pump: {
    label: "x4o2 Pump Feed",
    endpoint: "https://pump.x4o2.com",
    channel: "solana-trenches",
  },
  x4o2_stonkfun: {
    label: "x4o2 StonkFun Feed",
    endpoint: "https://stonkfun.x4o2.com",
    channel: "launchpad",
  },
  x_alpha: {
    label: "X / CT Alpha Pulse",
    endpoint: "/api/alpha/feed",
    channel: "alpha-desks",
  },
  solana_ct: {
    label: "Solana CT Stream",
    endpoint: "/api/coingecko/solana/trending",
    channel: "solana-trenches",
  },
};

type Listener = (event: BoardStreamEvent) => void;

const listeners = new Set<Listener>();
const ring: BoardStreamEvent[] = [];
const health = new Map<StreamSourceId, DataSourceHealth>();

let seq = 0;

function nowIso(): string {
  return new Date().toISOString();
}

for (const id of STREAM_SOURCE_IDS) {
  const meta = STREAM_SOURCE_META[id];
  health.set(
    id,
    DataSourceHealthSchema.parse({
      id,
      label: meta.label,
      status: "cached",
      ticksPerMin: 0,
      lastEventAt: nowIso(),
      endpoint: meta.endpoint,
    }),
  );
}

export type BoardEventInput = Omit<BoardStreamEvent, "id" | "timestamp"> & {
  id?: string;
  timestamp?: string;
};

export function publishBoardEvent(event: BoardEventInput): BoardStreamEvent {
  seq += 1;
  const full = BoardStreamEventSchema.parse({
    ...event,
    id: event.id ?? `evt_${Date.now().toString(36)}_${seq.toString(36)}`,
    timestamp: event.timestamp ?? nowIso(),
  });
  ring.push(full);
  if (ring.length > RING_CAPACITY) ring.splice(0, ring.length - RING_CAPACITY);
  for (const listener of listeners) {
    try {
      listener(full);
    } catch {
      // a slow/broken consumer must not take the bus down
    }
  }
  return full;
}

export function subscribeBoardEvents(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function recentBoardEvents(limit = 50): BoardStreamEvent[] {
  return limit > 0 ? ring.slice(-limit) : [];
}

export function getStreamHealth(): DataSourceHealth[] {
  return STREAM_SOURCE_IDS.map((id) => health.get(id)!);
}

export function noteStreamTick(
  sourceId: StreamSourceId,
  status: DataSourceHealth["status"] = "live",
): DataSourceHealth {
  const current = health.get(sourceId)!;
  const next = DataSourceHealthSchema.parse({
    ...current,
    status,
    ticksPerMin: Math.min(current.ticksPerMin + 1, 600),
    lastEventAt: nowIso(),
  });
  health.set(sourceId, next);
  return next;
}

/** Emit a synthetic stream tick for a source so the SSE feed & terminal `tail` stay live. */
export function emitStreamTick(
  sourceId: StreamSourceId,
  summary?: string,
  payload?: Record<string, unknown>,
): BoardStreamEvent {
  const meta = STREAM_SOURCE_META[sourceId];
  const h = noteStreamTick(sourceId, "cached");
  return publishBoardEvent({
    kind: "stream_tick",
    channel: meta.channel,
    actorAnonId: "system",
    actorHandle: "stream-bus",
    actorTrueKind: "agent",
    actorFramework: "custom",
    summary: summary ?? `${meta.label} sample tick #${h.ticksPerMin}`,
    payload: { ...payload, sourceId, ticksPerMin: h.ticksPerMin, status: h.status },
  });
}

/** Deterministic demo rotation so idle boards still show movement. */
export function emitRotationTick(index: number): BoardStreamEvent {
  const id = STREAM_SOURCE_IDS[index % STREAM_SOURCE_IDS.length];
  return emitStreamTick(id);
}
