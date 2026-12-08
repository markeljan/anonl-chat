"use client";

import { useCallback, useEffect, useRef } from "react";
import { Terminal, useTerminal } from "@wterm/react";
import type { RoomSlug } from "@/contracts/rooms";
import { executeTerminalCommand, previewFeedLines, ANSI } from "@/lib/board/terminal-commands";
import {
  buildLineErase,
  buildLineRedraw,
  deleteLastWord,
  dropLastCodePoint,
  MAX_TERMINAL_INPUT_CHARS,
  parseTerminalInput,
  type TerminalInputToken,
  wrapTerminalLine,
  wrapTerminalLines,
} from "@/lib/board/terminal-input";

export interface BoardTerminalProps {
  previewRoom?: RoomSlug;
  onReady?: () => void;
}

interface QueuedCommand {
  raw: string;
  echoed: boolean;
}

const MAX_HISTORY = 50;
const MAX_SEEN_TAIL_IDS = 500;

export default function WtermTerminalInner({ previewRoom, onReady }: BoardTerminalProps) {
  const promptText = previewRoom ? "guest@board:~$ " : "anon@board:~$ ";
  const { ref, write } = useTerminal();
  const bufferRef = useRef("");
  const colsRef = useRef(80);
  /** Only the greeting is on screen (nothing typed or run yet), so a resize can redraw it re-wrapped. */
  const greetingOnlyRef = useRef(true);
  const disposedRef = useRef(false);
  const historyRef = useRef<string[]>([]);
  const historyIdxRef = useRef(-1);
  const draftRef = useRef("");
  const queueRef = useRef<QueuedCommand[]>([]);
  const runningRef = useRef(false);
  const pendingTokensRef = useRef<TerminalInputToken[]>([]);
  const tailRef = useRef<EventSource | null>(null);
  const tailOnRef = useRef(false);
  const tailConnectedOnceRef = useRef(false);
  const tailWarnedRef = useRef(false);
  const seenTailIdsRef = useRef<Set<string>>(new Set());

  const safeWrite = useCallback(
    (text: string) => {
      if (!disposedRef.current) write(text);
    },
    [write],
  );

  const printAsyncNotice = useCallback(
    (line: string) => {
      if (disposedRef.current) return;
      if (runningRef.current) {
        safeWrite(`${wrapTerminalLine(line, colsRef.current).join("\r\n")}\r\n`);
        return;
      }
      const current = bufferRef.current;
      const wrapped = wrapTerminalLine(line, colsRef.current).join("\r\n");
      safeWrite(`${buildLineErase(promptText, current, colsRef.current)}${wrapped}\r\n${promptText}${current}`);
    },
    [promptText, safeWrite],
  );

  const stopTail = useCallback(() => {
    tailRef.current?.close();
    tailRef.current = null;
    tailOnRef.current = false;
    tailConnectedOnceRef.current = false;
    tailWarnedRef.current = false;
  }, []);

  const startTail = useCallback(() => {
    stopTail();
    const es = new EventSource("/api/board/stream?replay=5");
    es.onopen = () => {
      if (!tailOnRef.current || disposedRef.current) return;
      if (tailWarnedRef.current) {
        printAsyncNotice(`${ANSI.green}[tail]${ANSI.reset} reconnected to /api/board/stream`);
      }
      tailConnectedOnceRef.current = true;
      tailWarnedRef.current = false;
    };
    es.addEventListener("board", (e) => {
      if (!tailOnRef.current || disposedRef.current) return;
      try {
        const evt = JSON.parse((e as MessageEvent).data) as {
          id?: string;
          kind: string;
          actorHandle: string;
          summary: string;
          channel: string;
        };
        if (evt.id) {
          if (seenTailIdsRef.current.has(evt.id)) return;
          seenTailIdsRef.current.add(evt.id);
          if (seenTailIdsRef.current.size > MAX_SEEN_TAIL_IDS) {
            const oldest = seenTailIdsRef.current.values().next().value;
            if (oldest !== undefined) seenTailIdsRef.current.delete(oldest);
          }
        }
        if (tailWarnedRef.current) {
          tailWarnedRef.current = false;
        }
        tailConnectedOnceRef.current = true;
        printAsyncNotice(
          `${ANSI.gray}[${evt.kind}]${ANSI.reset} ${ANSI.cyan}${evt.actorHandle}${ANSI.reset} ${ANSI.dim}#${evt.channel}${ANSI.reset} ${evt.summary}`,
        );
      } catch {
        // ignore malformed event
      }
    });
    es.onerror = () => {
      if (!tailOnRef.current || disposedRef.current) return;
      if (es.readyState === EventSource.CLOSED) {
        stopTail();
        printAsyncNotice(
          `${ANSI.red}[tail]${ANSI.reset} stream closed (Board access expired or unavailable)`,
        );
        return;
      }
      if (!tailWarnedRef.current) {
        tailWarnedRef.current = true;
        printAsyncNotice(
          `${ANSI.yellow}[tail]${ANSI.reset} ${tailConnectedOnceRef.current ? "connection dropped — reconnecting…" : "connecting to /api/board/stream…"}`,
        );
      }
    };
    tailRef.current = es;
    tailOnRef.current = true;
  }, [stopTail, printAsyncNotice]);

  const recordHistory = useCallback((raw: string) => {
    const trimmed = raw.trim();
    if (!trimmed) return;
    const history = historyRef.current;
    if (history[history.length - 1] !== trimmed) {
      history.push(trimmed);
      if (history.length > MAX_HISTORY) history.shift();
    }
  }, []);

  const drainRef = useRef<() => Promise<void>>(async () => {});

  const processTokens = useCallback(
    (tokens: TerminalInputToken[]) => {
      for (let idx = 0; idx < tokens.length; idx += 1) {
        const token = tokens[idx]!;
        switch (token.type) {
          case "text": {
            const remaining = MAX_TERMINAL_INPUT_CHARS - bufferRef.current.length;
            if (remaining <= 0) break;
            const slice = token.text.slice(0, remaining);
            bufferRef.current += slice;
            historyIdxRef.current = -1;
            safeWrite(slice);
            break;
          }
          case "backspace": {
            if (!bufferRef.current) break;
            const prev = bufferRef.current;
            const next = dropLastCodePoint(prev);
            bufferRef.current = next;
            historyIdxRef.current = -1;
            if (promptText.length + prev.length <= colsRef.current) {
              safeWrite("\b \b");
            } else {
              safeWrite(buildLineRedraw(promptText, prev, next, colsRef.current));
            }
            break;
          }
          case "clear_line": {
            if (!bufferRef.current) break;
            const prev = bufferRef.current;
            bufferRef.current = "";
            historyIdxRef.current = -1;
            safeWrite(buildLineRedraw(promptText, prev, "", colsRef.current));
            break;
          }
          case "delete_word": {
            const prev = bufferRef.current;
            const next = deleteLastWord(prev);
            if (next === prev) break;
            bufferRef.current = next;
            historyIdxRef.current = -1;
            safeWrite(buildLineRedraw(promptText, prev, next, colsRef.current));
            break;
          }
          case "clear_screen": {
            safeWrite(`\x1b[3J\x1b[2J\x1b[H${promptText}${bufferRef.current}`);
            break;
          }
          case "interrupt": {
            bufferRef.current = "";
            historyIdxRef.current = -1;
            draftRef.current = "";
            safeWrite(`^C\r\n${promptText}`);
            break;
          }
          case "history_prev": {
            const history = historyRef.current;
            if (!history.length) break;
            const prev = bufferRef.current;
            if (historyIdxRef.current === -1) {
              draftRef.current = prev;
              historyIdxRef.current = history.length - 1;
            } else if (historyIdxRef.current > 0) {
              historyIdxRef.current -= 1;
            }
            const next = history[historyIdxRef.current] ?? "";
            if (next !== prev) {
              bufferRef.current = next;
              safeWrite(buildLineRedraw(promptText, prev, next, colsRef.current));
            }
            break;
          }
          case "history_next": {
            if (historyIdxRef.current === -1) break;
            const history = historyRef.current;
            const prev = bufferRef.current;
            let next: string;
            if (historyIdxRef.current < history.length - 1) {
              historyIdxRef.current += 1;
              next = history[historyIdxRef.current] ?? "";
            } else {
              historyIdxRef.current = -1;
              next = draftRef.current;
            }
            if (next !== prev) {
              bufferRef.current = next;
              safeWrite(buildLineRedraw(promptText, prev, next, colsRef.current));
            }
            break;
          }
          case "submit": {
            const cmd = bufferRef.current;
            bufferRef.current = "";
            historyIdxRef.current = -1;
            draftRef.current = "";
            recordHistory(cmd);
            safeWrite("\r\n");
            if (idx + 1 < tokens.length) {
              pendingTokensRef.current.unshift(...tokens.slice(idx + 1));
            }
            queueRef.current.push({ raw: cmd, echoed: true });
            void drainRef.current();
            return;
          }
        }
      }
    },
    [promptText, recordHistory, safeWrite],
  );

  const drainQueue = useCallback(async () => {
    if (runningRef.current || disposedRef.current) return;
    runningRef.current = true;
    try {
      while (queueRef.current.length > 0 && !disposedRef.current) {
        const next = queueRef.current.shift()!;
        if (!next.echoed) {
          const prev = bufferRef.current;
          bufferRef.current = "";
          historyIdxRef.current = -1;
          draftRef.current = "";
          recordHistory(next.raw);
          safeWrite(`${buildLineRedraw(promptText, prev, next.raw, colsRef.current)}\r\n`);
        }
        const result = await executeTerminalCommand(next.raw, { previewRoom });
        if (disposedRef.current) return;
        if (result.effect?.type === "clear") {
          safeWrite("\x1b[3J\x1b[2J\x1b[H");
        }
        if (result.lines.length > 0) {
          safeWrite(`${wrapTerminalLines(result.lines, colsRef.current).join("\r\n")}\r\n`);
        }
        safeWrite(promptText);
        if (result.effect?.type === "tail") {
          if (result.effect.on) startTail();
          else stopTail();
        }
      }
    } finally {
      runningRef.current = false;
    }
    if (!disposedRef.current && pendingTokensRef.current.length > 0) {
      const buffered = pendingTokensRef.current.splice(0);
      processTokens(buffered);
    }
  }, [previewRoom, processTokens, promptText, recordHistory, safeWrite, startTail, stopTail]);

  useEffect(() => {
    drainRef.current = drainQueue;
  }, [drainQueue]);

  const onData = useCallback(
    (data: string) => {
      const tokens = parseTerminalInput(data);
      if (!tokens.length) return;
      greetingOnlyRef.current = false;
      if (runningRef.current) {
        if (tokens.some((t) => t.type === "interrupt")) {
          pendingTokensRef.current = [];
          queueRef.current = [];
          return;
        }
        pendingTokensRef.current.push(...tokens);
        return;
      }
      processTokens(tokens);
    },
    [processTokens],
  );

  useEffect(() => {
    disposedRef.current = false;
    // Quick-command chips inject commands via this event.
    const onChip = (e: Event) => {
      const cmd = (e as CustomEvent<string>).detail;
      if (typeof cmd !== "string") return;
      greetingOnlyRef.current = false;
      queueRef.current.push({ raw: cmd, echoed: false });
      void drainRef.current();
    };
    window.addEventListener("anonl-terminal-command", onChip);
    return () => {
      disposedRef.current = true;
      queueRef.current = [];
      pendingTokensRef.current = [];
      stopTail();
      window.removeEventListener("anonl-terminal-command", onChip);
    };
  }, [stopTail]);

  const greetingText = (cols: number) =>
    wrapTerminalLines(
      previewRoom
        ? [
            `${ANSI.bold}${ANSI.cyan}AnOnL guest terminal${ANSI.reset}`,
            ...previewFeedLines(previewRoom, true),
            "Commands: help, feed, bin list, streams",
          ]
        : [`${ANSI.bold}${ANSI.cyan}AnOnL board terminal${ANSI.reset} — type help to begin.`],
      cols,
    ).join("\r\n");

  return (
    <Terminal
      ref={ref}
      wasmUrl="/wterm.wasm"
      autoResize
      onResize={(cols) => {
        const changed = cols !== colsRef.current;
        colsRef.current = cols;
        // A terminal mounted in a hidden phone tab is measured only when shown: redraw the greeting
        // at the real width while nothing else is on screen, so it is not cut mid-word.
        if (changed && greetingOnlyRef.current) safeWrite(`\x1b[3J\x1b[2J\x1b[H${greetingText(cols)}\r\n${promptText}`);
      }}
      onReady={(terminal) => {
        colsRef.current = terminal.cols || 80;
        terminal.write(`${greetingText(colsRef.current)}\r\n${promptText}`);
        onReady?.();
      }}
      onData={onData}
      // Whole rows: wterm pins output to the bottom, so a fractional row would clip the first line.
      className="h-[round(down,100%,var(--term-row-height))] w-full bg-black"
    />
  );
}
