import { describe, expect, test } from "bun:test";
import { boardPanelKeys } from "./panel-layout";

describe("board panel layout", () => {
  test("narrow screens stack all four panels in order", () => {
    expect(boardPanelKeys("all")).toEqual(["threads", "queue", "streams", "provenance"]);
  });

  test("side by side, every panel renders exactly once across the two panes", () => {
    const placed = [...boardPanelKeys("main"), ...boardPanelKeys("aside")];
    expect(placed.sort()).toEqual([...boardPanelKeys("all")].sort());
    expect(new Set(placed).size).toBe(placed.length);
    expect(boardPanelKeys("aside")).toEqual(["provenance"]);
  });
});
