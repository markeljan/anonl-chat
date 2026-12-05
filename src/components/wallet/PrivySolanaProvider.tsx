"use client";

import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { PrivyProvider, usePrivy } from "@privy-io/react-auth";
import { toSolanaWalletConnectors, useSignAndSendTransaction, useSignMessage, useWallets } from "@privy-io/react-auth/solana";
import { getBase58Decoder } from "@solana/kit";
import type { AnonlCreditTier } from "@/contracts/rooms";
import { walletProofMessage } from "@/lib/solana/wallet-message";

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

function PrivyWalletContext({ children }: { children: ReactNode }) {
  const { authenticated, ready, user, login, logout } = usePrivy();
  const { wallets } = useWallets();
  const { signAndSendTransaction } = useSignAndSendTransaction();
  const { signMessage } = useSignMessage();
  const wallet = authenticated ? wallets[0] : undefined;
  const walletAddress = wallet?.address ?? null;
  const [status, setStatus] = useState<{ address: string; credits: AnonWallet["credits"] }>();
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    if (!walletAddress) return;
    const abort = new AbortController();
    fetch("/api/rewards?wallet=" + encodeURIComponent(walletAddress), { signal: abort.signal })
      .then(async (response) => response.ok ? await response.json() : null)
      .then((data) => {
        if (!abort.signal.aborted) setStatus({ address: walletAddress, credits: data?.credits ?? null });
      })
      .catch(() => {});
    return () => abort.abort();
  }, [walletAddress, revision]);

  const credits = status?.address === walletAddress ? status.credits : null;
  const isEmbedded = Boolean(user?.linkedAccounts.some((item) => (
    item.type === "wallet" && item.address === walletAddress && item.walletClientType === "privy"
  )));
  const value: AnonWallet = {
    connected: Boolean(wallet), address: walletAddress, isEmbedded,
    credits, anonlCreditsUsd: credits?.remainingCreditUsd ?? 0, available: ready,
    connect: () => { if (ready) login(); },
    disconnect: async () => {
      try { if (!isEmbedded) await wallet?.disconnect(); }
      finally { if (authenticated) await logout(); }
    },
    signAndSendBase64Tx: async (base64) => {
      if (!wallet) throw new Error("Connect a Solana wallet to sign");
      const transaction = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
      const result = await signAndSendTransaction({ transaction, wallet, chain: "solana:mainnet" });
      return getBase58Decoder().decode(result.signature);
    },
    authorize: async (scope) => {
      if (!wallet) throw new Error("Connect a Solana wallet to authorize");
      const timestamp = String(Date.now());
      const nonce = crypto.randomUUID();
      const origin = process.env.NEXT_PUBLIC_APP_URL ? new URL(process.env.NEXT_PUBLIC_APP_URL).origin : location.origin;
      const message = new TextEncoder().encode(walletProofMessage(origin, wallet.address, scope, timestamp, nonce));
      const { signature } = await signMessage({ wallet, message });
      return {
        "x-wallet-address": wallet.address, "x-wallet-timestamp": timestamp,
        "x-wallet-nonce": nonce, "x-wallet-signature": getBase58Decoder().decode(signature),
      };
    },
    refreshCredits: () => setRevision((value) => value + 1),
  };
  return <WalletContext.Provider value={value}>{children}</WalletContext.Provider>;
}

export function PrivySolanaProvider({ children }: { children: ReactNode }) {
  const appId = process.env.NEXT_PUBLIC_PRIVY_APP_ID;
  if (!appId) return <WalletContext.Provider value={fallback}>{children}</WalletContext.Provider>;
  return <EnabledProvider appId={appId}>{children}</EnabledProvider>;
}

function EnabledProvider({ appId, children }: { appId: string; children: ReactNode }) {
  const connectors = useMemo(() => toSolanaWalletConnectors(), []);
  return (
    <PrivyProvider appId={appId} config={{
      appearance: { walletChainType: "solana-only" },
      loginMethods: ["wallet", "email"],
      externalWallets: { solana: { connectors } },
      embeddedWallets: { solana: { createOnLogin: "users-without-wallets" } },
    }}>
      <PrivyWalletContext>{children}</PrivyWalletContext>
    </PrivyProvider>
  );
}

export default PrivySolanaProvider;
