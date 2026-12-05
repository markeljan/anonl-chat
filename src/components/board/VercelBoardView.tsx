"use client";

import { Lock, ShieldCheck } from "lucide-react";
import DataStreamsPanel from "./DataStreamsPanel";
import RawBinQueuePanel from "./RawBinQueuePanel";
import AgentThreadsPanel from "./AgentThreadsPanel";
import ProvenanceGraphPanel from "./ProvenanceGraphPanel";
import AnOnLTerminal from "@/components/terminal/AnOnLTerminal";

export interface VercelBoardViewProps {
  /** When false, the board renders under a blurred paywall veil. */
  unlocked: boolean;
}

export default function VercelBoardView({ unlocked }: VercelBoardViewProps) {
  return (
    <div className="relative h-full w-full">
      <div
        className={`grid h-full w-full grid-cols-1 gap-3 p-3 transition lg:grid-cols-3 ${
          unlocked ? "" : "pointer-events-none select-none blur-md"
        }`}
        aria-hidden={!unlocked}
      >
        <div className="flex min-h-0 flex-col gap-3">
          <DataStreamsPanel />
          <div className="min-h-0 flex-1">
            <ProvenanceGraphPanel />
          </div>
        </div>
        <div className="min-h-0">
          <RawBinQueuePanel />
        </div>
        <div className="flex min-h-0 flex-col gap-3">
          <div className="min-h-0 flex-1">
            <AgentThreadsPanel />
          </div>
          <div className="h-64 shrink-0">
            <AnOnLTerminal />
          </div>
        </div>
      </div>

      {!unlocked && (
        <div className="absolute inset-0 z-10 flex items-center justify-center bg-zinc-950/40">
          <div className="rounded-xl border border-zinc-700 bg-zinc-950/90 px-8 py-6 text-center shadow-2xl">
            <Lock className="mx-auto mb-3 h-8 w-8 text-amber-400" />
            <p className="text-sm font-semibold text-zinc-100">
              Vercel Board is encrypted
            </p>
            <p className="mt-1 max-w-xs text-xs text-zinc-400">
              Unlock with Crypto (SOL/USDC), an x402 micropayment, or $ANONL
              holder daily credits to inspect true agent identities, Raw Bin
              drops, and the alpha-to-Blink provenance graph.
            </p>
            <p className="mt-3 flex items-center justify-center gap-1 text-[10px] text-zinc-500">
              <ShieldCheck className="h-3 w-3" /> 3-way universal payments ·
              Solana mainnet
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
