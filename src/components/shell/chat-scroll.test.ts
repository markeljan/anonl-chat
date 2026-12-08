import { describe, expect, test } from "bun:test";
import { ANCHOR_GAP_PX, CHAT_MESSAGE_SELECTOR, CHAT_OPEN_ANCHOR_ATTR, createChatScrollController } from "./chat-scroll";

function makeViewport(initial: { clientHeight: number; scrollHeight: number; scrollTop?: number; anchorTop?: number | null }) {
  let scrollHeight = initial.scrollHeight;
  let scrollTop = initial.scrollTop ?? 0;
  let anchorTop = initial.anchorTop ?? null;
  const maxTop = () => Math.max(0, scrollHeight - initial.clientHeight);

  const viewport = {
    get scrollTop() {
      return scrollTop;
    },
    set scrollTop(value: number) {
      scrollTop = Math.max(0, Math.min(value, maxTop()));
    },
    get clientHeight() {
      return initial.clientHeight;
    },
    get scrollHeight() {
      return scrollHeight;
    },
    getBoundingClientRect() {
      return { top: 0 };
    },
  };

  const content = {
    querySelectorAll() {
      if (anchorTop === null) return [];
      return [
        {
          getBoundingClientRect() {
            // Mirror real DOM getBoundingClientRect().top moving inversely with scrollTop.
            return { top: anchorTop! - scrollTop };
          },
        },
      ];
    },
  };

  return {
    viewport,
    content,
    setScrollHeight(next: number) {
      scrollHeight = next;
    },
    setAnchorTop(next: number | null) {
      anchorTop = next;
    },
    userScrollTo(next: number) {
      scrollTop = Math.max(0, Math.min(next, maxTop()));
    },
  };
}

describe("createChatScrollController", () => {
  test("opens aligned to the first-screen anchor without jumping to the bottom", () => {
    const sim = makeViewport({ clientHeight: 500, scrollHeight: 1400, anchorTop: 120 });
    const ctrl = createChatScrollController(sim.viewport, sim.content);
    ctrl.follow();
    expect(sim.viewport.scrollTop).toBe(120 - ANCHOR_GAP_PX);
  });

  test("unpins when user scrolls up to Inspect a row, then re-pins to bottom when pinToBottom runs", () => {
    const sim = makeViewport({ clientHeight: 500, scrollHeight: 2000, scrollTop: 1500, anchorTop: null });
    const ctrl = createChatScrollController(sim.viewport, sim.content);

    // User scrolls up to row 0 of a PoolScanCard to press Inspect.
    sim.userScrollTo(200);
    ctrl.onScroll();

    // While reading scrolled up, passive resize does not yank them back down.
    sim.setScrollHeight(2100);
    ctrl.follow();
    expect(sim.viewport.scrollTop).toBe(200);

    // User presses Inspect (or Send): dispatch re-pins to bottom and keeps following streamed chunks.
    sim.setScrollHeight(2600);
    ctrl.pinToBottom();
    expect(sim.viewport.scrollTop).toBe(2100);

    // Async browser scroll event at the pinned position must not unpin.
    ctrl.onScroll();

    // Streaming response grows the feed further: controller keeps viewport at the bottom.
    sim.setScrollHeight(3200);
    ctrl.follow();
    expect(sim.viewport.scrollTop).toBe(2700);
  });
});

/**
 * A feed laid out as a column: `lead` px of room chrome and seeded card, then one block per message,
 * then `tail` px of bottom padding. Heights can change at any time, as they do while a reply streams.
 */
function makeFeed(options: { clientHeight: number; lead: number; tail?: number; openAnchorTop?: number }) {
  const tail = options.tail ?? 8;
  let clientHeight = options.clientHeight;
  let lead = options.lead;
  let openAnchorTop: number | null = options.openAnchorTop ?? null;
  let scrollTop = 0;
  const messages: { height: number; getBoundingClientRect(): { top: number } }[] = [];

  const scrollHeight = () => lead + messages.reduce((sum, m) => sum + m.height, 0) + tail;
  const clamp = (value: number) => Math.max(0, Math.min(value, Math.max(0, scrollHeight() - clientHeight)));
  const offsetOf = (index: number) => lead + messages.slice(0, index).reduce((sum, m) => sum + m.height, 0);

  const viewport = {
    get scrollTop() {
      return scrollTop;
    },
    set scrollTop(value: number) {
      scrollTop = clamp(value);
    },
    get clientHeight() {
      return clientHeight;
    },
    get scrollHeight() {
      return scrollHeight();
    },
    getBoundingClientRect() {
      return { top: 100 };
    },
  };
  const content = {
    querySelectorAll(selector: string) {
      if (selector === CHAT_MESSAGE_SELECTOR) return [...messages];
      if (selector === `[${CHAT_OPEN_ANCHOR_ATTR}]` && openAnchorTop !== null) {
        const top = openAnchorTop;
        return [{ getBoundingClientRect: () => ({ top: 100 + top - scrollTop }) }];
      }
      return [];
    },
  };
  const ctrl = createChatScrollController(viewport, content);

  return {
    viewport,
    ctrl,
    add(height: number) {
      const message = {
        height,
        getBoundingClientRect: () => ({ top: 100 + offsetOf(messages.indexOf(message)) - scrollTop }),
      };
      messages.push(message);
      return message;
    },
    clearMessages() {
      messages.length = 0;
    },
    setLead(next: number) {
      lead = next;
    },
    setClientHeight(next: number) {
      clientHeight = next;
    },
    removeOpenAnchor() {
      openAnchorTop = null;
    },
    /** The feed got shorter: the browser clamps scrollTop to the new end and fires a scroll event. */
    clampedByBrowser() {
      scrollTop = clamp(scrollTop);
      ctrl.onScroll();
    },
    /** A scroll by the reader, with the scroll event it fires. */
    userScrollTo(next: number) {
      scrollTop = clamp(next);
      ctrl.onScroll();
    },
    offsetOf,
    bottomGap: () => scrollHeight() - scrollTop - clientHeight,
  };
}

describe("createChatScrollController: a new reply", () => {
  test("a reply taller than the feed opens on the visitor's message and the top of the reply", () => {
    const feed = makeFeed({ clientHeight: 600, lead: 900 });
    feed.ctrl.follow();
    feed.ctrl.pinToBottom();
    feed.add(60); // the visitor's message
    feed.ctrl.follow();
    expect(feed.bottomGap()).toBe(0);
    feed.add(2400); // the dossier
    feed.ctrl.follow();
    expect(feed.viewport.scrollTop).toBe(feed.offsetOf(0) - ANCHOR_GAP_PX);
    // The browser's scroll event for our own write must not count as the reader's.
    feed.ctrl.onScroll();
    feed.ctrl.follow();
    expect(feed.viewport.scrollTop).toBe(feed.offsetOf(0) - ANCHOR_GAP_PX);
  });

  test("a reply that fits keeps sticking to the bottom", () => {
    const feed = makeFeed({ clientHeight: 600, lead: 900 });
    feed.ctrl.follow();
    feed.ctrl.pinToBottom();
    feed.add(60);
    feed.add(300);
    feed.ctrl.follow();
    expect(feed.bottomGap()).toBe(0);
    expect(feed.viewport.scrollTop).toBeLessThan(feed.offsetOf(0) - ANCHOR_GAP_PX);
  });

  test("a streaming reply follows the bottom until it overflows, anchors once, then is left alone", () => {
    const feed = makeFeed({ clientHeight: 600, lead: 900 });
    feed.ctrl.follow();
    feed.ctrl.pinToBottom();
    feed.add(60);
    const reply = feed.add(100);
    feed.ctrl.follow();
    expect(feed.bottomGap()).toBe(0);
    reply.height = 400;
    feed.ctrl.follow();
    expect(feed.bottomGap()).toBe(0);

    reply.height = 700; // 60 + 700 no longer fits in 600
    feed.ctrl.follow();
    const anchoredAt = feed.offsetOf(0) - ANCHOR_GAP_PX;
    expect(feed.viewport.scrollTop).toBe(anchoredAt);

    const positions = new Set<number>();
    for (const height of [900, 1500, 2600, 2550, 4000]) {
      reply.height = height;
      feed.ctrl.follow();
      feed.ctrl.onScroll();
      positions.add(feed.viewport.scrollTop);
    }
    expect([...positions]).toEqual([anchoredAt]);
  });

  test("a placeholder that shrinks under the pinned feed is not taken for the reader scrolling", () => {
    const feed = makeFeed({ clientHeight: 600, lead: 900 });
    feed.ctrl.follow();
    feed.ctrl.pinToBottom();
    feed.add(60);
    const reply = feed.add(120); // "thinking" placeholder
    feed.ctrl.follow();
    reply.height = 40; // gives way to the first line of the reply: the browser clamps scrollTop
    feed.clampedByBrowser();
    reply.height = 2400;
    feed.ctrl.follow();
    expect(feed.viewport.scrollTop).toBe(feed.offsetOf(0) - ANCHOR_GAP_PX);
  });

  test("a reader who scrolls during the reply keeps their position", () => {
    const feed = makeFeed({ clientHeight: 600, lead: 900 });
    feed.ctrl.follow();
    feed.ctrl.pinToBottom();
    feed.add(60);
    const reply = feed.add(200);
    feed.ctrl.follow();
    feed.userScrollTo(300);
    reply.height = 2400;
    feed.ctrl.follow();
    expect(feed.viewport.scrollTop).toBe(300);

    // Also after the reply was anchored: scrolling down into it is not undone.
    feed.ctrl.pinToBottom();
    feed.add(60);
    const second = feed.add(2400);
    feed.ctrl.follow();
    expect(feed.viewport.scrollTop).toBe(feed.offsetOf(2) - ANCHOR_GAP_PX);
    feed.userScrollTo(feed.offsetOf(3) + 900);
    second.height = 3000;
    feed.ctrl.follow();
    expect(feed.viewport.scrollTop).toBe(feed.offsetOf(3) + 900);
  });

  test("each send anchors its own reply, not an earlier one", () => {
    const feed = makeFeed({ clientHeight: 600, lead: 900 });
    feed.ctrl.follow();
    feed.ctrl.pinToBottom();
    feed.add(60);
    feed.add(2000); // /scan pools
    feed.ctrl.follow();
    expect(feed.viewport.scrollTop).toBe(feed.offsetOf(0) - ANCHOR_GAP_PX);

    // Inspect on a row: re-pin, then the dossier lands.
    feed.ctrl.pinToBottom();
    expect(feed.bottomGap()).toBe(0);
    feed.add(60);
    feed.ctrl.follow();
    feed.add(3000);
    feed.ctrl.follow();
    expect(feed.viewport.scrollTop).toBe(feed.offsetOf(2) - ANCHOR_GAP_PX);
  });

  test("holds the top of the reply when content above it changes height", () => {
    const feed = makeFeed({ clientHeight: 600, lead: 900 });
    feed.ctrl.follow();
    feed.ctrl.pinToBottom();
    feed.add(60);
    feed.add(2400);
    feed.ctrl.follow();
    feed.setLead(1100); // the seeded card above finished loading
    feed.ctrl.follow();
    expect(feed.viewport.scrollTop).toBe(feed.offsetOf(0) - ANCHOR_GAP_PX);
    feed.setClientHeight(420); // the on-screen keyboard or a rotation
    feed.ctrl.follow();
    expect(feed.viewport.scrollTop).toBe(feed.offsetOf(0) - ANCHOR_GAP_PX);
  });

  test("a very tall visitor message gives way to the top of the reply", () => {
    const feed = makeFeed({ clientHeight: 600, lead: 900 });
    feed.ctrl.follow();
    feed.ctrl.pinToBottom();
    feed.add(420); // a pasted wall of text
    feed.add(2400);
    feed.ctrl.follow();
    expect(feed.viewport.scrollTop).toBe(feed.offsetOf(1) - ANCHOR_GAP_PX);
  });

  test("the first send leaves the seeded-card anchor and anchors the tall reply", () => {
    const feed = makeFeed({ clientHeight: 600, lead: 900, openAnchorTop: 200 });
    feed.ctrl.follow();
    expect(feed.viewport.scrollTop).toBe(200 - ANCHOR_GAP_PX);
    feed.ctrl.pinToBottom();
    feed.removeOpenAnchor();
    feed.add(60);
    feed.ctrl.follow();
    expect(feed.bottomGap()).toBe(0);
    feed.add(2400);
    feed.ctrl.follow();
    expect(feed.viewport.scrollTop).toBe(feed.offsetOf(0) - ANCHOR_GAP_PX);
  });

  test("switching rooms mid-turn falls back to the bottom of the new room", () => {
    const feed = makeFeed({ clientHeight: 600, lead: 900 });
    feed.add(300);
    feed.ctrl.follow();
    feed.ctrl.pinToBottom();
    feed.add(60);
    feed.add(2400);
    feed.ctrl.follow();
    feed.clearMessages();
    feed.add(500);
    feed.add(1800);
    feed.ctrl.follow();
    expect(feed.bottomGap()).toBe(0);
  });

  test("a hidden pane (no height) decides nothing until it is shown", () => {
    const feed = makeFeed({ clientHeight: 0, lead: 900 });
    feed.ctrl.follow();
    feed.ctrl.pinToBottom();
    feed.add(60);
    feed.add(300);
    feed.ctrl.follow();
    feed.setClientHeight(600);
    feed.ctrl.follow();
    expect(feed.bottomGap()).toBe(0);
  });
});
