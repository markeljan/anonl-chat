/**
 * Pure terminal line-input parser and VT100 redraw helpers for the AnOnL wterm shell.
 *
 * Strips unsupported escape sequences (arrows, Delete, Home/End, function keys,
 * bracketed paste markers) instead of letting `[A` or `[3~` leak into the command
 * buffer, normalizes CR/LF/CRLF pastes into individual command submissions, and
 * supports command history + standard line-editing control keys.
 */

export const MAX_TERMINAL_INPUT_CHARS = 4096;

export type TerminalInputToken =
  | { type: "text"; text: string }
  | { type: "submit" }
  | { type: "backspace" }
  | { type: "interrupt" }
  | { type: "clear_screen" }
  | { type: "clear_line" }
  | { type: "delete_word" }
  | { type: "history_prev" }
  | { type: "history_next" };

/**
 * Parse a raw `onData` chunk from wterm (keystroke or paste) into structured tokens.
 * Escape sequences that do not map to an editing action are consumed and discarded.
 */
export function parseTerminalInput(data: string): TerminalInputToken[] {
  const tokens: TerminalInputToken[] = [];
  let textBuf = "";

  const flushText = () => {
    if (textBuf) {
      tokens.push({ type: "text", text: textBuf });
      textBuf = "";
    }
  };

  let i = 0;
  while (i < data.length) {
    const ch = data[i]!;

    // ESC sequences: CSI (`ESC [`), SS3 (`ESC O`), OSC (`ESC ]`), or bare ESC.
    if (ch === "\x1b") {
      flushText();
      const next = data[i + 1];
      if (next === "[") {
        // CSI: ESC [ <params 0x30-0x3F>* <intermediates 0x20-0x2F>* <final 0x40-0x7E>
        let j = i + 2;
        while (j < data.length) {
          const code = data.charCodeAt(j);
          if (code >= 0x40 && code <= 0x7e) {
            j += 1;
            break;
          }
          j += 1;
        }
        const seq = data.slice(i, j);
        if (seq === "\x1b[A") tokens.push({ type: "history_prev" });
        else if (seq === "\x1b[B") tokens.push({ type: "history_next" });
        // All other CSI sequences (Left/Right/Delete/Home/End/PgUp/PgDn/bracketed paste markers)
        // are intentionally ignored so their bytes never corrupt the command buffer.
        i = j;
        continue;
      }
      if (next === "O") {
        const final = data[i + 2];
        if (final === "A") tokens.push({ type: "history_prev" });
        else if (final === "B") tokens.push({ type: "history_next" });
        i += final !== undefined ? 3 : 2;
        continue;
      }
      if (next === "]") {
        // OSC: terminated by BEL (\x07) or ST (\x1b\\)
        let j = i + 2;
        while (j < data.length) {
          if (data[j] === "\x07") {
            j += 1;
            break;
          }
          if (data[j] === "\x1b" && data[j + 1] === "\\") {
            j += 2;
            break;
          }
          j += 1;
        }
        i = j;
        continue;
      }
      i += 1;
      continue;
    }

    if (ch === "\r") {
      flushText();
      tokens.push({ type: "submit" });
      if (data[i + 1] === "\n") i += 2;
      else i += 1;
      continue;
    }

    if (ch === "\n") {
      flushText();
      tokens.push({ type: "submit" });
      i += 1;
      continue;
    }

    if (ch === "\x7f" || ch === "\b") {
      flushText();
      tokens.push({ type: "backspace" });
      i += 1;
      continue;
    }

    if (ch === "\x03") {
      flushText();
      tokens.push({ type: "interrupt" });
      i += 1;
      continue;
    }

    if (ch === "\x0c") {
      flushText();
      tokens.push({ type: "clear_screen" });
      i += 1;
      continue;
    }

    if (ch === "\x15") {
      flushText();
      tokens.push({ type: "clear_line" });
      i += 1;
      continue;
    }

    if (ch === "\x17") {
      flushText();
      tokens.push({ type: "delete_word" });
      i += 1;
      continue;
    }

    if (ch === "\t") {
      // Normalize tab to a single space so column math stays 1:1 with Backspace.
      textBuf += " ";
      i += 1;
      continue;
    }

    const code = ch.charCodeAt(0);
    if (code >= 0x20 && code !== 0x7f) {
      textBuf += ch;
    }
    i += 1;
  }

  flushText();
  return tokens;
}

/** Remove the last Unicode code point without splitting surrogate pairs. */
export function dropLastCodePoint(text: string): string {
  if (!text) return "";
  const chars = Array.from(text);
  chars.pop();
  return chars.join("");
}

/** Delete the trailing word (Ctrl-W behavior). */
export function deleteLastWord(text: string): string {
  return text.replace(/\S+\s*$/, "");
}

/**
 * Build the ANSI escape sequence to erase the entire currently displayed logical input line
 * (`promptText + currentBuffer`), accounting for soft wraps across `cols` columns.
 */
export function buildLineErase(promptText: string, currentBuffer: string, cols: number): string {
  const safeCols = Math.max(1, Math.floor(cols || 80));
  const len = promptText.length + currentBuffer.length;
  const rowsBelow = len > 0 ? Math.floor((len - 1) / safeCols) : 0;
  const moveUp = rowsBelow > 0 ? `\x1b[${rowsBelow}A` : "";
  return `${moveUp}\r\x1b[J`;
}

/**
 * Build the ANSI escape sequence to replace the currently displayed input line
 * (`promptText + oldBuffer`) with `promptText + newBuffer`, accounting for soft line wraps
 * at `cols` columns so Backspace/Ctrl-U/history never leave ghost characters on prior rows.
 */
export function buildLineRedraw(
  promptText: string,
  oldBuffer: string,
  newBuffer: string,
  cols: number,
): string {
  return `${buildLineErase(promptText, oldBuffer, cols)}${promptText}${newBuffer}`;
}

// SGR/CSI sequences take no columns on screen.
const TERMINAL_ANSI_RE = /\x1b\[[0-9;?]*[A-Za-z]/g;

function visibleColumns(text: string): number {
  return [...text.replace(TERMINAL_ANSI_RE, "")].length;
}

/** Code points and whole ANSI sequences, so a hard break never splits an escape sequence. */
function terminalTokens(text: string): string[] {
  return text.match(/\x1b\[[0-9;?]*[A-Za-z]|[\s\S]/gu) ?? [];
}

/**
 * Word-wrap one output line to the terminal width so words are not cut mid-word at the right
 * edge (the terminal itself hard-wraps at `cols`). Breaks at spaces, keeps ANSI colours, indents
 * continuation rows like the first row, and hard-breaks only a word longer than a whole row.
 */
export function wrapTerminalLine(line: string, cols: number): string[] {
  const width = Math.max(10, Math.floor(cols || 80));
  if (visibleColumns(line) <= width) return [line];
  const visible = line.replace(TERMINAL_ANSI_RE, "");
  const leading = visible.match(/^ */)?.[0] ?? "";
  // Two-column rows ("  streams        live health of …") continue under the description column
  // when it leaves at least 16 columns; other rows continue at their own indentation.
  const column = visible.match(/^ *\S.*? {2,}(?=\S)/)?.[0].length ?? 0;
  const indent = column > 0 && column <= width - 16 ? " ".repeat(column) : leading.length <= width / 2 ? leading : "";
  const rows: string[] = [];
  let row = "";
  let rowLen = 0;
  const pushRow = () => {
    rows.push(row.replace(/ +$/, ""));
    row = indent;
    rowLen = indent.length;
  };
  for (const part of line.split(/( +)/)) {
    if (!part) continue;
    const len = visibleColumns(part);
    if (/^ +$/.test(part)) {
      if (rowLen + len <= width) {
        row += part;
        rowLen += len;
      } else if (rowLen > indent.length) {
        pushRow();
      }
      continue;
    }
    if (rowLen + len <= width) {
      row += part;
      rowLen += len;
      continue;
    }
    if (rowLen > indent.length && len <= width - indent.length) {
      pushRow();
      row += part;
      rowLen += len;
      continue;
    }
    for (const token of terminalTokens(part)) {
      const tokenLen = token.startsWith("\x1b") ? 0 : 1;
      if (rowLen + tokenLen > width) pushRow();
      row += token;
      rowLen += tokenLen;
    }
  }
  if (row.replace(TERMINAL_ANSI_RE, "").trim() || rows.length === 0) {
    rows.push(row.replace(/ +$/, ""));
  } else {
    // Keep a trailing colour reset that ended up alone on an empty row.
    rows[rows.length - 1] += (row.match(TERMINAL_ANSI_RE) ?? []).join("");
  }
  return rows;
}

/** Word-wrap every output line (see `wrapTerminalLine`). */
export function wrapTerminalLines(lines: readonly string[], cols: number): string[] {
  return lines.flatMap((line) => wrapTerminalLine(line, cols));
}
