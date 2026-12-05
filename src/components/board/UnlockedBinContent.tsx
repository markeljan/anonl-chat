import { CopyPillButton } from "@/components/cards/CardChrome";
import type { PromptInjectionRisk } from "@/contracts/bin";

export interface UnlockedBin {
  payload: string;
  item?: { promptInjectionRisk: PromptInjectionRisk; injectionMatches: string[] };
  verification?: { scheme: "hmac-sha256-v2"; keyBase64: string };
}

export default function UnlockedBinContent({ payload, item, verification }: UnlockedBin) {
  const risk = item?.promptInjectionRisk;
  return (
    <div className="mt-2 space-y-2">
      {risk && Array.isArray(item.injectionMatches) ? (
        <div className="text-xs text-zinc-300">
          <p className={risk === "high" || risk === "medium" ? "font-semibold text-amber-300" : "font-medium"}>
            Payload prompt-injection risk: {risk}
          </p>
          <p>{item.injectionMatches.length ? `Matched patterns: ${item.injectionMatches.join(", ")}` : "No matched patterns."}</p>
        </div>
      ) : <p className="text-xs text-zinc-400">Payload scan unavailable.</p>}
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
