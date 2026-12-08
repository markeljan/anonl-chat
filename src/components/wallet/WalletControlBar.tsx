"use client";

import { useEffect, useState } from "react";
import { useAnonWallet } from "./PrivySolanaProvider";

const USD = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 3 });
const labels = { starter: "Starter", holder: "Holder", top_1pct: "Top 1%", top_0_1pct: "Top 0.1%" };

export function WalletControlBar() {
  const {
    connected, address, isEmbedded, credits, available, connecting, restoring, connectFailed,
    connect, preload, disconnect, authorize, refreshCredits,
  } = useAnonWallet();
  const [referral, setReferral] = useState<{ address: string; code: string }>();
  const [status, setStatus] = useState("");
  const [pending, setPending] = useState(false);
  const code = referral?.address === address ? referral.code : undefined;

  useEffect(() => {
    if (!address) return;
    const abort = new AbortController();
    fetch("/api/referrals?wallet=" + encodeURIComponent(address), { signal: abort.signal })
      .then((reply) => reply.json())
      .then((data) => { if (!abort.signal.aborted && data.referral) setReferral({ address, code: data.referral.code }); })
      .catch(() => {});
    return () => abort.abort();
  }, [address]);

  async function handleReferral() {
    if (!address) return;
    setPending(true);
    setStatus("");
    try {
      if (code) {
        const link = new URL("/", location.origin);
        link.searchParams.set("ref", code);
        await navigator.clipboard.writeText(link.toString());
        setStatus("Referral link copied");
      } else {
        const ref = new URLSearchParams(location.search).get("ref")?.toLowerCase() || undefined;
        const headers = await authorize(`referrals:${ref ?? ""}`);
        const response = await fetch("/api/referrals", {
          method: "POST", headers: { ...headers, "Content-Type": "application/json" },
          body: JSON.stringify({ ref }),
        });
        if (!response.ok) throw new Error();
        const data = await response.json();
        setReferral({ address, code: data.referral.code });
        refreshCredits();
      }
    } catch {
      setStatus("Referral request unsuccessful");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-3 rounded-md border border-current/20 px-3 py-2 text-sm" aria-label="Solana wallet">
      {connected && address ? (
        <>
          <span title={address}>{isEmbedded ? "Embedded" : "Solana"} · {address.slice(0, 4)}…{address.slice(-4)}</span>
          {credits && (
            <span className="flex items-center gap-2">
              <span>$ANONL {labels[credits.tier]} · {USD.format(credits.remainingCreditUsd)} of {USD.format(credits.dailyCreditUsd)}</span>
              <meter max={credits.dailyCreditUsd} value={credits.remainingCreditUsd} aria-label="Daily credit remaining" />
            </span>
          )}
          <button type="button" disabled={pending} onClick={handleReferral} className="rounded-full border px-2 py-0.5 max-lg:min-h-10 max-lg:px-3">
            {code ? "Ref " + code : "Get referral link"}
          </button>
          <button type="button" className="max-lg:min-h-10 max-lg:px-2" onClick={() => void disconnect().catch(() => setStatus("Disconnect unsuccessful"))}>Disconnect</button>
        </>
      ) : (
        <>
          <button
            type="button"
            className="-mx-2 -my-2.5 inline-flex min-h-10 items-center rounded-md px-2 py-2.5 disabled:cursor-default disabled:opacity-80"
            disabled={!available || connecting || restoring}
            aria-label={!available ? "Anonymous session — wallet sign-in needs NEXT_PUBLIC_PRIVY_APP_ID" : undefined}
            title={!available ? "Wallet sign-in is off in this keyless session (set NEXT_PUBLIC_PRIVY_APP_ID to enable Privy Solana wallets)" : undefined}
            aria-busy={connecting || restoring || undefined}
            onClick={connect}
            onPointerEnter={preload}
            onFocus={preload}
            onTouchStart={preload}
          >
            {!available ? "Anonymous session"
              : restoring ? "Reconnecting wallet…"
                : connecting ? "Opening wallet…" : "Connect Solana wallet"}
          </button>
          {connectFailed && <span role="status">Wallet could not load. Check your connection and try again.</span>}
        </>
      )}
      {status && <span role="status">{status}</span>}
    </div>
  );
}

export default WalletControlBar;
