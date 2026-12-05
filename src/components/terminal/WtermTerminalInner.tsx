"use client";

import { useCallback, useEffect, useRef } from "react";
import { Terminal, useTerminal } from "@wterm/react";
import "@wterm/react/css";
import { executeTerminalCommand, ANSI } from "@/lib/board/terminal-commands";

const PROMPT = "anon@board:~$ ";

export default function WtermTerminalInner() {
  const { ref, write, focus } = useTerminal();
  const bufferRef = useRef("");
  const tailRef = useRef<EventSource | null>(null);
  const tailOnRef = useRef(false);

  const prompt = useCallback(() => write(`\r\n${PROMPT}`), [write]);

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
          `\r\n${ANSI.gray}[${evt.kind}]${ANSI.reset} ${ANSI.cyan}${evt.actorHandle}${ANSI.reset} ${ANSI.dim}#${evt.channel}${ANSI.reset} ${evt.summary}\r\n${PROMPT}${bufferRef.current}`,
        );
      } catch {
        // ignore malformed event
      }
    });
    tailRef.current = es;
    tailOnRef.current = true;
  }, [stopTail, write]);

  const runCommand = useCallback(
    async (raw: string) => {
      const result = await executeTerminalCommand(raw);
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
    [write, prompt, startTail, stopTail],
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
    write(
      `${ANSI.bold}${ANSI.cyan}AnOnL board terminal${ANSI.reset} — type ${ANSI.cyan}help${ANSI.reset} to begin.`,
    );
    prompt();
    focus();
    // Quick-command chips inject commands via this event.
    const onChip = (e: Event) => {
      const cmd = (e as CustomEvent<string>).detail;
      if (typeof cmd !== "string") return;
      bufferRef.current = "";
      write(`\r\n${ANSI.dim}$${ANSI.reset} ${cmd}`);
      void runCommand(cmd);
    };
    window.addEventListener("anonl-terminal-command", onChip);
    return () => {
      stopTail();
      window.removeEventListener("anonl-terminal-command", onChip);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <Terminal
      ref={ref}
      wasmUrl="/wterm.wasm"
      autoResize
      onData={onData}
      className="h-full w-full bg-black"
    />
  );
}
