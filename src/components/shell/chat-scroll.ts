/** Distance from the bottom, in px, within which the feed keeps following new messages. */
export const STICK_THRESHOLD_PX = 56;

/** Gap kept above an anchored message so its top edge is clearly inside the viewport. */
export const ANCHOR_GAP_PX = 8;

/**
 * Feed elements marked with this attribute are where the feed opens: while one is present and the
 * reader has not scrolled, the viewport aligns the top of the last marked element with its own top
 * instead of the bottom (so a tall seeded card opens on its title, not its tail). Remove the mark
 * once the reader sends something; the feed then sticks to the bottom as usual.
 */
export const CHAT_OPEN_ANCHOR_ATTR = "data-chat-open-anchor";

export interface ScrollViewportLike {
  scrollTop: number;
  readonly clientHeight: number;
  readonly scrollHeight: number;
  getBoundingClientRect(): { top: number };
}

export interface ScrollContentLike {
  querySelectorAll(selector: string): ArrayLike<{
    getBoundingClientRect(): { top: number };
  }>;
}

export interface ChatScrollController {
  onScroll: () => void;
  follow: () => void;
  pinToBottom: () => void;
}

/**
 * Manages chat-feed scroll positioning: opens on the last `[data-chat-open-anchor]` element
 * on the first screen, tracks when the reader scrolls up to read older cards, and re-pins to
 * the bottom whenever a new prompt is dispatched (`pinToBottom`).
 */
export function createChatScrollController(
  viewport: ScrollViewportLike,
  content: ScrollContentLike,
): ChatScrollController {
  let pinned = true;
  let anchored: { getBoundingClientRect(): { top: number } } | null = null;
  let readerMoved = false;
  // Programmatic scroll events arrive a frame later, possibly after more content landed;
  // only scrolls that land away from our last programmatic position count as the reader's.
  let ownTop: number | null = null;

  const scrollTo = (top: number) => {
    viewport.scrollTop = top;
    ownTop = viewport.scrollTop;
  };

  const onScroll = () => {
    if (ownTop !== null && Math.abs(viewport.scrollTop - ownTop) <= 2) return;
    ownTop = null;
    if (anchored) readerMoved = true;
    pinned = viewport.scrollTop + viewport.clientHeight > viewport.scrollHeight - STICK_THRESHOLD_PX;
  };

  const follow = () => {
    const anchors = content.querySelectorAll(`[${CHAT_OPEN_ANCHOR_ATTR}]`);
    const anchor = anchors.length > 0 ? anchors[anchors.length - 1]! : null;
    if (anchor) {
      if (anchor !== anchored) {
        anchored = anchor;
        readerMoved = false;
      }
      if (!readerMoved) {
        const top =
          anchor.getBoundingClientRect().top -
          viewport.getBoundingClientRect().top +
          viewport.scrollTop -
          ANCHOR_GAP_PX;
        scrollTo(Math.max(0, top));
        return;
      }
    } else if (anchored) {
      anchored = null;
      pinned = true;
    }
    if (pinned) scrollTo(viewport.scrollHeight);
  };

  const pinToBottom = () => {
    anchored = null;
    readerMoved = false;
    pinned = true;
    scrollTo(viewport.scrollHeight);
  };

  return { onScroll, follow, pinToBottom };
}
