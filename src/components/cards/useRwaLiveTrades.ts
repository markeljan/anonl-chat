"use client";

import { useCallback, useSyncExternalStore } from "react";

export const LIVE_TRADE_POLL_MS = 5_000;
export const LIVE_TRADE_IDLE_MS = 3 * 60_000;
/** Two distinct assets × 12 req/min = 24/min, under the 60/min public proxy cap. */
export const MAX_LIVE_TRADE_ASSETS = 2;
/** 429/503 backoff: 15s, 30s, then 60s. */
export const LIVE_TRADE_RETRY_MS = [15_000, 30_000, 60_000] as const;
/** Visible tape rows before the list scrolls. */
export const LIVE_TRADE_TAPE_ROWS = 6;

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
  status: "polling" | "paused" | "retrying" | "empty";
  pauseReason: RwaLivePauseReason | null;
  trades: RwaLiveTrade[];
  solanaMint: string | null;
  dataFreshness: "live" | "partly_saved" | "saved_sample" | null;
  /** True only while the latest poll succeeded with CoinGecko `dataFreshness: live`. */
  lastPollLive: boolean;
  lastUpdatedAt: string | null;
  note: string | null;
  /** True when issuer ranking used saved-sample `/coins/markets` caps. */
  rankedBySavedMarketCaps: boolean;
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
  rankedBySavedMarketCaps: false,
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
  rankedBySavedMarketCaps: false,
};

const ACTIVITY_EVENTS = ["pointerdown", "keydown", "mousemove", "scroll", "touchstart"] as const;

type Slot = {
  assetId: string;
  listeners: Set<(state: RwaLiveTradeState) => void>;
  intervalId: ReturnType<typeof setInterval> | null;
  retryTimeoutId: ReturnType<typeof setTimeout> | null;
  retryIndex: number;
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

function stopRetry(slot: Slot) {
  if (slot.retryTimeoutId !== null) {
    clearTimeout(slot.retryTimeoutId);
    slot.retryTimeoutId = null;
  }
}

function stopTimers(slot: Slot) {
  stopInterval(slot);
  stopRetry(slot);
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

function parseFreshness(value: unknown): RwaLiveTradeState["dataFreshness"] {
  if (value === "live" || value === "partly_saved" || value === "saved_sample") return value;
  return "saved_sample";
}

function parseTokenListFreshness(value: unknown): "live" | "partly_saved" | "saved_sample" | null {
  if (value === "live" || value === "partly_saved" || value === "saved_sample") return value;
  return null;
}

function scheduleRetry(slot: Slot) {
  if (slot.stoppedEmpty || slot.listeners.size === 0) return;
  stopInterval(slot);
  if (slot.retryTimeoutId !== null) return;
  const delay = LIVE_TRADE_RETRY_MS[Math.min(slot.retryIndex, LIVE_TRADE_RETRY_MS.length - 1)]!;
  slot.retryIndex = Math.min(slot.retryIndex + 1, LIVE_TRADE_RETRY_MS.length - 1);
  slot.retryTimeoutId = setTimeout(() => {
    slot.retryTimeoutId = null;
    void poll(slot);
  }, delay);
}

function emitRetrying(slot: Slot, patch: Partial<RwaLiveTradeState> = {}) {
  emit(slot, {
    ...slot.state,
    ...patch,
    status: "retrying",
    pauseReason: null,
    lastPollLive: false,
  });
  scheduleRetry(slot);
}

function ensureLiveInterval(slot: Slot) {
  if (slot.stoppedEmpty || slot.intervalId !== null || slot.listeners.size === 0) return;
  if (pauseReasonNow()) return;
  slot.intervalId = setInterval(() => {
    void poll(slot);
  }, LIVE_TRADE_POLL_MS);
}

function markPollSuccess(slot: Slot) {
  slot.retryIndex = 0;
  stopRetry(slot);
  ensureLiveInterval(slot);
}

async function poll(slot: Slot): Promise<void> {
  if (slot.inFlight || slot.stoppedEmpty) return;
  const pause = pauseReasonNow();
  if (pause) {
    stopTimers(slot);
    emit(slot, { ...slot.state, status: "paused", pauseReason: pause, lastPollLive: false });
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
      tokenListFreshness?: unknown;
      rankedBySavedMarketCaps?: unknown;
      note?: string;
    };
    const mint = typeof json.solanaMint === "string" && json.solanaMint.length > 0 ? json.solanaMint : null;
    const freshness = parseFreshness(json.dataFreshness);
    const tokenListFreshness = parseTokenListFreshness(json.tokenListFreshness);
    const rankedBySavedMarketCaps = json.rankedBySavedMarketCaps === true;
    if (!res.ok) {
      emitRetrying(slot, {
        dataFreshness: slot.state.dataFreshness === "live" ? null : (slot.state.dataFreshness ?? "saved_sample"),
        note: slot.state.note ?? "Saved sample, not live. CoinGecko live tape is unavailable.",
      });
      return;
    }
    if (!mint) {
      if (tokenListFreshness === "live") {
        slot.stoppedEmpty = true;
        stopTimers(slot);
        emit(slot, {
          status: "empty",
          pauseReason: null,
          trades: [],
          solanaMint: null,
          dataFreshness: freshness,
          lastPollLive: false,
          lastUpdatedAt: slot.state.lastUpdatedAt,
          note: json.note || EMPTY_STATE.note,
          rankedBySavedMarketCaps: false,
        });
        syncAll();
        return;
      }
      emitRetrying(slot, {
        dataFreshness: freshness === "live" ? slot.state.dataFreshness : freshness,
        note: json.note || slot.state.note,
      });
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
      rankedBySavedMarketCaps,
    });
    markPollSuccess(slot);
  } catch {
    emitRetrying(slot, {
      dataFreshness: slot.state.dataFreshness === "live" ? null : (slot.state.dataFreshness ?? "saved_sample"),
      note: slot.state.note ?? "Saved sample, not live. CoinGecko live tape is unavailable.",
    });
  } finally {
    slot.inFlight = false;
  }
}

function startPolling(slot: Slot) {
  if (slot.stoppedEmpty || slot.intervalId !== null || slot.retryTimeoutId !== null) return;
  void poll(slot);
  ensureLiveInterval(slot);
}

function syncSlot(slot: Slot) {
  if (slot.listeners.size === 0 || slot.stoppedEmpty) return;
  const pause = pauseReasonNow();
  if (pause) {
    stopTimers(slot);
    emit(slot, { ...slot.state, status: "paused", pauseReason: pause, lastPollLive: false });
    return;
  }
  if (slot.state.status === "retrying") {
    if (slot.retryTimeoutId !== null || slot.inFlight) return;
    scheduleRetry(slot);
    return;
  }
  if (slot.intervalId !== null) {
    if (slot.state.status === "paused") {
      emit(slot, { ...slot.state, status: "polling", pauseReason: null });
    }
    return;
  }
  if (pollingCount() >= MAX_LIVE_TRADE_ASSETS) {
    emit(slot, { ...slot.state, status: "paused", pauseReason: "rate_cap", lastPollLive: false });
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
  for (const slot of slots.values()) stopTimers(slot);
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
      retryTimeoutId: null,
      retryIndex: 0,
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
        rankedBySavedMarketCaps: false,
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
      stopTimers(slot);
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
