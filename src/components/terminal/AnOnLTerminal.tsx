"use client";

import { useState } from "react";
import type { RoomSlug } from "@/contracts/rooms";
import { TerminalSquare } from "lucide-react";
import WtermClientWrapper from "./WtermClientWrapper";

const QUICK_COMMANDS = [
  "streams",
  "rwa circle-internet-group",
  "bin list",
  "rewards",
  "tail on",
] as const;

export function sendTerminalCommand(cmd: string): void {
  window.dispatchEvent(new CustomEvent("anonl-terminal-command", { detail: cmd }));
}

export default function AnOnLTerminal({ previewRoom }: { previewRoom?: RoomSlug }) {
  return <TerminalSession key={previewRoom ?? "live"} previewRoom={previewRoom} />;
}

function TerminalSession({ previewRoom }: { previewRoom?: RoomSlug }) {
  const [ready, setReady] = useState(false);
  const commands = previewRoom ? ["help", "feed", "bin list", "streams"] : QUICK_COMMANDS;
  return (
    <section className="flex h-full flex-col overflow-hidden rounded-xl border border-zinc-800 bg-black">
      <header className="flex flex-wrap items-center gap-2 border-b border-zinc-800 bg-zinc-950 px-3 py-1.5">
        <TerminalSquare className="h-4 w-4 text-emerald-400" />
        <span className="font-mono text-xs text-zinc-300">{previewRoom ? "guest@board:~" : "anon@board:~"}</span>
        <div className="ml-auto flex flex-wrap gap-1">
          {commands.map((cmd) => (
            <button
              type="button"
              disabled={!ready}
              key={cmd}
              onClick={() => sendTerminalCommand(cmd)}
              className="min-h-10 min-w-10 rounded-full border border-zinc-700 px-2 font-mono text-[11px] text-zinc-400 hover:border-emerald-500 hover:text-emerald-300"
            >
              {cmd}
            </button>
          ))}
        </div>
      </header>
      <div className="flex min-h-0 flex-1 flex-col justify-center py-1.5">
        <WtermClientWrapper previewRoom={previewRoom} onReady={() => setReady(true)} />
      </div>
      <footer className="flex items-center justify-between gap-x-2 px-2 text-[11px] text-zinc-400">
        <a href="https://www.coingecko.com" target="_blank" rel="noopener noreferrer" className="inline-flex min-h-10 shrink-0 items-center underline">Data by CoinGecko API</a>
        <span>App-computed — not a CoinGecko field.</span>
      </footer>
    </section>
  );
}
