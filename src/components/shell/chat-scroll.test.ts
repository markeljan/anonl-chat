import { describe, expect, test } from "bun:test";
import { ANCHOR_GAP_PX, createChatScrollController } from "./chat-scroll";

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
