import { describe, expect, mock, test } from "bun:test";

mock.module("server-only", () => ({}));
const { emitRotationTick, emitStreamTick, getStreamHealth, noteStreamTick } = await import(
  "@/lib/board/event-bus"
);
const { applyStreamTick } = await import("./stream-health");

describe("Data Streams panel status honesty", () => {
  test("a synthetic rotation tick carries its cached status and the panel shows it, never live", () => {
    const evt = emitRotationTick(0);
    const sourceId = evt.payload?.sourceId as string;
    expect(evt.payload?.status).toBe("cached");

    const before = getStreamHealth().map((s) => ({ ...s, status: "live" as const }));
    const after = applyStreamTick(before, evt);
    const row = after.find((s) => s.id === sourceId)!;
    expect(row.status).toBe("cached");
    // panel, /api/board/health and `streams` read the same store: they agree
    expect(row.status).toBe(getStreamHealth().find((s) => s.id === sourceId)!.status);
  });

  test("every rotation source agrees with server health after its tick", () => {
    for (let i = 0; i < 7; i++) {
      const evt = emitRotationTick(i);
      const rows = applyStreamTick(getStreamHealth(), evt);
      const id = evt.payload?.sourceId as string;
      expect(rows.find((s) => s.id === id)!.status).toBe(
        getStreamHealth().find((s) => s.id === id)!.status,
      );
      expect(rows.find((s) => s.id === id)!.status).not.toBe("live");
    }
  });

  test("a tick that states no status keeps the previous status instead of claiming live", () => {
    const rows = getStreamHealth().map((s) => ({ ...s, status: "cached" as const }));
    const evt = { ...emitStreamTick("coingecko_pro"), payload: { sourceId: "coingecko_pro" } };
    const row = applyStreamTick(rows, evt).find((s) => s.id === "coingecko_pro")!;
    expect(row.status).toBe("cached");
  });

  test("a genuinely live tick is shown as live", () => {
    noteStreamTick("coingecko_pro", "live");
    const evt = {
      ...emitStreamTick("coingecko_pro"),
      payload: { sourceId: "coingecko_pro", ticksPerMin: 3, status: "live" },
    };
    const rows = getStreamHealth().map((s) => ({ ...s, status: "cached" as const }));
    expect(applyStreamTick(rows, evt).find((s) => s.id === "coingecko_pro")!.status).toBe("live");
  });

  test("the panel renders the reducer, not a hard-coded live status", async () => {
    const src = await Bun.file(new URL("./DataStreamsPanel.tsx", import.meta.url)).text();
    expect(src).toContain("applyStreamTick(");
    expect(src).not.toMatch(/status:\s*"live"/);
  });
});
