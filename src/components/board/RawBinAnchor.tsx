"use client";

import { useEffect, useState } from "react";
import { useAnonWallet } from "@/components/wallet/PrivySolanaProvider";

export type CommitmentScheme = "hmac-sha256-v2" | "arweave";

interface AnchorState {
  signature?: string;
  eligible: boolean;
  commitmentScheme?: CommitmentScheme;
}

interface AnchorPlan {
  transaction: string;
  memo: string;
  payer: string;
}

interface PendingMemo {
  signature: string;
  submittedAt: number;
}

const pendingWaitMs = 2 * 60_000;

function restorePending(key: string): PendingMemo | undefined {
  if (typeof window === "undefined") return;
  try {
    const saved = sessionStorage.getItem(key);
    if (!saved) return;
    if (saved.startsWith("{")) {
      const receipt = JSON.parse(saved);
      if (typeof receipt.signature === "string" && Number.isFinite(receipt.submittedAt)) return receipt;
    } else {
      // Earlier versions kept only the signature. Start the wait once on first recovery.
      return { signature: saved, submittedAt: Date.now() };
    }
  } catch { /* Tab storage is optional. */ }
}

const buttonStyle = "rounded border border-cyan-800 px-2 py-1 text-xs text-cyan-200 hover:border-cyan-400 disabled:opacity-50 max-lg:min-h-10";

export default function RawBinAnchor({ id, known }: { id: string; known?: AnchorState }) {
  const wallet = useAnonWallet();
  const endpoint = `/api/bin/${encodeURIComponent(id)}/anchor`;
  const pendingKey = `anonl:pending-memo:${id}`;
  const [loaded, setLoaded] = useState<AnchorState>();
  const [verified, setVerified] = useState<string>();
  const [plan, setPlan] = useState<AnchorPlan>();
  const [pending, setPending] = useState(() => restorePending(pendingKey));
  const [discardable, setDiscardable] = useState<PendingMemo>();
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
          signature: data.status === "anchored" ? data.signature : undefined,
          commitmentScheme: data.commitmentScheme,
        });
      }
    }).catch(() => {
      if (!abort.signal.aborted) setError("Anchor status unavailable.");
    });
    return () => abort.abort();
  }, [endpoint, needsLookup]);

  useEffect(() => {
    if (!pending) return;
    try {
      if (sessionStorage.getItem(pendingKey) === pending.signature) {
        sessionStorage.setItem(pendingKey, JSON.stringify(pending));
      }
    } catch { /* Keep the receipt in component state. */ }
    const delay = Math.max(0, pending.submittedAt + pendingWaitMs - Date.now());
    const timer = window.setTimeout(() => setDiscardable(pending), delay);
    return () => clearTimeout(timer);
  }, [pending, pendingKey]);

  function rememberPending(value?: PendingMemo) {
    setPending(value);
    try {
      if (value) sessionStorage.setItem(pendingKey, JSON.stringify(value));
      else sessionStorage.removeItem(pendingKey);
    } catch { /* Tab storage is optional. */ }
  }

  async function post(body: { publicKey?: string; signature?: string }, proofHeaders?: Record<string, string>): Promise<Record<string, unknown>> {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...proofHeaders },
      body: JSON.stringify(body),
    });
    const data = await response.json();
    if (!response.ok) {
      if (response.status === 409 && data.status === "anchored" && typeof data.signature === "string") return data;
      if (!proofHeaders && body.publicKey && response.status === 403 && data.error === "fee_payer_proof_required") {
        return post(body, await wallet.authorize(`bin:anchor:${id}`));
      }
      if (body.signature && response.status === 422) rememberPending();
      throw new Error(typeof data.message === "string" ? data.message : "The anchor request could not be completed.");
    }
    return data;
  }

  async function act() {
    setError("");
    setBusy(true);
    try {
      let receipt = pending?.signature;
      if (!receipt && plan && plan.payer === wallet.address) {
        setPlan(undefined);
        receipt = await wallet.signAndSendBase64Tx(plan.transaction);
        rememberPending({ signature: receipt, submittedAt: Date.now() });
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

  const canAnchor = stored?.eligible && wallet.connected && wallet.address;
  const reviewPlan = canAnchor && plan?.payer === wallet.address ? plan : undefined;

  return (
    <div className="mt-2 space-y-1 text-xs" aria-live="polite">
      {signature ? (
        <>
          <a className="text-emerald-300 underline max-lg:inline-flex max-lg:min-h-10 max-lg:items-center" href={`https://explorer.solana.com/tx/${encodeURIComponent(signature)}`} target="_blank" rel="noopener noreferrer">
            Content commitment anchored on Solana · View transaction ↗
          </a>
          <p className="text-zinc-400">The receipt identifies the memo publisher. The drop may have a different author.</p>
          {stored?.commitmentScheme === "hmac-sha256-v2" && (
            <p className="text-zinc-300">To verify, base64-decode the key from unlock, compute HMAC-SHA-256 over the UTF-8 payload, and compare the lowercase hex to <code>hmacSha256</code> in the Explorer memo.</p>
          )}
          {stored?.commitmentScheme === "arweave" && (
            <p className="text-zinc-300">To verify, compare the drop’s Arweave transaction ID with <code>cid</code> in the Explorer memo.</p>
          )}
        </>
      ) : (
        <>
          {stored && <span className="text-zinc-400">Not anchored</span>}
          {stored && stored.eligible && !wallet.connected && !pending && (
            <span className="ml-2 text-zinc-400">Connect a Solana wallet to anchor on-chain.</span>
          )}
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
          {stored && pending && (
            <div className="space-y-1 text-zinc-400">
              {pending === discardable ? (
                <>
                  <p>Still unverified after two minutes. Check again or discard this signature to request a fresh plan.</p>
                  <button type="button" className={buttonStyle} disabled={busy} onClick={() => {
                    rememberPending();
                    setError("");
                  }}>Discard pending signature</button>
                </>
              ) : <p>Wallet submitted. Awaiting verification.</p>}
            </div>
          )}
          {error && <p role="alert" className="text-amber-300">{error}</p>}
        </>
      )}
    </div>
  );
}
