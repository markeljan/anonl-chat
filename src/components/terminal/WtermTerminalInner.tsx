"use client";

import { useCallback, useEffect, useRef } from "react";
import { Terminal, useTerminal } from "@wterm/react";
import type { RoomSlug } from "@/contracts/rooms";
import { executeTerminalCommand, previewFeedLines, ANSI } from "@/lib/board/terminal-commands";

export interface BoardTerminalProps {
  previewRoom?: RoomSlug;
  onReady?: () => void;
}

export default function WtermTerminalInner({ previewRoom, onReady }: BoardTerminalProps) {
  const promptText = previewRoom ? "guest@board:~$ " : "anon@board:~$ ";
  const { ref, write } = useTerminal();
  const bufferRef = useRef("");
  const tailRef = useRef<EventSource | null>(null);
  const tailOnRef = useRef(false);

  const prompt = useCallback(() => write(`\r\n${promptText}`), [write, promptText]);

  const stopTail = useCallback(() => {
    tailRef.current?.close();
    tailRef.current = null;
    tailOnRef.current = false;
  }, []);

  const startTail = useCallback(() => {
    stopTail();
    const es = new EventSource("/api/board/stream?replay=5");
    es.addEventListener("board", (e) => {
      if (!tailOnRef.current) return;
      try {
        const evt = JSON.parse((e as MessageEvent).data) as {
          kind: string;
          actorHandle: string;
          summary: string;
          channel: string;
        };
        write(
          `\r\n${ANSI.gray}[${evt.kind}]${ANSI.reset} ${ANSI.cyan}${evt.actorHandle}${ANSI.reset} ${ANSI.dim}#${evt.channel}${ANSI.reset} ${evt.summary}\r\n${promptText}${bufferRef.current}`,
        );
      } catch {
        // ignore malformed event
      }
    });
    tailRef.current = es;
    tailOnRef.current = true;
  }, [stopTail, write, promptText]);

  const runCommand = useCallback(
    async (raw: string) => {
      const result = await executeTerminalCommand(raw, { previewRoom });
      if (result.effect?.type === "clear") {
        write("\x1b[2J\x1b[H");
      }
      if (result.effect?.type === "tail") {
        if (result.effect.on) startTail();
        else stopTail();
      }
      for (const line of result.lines) {
        write(`\r\n${line}`);
      }
      prompt();
    },
    [write, prompt, startTail, stopTail, previewRoom],
  );

  const onData = useCallback(
    (data: string) => {
      for (const ch of data) {
        if (ch === "\r") {
          const cmd = bufferRef.current;
          bufferRef.current = "";
          void runCommand(cmd);
        } else if (ch === "\x7f" || ch === "\b") {
          if (bufferRef.current.length > 0) {
            bufferRef.current = bufferRef.current.slice(0, -1);
            write("\b \b"); // explicit local echo: erase last char
          }
        } else if (ch === "\x03") {
          bufferRef.current = "";
          write("^C");
          prompt();
        } else if (ch >= " " || ch === "\t") {
          bufferRef.current += ch;
          write(ch); // explicit local echo of printable chars
        }
      }
    },
    [write, prompt, runCommand],
  );

  useEffect(() => {
    // Quick-command chips inject commands via this event.
    const onChip = (e: Event) => {
      const cmd = (e as CustomEvent<string>).detail;
      if (typeof cmd !== "string") return;
      bufferRef.current = "";
      write(`\r\n${ANSI.cyan}$${ANSI.reset} ${cmd}`);
      void runCommand(cmd);
    };
    window.addEventListener("anonl-terminal-command", onChip);
    return () => {
      stopTail();
      window.removeEventListener("anonl-terminal-command", onChip);
    };
  }, [runCommand, stopTail, write]);

  return (
    <Terminal
      ref={ref}
      wasmUrl="/wterm.wasm"
      autoResize
      onReady={(terminal) => {
        const greeting = previewRoom
          ? [
              `${ANSI.bold}${ANSI.cyan}AnOnL guest terminal${ANSI.reset}`,
              ...previewFeedLines(previewRoom, true),
              "Commands: help, feed, bin list, streams",
            ].join("\r\n")
          : `${ANSI.bold}${ANSI.cyan}AnOnL board terminal${ANSI.reset} — type help to begin.`;
        terminal.write(`${greeting}\r\n${promptText}`);
        onReady?.();
      }}
      onData={onData}
      // Whole rows: wterm pins output to the bottom, so a fractional row would clip the first line.
      className="h-[round(down,100%,var(--term-row-height))] w-full bg-black"
    />
  );
}
