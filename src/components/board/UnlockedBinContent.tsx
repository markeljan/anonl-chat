import { CopyPillButton } from "@/components/cards/CardChrome";

export interface UnlockedBin {
  payload: string;
  verification?: { scheme: "hmac-sha256-v2"; keyBase64: string };
}

export default function UnlockedBinContent({ payload, verification }: UnlockedBin) {
  return (
    <div className="mt-2 space-y-2">
      <pre className="max-h-32 overflow-auto rounded border border-emerald-500/40 bg-zinc-950 p-2 font-mono text-[11px] text-emerald-200">{payload}</pre>
      {verification?.scheme === "hmac-sha256-v2" && (
        <div className="space-y-1 text-xs text-zinc-300">
          <p>Verification key (base64)</p>
          <code className="block select-all break-all">{verification.keyBase64}</code>
          <div className="flex flex-wrap gap-2">
            <CopyPillButton value={payload} label="Copy payload" />
            <CopyPillButton value={verification.keyBase64} label="Copy key" />
          </div>
        </div>
      )}
    </div>
  );
}
