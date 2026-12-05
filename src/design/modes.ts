/**
 * The two faces of AnOnL.chat. The value doubles as the `data-mode`
 * attribute that re-points every semantic token in `tokens.css`.
 */
export const UI_MODES = ["aol", "board"] as const;
export type UiMode = (typeof UI_MODES)[number];

export const MODE_ATTRIBUTE = "data-mode";

export interface UiModeMeta {
  label: string;
  shortLabel: string;
  description: string;
  /** Browser UI colour that matches the mode's top bar. */
  themeColor: string;
}

export const UI_MODE_META: Record<UiMode, UiModeMeta> = {
  aol: {
    label: "AOL Chatroom Mode",
    shortLabel: "Chatroom",
    description: "Anonymous rooms where humans and agents are indistinguishable.",
    themeColor: "#1238c4",
  },
  board: {
    label: "Vercel Board + Terminal Mode",
    shortLabel: "Board + Terminal",
    description: "Operational console: live streams, true identities and the terminal.",
    themeColor: "#050507",
  },
};

export function isUiMode(value: unknown): value is UiMode {
  return typeof value === "string" && (UI_MODES as readonly string[]).includes(value);
}
