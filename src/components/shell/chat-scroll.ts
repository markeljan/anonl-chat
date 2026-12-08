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

/**
 * One element per chat message (the visitor's and the desk's), in feed order. Cards may nest their
 * own `article`s, which are not messages.
 */
export const CHAT_MESSAGE_SELECTOR = "article:not(article article)";

/**
 * When the visitor's own message takes more than this share of the feed, a tall reply is anchored
 * on the reply itself instead, so its header is not pushed out of view by the question.
 */
export const MAX_PROMPT_SHARE = 0.5;

type Measurable = { getBoundingClientRect(): { top: number } };

export interface ScrollViewportLike {
  scrollTop: number;
  readonly clientHeight: number;
  readonly scrollHeight: number;
  getBoundingClientRect(): { top: number };
}

export interface ScrollContentLike {
  querySelectorAll(selector: string): ArrayLike<Measurable>;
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
 *
 * A dispatched prompt also opens a "turn": the messages added after it (the visitor's message and
 * the reply). While the turn fits in the feed it sticks to the bottom as before. The first time it
 * would overflow, the feed is aligned once with the top of the turn, so a tall reply opens on its
 * header rather than its tail, and from then on only that alignment is held (no jumps while the
 * reply keeps streaming). A scroll by the reader ends the turn and leaves their position alone.
 */
export function createChatScrollController(
  viewport: ScrollViewportLike,
  content: ScrollContentLike,
): ChatScrollController {
  let pinned = true;
  let anchored: Measurable | null = null;
  let readerMoved = false;
  // Last message seen by `follow`: the turn opened by the next send starts after it.
  let lastMessage: Measurable | null = null;
  let turn: { after: Measurable | null; start: Measurable | null; target: Measurable | null } | null = null;
  // Programmatic scroll events arrive a frame later, possibly after more content landed;
  // only scrolls that land away from our last programmatic position count as the reader's.
  let ownTop: number | null = null;

  const scrollTo = (top: number) => {
    viewport.scrollTop = top;
    ownTop = viewport.scrollTop;
  };

  const onScroll = () => {
    if (ownTop !== null && Math.abs(viewport.scrollTop - ownTop) <= 2) return;
    // The feed got shorter under our position (a placeholder gave way to the reply) and the
    // browser clamped scrollTop to the new end: that is not the reader either.
    if (
      ownTop !== null &&
      viewport.scrollTop < ownTop &&
      viewport.scrollTop + viewport.clientHeight >= viewport.scrollHeight - 2
    ) {
      ownTop = viewport.scrollTop;
      return;
    }
    ownTop = null;
    if (anchored) readerMoved = true;
    turn = null;
    pinned = viewport.scrollTop + viewport.clientHeight > viewport.scrollHeight - STICK_THRESHOLD_PX;
  };

  const offsetOf = (element: Measurable) =>
    element.getBoundingClientRect().top - viewport.getBoundingClientRect().top + viewport.scrollTop;

  /** True when the open turn owns the scroll position (it overflowed and is aligned to its top). */
  const followTurn = (): boolean => {
    const messages = Array.from(content.querySelectorAll(CHAT_MESSAGE_SELECTOR));
    lastMessage = messages.length > 0 ? messages[messages.length - 1]! : null;
    if (!turn) return false;
    if (!turn.start) {
      const index = turn.after ? messages.indexOf(turn.after) : -1;
      // The message the turn was opened after is gone (room switch): nothing to anchor to.
      if (turn.after && index < 0) return endTurn();
      turn.start = messages[index + 1] ?? null;
      if (!turn.start) return false;
    }
    const startIndex = messages.indexOf(turn.start);
    if (startIndex < 0) return endTurn();
    // A hidden pane (mobile tabs) has no geometry to decide on.
    if (viewport.clientHeight <= 0) return false;
    if (!turn.target) {
      const startTop = offsetOf(turn.start);
      if (viewport.scrollHeight - (startTop - ANCHOR_GAP_PX) <= viewport.clientHeight) return false;
      // Decided, once: the turn overflows. Prefer the visitor's message on top, unless it is so
      // tall that the reply's header would be pushed far down the feed.
      const reply = messages[startIndex + 1];
      turn.target =
        reply && offsetOf(reply) - startTop > viewport.clientHeight * MAX_PROMPT_SHARE ? reply : turn.start;
      pinned = false;
    }
    scrollTo(Math.max(0, offsetOf(turn.target) - ANCHOR_GAP_PX));
    return true;
  };

  const endTurn = (): false => {
    turn = null;
    pinned = true;
    return false;
  };

  const follow = () => {
    const turnOwnsScroll = followTurn();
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
      if (!turn?.target) pinned = true;
    }
    if (turnOwnsScroll) return;
    if (pinned) scrollTo(viewport.scrollHeight);
  };

  const pinToBottom = () => {
    anchored = null;
    readerMoved = false;
    pinned = true;
    turn = { after: lastMessage, start: null, target: null };
    scrollTo(viewport.scrollHeight);
  };

  return { onScroll, follow, pinToBottom };
}
