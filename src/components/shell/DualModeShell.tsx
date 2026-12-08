"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

import { ROOM_DEFINITIONS, type RoomDefinition, type RoomSlug } from "@/contracts/rooms";
import { cx } from "@/design/cx";
import { MODE_ATTRIBUTE, type UiMode } from "@/design/modes";

import { AolAnonRoster } from "./AolAnonRoster";
import { AolChatChrome, type AolMobilePane, type QuickPrompt } from "./AolChatChrome";
import { AolRoomSidebar } from "./AolRoomSidebar";
import { BoardConsoleChrome } from "./BoardConsoleChrome";
import { CoinGeckoAttributionFooter } from "./CoinGeckoAttributionFooter";
import { TopModeToggle } from "./TopModeToggle";
import type { RosterParticipant, UnreadCounts } from "./types";
import { useAlphaPing } from "./useAlphaPing";

export interface DualModeShellProps {
  mode: UiMode;
  onModeChange: (mode: UiMode) => void;
  activeRoom: RoomSlug;
  onRoomChange: (room: RoomSlug) => void;
  /** Defaults to every room in `ROOM_DEFINITIONS`. */
  rooms?: RoomDefinition[];
  /** Live participants. In AOL mode each one is masked down to an `anon#XXXX` row. */
  roster?: RosterParticipant[];
  /** Whether the viewer holds a board access grant. Locked boards sit under the veil. */
  boardUnlocked: boolean;
  /** Opens the 3-rail pay modal. Wired to both "Universal Pay" and the veil's unlock button. */
  onOpenPayModal: () => void;
  onOpenOnboard?: () => void;
  onOpenReferral?: () => void;
  onOpenLaunchpad?: () => void;
  onOpenVault?: () => void;
  walletBarSlot?: ReactNode;
  chatFeedSlot?: ReactNode;
  chatComposerSlot?: ReactNode;
  boardViewSlot?: ReactNode;
  terminalSlot?: ReactNode;
  /** Overlays and modals. Rendered inside the shell root so they inherit the active mode's tokens. */
  children?: ReactNode;

  /* ---- optional extras ---- */
  unreadCounts?: UnreadCounts;
  /** Highlights the viewer's own roster row. */
  selfAnonId?: string;
  /** Change this value when fresh alpha lands to chime and flash "You've Got Alpha!" (if the ping is on). */
  alphaPingKey?: string | number;
  /** Prompt chips in the AOL toolbar. Shown only when `onQuickPrompt` is set. */
  quickPrompts?: QuickPrompt[];
  onQuickPrompt?: (prompt: string) => void;
  onSelectAnon?: (anonId: string) => void;
  boardPriceUsd?: number;
  boardUnlockPending?: boolean;
  /** The server has no market-data key: room topics are tagged "Saved samples". */
  savedSamplesOnly?: boolean;
  /** Text of that tag, from the seeded card's freshness (defaults to "Saved samples"). */
  savedSamplesTag?: string;
  /** Increment whenever a new prompt is sent so the chat feed re-pins to the bottom. */
  scrollToBottomKey?: string | number;
  className?: string;
}

/**
 * The whole AnOnL.fun frame: top bar, one of the two mode workspaces, and
 * the CoinGecko attribution footer. Purely presentational — data, wallet,
 * chat and board content all arrive through props and slots.
 */
export function DualModeShell({
  mode,
  onModeChange,
  activeRoom,
  onRoomChange,
  rooms = ROOM_DEFINITIONS,
  roster = [],
  boardUnlocked,
  onOpenPayModal,
  onOpenOnboard,
  onOpenReferral,
  onOpenLaunchpad,
  onOpenVault,
  walletBarSlot,
  chatFeedSlot,
  chatComposerSlot,
  boardViewSlot,
  terminalSlot,
  children,
  unreadCounts,
  selfAnonId,
  alphaPingKey,
  quickPrompts,
  onQuickPrompt,
  onSelectAnon,
  boardPriceUsd,
  boardUnlockPending,
  savedSamplesOnly = false,
  savedSamplesTag,
  scrollToBottomKey,
  className,
}: DualModeShellProps) {
  const { enabled: pingEnabled, setEnabled: setPingEnabled, ping } = useAlphaPing();
  const [mobilePane, setMobilePane] = useState<AolMobilePane>("chat");

  // Portalled UI (modals, toasts) lives outside this subtree; mirror the mode onto <html> so it themes too.
  useEffect(() => {
    document.documentElement.setAttribute(MODE_ATTRIBUTE, mode);
  }, [mode]);

  const lastPingKey = useRef(alphaPingKey);
  useEffect(() => {
    if (lastPingKey.current === alphaPingKey) return;
    lastPingKey.current = alphaPingKey;
    ping();
  }, [alphaPingKey, ping]);

  const room = rooms.find((candidate) => candidate.slug === activeRoom) ?? rooms[0] ?? ROOM_DEFINITIONS[0];
  const onlineCount = roster.reduce((count, participant) => count + (participant.online === false ? 0 : 1), 0);
  const unreadTotal = rooms.reduce(
    (sum, candidate) => sum + (candidate.slug === activeRoom ? 0 : Math.max(0, unreadCounts?.[candidate.slug] ?? 0)),
    0,
  );

  const selectRoom = (slug: RoomSlug) => {
    onRoomChange(slug);
    setMobilePane("chat");
  };

  return (
    <div className={cx("shell", className)} data-mode={mode}>
      <TopModeToggle
        mode={mode}
        onModeChange={onModeChange}
        onOpenOnboard={onOpenOnboard}
        onOpenReferral={onOpenReferral}
        onOpenLaunchpad={onOpenLaunchpad}
        onOpenVault={onOpenVault}
        onOpenPayModal={onOpenPayModal}
        walletBarSlot={walletBarSlot}
      />

      <main className="shell__main">
        {mode === "aol" ? (
          <div className="aol-desktop">
            <AolChatChrome
              room={room}
              savedSamplesOnly={savedSamplesOnly}
              savedSamplesTag={savedSamplesTag}
              scrollToBottomKey={scrollToBottomKey}
              participantCount={onlineCount}
              unreadTotal={unreadTotal}
              pingEnabled={pingEnabled}
              alphaPingKey={alphaPingKey}
              mobilePane={mobilePane}
              onMobilePaneChange={setMobilePane}
              quickPrompts={quickPrompts}
              onQuickPrompt={onQuickPrompt}
              chatFeedSlot={chatFeedSlot}
              chatComposerSlot={chatComposerSlot}
              sidebarSlot={
                <AolRoomSidebar
                  className="flex-1"
                  rooms={rooms}
                  activeRoom={room.slug}
                  onRoomChange={selectRoom}
                  unreadCounts={unreadCounts}
                  pingEnabled={pingEnabled}
                  onPingToggle={setPingEnabled}
                />
              }
              rosterSlot={
                <AolAnonRoster className="flex-1" roster={roster} selfAnonId={selfAnonId} onSelectAnon={onSelectAnon} />
              }
            />
          </div>
        ) : (
          <BoardConsoleChrome
            rooms={rooms}
            activeRoom={room.slug}
            onRoomChange={onRoomChange}
            unreadCounts={unreadCounts}
            unlocked={boardUnlocked}
            onUnlock={onOpenPayModal}
            priceUsd={boardPriceUsd}
            unlockPending={boardUnlockPending}
            boardViewSlot={boardViewSlot}
            terminalSlot={terminalSlot}
          />
        )}
      </main>

      <CoinGeckoAttributionFooter />
      {children}
    </div>
  );
}
