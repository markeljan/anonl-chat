"use client";

import { useEffect, useRef, useState } from "react";
import type { ConfidentialBalanceState } from "@/contracts/solana";
import type { ConfidentialOperation } from "@/lib/solana/confidential-transfer";
import { closeDialogThenConnect, scheduleShowModal } from "@/components/payments/ModalDialogShell";
import { useAnonWallet } from "./PrivySolanaProvider";

const operations = {
  deposit: "Deposit",
  apply_pending_balance: "Apply pending balance",
  confidential_transfer: "Private tip",
  withdraw: "Withdraw",
  claim: "Shielded claim",
};
type Operation = ConfidentialOperation | "claim";
type Plan = {
  mode: ConfidentialBalanceState["mode"];
  steps: string[];
  transaction?: string;
  status?: "preview" | "awaiting_keeper";
  simulation?: "passed" | "failed";
  claimable?: { mint: string; amountBaseUnits: string; decimals: number }[];
};

/**
 * The drawer is a preview whenever it cannot build a signable transaction: no wallet is
 * connected, or an operation that needs client ZK proof keys has none attached.
 */
export function vaultPreviewNotice(args: {
  connected: boolean;
  proofAttached: boolean;
  operation: Operation;
  walletAvailable?: boolean;
}): string | null {
  if (!args.connected) {
    if (args.operation === "claim") {
      const keylessHint =
        args.walletAvailable === false
          ? " (wallet sign-in is disabled on this keyless server)"
          : "";
      return `Preview: no wallet or proof keys attached. Shielded claims require a connected wallet${keylessHint}; choose Deposit, Apply pending balance, Private tip, or Withdraw to preview Token-2022 steps.`;
    }
    return "Preview: no wallet or proof keys attached. Review plan lists the steps for an example account; nothing is signed or sent.";
  }
  if (args.operation !== "deposit" && args.operation !== "claim" && !args.proofAttached) {
    return "Preview: no proof keys attached, so this plan cannot be signed. Paste a client-generated proof context to build a transaction.";
  }
  return null;
}

export function vaultPlanHeading(plan: Pick<Plan, "mode" | "transaction">): string {
  if (plan.mode === "token2022_mainnet") return "Solana mainnet · simulation passed";
  return plan.transaction ? "Transaction plan" : "Plan preview · steps only, nothing was signed";
}

export type VaultSelection = { operation: Operation; amount: string; recipient: string };

export interface ConfidentialVaultDrawerProps {
  initialSelection?: VaultSelection;
  open?: boolean;
  onClose?: () => void;
  hideTrigger?: boolean;
}

export function ConfidentialVaultDrawer({
  open,
  onClose,
  hideTrigger = false,
  initialSelection,
}: ConfidentialVaultDrawerProps = {}) {
  const { address, connected, connect, preload, connecting, connectFailed, available, authorize, signAndSendBase64Tx } = useAnonWallet();
  const dialog = useRef<HTMLDialogElement>(null);
  const [balance, setBalance] = useState<(ConfidentialBalanceState & { decimals?: number })>();
  const [operation, setOperation] = useState<Operation>(initialSelection?.operation ?? "deposit");
  const [amount, setAmount] = useState(initialSelection?.amount ?? "");
  const [recipient, setRecipient] = useState(initialSelection?.recipient ?? "");
  const [proof, setProof] = useState("");
  const [plan, setPlan] = useState<Plan>();
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    const el = dialog.current;
    if (!el || open === undefined) return;
    if (open && !el.open) {
      return scheduleShowModal(el);
    } else if (!open && el.open) {
      el.close();
    }
  }, [open]);

  useEffect(() => {
    if (!address) return;
    const abort = new AbortController();
    fetch("/api/confidential?wallet=" + encodeURIComponent(address), { signal: abort.signal })
      .then(async (res) => res.ok ? await res.json() : undefined)
      .then((data) => { if (!abort.signal.aborted) setBalance(data); })
      .catch(() => {});
    return () => abort.abort();
  }, [address, refresh]);

  const previewNotice = vaultPreviewNotice({
    connected,
    proofAttached: Boolean(proof.trim()),
    operation,
    walletAvailable: available,
  });

  async function prepare(overrideOperation?: Operation) {
    const activeOperation = overrideOperation ?? operation;
    setBusy(true);
    setStatus("");
    setPlan(undefined);
    try {
      let response: Response;
      if (activeOperation === "claim") {
        if (!connected) {
          setStatus(
            available
              ? "Connect a wallet to view your claim. You can preview Token-2022 steps for Deposit, Apply pending balance, Private tip, or Withdraw without a wallet."
              : "Connect a wallet to view your claim (wallet sign-in needs NEXT_PUBLIC_PRIVY_APP_ID on this keyless server). Choose Deposit, Apply pending balance, Private tip, or Withdraw to preview Token-2022 steps.",
          );
          return;
        }
        response = await fetch("/api/rewards/claim", { method: "POST", headers: await authorize("rewards:claim") });
      } else {
        response = await fetch("/api/confidential", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            operation: activeOperation, wallet: address ?? "11111111111111111111111111111111", prepare: connected,
            amountBaseUnits: activeOperation === "deposit" || activeOperation === "withdraw" ? amount || undefined : undefined,
            recipient: activeOperation === "confidential_transfer" ? recipient || undefined : undefined,
            proof: activeOperation !== "deposit" && proof.trim() ? JSON.parse(proof) : undefined,
          }),
        });
      }
      if (!response.ok) throw new Error();
      setPlan(await response.json());
    } catch {
      setStatus("Could not prepare the selected operation. Check the amount, recipient, and proof context.");
    } finally {
      setBusy(false);
    }
  }

  async function sign() {
    if (!plan?.transaction) return;
    setBusy(true);
    try {
      const signature = await signAndSendBase64Tx(plan.transaction);
      setStatus("Submitted: " + signature);
      setPlan(undefined);
      setProof("");
      setRefresh((value) => value + 1);
    } catch {
      setStatus("The transaction was not submitted.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {!hideTrigger && (
        <button type="button" onClick={() => dialog.current?.showModal()}>
          Confidential vault
        </button>
      )}
      <dialog
        ref={dialog}
        onClose={() => onClose?.()}
        aria-labelledby="confidential-vault-title"
        className="fixed inset-y-0 right-0 left-auto m-0 h-full max-h-full w-full max-w-md overflow-y-auto overscroll-contain rounded-l-xl border bg-slate-950 p-5 text-slate-100 backdrop:bg-black/50"
      >
        <div className="mb-4 flex items-center justify-between gap-4">
          <h2 id="confidential-vault-title" className="text-lg font-semibold">Confidential vault</h2>
          <form method="dialog"><button aria-label="Close vault" className="inline-flex min-h-10 min-w-10 items-center justify-center rounded-md px-2">Close</button></form>
        </div>
        <p className="mb-4 text-sm">
          {balance?.ownerWallet === address ? `Public balance ${balance.publicBalanceUi} ANONL` : "Token-2022 Confidential Balances"}
        </p>
        {previewNotice && (
          <p className="mb-4 rounded border border-amber-500/40 bg-amber-500/10 p-2 text-xs text-amber-200" data-testid="vault-preview-notice">
            {previewNotice}
          </p>
        )}
        {!connected && available && (
          <div className="mb-3 space-y-1.5">
            <button
              type="button"
              disabled={connecting}
              aria-busy={connecting || undefined}
              onClick={() => closeDialogThenConnect(dialog.current, onClose, connect)}
              onPointerEnter={preload}
              onFocus={preload}
              onTouchStart={preload}
              className="inline-flex min-h-10 items-center rounded border border-cyan-500/40 bg-cyan-500/10 px-3 py-2 text-sm text-cyan-200 hover:bg-cyan-500/20"
            >
              {connecting ? "Opening wallet…" : "Connect wallet"}
            </button>
            {connectFailed && (
              <p role="status" className="text-xs text-amber-200">
                Wallet could not load. Check your connection and try again.
              </p>
            )}
          </div>
        )}
        <form className="grid gap-3" onSubmit={(event) => { event.preventDefault(); void prepare(); }}
          onChange={() => { setPlan(undefined); setStatus(""); }}>
          <label className="grid gap-1">
            Operation
            <select value={operation} onChange={(event) => { setOperation(event.target.value as Operation); setProof(""); }}
              className="h-10 min-h-10 rounded border bg-slate-900 p-2">
              {Object.entries(operations).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select>
          </label>
          {(operation === "deposit" || operation === "withdraw") && (
            <label className="grid gap-1">
              Amount in base units
              <input value={amount} onChange={(event) => setAmount(event.target.value)} inputMode="numeric"
                pattern="[0-9]{1,20}" className="rounded border bg-slate-900 p-2" />
            </label>
          )}
          {operation === "confidential_transfer" && (
            <label className="grid gap-1">
              Recipient wallet
              <input value={recipient} onChange={(event) => setRecipient(event.target.value)} maxLength={44}
                className="rounded border bg-slate-900 p-2" />
            </label>
          )}
          {connected && operation !== "deposit" && operation !== "claim" && (
            <label className="grid gap-1">
              Client-generated proof context (JSON)
              <textarea rows={3} maxLength={3000} value={proof} onChange={(event) => setProof(event.target.value)}
                className="rounded border bg-slate-900 p-2" />
            </label>
          )}
          <button disabled={busy} className="min-h-10 rounded border px-3 py-2">Review plan</button>
        </form>
        {plan && (
          <section role="status" aria-live="polite" className="my-4 grid gap-2 rounded border border-emerald-500/40 bg-emerald-500/5 p-3 text-sm">
            <p className="font-semibold text-emerald-200">{vaultPlanHeading(plan)}</p>
            {plan.status === "awaiting_keeper" && <p>Claim reserved. Waiting for the keeper to submit a shielded transfer.</p>}
            {plan.simulation === "failed" && <p>Simulation failed. Check the account balance and proof context.</p>}
            <ol className="list-decimal pl-5">{plan.steps.map((step) => <li key={step}>{step}</li>)}</ol>
            {plan.claimable?.map(({ mint, amountBaseUnits }) => (
              <p key={mint}>{amountBaseUnits} base units · {mint.slice(0, 8)}…</p>
            ))}
            {plan.transaction && <button type="button" disabled={busy || !connected} onClick={sign} className="inline-flex min-h-10 items-center justify-center rounded border px-3 py-2">Sign and send</button>}
          </section>
        )}
        {status && (
          <div className="mt-3 space-y-2 text-sm" role="status">
            <p className="break-words">{status}</p>
            {!connected && operation === "claim" && (
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setOperation("deposit");
                  setProof("");
                  void prepare("deposit");
                }}
                className="inline-flex min-h-10 items-center rounded border border-cyan-500/40 bg-cyan-500/10 px-3 py-2 text-xs font-medium text-cyan-200 hover:bg-cyan-500/20"
              >
                Preview Deposit steps instead
              </button>
            )}
          </div>
        )}
      </dialog>
    </>
  );
}

export default ConfidentialVaultDrawer;
