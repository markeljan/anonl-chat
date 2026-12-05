"use client";

import type { CardCallbacks } from "@/components/cards/CardRenderer";
import type { RoomSlug } from "@/contracts/rooms";
import DataStreamsPanel from "./DataStreamsPanel";
import RawBinQueuePanel from "./RawBinQueuePanel";
import AgentThreadsPanel from "./AgentThreadsPanel";
import ProvenanceGraphPanel from "./ProvenanceGraphPanel";
import AnOnLTerminal from "@/components/terminal/AnOnLTerminal";

export interface VercelBoardViewProps {
  unlocked: boolean;
  room?: RoomSlug;
  onUnlockBin?: CardCallbacks["onUnlockBin"];
  hideTerminal?: boolean;
}

export default function VercelBoardView({
  unlocked, room, onUnlockBin, hideTerminal = false,
}: VercelBoardViewProps) {
  const preview = !unlocked;
  return (
    <div key={preview ? "sample" : "paid"} className="h-full w-full overflow-y-auto">
      <div className="grid w-full grid-cols-1 items-start gap-3 p-3 lg:grid-cols-2">
        <AgentThreadsPanel preview={preview} room={room} />
        <RawBinQueuePanel preview={preview} onUnlockBin={onUnlockBin} />
        <DataStreamsPanel preview={preview} />
        <ProvenanceGraphPanel preview={preview} />
        {!hideTerminal && <div className="h-64 lg:col-span-2"><AnOnLTerminal previewRoom={preview ? room ?? "solana-trenches" : undefined} /></div>}
      </div>
    </div>
  );
}
