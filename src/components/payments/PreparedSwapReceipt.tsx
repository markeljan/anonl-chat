"use client";

import { useCopyToClipboard } from "./ModalDialogShell";

export function PreparedSwapReceipt({ delivery }: { delivery?: Record<string, unknown> }) {
  const { copiedKey, copyText, copyError } = useCopyToClipboard();
  if (typeof delivery?.transaction !== "string" || !delivery.transaction) return null;
  const transaction = delivery.transaction;
  return (
    <div className="grid gap-2 text-xs">
      <label className="grid gap-1">
        Unsigned swap transaction (base64)
        <textarea readOnly value={transaction} rows={2} className="rounded bg-zinc-950 p-2 font-mono" />
      </label>
      <button type="button" className="justify-self-start text-cyan-300"
        onClick={() => void copyText(transaction)}>
        {copiedKey ? "Copied" : "Copy unsigned transaction"}
      </button>
      {copyError && <p role="alert">{copyError}</p>}
    </div>
  );
}
