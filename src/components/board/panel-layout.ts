/**
 * "all" stacks all four panels (narrow screens). Side by side, the Board pane takes "main"
 * (threads, queue, then streams across both columns) and the Terminal pane takes "aside"
 * (provenance under the terminal), so neither pane leaves a large empty area.
 */
export type BoardPanelSet = "all" | "main" | "aside";
export type BoardPanelKey = "threads" | "queue" | "streams" | "provenance";

export function boardPanelKeys(panels: BoardPanelSet): BoardPanelKey[] {
  if (panels === "main") return ["threads", "queue", "streams"];
  if (panels === "aside") return ["provenance"];
  return ["threads", "queue", "streams", "provenance"];
}

/** Matches the shell's two-pane breakpoint (board.css: min-width 64rem). */
export const WIDE_BOARD_QUERY = "(min-width: 64rem)";
