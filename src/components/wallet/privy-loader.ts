/**
 * Pure helpers for loading the Privy bridge on demand (no React, no Privy import), so they are unit
 * tested and cost nothing on first load.
 */

type ItemReader = Pick<Storage, "getItem">;

function readJsonString(storage: ItemReader, key: string): string | null {
  const raw = storage.getItem(key);
  if (raw === null) return null;
  try {
    const value: unknown = JSON.parse(raw);
    return typeof value === "string" && value.length > 0 ? value : null;
  } catch {
    return null;
  }
}

function hasCookie(cookie: string, name: string): boolean {
  return cookie.split(";").some((part) => {
    const [key, ...rest] = part.trim().split("=");
    return key === name && rest.join("=").length > 0;
  });
}

/**
 * True when the browser holds a sign of an earlier Privy login, so the bridge should load at once and
 * reconnect the wallet without a click.
 *
 * Mirrors what `@privy-io/js-sdk-core` (used by `@privy-io/react-auth@3.52.2`) itself checks before it
 * tries to restore a session (`getRefreshToken` / `mightHaveServerCookies`):
 * - localStorage `privy:active-user` (JSON string user id), then `privy:<id>:refresh_token` or
 *   `privy:<id>:token` (JSON strings);
 * - the legacy un-namespaced `privy:refresh_token` / `privy:token`;
 * - the `privy-session` or `privy-<id>-session` cookie, written next to the refresh token.
 * Any storage error (blocked site data, private mode) reads as "no session".
 */
export function hasPrivySession(storage: ItemReader | null | undefined, cookie = ""): boolean {
  try {
    let userId: string | null = null;
    if (storage) {
      userId = readJsonString(storage, "privy:active-user");
      const keys = userId
        ? [`privy:${userId}:refresh_token`, `privy:${userId}:token`, "privy:refresh_token", "privy:token"]
        : ["privy:refresh_token", "privy:token"];
      if (keys.some((key) => readJsonString(storage, key) !== null)) return true;
    }
    return hasCookie(cookie, "privy-session") || (userId !== null && hasCookie(cookie, `privy-${userId}-session`));
  } catch {
    return false;
  }
}

/** Reads the real browser storage; false on the server or when storage access throws. */
export function detectPrivySession(): boolean {
  try {
    if (typeof window === "undefined") return false;
    return hasPrivySession(window.localStorage, typeof document === "undefined" ? "" : document.cookie);
  } catch {
    return false;
  }
}

export type BridgeLoad = "idle" | "loading" | "loaded" | "failed";

export interface ConnectState {
  /** Whether the Privy bridge chunk has been requested, has arrived, or failed to arrive. */
  load: BridgeLoad;
  /** Privy reported `ready` (only possible once loaded). */
  ready: boolean;
  /** A click arrived before Privy was ready: open the login dialog once it is. */
  queued: boolean;
  /** Last attempt failed (chunk did not load, or Privy never became ready): shown on the button. */
  failed: boolean;
  /** An earlier Privy session was detected on load; the bridge is loading to restore it. */
  returning: boolean;
}

export type ConnectEvent =
  | { type: "preload" }
  | { type: "restore" }
  | { type: "click" }
  | { type: "loaded" }
  | { type: "load-failed" }
  | { type: "ready" }
  | { type: "timeout" }
  | { type: "restore-timeout" }
  | { type: "dispatched" };

export const initialConnectState: ConnectState = { load: "idle", ready: false, queued: false, failed: false, returning: false };

function startLoading(state: ConnectState): ConnectState {
  return state.load === "idle" || state.load === "failed" ? { ...state, load: "loading" } : state;
}

export function connectReducer(state: ConnectState, event: ConnectEvent): ConnectState {
  switch (event.type) {
    case "preload":
      return startLoading(state);
    case "restore":
      return { ...startLoading(state), returning: true };
    case "click":
      // When Privy is ready the click opens login directly (see `clickAction`); never queue then.
      if (state.ready) return state;
      return { ...startLoading(state), queued: true, failed: false };
    case "loaded":
      return state.load === "loading" ? { ...state, load: "loaded" } : state;
    case "load-failed":
      return { ...state, load: "failed", ready: false, queued: false, failed: true };
    case "ready":
      return state.load === "loaded" ? { ...state, ready: true } : state;
    case "timeout":
      return state.queued && !state.ready ? { ...state, queued: false, failed: true } : state;
    case "restore-timeout":
      // Privy never reported ready (unreachable, blocked): stop showing "Reconnecting" and let the
      // button be a normal connect button again. A later `ready` still restores the session.
      return state.returning && !state.ready ? { ...state, returning: false } : state;
    case "dispatched":
      return { ...state, queued: false, failed: false };
  }
}

/** True while a detected earlier session is being restored (shown as "Reconnecting"). */
export function isRestoring(state: ConnectState): boolean {
  return state.returning && !state.ready && state.load !== "failed";
}

/** What a click does right now: open login directly when Privy is ready, otherwise queue it. */
export function clickAction(state: ConnectState): "login" | "queue" {
  return state.ready ? "login" : "queue";
}

/**
 * What to do with a queued click: `login` once Privy is ready and the visitor is not connected (one
 * dialog), `drop` if they turned out to be connected already (session restored), else wait.
 */
export function queuedAction(state: ConnectState, connected: boolean): "login" | "drop" | null {
  if (!state.queued || !state.ready) return null;
  return connected ? "drop" : "login";
}

/** How long "Reconnecting wallet…" may show for a detected earlier session before the button re-enables. */
export const RESTORE_TIMEOUT_MS = 20_000;

/** How long a queued click waits for Privy to report `ready` before the button gives up. */
export const QUEUED_CLICK_TIMEOUT_MS = 20_000;
