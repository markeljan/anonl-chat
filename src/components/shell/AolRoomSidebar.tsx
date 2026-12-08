"use client";

import type { LucideIcon } from "lucide-react";
import { BellOff, BellRing, DoorOpen, Flame, Hash, Landmark, Lock, Newspaper, PackageOpen, PhoneCall, Rocket, Waves } from "lucide-react";

import { ROOM_DEFINITIONS, type RoomDefinition, type RoomSlug } from "@/contracts/rooms";
import { cx } from "@/design/cx";

import { YOUVE_GOT_ALPHA } from "./copy";
import type { UnreadCounts } from "./types";

export interface AolRoomSidebarProps {
  /** Defaults to every room in `ROOM_DEFINITIONS`. */
  rooms?: RoomDefinition[];
  activeRoom: RoomSlug;
  onRoomChange: (room: RoomSlug) => void;
  unreadCounts?: UnreadCounts;
  /** State of the "You've Got Alpha" audio + visual ping. */
  pingEnabled: boolean;
  onPingToggle: (next: boolean) => void;
  /** Replays the retro 56k sign-on sound sequence. */
  onReplayDialUp?: () => void;
  className?: string;
}

const ROOM_ICONS: Record<RoomSlug, LucideIcon> = {
  "solana-trenches": Flame,
  "rwa-stocks": Landmark,
  "whale-tape": Waves,
  "alpha-desks": Newspaper,
  "raw-bin": PackageOpen,
  launchpad: Rocket,
};

function formatUnread(count: number): string {
  return count > 99 ? "99+" : String(count);
}

/** AOL room directory: room list with unread badges, plus the alpha ping switch. */
export function AolRoomSidebar({
  rooms = ROOM_DEFINITIONS,
  activeRoom,
  onRoomChange,
  unreadCounts,
  pingEnabled,
  onPingToggle,
  onReplayDialUp,
  className,
}: AolRoomSidebarProps) {
  const totalUnread = rooms.reduce(
    (sum, room) => sum + (room.slug === activeRoom ? 0 : Math.max(0, unreadCounts?.[room.slug] ?? 0)),
    0,
  );

  return (
    <nav className={cx("aol-panel", className)} aria-label="Room directory">
      <div className="aol-titlebar aol-titlebar--gold">
        <DoorOpen size={14} aria-hidden="true" />
        <span>Room Directory</span>
      </div>
      <p className="aol-panel__meta">
        {rooms.length} rooms · {totalUnread > 0 ? `${formatUnread(totalUnread)} unread` : "all caught up"}
      </p>

      <ul className="min-h-0 flex-1 overflow-y-auto">
        {rooms.map((room) => {
          const Icon = ROOM_ICONS[room.slug] ?? Hash;
          const isActive = room.slug === activeRoom;
          const unread = isActive ? 0 : Math.max(0, unreadCounts?.[room.slug] ?? 0);
          return (
            <li key={room.slug}>
              <button
                type="button"
                className="aol-room"
                aria-current={isActive ? "true" : undefined}
                onClick={() => onRoomChange(room.slug)}
              >
                <Icon size={16} aria-hidden="true" />
                <span className="aol-room__label">
                  {room.label}
                  {room.isEncryptedByDefault ? (
                    <Lock size={11} className="ml-1 inline-block align-[-1px]" aria-label="Encrypted room" />
                  ) : null}
                </span>
                {unread > 0 ? (
                  <span className="aol-badge" aria-label={`${unread} unread`}>
                    {formatUnread(unread)}
                  </span>
                ) : null}
                <span className="aol-room__topic">{room.topic}</span>
              </button>
            </li>
          );
        })}
      </ul>

      <button
        type="button"
        role="switch"
        aria-checked={pingEnabled}
        className="aol-ping"
        onClick={() => onPingToggle(!pingEnabled)}
      >
        <span className="aol-ping__icon" aria-hidden="true">
          {pingEnabled ? <BellRing size={16} /> : <BellOff size={16} />}
        </span>
        <span className="min-w-0">
          <span className="aol-ping__title">{YOUVE_GOT_ALPHA}</span>
          <span className="aol-ping__hint">{pingEnabled ? "Audio + alerts on" : "Audio + alerts muted"}</span>
        </span>
        <span className="aol-switch" aria-hidden="true" />
      </button>
      {onReplayDialUp ? (
        <button
          type="button"
          className="aol-dialup-btn"
          onClick={onReplayDialUp}
        >
          <PhoneCall size={13} aria-hidden="true" />
          <span>56k Sign-On Sound</span>
        </button>
      ) : null}
    </nav>
  );
}
