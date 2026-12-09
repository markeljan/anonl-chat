import { describe, expect, test } from "bun:test";
import { countNoun } from "./count-noun";

describe("countNoun", () => {
  test("uses the singular only for exactly one", () => {
    expect(countNoun(1, "pool")).toBe("1 pool");
    expect(countNoun(0, "pool")).toBe("0 pools");
    expect(countNoun(74, "scan")).toBe("74 scans");
  });

  test("takes an irregular plural", () => {
    expect(countNoun(2, "entry", "entries")).toBe("2 entries");
    expect(countNoun(1, "entry", "entries")).toBe("1 entry");
  });
});
