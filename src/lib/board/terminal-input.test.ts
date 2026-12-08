import { describe, expect, it } from "bun:test";
import {
  buildLineErase,
  buildLineRedraw,
  deleteLastWord,
  dropLastCodePoint,
  parseTerminalInput,
  wrapTerminalLine,
  wrapTerminalLines,
} from "./terminal-input";
import { ANSI, executeTerminalCommand } from "./terminal-commands";

describe("terminal input parser", () => {
  it("strips navigation, delete, function, and OSC escape sequences instead of leaking printable bytes", () => {
    const raw = "\x1b[A\x1b[B\x1b[C\x1b[D\x1b[3~\x1b[H\x1b[F\x1b[5~\x1b[6~\x1bOP\x1b]0;title\x07\x1b";
    const tokens = parseTerminalInput(raw);
    expect(tokens).toEqual([
      { type: "history_prev" },
      { type: "history_next" },
    ]);
  });

  it("maps application-mode up/down arrows (SS3) to history navigation and ignores other SS3 keys", () => {
    expect(parseTerminalInput("\x1bOA\x1bOB\x1bOC\x1bOD")).toEqual([
      { type: "history_prev" },
      { type: "history_next" },
    ]);
  });

  it("splits multiline pastes on LF, CR, and CRLF without double-submitting CRLF", () => {
    expect(parseTerminalInput("bin list\nblink list\r\nstreams\r")).toEqual([
      { type: "text", text: "bin list" },
      { type: "submit" },
      { type: "text", text: "blink list" },
      { type: "submit" },
      { type: "text", text: "streams" },
      { type: "submit" },
    ]);
  });

  it("strips bracketed paste markers while preserving pasted lines", () => {
    expect(parseTerminalInput("\x1b[200~help\nstreams\x1b[201~")).toEqual([
      { type: "text", text: "help" },
      { type: "submit" },
      { type: "text", text: "streams" },
    ]);
  });

  it("recognizes editing control keys and normalizes tabs to spaces", () => {
    expect(parseTerminalInput("cg\tsol\x7f\b\x17\x15\x0c\x03")).toEqual([
      { type: "text", text: "cg sol" },
      { type: "backspace" },
      { type: "backspace" },
      { type: "delete_word" },
      { type: "clear_line" },
      { type: "clear_screen" },
      { type: "interrupt" },
    ]);
  });
});

describe("terminal line editing & redraw helpers", () => {
  it("drops the last Unicode code point without leaving half a surrogate pair", () => {
    expect(dropLastCodePoint("sol")).toBe("so");
    expect(dropLastCodePoint("a🔥")).toBe("a");
    expect(dropLastCodePoint("")).toBe("");
  });

  it("deletes the last word including trailing whitespace", () => {
    expect(deleteLastWord("rwa circle-internet-group")).toBe("rwa ");
    expect(deleteLastWord("bin list   ")).toBe("bin ");
    expect(deleteLastWord("help")).toBe("");
  });

  it("computes single-row and multi-row line erase/redraw sequences across terminal wrap boundaries", () => {
    const prompt = "anon@board:~$ "; // 14 chars
    // 14 + 26 = 40 cols on an 80-col screen -> stays on row 0
    expect(buildLineErase(prompt, "a".repeat(26), 80)).toBe("\r\x1b[J");
    // Exact terminal width (14 + 26 = 40 on 40-col screen) stays on row 0 in VT100 pending wrap
    expect(buildLineErase(prompt, "a".repeat(26), 40)).toBe("\r\x1b[J");
    // One char past width (14 + 27 = 41 on 40-col screen) wraps onto row 1 -> move up 1 row
    expect(buildLineRedraw(prompt, "a".repeat(27), "a".repeat(26), 40)).toBe(
      `\x1b[1A\r\x1b[J${prompt}${"a".repeat(26)}`,
    );
    // 14 + 80 = 94 chars on 40-col screen -> floor(93/40) = 2 rows below prompt start
    expect(buildLineErase(prompt, "a".repeat(80), 40)).toBe("\x1b[2A\r\x1b[J");
  });
});

describe("terminal output word wrap", () => {
  const strip = (s: string) => s.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "");

  it("leaves a line that fits untouched, including one exactly cols wide", () => {
    expect(wrapTerminalLine("guest@board:~$ help", 80)).toEqual(["guest@board:~$ help"]);
    const helpRow = "  streams                 live health of the 7 data feeds";
    expect(wrapTerminalLine(helpRow, helpRow.length)).toEqual([helpRow]);
  });

  it("breaks at spaces instead of mid-word, within cols columns", () => {
    const line = "Unlock the Board first to run live commands. Type help for sample commands.";
    const rows = wrapTerminalLine(line, 63);
    expect(rows).toEqual([
      "Unlock the Board first to run live commands. Type help for",
      "sample commands.",
    ]);
    for (const row of rows) expect(row.length).toBeLessThanOrEqual(63);
    expect(rows.join(" ")).toBe(line);
  });

  it("keeps the first row's indentation on continuation rows", () => {
    const rows = wrapTerminalLine("  [sample] Solana pool observations: 18 observations", 40);
    expect(rows).toEqual(["  [sample] Solana pool observations: 18", "  observations"]);
  });

  it("continues a two-column help row under its description column", () => {
    const row = `  ${ANSI.cyan}streams${ANSI.reset}                 live health of the 7 data feeds`;
    const rows = wrapTerminalLine(row, 43).map(strip);
    expect(rows).toEqual(["  streams                 live health of", "                          the 7 data feeds"]);
  });

  it("ignores ANSI colour codes when measuring and never splits one", () => {
    const line = `${ANSI.gray}[sample]${ANSI.reset} ${ANSI.cyan}Issuer Desk${ANSI.reset} Two issuer tokens share a ticker`;
    const rows = wrapTerminalLine(line, 30);
    for (const row of rows) {
      expect(strip(row).length).toBeLessThanOrEqual(30);
      expect(row).not.toMatch(/\x1b(?!\[[0-9;?]*[A-Za-z])/);
    }
    expect(strip(rows.join(" "))).toBe(strip(line));
  });

  it("hard-breaks only a word longer than a whole row", () => {
    const mint = "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm";
    const rows = wrapTerminalLine(`mint ${mint}`, 20);
    expect(rows.every((r) => r.length <= 20)).toBe(true);
    expect(rows.join("")).toBe(`mint ${mint}`);
    expect(rows.length).toBe(3);
  });

  it("wraps every guest command's output without cutting a word at 390 px or 1440 px widths", async () => {
    for (const cols of [40, 63]) {
      for (const cmd of ["help", "streams", "tail", "feed", "bin list", "blink list", "telemetry"]) {
        const { lines } = await executeTerminalCommand(cmd, { previewRoom: "solana-trenches" });
        const words = new Set(lines.flatMap((l) => strip(l).split(/\s+/)).filter((w) => w && w.length < cols));
        for (const row of wrapTerminalLines(lines, cols)) {
          const visible = strip(row);
          expect(visible.length).toBeLessThanOrEqual(cols);
          const last = visible.trim().split(/\s+/).pop();
          if (last) expect(words.has(last)).toBe(true);
        }
      }
    }
  });
});
