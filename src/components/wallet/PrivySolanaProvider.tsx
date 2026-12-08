"use client";

import {
  Component, createContext, useCallback, useContext, useEffect, useMemo, useReducer, useRef, useState,
  type ComponentType, type ReactNode,
} from "react";
import type { AnonlCreditTier } from "@/contracts/rooms";
import {
  QUEUED_CLICK_TIMEOUT_MS, RESTORE_TIMEOUT_MS, clickAction, connectReducer, detectPrivySession, initialConnectState, isRestoring, queuedAction,
} from "./privy-loader";

export interface AnonWallet {
  connected: boolean;
  address: string | null;
  isEmbedded: boolean;
  anonlCreditsUsd: number;
  credits: { tier: AnonlCreditTier; remainingCreditUsd: number; dailyCreditUsd: number } | null;
  available: boolean;
  /** A connect click is waiting for the wallet code to load (show a pending state). */
  connecting?: boolean;
  /** An earlier Privy session was found and the wallet code is loading to restore it. */
  restoring?: boolean;
  /** The last connect attempt could not load the wallet code; the button is idle again. */
  connectFailed?: boolean;
  connect(): void;
  /** Start loading the wallet code ahead of a likely click (hover, focus, touch). */
  preload?(): void;
  disconnect(): Promise<void>;
  signAndSendBase64Tx(transaction: string): Promise<string>;
  authorize(scope: string): Promise<Record<string, string>>;
  refreshCredits(): void;
}

const fallback: AnonWallet = {
  connected: false, address: null, isEmbedded: false, anonlCreditsUsd: 0, credits: null, available: false,
  connect() {}, preload() {}, disconnect: async () => {}, refreshCredits() {},
  signAndSendBase64Tx: async () => { throw new Error("Connect a Solana wallet to sign"); },
  authorize: async () => { throw new Error("Connect a Solana wallet to authorize"); },
};

const WalletContext = createContext<AnonWallet>(fallback);

export function useAnonWallet() {
  return useContext(WalletContext);
}

interface BridgeProps { appId: string; onValue(value: AnonWallet): void }

/**
 * Keeps a Privy render error (bad app config, SDK bug) inside the wallet: without it the error would
 * unmount the whole app. On error the bridge is dropped and the button goes back to idle with a note.
 */
class BridgeBoundary extends Component<{ onError(): void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch() { this.props.onError(); }
  render() { return this.state.failed ? null : this.props.children; }
}

/**
 * Privy (~270 KiB gzip with its wallet connectors) loads on demand, never on first paint:
 * - at once after hydration when the browser shows an earlier Privy session, so the wallet reconnects;
 * - otherwise on intent (hover, focus or touch of a connect button) or on the first connect click.
 * A click that arrives before Privy is ready is queued and opens the login dialog once it is.
 * Without an app id nothing here runs and the wallet stays the not-connected fallback.
 */
function OnDemandPrivy({ appId, children }: { appId: string; children: ReactNode }) {
  const [state, dispatch] = useReducer(connectReducer, initialConnectState);
  const [Bridge, setBridge] = useState<ComponentType<BridgeProps> | null>(null);
  const [bridgeValue, setBridgeValue] = useState<AnonWallet | null>(null);
  const loading = useRef(false);

  useEffect(() => {
    if (state.load !== "loading" || loading.current) return;
    loading.current = true;
    import("./PrivyWalletBridge")
      .then((module) => { setBridge(() => module.default); dispatch({ type: "loaded" }); })
      .catch(() => dispatch({ type: "load-failed" }))
      .finally(() => { loading.current = false; });
  }, [state.load]);

  // Returning visitor: load right away so Privy restores the session without a click.
  useEffect(() => {
    if (detectPrivySession()) dispatch({ type: "restore" });
  }, []);

  const bridgeReady = Boolean(bridgeValue?.available);
  useEffect(() => { if (bridgeReady) dispatch({ type: "ready" }); }, [bridgeReady]);

  const connected = Boolean(bridgeValue?.connected);
  const action = queuedAction(state, connected);
  useEffect(() => {
    if (!action) return;
    dispatch({ type: "dispatched" });
    if (action === "login") bridgeValue?.connect();
  }, [action, bridgeValue]);

  useEffect(() => {
    if (!state.queued || state.ready) return;
    const timer = setTimeout(() => dispatch({ type: "timeout" }), QUEUED_CLICK_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [state.queued, state.ready]);

  // A detected session whose Privy never becomes ready must not leave the button disabled forever.
  const restoring = isRestoring(state);
  useEffect(() => {
    if (!restoring) return;
    const timer = setTimeout(() => dispatch({ type: "restore-timeout" }), RESTORE_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [restoring]);

  const preload = useCallback(() => dispatch({ type: "preload" }), []);
  const onBridgeError = useCallback(() => { setBridgeValue(null); dispatch({ type: "load-failed" }); }, []);
  const stateRef = useRef(state);
  const bridgeRef = useRef(bridgeValue);
  useEffect(() => { stateRef.current = state; bridgeRef.current = bridgeValue; });
  const connect = useCallback(() => {
    if (clickAction(stateRef.current) === "login") bridgeRef.current?.connect();
    else dispatch({ type: "click" });
  }, []);

  const value = useMemo<AnonWallet>(() => ({
    ...(bridgeValue ?? fallback),
    available: true,
    connecting: state.queued,
    restoring,
    connectFailed: state.failed,
    connect,
    preload,
  }), [bridgeValue, state, restoring, connect, preload]);

  return (
    <WalletContext.Provider value={value}>
      {Bridge && state.load === "loaded" ? (
        <BridgeBoundary onError={onBridgeError}>
          <Bridge appId={appId} onValue={setBridgeValue} />
        </BridgeBoundary>
      ) : null}
      {children}
    </WalletContext.Provider>
  );
}

export function PrivySolanaProvider({ children }: { children: ReactNode }) {
  const appId = process.env.NEXT_PUBLIC_PRIVY_APP_ID;
  if (!appId) return <WalletContext.Provider value={fallback}>{children}</WalletContext.Provider>;
  return <OnDemandPrivy appId={appId}>{children}</OnDemandPrivy>;
}

export default PrivySolanaProvider;
