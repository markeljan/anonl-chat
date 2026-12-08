"use client";

import { createContext, useContext, useState, type ReactNode } from "react";
import dynamic from "next/dynamic";
import type { AnonlCreditTier } from "@/contracts/rooms";

export interface AnonWallet {
  connected: boolean;
  address: string | null;
  isEmbedded: boolean;
  anonlCreditsUsd: number;
  credits: { tier: AnonlCreditTier; remainingCreditUsd: number; dailyCreditUsd: number } | null;
  available: boolean;
  connect(): void;
  disconnect(): Promise<void>;
  signAndSendBase64Tx(transaction: string): Promise<string>;
  authorize(scope: string): Promise<Record<string, string>>;
  refreshCredits(): void;
}

const fallback: AnonWallet = {
  connected: false, address: null, isEmbedded: false, anonlCreditsUsd: 0, credits: null, available: false,
  connect() {}, disconnect: async () => {}, refreshCredits() {},
  signAndSendBase64Tx: async () => { throw new Error("Connect a Solana wallet to sign"); },
  authorize: async () => { throw new Error("Connect a Solana wallet to authorize"); },
};

const WalletContext = createContext<AnonWallet>(fallback);

export function useAnonWallet() {
  return useContext(WalletContext);
}

// Privy is loaded only when an app id is configured, and after hydration: until it reports in, the
// wallet reads as not yet available (`available: false`), the same state Privy shows before `ready`.
const PrivyWalletBridge = dynamic(() => import("./PrivyWalletBridge"), { ssr: false });

export function PrivySolanaProvider({ children }: { children: ReactNode }) {
  const appId = process.env.NEXT_PUBLIC_PRIVY_APP_ID;
  const [value, setValue] = useState<AnonWallet>(fallback);
  return (
    <WalletContext.Provider value={appId ? value : fallback}>
      {appId ? <PrivyWalletBridge appId={appId} onValue={setValue} /> : null}
      {children}
    </WalletContext.Provider>
  );
}

export default PrivySolanaProvider;
