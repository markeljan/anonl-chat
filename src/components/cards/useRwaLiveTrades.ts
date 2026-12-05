"use client";

import { useCallback, useSyncExternalStore } from "react";

export const LIVE_TRADE_POLL_MS = 5_000;
export const LIVE_TRADE_IDLE_MS = 3 * 60_000;
/** Two distinct assets × 12 req/min = 24/min, under the 60/min public proxy cap. */
export const MAX_LIVE_TRADE_ASSETS = 2;

export type RwaLiveTrade = {
  txHash: string;
  kind: "buy" | "sell";
  amountUsd: number;
  priceUsd: number;
  timestamp: string;
  poolAddress?: string;
  poolDex?: string;
};

export type RwaLivePauseReason = "hidden" | "idle" | "rate_cap";

export type RwaLiveTradeState = {
  status: "polling" | "paused" | "empty";
  pauseReason: RwaLivePauseReason | null;
  trades: RwaLiveTrade[];
  solanaMint: string | null;
  dataFreshness: "live" | "partly_saved" | "saved_sample" | null;
  /** True only while the latest poll succeeded with CoinGecko `dataFreshness: live`. */
  lastPollLive: boolean;
  lastUpdatedAt: string | null;
  note: string | null;
};

const EMPTY_STATE: RwaLiveTradeState = {
  status: "empty",
  pauseReason: null,
  trades: [],
  solanaMint: null,
  dataFreshness: null,
  lastPollLive: false,
  lastUpdatedAt: null,
  note: "No Solana-minted issuer token for this asset. Live tape skipped.",
};

const PENDING_STATE: RwaLiveTradeState = {
  status: "polling",
  pauseReason: null,
  trades: [],
  solanaMint: null,
  dataFreshness: null,
  lastPollLive: false,
  lastUpdatedAt: null,
  note: null,
};

const ACTIVITY_EVENTS = ["pointerdown", "keydown", "mousemove", "scroll", "touchstart"] as const;

type Slot = {
  assetId: string;
  listeners: Set<(state: RwaLiveTradeState) => void>;
  intervalId: ReturnType<typeof setInterval> | null;
  inFlight: boolean;
  stoppedEmpty: boolean;
  state: RwaLiveTradeState;
};

const slots = new Map<string, Slot>();
let tabHidden = false;
let lastActivityMs = Date.now();
let browserListenersInstalled = false;

function now(): number {
  return Date.now();
}

function pauseReasonNow(): RwaLivePauseReason | null {
  if (tabHidden) return "hidden";
  if (now() - lastActivityMs >= LIVE_TRADE_IDLE_MS) return "idle";
  return null;
}

function emit(slot: Slot, next: RwaLiveTradeState) {
  slot.state = next;
  for (const listener of slot.listeners) listener(next);
}

function stopInterval(slot: Slot) {
  if (slot.intervalId !== null) {
    clearInterval(slot.intervalId);
    slot.intervalId = null;
  }
}

function pollingCount(): number {
  let count = 0;
  for (const slot of slots.values()) {
    if (slot.intervalId !== null) count += 1;
  }
  return count;
}

function parseTrades(raw: unknown): RwaLiveTrade[] {
  if (!Array.isArray(raw)) return [];
  const trades: RwaLiveTrade[] = [];
  for (const row of raw) {
    if (!row || typeof row !== "object") continue;
    const item = row as Record<string, unknown>;
    const txHash = typeof item.txHash === "string" ? item.txHash : "";
    const kind = item.kind === "sell" ? "sell" : item.kind === "buy" ? "buy" : null;
    if (!txHash || !kind) continue;
    trades.push({
      txHash,
      kind,
      amountUsd: Number(item.amountUsd) || 0,
      priceUsd: Number(item.priceUsd) || 0,
      timestamp: typeof item.timestamp === "string" ? item.timestamp : "",
      poolAddress: typeof item.poolAddress === "string" ? item.poolAddress : undefined,
      poolDex: typeof item.poolDex === "string" ? item.poolDex : undefined,
    });
  }
  return trades;
}

async function poll(slot: Slot): Promise<void> {
  if (slot.inFlight || slot.stoppedEmpty) return;
  const pause = pauseReasonNow();
  if (pause) {
    stopInterval(slot);
    emit(slot, { ...slot.state, status: "paused", pauseReason: pause });
    return;
  }
  slot.inFlight = true;
  try {
    const res = await fetch(`/api/cg-live/rwa/${encodeURIComponent(slot.assetId)}/trades`, {
      cache: "no-store",
    });
    const json = (await res.json()) as {
      solanaMint?: string | null;
      trades?: unknown;
      dataFreshness?: RwaLiveTradeState["dataFreshness"];
      note?: string;
    };
    const mint = typeof json.solanaMint === "string" && json.solanaMint.length > 0 ? json.solanaMint : null;
    const freshness = json.dataFreshness ?? "saved_sample";
    if (!res.ok) {
      emit(slot, {
        ...slot.state,
        lastPollLive: false,
        dataFreshness: slot.state.dataFreshness === "live" ? null : (slot.state.dataFreshness ?? "saved_sample"),
        note: slot.state.note ?? "Saved sample, not live. CoinGecko live tape is unavailable.",
      });
      return;
    }
    if (!mint) {
      slot.stoppedEmpty = true;
      stopInterval(slot);
      emit(slot, {
        status: "empty",
        pauseReason: null,
        trades: [],
        solanaMint: null,
        dataFreshness: freshness,
        lastPollLive: freshness === "live",
        lastUpdatedAt: slot.state.lastUpdatedAt,
        note: json.note || EMPTY_STATE.note,
      });
      syncAll();
      return;
    }
    emit(slot, {
      status: "polling",
      pauseReason: null,
      trades: parseTrades(json.trades),
      solanaMint: mint,
      dataFreshness: freshness,
      lastPollLive: freshness === "live",
      lastUpdatedAt: new Date().toISOString(),
      note: null,
    });
  } catch {
    emit(slot, {
      ...slot.state,
      lastPollLive: false,
      dataFreshness: slot.state.dataFreshness === "live" ? null : (slot.state.dataFreshness ?? "saved_sample"),
      note: slot.state.note ?? "Saved sample, not live. CoinGecko live tape is unavailable.",
    });
  } finally {
    slot.inFlight = false;
  }
}

function startPolling(slot: Slot) {
  if (slot.stoppedEmpty || slot.intervalId !== null) return;
  void poll(slot);
  slot.intervalId = setInterval(() => {
    void poll(slot);
  }, LIVE_TRADE_POLL_MS);
}

function syncSlot(slot: Slot) {
  if (slot.listeners.size === 0 || slot.stoppedEmpty) return;
  const pause = pauseReasonNow();
  if (pause) {
    stopInterval(slot);
    emit(slot, { ...slot.state, status: "paused", pauseReason: pause });
    return;
  }
  if (slot.intervalId !== null) {
    if (slot.state.status === "paused") {
      emit(slot, { ...slot.state, status: "polling", pauseReason: null });
    }
    return;
  }
  if (pollingCount() >= MAX_LIVE_TRADE_ASSETS) {
    emit(slot, { ...slot.state, status: "paused", pauseReason: "rate_cap" });
    return;
  }
  emit(slot, { ...slot.state, status: "polling", pauseReason: null });
  startPolling(slot);
}

function syncAll() {
  for (const slot of slots.values()) syncSlot(slot);
}

function ensureBrowserListeners() {
  if (browserListenersInstalled) return;
  if (typeof window === "undefined" || typeof document === "undefined") return;
  browserListenersInstalled = true;
  tabHidden = document.hidden;
  document.addEventListener("visibilitychange", () => {
    setRwaLiveTradeTabHidden(document.hidden);
  });
  for (const eventName of ACTIVITY_EVENTS) {
    window.addEventListener(eventName, notifyRwaLiveTradeActivity, { passive: true });
  }
}

export function notifyRwaLiveTradeActivity() {
  lastActivityMs = now();
  if (pauseReasonNow() === null) syncAll();
}

export function setRwaLiveTradeTabHidden(hidden: boolean) {
  tabHidden = hidden;
  if (!hidden) lastActivityMs = now();
  syncAll();
}

export function resetRwaLiveTradePoller() {
  for (const slot of slots.values()) stopInterval(slot);
  slots.clear();
  tabHidden = false;
  lastActivityMs = now();
}

export function subscribeRwaLiveTrades(
  assetId: string,
  listener: (state: RwaLiveTradeState) => void,
): () => void {
  ensureBrowserListeners();
  let slot = slots.get(assetId);
  if (!slot) {
    slot = {
      assetId,
      listeners: new Set(),
      intervalId: null,
      inFlight: false,
      stoppedEmpty: false,
      state: {
        status: "polling",
        pauseReason: null,
        trades: [],
        solanaMint: null,
        dataFreshness: null,
        lastPollLive: false,
        lastUpdatedAt: null,
        note: null,
      },
    };
    slots.set(assetId, slot);
  }
  slot.listeners.add(listener);
  // Do not call `listener` synchronously: useSyncExternalStore forbids
  // notifying React during subscribe. getSnapshot / later emit() cover it.
  syncSlot(slot);
  return () => {
    slot.listeners.delete(listener);
    if (slot.listeners.size === 0) {
      stopInterval(slot);
      slots.delete(assetId);
      syncAll();
    }
  };
}

function getRwaLiveTradeSnapshot(assetId: string, enabled: boolean): RwaLiveTradeState {
  if (!enabled) return EMPTY_STATE;
  return slots.get(assetId)?.state ?? PENDING_STATE;
}

export function useRwaLiveTrades(assetId: string, enabled: boolean): RwaLiveTradeState {
  const subscribe = useCallback(
    (onStoreChange: () => void) => {
      if (!enabled) return () => undefined;
      return subscribeRwaLiveTrades(assetId, onStoreChange);
    },
    [assetId, enabled],
  );
  const getSnapshot = useCallback(
    () => getRwaLiveTradeSnapshot(assetId, enabled),
    [assetId, enabled],
  );
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
