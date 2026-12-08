"use client";

import { BellOff, BellRing, Layers, LockOpen, KeyRound } from "lucide-react";
import { useId, useState, type ReactNode } from "react";

import { ROOM_DEFINITIONS, type RoomDefinition, type RoomSlug } from "@/contracts/rooms";
import { cx } from "@/design/cx";

import { handleTablistKeyDown } from "../payments/ModalDialogShell";
import { YOUVE_GOT_ALPHA } from "./copy";
import type { UnreadCounts } from "./types";
import { useTabPanelProps } from "./useTabPanelProps";

const PANES = ["board", "terminal"] as const;
export type BoardMobilePane = (typeof PANES)[number];

export interface BoardConsoleChromeProps {
  /** Channels shown as tabs. Defaults to every room in `ROOM_DEFINITIONS`. */
  rooms?: RoomDefinition[];
  activeRoom: RoomSlug;
  onRoomChange?: (room: RoomSlug) => void;
  unreadCounts?: UnreadCounts;
  /** Whether the viewer holds a board access grant. */
  unlocked: boolean;
  /** Opens the live-access payment dialog. */
  onUnlock: () => void;
  priceUsd?: number;
  unlockPending?: boolean;
  /** Left pane: the Vercel Board view. */
  boardViewSlot?: ReactNode;
  /** Right pane: the web terminal. */
  terminalSlot?: ReactNode;
  pingEnabled?: boolean;
  onPingToggle?: (next: boolean) => void;
  alphaPingKey?: string | number;
  className?: string;
}

export function BoardConsoleChrome({
  rooms = ROOM_DEFINITIONS,
  activeRoom,
  onRoomChange,
  unreadCounts,
  unlocked,
  onUnlock,
  priceUsd = 0.01,
  unlockPending,
  boardViewSlot,
  terminalSlot,
  pingEnabled = true,
  onPingToggle,
  alphaPingKey,
  className,
}: BoardConsoleChromeProps) {
  const baseId = useId();
  const [pane, setPane] = useState<BoardMobilePane>("board");
  const [mountPingKey] = useState(alphaPingKey);
  const tabPanelProps = useTabPanelProps();
  const room = rooms.find((candidate) => candidate.slug === activeRoom);
  const showPingToast = pingEnabled && alphaPingKey !== undefined && alphaPingKey !== mountPingKey;

  return (
    <section className={cx("board-console", className)} aria-label="Board and terminal console">
      <div className="board-bar">
        <span
          className="pulse-dot"
          data-tone={unlocked ? undefined : "warn"}
          data-still={!unlocked}
          aria-hidden="true"
        />
        <h1 className="board-crumb">
          <span>anonl</span>
          <i aria-hidden="true">/</i>
          <span>board</span>
          <i aria-hidden="true">/</i>
          <strong>{room?.label ?? `#${activeRoom}`}</strong>
        </h1>
        <div className="board-bar-actions">
          {showPingToast ? (
            <span key={alphaPingKey} className="board-ping-toast" role="status">
              {YOUVE_GOT_ALPHA}!
            </span>
          ) : null}
          {onPingToggle ? (
            <button
              type="button"
              role="switch"
              aria-checked={pingEnabled}
              className="board-audio-btn"
              onClick={() => onPingToggle(!pingEnabled)}
              title={`Toggle ${YOUVE_GOT_ALPHA} sound effects and alerts`}
            >
              {pingEnabled ? <BellRing size={13} aria-hidden="true" /> : <BellOff size={13} aria-hidden="true" />}
              <span>Alpha audio</span>
              <span aria-hidden="true">· {pingEnabled ? "on" : "off"}</span>
            </button>
          ) : null}
          {unlocked && (
            <span className="board-access" data-state="granted">
              <LockOpen size={12} aria-hidden="true" /> Access granted
            </span>
          )}
        </div>
      </div>

      {!unlocked && (
        <aside className="board-preview-banner" aria-label="Board preview">
          <Layers className="board-preview-icon" size={20} aria-hidden="true" />
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-white">Read-only sample · free</h2>
            <details className="text-xs text-zinc-300">
              <summary className="cursor-pointer">Live Board payment options</summary>
              <p className="mt-1">SOL or USDC · x402 HTTP 402 micropayment, built for agents · $ANONL daily credits</p>
            </details>
          </div>
          <button type="button" className="board-unlock" onClick={onUnlock} disabled={unlockPending}>
            <KeyRound size={14} aria-hidden="true" />
            {unlockPending ? "Unlocking…" : `Unlock Board Access · $${priceUsd.toFixed(2)}`}
          </button>
        </aside>
      )}

      <nav className="board-tabs board-channels" aria-label="Board channels">
        {rooms.map((channel) => {
          const isActive = channel.slug === activeRoom;
          const unread = isActive || !unlocked ? 0 : Math.max(0, unreadCounts?.[channel.slug] ?? 0);
          return (
            <button
              key={channel.slug}
              type="button"
              className="board-tab"
              aria-current={isActive ? "true" : undefined}
              title={channel.topic}
              onClick={() => onRoomChange?.(channel.slug)}
            >
              {channel.label}
              {unread > 0 ? (
                <span className="board-count" aria-label={`${unread} unread`}>
                  {unread > 99 ? "99+" : unread}
                </span>
              ) : null}
            </button>
          );
        })}
      </nav>

      <div
        className="board-tabs board-pane-chooser"
        role="tablist"
        aria-label="Console panes"
        onKeyDown={(event) => handleTablistKeyDown(event, PANES, pane, (next) => setPane(next as BoardMobilePane))}
      >
        {PANES.map((name) => (
          <button
            key={name}
            type="button"
            role="tab"
            id={`${baseId}-${name}-tab`}
            className="board-tab flex-1 justify-center uppercase tracking-[0.08em]"
            aria-selected={pane === name}
            aria-controls={`${baseId}-${name}`}
            tabIndex={pane === name ? 0 : -1}
            onClick={() => setPane(name)}
          >
            {name}
          </button>
        ))}
      </div>

      <div className="board-panes">
        <div {...tabPanelProps(`${baseId}-board`)} className="board-pane" data-selected={pane === "board"}>
          <div className="board-pane__head">
            <strong>Board</strong>
            <span>threads · queue · telemetry</span>
          </div>
          <div className="board-pane__body">{boardViewSlot}</div>
        </div>

        <div {...tabPanelProps(`${baseId}-terminal`)} className="board-pane" data-selected={pane === "terminal"}>
          <div className="board-pane__head">
            <strong>Terminal</strong>
            <span>{unlocked ? "wterm · stream tail" : "wterm · sample session"}</span>
          </div>
          <div className="board-pane__body overflow-hidden">{terminalSlot}</div>
        </div>
      </div>
    </section>
  );
}
