"use client";

import { DoorOpen, EyeOff, Lock, MessagesSquare, Minus, Radio, Square, Users, X } from "lucide-react";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";

import type { RoomDefinition } from "@/contracts/rooms";
import { cx } from "@/design/cx";

import { handleTablistKeyDown } from "../payments/ModalDialogShell";
import { BrandMark } from "./BrandMark";
import {
  CHAT_OPEN_ANCHOR_ATTR,
  createChatScrollController,
  type ChatScrollController,
} from "./chat-scroll";
import { WINDOW_TITLE, PRODUCT_NAME, YOUVE_GOT_ALPHA } from "./copy";
import { useTabPanelProps } from "./useTabPanelProps";

export type AolMobilePane = "rooms" | "chat" | "people";

export interface QuickPrompt {
  /** Chip text. */
  label: string;
  /** Text handed to `onQuickPrompt` when the chip is pressed. */
  prompt: string;
}

export const DEFAULT_QUICK_PROMPTS: QuickPrompt[] = [
  { label: "Chart SOL", prompt: "Show me a live SOL chart" },
  { label: "Swap Blink", prompt: "Create a Blink to swap SOL to USDC" },
  { label: "RWA: CRCL", prompt: "Break down Circle (CRCL) tokenized stock on Solana" },
  { label: "Whale tape", prompt: "What are the top Solana whales buying right now?" },
  { label: "News pulse", prompt: "Summarize the latest Solana news and X narratives" },
  { label: "Shielded vault", prompt: "Show my confidential vault balance" },
];

export interface AolChatChromeProps {
  /** The room this window is showing. */
  room: RoomDefinition;
  /** Number shown next to "People" and in the status bar. */
  participantCount?: number;
  /** Left column, normally `<AolRoomSidebar />`. */
  sidebarSlot?: ReactNode;
  /** Right column, normally `<AolAnonRoster />`. */
  rosterSlot?: ReactNode;
  /** Message feed. Rendered inside a scrolling viewport that sticks to the newest message. */
  chatFeedSlot?: ReactNode;
  /** Chat composer, docked under the toolbar. */
  chatComposerSlot?: ReactNode;
  /** Replaces the default toolbar content entirely. */
  chatToolbarSlot?: ReactNode;
  /** Prompt chips for the default toolbar. Shown only when `onQuickPrompt` is set. */
  quickPrompts?: QuickPrompt[];
  onQuickPrompt?: (prompt: string) => void;
  /** Total unread across other rooms, shown on the mobile Rooms tab. */
  unreadTotal?: number;
  pingEnabled?: boolean;
  /**
   * Change this value to flash the "You've Got Alpha!" toast (while
   * `pingEnabled`). The value present at mount never flashes.
   */
  alphaPingKey?: string | number;
  /** Optional interactive 3-stage 56k dial-up overlay (`0` = hidden, `1..3` = progress stage). */
  dialUpStage?: 0 | 1 | 2 | 3;
  onDismissDialUp?: () => void;
  /** Controlled mobile pane. Leave unset for internal state. */
  mobilePane?: AolMobilePane;
  onMobilePaneChange?: (pane: AolMobilePane) => void;
  /**
   * The server has no market-data key. Room topics (frozen in contracts) promise live data,
   * so the topic bar tags them "Saved samples".
   */
  savedSamplesOnly?: boolean;
  /** Text of that tag: "Saved CoinGecko data" while the seeded card holds a live Jupiter quote. */
  savedSamplesTag?: string;
  /** Increment whenever a new prompt is sent so the feed re-pins to the bottom even if scrolled up. */
  scrollToBottomKey?: string | number;
  className?: string;
}

export { CHAT_OPEN_ANCHOR_ATTR };

/**
 * Keeps a scroll viewport pinned to the bottom while the reader is already there, except on the
 * first screen, where it opens on the top of the marked anchor element (see CHAT_OPEN_ANCHOR_ATTR).
 * Re-pins to the bottom whenever `scrollToBottomKey` changes after mount.
 */
function useStickToBottom(scrollToBottomKey?: string | number) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const controllerRef = useRef<ChatScrollController | null>(null);
  const lastScrollKeyRef = useRef(scrollToBottomKey);

  useEffect(() => {
    const viewport = viewportRef.current;
    const content = contentRef.current;
    if (!viewport || !content) return;

    const controller = createChatScrollController(viewport, content);
    controllerRef.current = controller;

    viewport.addEventListener("scroll", controller.onScroll, { passive: true });
    const observer = new ResizeObserver(controller.follow);
    observer.observe(content);
    observer.observe(viewport);
    controller.follow();

    return () => {
      viewport.removeEventListener("scroll", controller.onScroll);
      observer.disconnect();
      controllerRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (scrollToBottomKey === undefined || scrollToBottomKey === lastScrollKeyRef.current) return;
    lastScrollKeyRef.current = scrollToBottomKey;
    controllerRef.current?.pinToBottom();
  }, [scrollToBottomKey]);

  return { viewportRef, contentRef };
}

/**
 * The classic AOL chat window: cobalt title bar, room directory, message
 * viewport, formatting-bar-turned-prompt-bar, composer and buddy list.
 * Three columns from 1024px; below that the columns become Rooms / Chat /
 * People tabs.
 */
export function AolChatChrome({
  room,
  participantCount,
  sidebarSlot,
  rosterSlot,
  chatFeedSlot,
  chatComposerSlot,
  chatToolbarSlot,
  quickPrompts = DEFAULT_QUICK_PROMPTS,
  onQuickPrompt,
  unreadTotal = 0,
  pingEnabled = true,
  alphaPingKey,
  dialUpStage = 0,
  onDismissDialUp,
  mobilePane,
  onMobilePaneChange,
  savedSamplesOnly = false,
  savedSamplesTag = "Saved samples",
  scrollToBottomKey,
  className,
}: AolChatChromeProps) {
  const baseId = useId();
  const [internalPane, setInternalPane] = useState<AolMobilePane>("chat");
  const [mountPingKey] = useState(alphaPingKey);
  const { viewportRef, contentRef } = useStickToBottom(scrollToBottomKey);
  const tabPanelProps = useTabPanelProps();

  const pane = mobilePane ?? internalPane;
  const selectPane = (next: AolMobilePane) => {
    setInternalPane(next);
    onMobilePaneChange?.(next);
  };

  const showPingToast = pingEnabled && alphaPingKey !== undefined && alphaPingKey !== mountPingKey;
  const paneId = (name: AolMobilePane) => `${baseId}-${name}`;
  const paneClass = (name: AolMobilePane) => cx(pane === name ? "flex" : "hidden", "lg:flex");

  const tabs: { id: AolMobilePane; label: string; icon: ReactNode; count?: number }[] = [
    { id: "rooms", label: "Rooms", icon: <DoorOpen size={14} aria-hidden="true" />, count: unreadTotal },
    { id: "chat", label: "Chat", icon: <MessagesSquare size={14} aria-hidden="true" /> },
    { id: "people", label: "People", icon: <Users size={14} aria-hidden="true" />, count: participantCount },
  ];

  return (
    <section className={cx("aol-window", className)} aria-label={`${WINDOW_TITLE} chat room ${room.label}`}>
      <header className="aol-titlebar">
        <BrandMark size={18} />
        <h1 className="min-w-0 truncate">
          {WINDOW_TITLE} — <span className="aol-titlebar__alpha">{YOUVE_GOT_ALPHA}</span>
        </h1>
        {showPingToast ? (
          <span key={alphaPingKey} className="aol-ping-toast" role="status">
            {YOUVE_GOT_ALPHA}!
          </span>
        ) : null}
        <div className="aol-winctls" aria-hidden="true">
          <span className="aol-winctl">
            <Minus size={11} strokeWidth={3} />
          </span>
          <span className="aol-winctl">
            <Square size={9} strokeWidth={3} />
          </span>
          <span className="aol-winctl aol-winctl--close">
            <X size={11} strokeWidth={3} />
          </span>
        </div>
      </header>

      <div className="aol-topicbar">
        <span className="aol-roomchip">{room.label}</span>
        <p className="min-w-0 flex-1">
          {room.topic}
        </p>
        {savedSamplesOnly ? (
          <span className="aol-tag" title="Saved samples refers to CoinGecko market data on this keyless server. Swap quotes can still be live Jupiter.">
            {savedSamplesTag}
          </span>
        ) : null}
        {room.isEncryptedByDefault ? (
          <span className="aol-tag">
            <Lock size={11} aria-hidden="true" />
            Encrypted
          </span>
        ) : null}
      </div>

      <div
        className="aol-tabs lg:hidden"
        role="tablist"
        aria-label="Chat room panes"
        onKeyDown={(event) => handleTablistKeyDown(event, tabs.map((tab) => tab.id), pane, (next) => selectPane(next as AolMobilePane))}
      >
        {tabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            id={`${paneId(tab.id)}-tab`}
            className="aol-tab"
            aria-selected={pane === tab.id}
            aria-controls={paneId(tab.id)}
            tabIndex={pane === tab.id ? 0 : -1}
            onClick={() => selectPane(tab.id)}
          >
            {tab.icon}
            {tab.label}
            {tab.count ? <span className="aol-badge">{tab.count > 99 ? "99+" : tab.count}</span> : null}
          </button>
        ))}
      </div>

      <div className="aol-body">
        <div {...tabPanelProps(paneId("rooms"))} className={cx(paneClass("rooms"), "min-h-0 flex-col")}>
          {sidebarSlot}
        </div>

        <div {...tabPanelProps(paneId("chat"))} className={cx(paneClass("chat"), "aol-chatcol")}>
          <div ref={viewportRef} className="aol-well aol-chat" tabIndex={0} role="region" aria-label="Chat messages">
            <div ref={contentRef}>
              <p className="aol-sysline">
                *** You are in {room.label}. Everyone here is an anon. ***
              </p>
              {chatFeedSlot}
            </div>
          </div>

          <div className="aol-toolbar">
            {chatToolbarSlot ?? (
              <>
                {onQuickPrompt
                  ? quickPrompts.map((item) => (
                      <button
                        key={item.label}
                        type="button"
                        className="aol-cmd"
                        title={item.prompt}
                        onClick={() => onQuickPrompt(item.prompt)}
                      >
                        {item.label}
                      </button>
                    ))
                  : null}
                <span className="aol-toolbar__note">
                  <EyeOff size={13} aria-hidden="true" />
                  <span>
                    Anon mode<span className="hidden xl:inline">: humans &amp; agents look identical</span>
                  </span>
                </span>
              </>
            )}
          </div>

          <div className="aol-composer">
            {chatComposerSlot ?? (
              <input className="ui-input" disabled placeholder="Chat composer mounts here" aria-label="Message" />
            )}
          </div>
        </div>

        <div {...tabPanelProps(paneId("people"))} className={cx(paneClass("people"), "min-h-0 flex-col")}>
          {rosterSlot}
        </div>
      </div>

      {dialUpStage > 0 ? (
        <aside className="aol-dialup-overlay" aria-label={`${PRODUCT_NAME} 56k sign-on sound`}>
          <div className="aol-dialup-overlay__head">
            <span className="inline-flex items-center gap-1.5">
              <Radio size={13} aria-hidden="true" />
              {PRODUCT_NAME} — 56k Sign-On Sound
            </span>
            {onDismissDialUp ? (
              <button
                type="button"
                onClick={onDismissDialUp}
                aria-label="Dismiss sign-on sound preview"
                className="inline-flex min-h-10 min-w-10 items-center justify-center rounded border border-white/40 bg-slate-950/60 px-2 text-xs font-semibold text-white hover:bg-slate-950/80"
              >
                <X size={13} aria-hidden="true" />
              </button>
            ) : null}
          </div>
          <div className="aol-dialup-overlay__body">
            <p aria-live="polite" className="font-semibold text-[var(--cobalt-900)]">
              {dialUpStage === 1
                ? "Sign-on sound 1/3: DTMF dial tones…"
                : dialUpStage === 2
                  ? "Sign-on sound 2/3: 56k modem synth…"
                  : `Sign-on sound 3/3: Welcome — ${YOUVE_GOT_ALPHA}!`}
            </p>
            <progress
              className="aol-dialup-progress"
              max={3}
              value={dialUpStage}
              aria-label="Sign-on sound sequence progress"
            />
            <p className="font-mono text-[11px] text-[var(--chrome-700)]">
              {pingEnabled
                ? "Synthesised 56k sign-on sound (Web Audio preview only)"
                : `Audio muted — enable ${YOUVE_GOT_ALPHA} to hear the synth`}
            </p>
          </div>
        </aside>
      ) : null}

      <footer className="aol-statusbar hidden lg:flex">
        <span className="aol-status-field aol-status-field--grow">
          <span className="truncate">{room.topic}</span>
        </span>
        {participantCount !== undefined ? (
          <span className="aol-status-field">
            {participantCount} {participantCount === 1 ? "anon" : "anons"} here
          </span>
        ) : null}
        <span className="aol-status-field">Alpha ping {pingEnabled ? "on" : "off"}</span>
      </footer>
    </section>
  );
}
