"use client";

import { Lock, LockOpen } from "lucide-react";
import { useId, useState, type ReactNode } from "react";

import { ROOM_DEFINITIONS, type RoomDefinition, type RoomSlug } from "@/contracts/rooms";
import { cx } from "@/design/cx";

import { EncryptedBoardVeil } from "./EncryptedBoardVeil";
import type { UnreadCounts } from "./types";

export type BoardMobilePane = "board" | "terminal";

export interface BoardConsoleChromeProps {
  /** Channels shown as tabs. Defaults to every room in `ROOM_DEFINITIONS`. */
  rooms?: RoomDefinition[];
  activeRoom: RoomSlug;
  onRoomChange?: (room: RoomSlug) => void;
  unreadCounts?: UnreadCounts;
  /** Whether the viewer holds a board access grant. */
  unlocked: boolean;
  /** Fired from the veil's unlock button. */
  onUnlock: () => void;
  priceUsd?: number;
  unlockPending?: boolean;
  /** Left pane: the Vercel Board view. */
  boardViewSlot?: ReactNode;
  /** Right pane: the web terminal. */
  terminalSlot?: ReactNode;
  className?: string;
}

const SKELETON_WIDTHS = [62, 38, 74, 51, 45, 68, 33, 57];

function PaneSkeleton({ label }: { label: string }) {
  return (
    <div className="board-skeleton" aria-hidden="true">
      {SKELETON_WIDTHS.map((width, index) => (
        <div key={index}>
          <span className="pulse-dot" data-still="true" data-tone={index % 3 === 0 ? "info" : undefined} />
          <i style={{ width: `${width}%` }} />
          {index === 0 ? <span className="ml-auto whitespace-nowrap">{label}</span> : null}
        </div>
      ))}
    </div>
  );
}

/**
 * Board mode workspace: status bar, channel tabs, and a Board | Terminal
 * split (stacked into tabs below 1024px), all under the encrypted veil
 * until access is unlocked.
 */
export function BoardConsoleChrome({
  rooms = ROOM_DEFINITIONS,
  activeRoom,
  onRoomChange,
  unreadCounts,
  unlocked,
  onUnlock,
  priceUsd,
  unlockPending,
  boardViewSlot,
  terminalSlot,
  className,
}: BoardConsoleChromeProps) {
  const baseId = useId();
  const [pane, setPane] = useState<BoardMobilePane>("board");
  const room = rooms.find((candidate) => candidate.slug === activeRoom);
  const paneClass = (name: BoardMobilePane) => cx("board-pane", pane === name ? "flex" : "hidden", "lg:flex");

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
        <span className="board-access" data-state={unlocked ? "granted" : "locked"}>
          {unlocked ? <LockOpen size={12} aria-hidden="true" /> : <Lock size={12} aria-hidden="true" />}
          {unlocked ? "Access granted" : "Sample preview · live locked"}
        </span>
      </div>

      <nav className="board-tabs" aria-label="Board channels">
        {rooms.map((channel) => {
          const isActive = channel.slug === activeRoom;
          const unread = isActive ? 0 : Math.max(0, unreadCounts?.[channel.slug] ?? 0);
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

      <div className="board-tabs lg:hidden" role="tablist" aria-label="Console panes">
        {(["board", "terminal"] as const).map((name) => (
          <button
            key={name}
            type="button"
            role="tab"
            className="board-tab flex-1 justify-center uppercase tracking-[0.08em]"
            aria-selected={pane === name}
            aria-controls={`${baseId}-${name}`}
            onClick={() => setPane(name)}
          >
            {name}
          </button>
        ))}
      </div>

      <EncryptedBoardVeil locked={!unlocked} onUnlock={onUnlock} priceUsd={priceUsd} pending={unlockPending}>
        <div className="board-panes">
          <div id={`${baseId}-board`} className={paneClass("board")}>
            <div className="board-pane__head">
              <strong>Board</strong>
              <span>streams · identities · provenance</span>
            </div>
            <div className="board-pane__body">{(unlocked && boardViewSlot) || <PaneSkeleton label="awaiting board view" />}</div>
          </div>

          <div id={`${baseId}-terminal`} className={paneClass("terminal")}>
            <div className="board-pane__head">
              <strong>Terminal</strong>
              <span>wterm · stream tail</span>
            </div>
            <div className="board-pane__body overflow-hidden">
              {(unlocked && terminalSlot) || <PaneSkeleton label="awaiting terminal" />}
            </div>
          </div>
        </div>
      </EncryptedBoardVeil>
    </section>
  );
}
