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
