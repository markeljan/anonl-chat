"use client";

import { useSyncExternalStore } from "react";
import type { CardCallbacks } from "@/components/cards/CardRenderer";
import type { RoomSlug } from "@/contracts/rooms";
import DataStreamsPanel from "./DataStreamsPanel";
import RawBinQueuePanel from "./RawBinQueuePanel";
import AgentThreadsPanel from "./AgentThreadsPanel";
import ProvenanceGraphPanel from "./ProvenanceGraphPanel";
import AnOnLTerminal from "@/components/terminal/AnOnLTerminal";
import { boardPanelKeys, WIDE_BOARD_QUERY, type BoardPanelSet } from "./panel-layout";

function subscribeWide(onChange: () => void) {
  const query = window.matchMedia(WIDE_BOARD_QUERY);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

/** True when the Board and Terminal panes sit side by side. */
export function useWideBoard(): boolean {
  return useSyncExternalStore(subscribeWide, () => window.matchMedia(WIDE_BOARD_QUERY).matches, () => false);
}

export interface VercelBoardViewProps {
  unlocked: boolean;
  room?: RoomSlug;
  onUnlockBin?: CardCallbacks["onUnlockBin"];
  hideTerminal?: boolean;
  panels?: BoardPanelSet;
}

export default function VercelBoardView({
  unlocked, room, onUnlockBin, hideTerminal = false, panels = "all",
}: VercelBoardViewProps) {
  const preview = !unlocked;
  const keys = boardPanelKeys(panels);
  return (
    <div key={preview ? "sample" : "paid"} className="h-full w-full overflow-y-auto">
      <div className={`grid w-full grid-cols-1 items-start gap-3 p-3 ${panels === "aside" ? "" : "lg:grid-cols-2"}`}>
        {keys.includes("threads") && <AgentThreadsPanel preview={preview} room={room} />}
        {keys.includes("queue") && <RawBinQueuePanel preview={preview} onUnlockBin={onUnlockBin} />}
        {keys.includes("streams") && <div className={panels === "main" ? "lg:col-span-2" : undefined}><DataStreamsPanel preview={preview} /></div>}
        {keys.includes("provenance") && <ProvenanceGraphPanel preview={preview} />}
        {!hideTerminal && <div className="h-64 lg:col-span-2"><AnOnLTerminal previewRoom={preview ? room ?? "solana-trenches" : undefined} /></div>}
      </div>
    </div>
  );
}
