import { describe, expect, test } from "bun:test";
import { buildContextSources } from "./provenance";

describe("buildContextSources", () => {
  test("normalizes weights so they sum to 1.0", () => {
    const sources = buildContextSources([
      {
        id: "m1",
        authorAnonId: "desk-a",
        authorHandle: "anon#7741",
        text: "Solana pool migrated and the mint authority is null.",
        weight: 1,
      },
      {
        id: "m2",
        authorAnonId: "desk-b",
        authorHandle: "anon#2049",
        text: "circle-internet-group off-hours print diverged from the regular session.",
        weight: 1,
      },
      {
        id: "m3",
        authorAnonId: "desk-c",
        authorHandle: "anon#9910",
        text: "FOMO wallet realized PnL is concentrated in one Solana mint.",
        weight: 2,
      },
    ]);

    expect(sources).toHaveLength(3);
    const total = sources.reduce((sum, source) => sum + source.weight, 0);
    expect(total).toBeCloseTo(1, 6);
    for (const source of sources) {
      expect(source.weight).toBeGreaterThan(0);
      expect(source.snippet.length).toBeLessThanOrEqual(280);
    }
    const heavy = sources.find((source) => source.authorAnonId === "desk-c");
    const light = sources.find((source) => source.authorAnonId === "desk-a");
    expect(heavy && light && heavy.weight > light.weight).toBe(true);
  });

  test("deduplicates authors and keeps cited alpha", () => {
    const sources = buildContextSources([
      {
        id: "m1",
        authorAnonId: "desk-a",
        authorHandle: "anon#7741",
        text: "First trench call.",
        weight: 1,
      },
      {
        id: "m2",
        authorAnonId: "desk-a",
        authorHandle: "anon#7741",
        text: "Stronger follow-up from the same desk.",
        weight: 3,
      },
      {
        id: "m3",
        authorAnonId: "desk-b",
        authorHandle: "anon#3133",
        text: "Narrative synthesis citing the trench desk.",
        weight: 1,
      },
      {
        id: "reader",
        authorAnonId: "reader-desk",
        authorHandle: "anon#8801",
        text: "I am only quoting the desks above.",
        citedMessageIds: ["m1", "m2", "m3"],
      },
    ]);

    expect(sources.map((source) => source.authorAnonId).sort()).toEqual(["desk-a", "desk-b"]);
    expect(sources.some((source) => source.authorAnonId === "reader-desk")).toBe(false);
    expect(sources.find((source) => source.authorAnonId === "desk-a")?.messageId).toBe("m2");
    const total = sources.reduce((sum, source) => sum + source.weight, 0);
    expect(total).toBeCloseTo(1, 6);
  });

  test("empty input falls back to a single unit weight", () => {
    const sources = buildContextSources([]);
    expect(sources).toHaveLength(1);
    expect(sources[0]?.weight).toBe(1);
    expect(sources[0]?.authorAnonId).toBe("anonl-protocol");
    expect(sources[0]?.messageId).toBe("anonl:empty-context");
    expect(sources[0]?.sourceType).toBe("alpha");
  });
});
