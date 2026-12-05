"use client";

import { useEffect, useState } from "react";
import { useAnonWallet } from "@/components/wallet/PrivySolanaProvider";

interface AnchorState {
  signature?: string;
  authorWallet?: string;
  eligible: boolean;
}

interface AnchorPlan {
  transaction: string;
  memo: string;
  payer: string;
}

const buttonStyle = "rounded border border-cyan-800 px-2 py-1 text-xs text-cyan-200 hover:border-cyan-400 disabled:opacity-50";

export default function RawBinAnchor({ id, known }: { id: string; known?: AnchorState }) {
  const wallet = useAnonWallet();
  const endpoint = `/api/bin/${encodeURIComponent(id)}/anchor`;
  const pendingKey = `anonl:pending-memo:${id}`;
  const [loaded, setLoaded] = useState<AnchorState>();
  const [verified, setVerified] = useState<string>();
  const [plan, setPlan] = useState<AnchorPlan>();
  const [pending, setPending] = useState<string | undefined>(() => {
    try {
      return typeof window === "undefined" ? undefined : sessionStorage.getItem(pendingKey) ?? undefined;
    } catch {
      return undefined;
    }
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const stored = known ?? loaded;
  const signature = stored?.signature ?? verified;

  const needsLookup = known === undefined;
  // Generated card props come from chat. Only the bin API can attest to a receipt.
  useEffect(() => {
    if (!needsLookup) return;
    const abort = new AbortController();
    void fetch(endpoint, { signal: abort.signal, cache: "no-store" }).then(async response => {
      if (!response.ok) throw new Error();
      const data = await response.json();
      if (!abort.signal.aborted) {
        setLoaded({
          eligible: data.eligible === true,
          authorWallet: data.authorWallet,
          signature: data.status === "anchored" ? data.signature : undefined,
        });
      }
    }).catch(() => {
      if (!abort.signal.aborted) setError("Anchor status unavailable.");
    });
    return () => abort.abort();
  }, [endpoint, needsLookup]);

  function rememberPending(value?: string) {
    setPending(value);
    try {
      if (value) sessionStorage.setItem(pendingKey, value);
      else sessionStorage.removeItem(pendingKey);
    } catch { /* Keep the receipt in component state. */ }
  }

  async function post(body: { publicKey?: string; signature?: string }) {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await response.json();
    if (!response.ok) {
      if (response.status === 409 && data.status === "anchored" && typeof data.signature === "string") return data;
      if (body.signature && response.status === 422) rememberPending();
      throw new Error(typeof data.message === "string" ? data.message : "The anchor request could not be completed.");
    }
    return data;
  }

  async function act() {
    setError("");
    setBusy(true);
    try {
      let receipt = pending;
      if (!receipt && plan && plan.payer === wallet.address) {
        setPlan(undefined);
        receipt = await wallet.signAndSendBase64Tx(plan.transaction);
        rememberPending(receipt);
      }
      const data = receipt ? await post({ signature: receipt }) : await post({ publicKey: wallet.address ?? undefined });
      if (data.status === "anchored" && typeof data.signature === "string") {
        setVerified(data.signature);
        rememberPending();
      } else if (!receipt && wallet.address && data.status === "unsigned_plan" && typeof data.transaction === "string" && typeof data.memo === "string") {
        setPlan({ transaction: data.transaction, memo: data.memo, payer: wallet.address });
      } else throw new Error("Unexpected anchor response. Check the drop again.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to complete the anchor request.");
    } finally {
      setBusy(false);
    }
  }

  const canAnchor = stored?.eligible && wallet.connected && wallet.address && (!stored.authorWallet || stored.authorWallet === wallet.address);
  const reviewPlan = canAnchor && plan?.payer === wallet.address ? plan : undefined;

  return (
    <div className="mt-2 space-y-1 text-xs" aria-live="polite">
      {signature ? (
        <>
          <a className="text-emerald-300 underline" href={`https://explorer.solana.com/tx/${encodeURIComponent(signature)}`} target="_blank" rel="noopener noreferrer">
            Content commitment anchored on Solana · View transaction ↗
          </a>
          <p className="text-zinc-400">The receipt identifies the memo publisher. The drop may have a different author.</p>
        </>
      ) : (
        <>
          {stored && <span className="text-zinc-400">Not anchored</span>}
          {reviewPlan && (
            <div className="space-y-1 rounded border border-zinc-700 p-2 text-zinc-300">
              <p>Public Solana mainnet memo</p>
              <p>Your wallet publishes this hash or CID. The drop may have a different author.</p>
              <code className="block break-all">{reviewPlan.memo}</code>
              <p className="break-all">Network fee paid by {reviewPlan.payer}</p>
            </div>
          )}
          {stored && (pending || canAnchor) && (
            <button type="button" disabled={busy} className={`ml-2 ${buttonStyle}`} onClick={act}>
              {busy ? "Working…" : pending ? "Check signature" : reviewPlan ? "Sign & publish memo" : "Anchor on Solana"}
            </button>
          )}
          {stored && pending && <p className="text-zinc-400">Wallet submitted. Awaiting verification.</p>}
          {error && <p role="alert" className="text-amber-300">{error}</p>}
        </>
      )}
    </div>
  );
}
