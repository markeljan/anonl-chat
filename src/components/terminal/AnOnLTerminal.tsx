"use client";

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

export default function AnOnLTerminal() {
  return (
    <section className="flex h-full flex-col overflow-hidden rounded-xl border border-zinc-800 bg-black">
      <header className="flex items-center gap-2 border-b border-zinc-800 bg-zinc-950 px-3 py-1.5">
        <TerminalSquare className="h-4 w-4 text-emerald-400" />
        <span className="font-mono text-xs text-zinc-300">anon@board:~</span>
        <div className="ml-auto flex gap-1">
          {QUICK_COMMANDS.map((cmd) => (
            <button
              key={cmd}
              onClick={() => sendTerminalCommand(cmd)}
              className="rounded-full border border-zinc-700 px-2 py-0.5 font-mono text-[10px] text-zinc-400 hover:border-emerald-500 hover:text-emerald-300"
            >
              {cmd}
            </button>
          ))}
        </div>
      </header>
      <div className="min-h-0 flex-1">
        <WtermClientWrapper />
      </div>
    </section>
  );
}
