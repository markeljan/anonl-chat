import { describe, expect, it, mock } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

mock.module("server-only", () => ({}));

const { buildScoutTeaser, scoutTeaserFromFeed, scoutTeaserFromSample } = await import("./scout-teaser");
const { loadScoutTeaser, SCOUT_TEASER_READ_TIMEOUT_MS } = await import("./scout-teaser-load");
const { advanceScoutFeed, createScoutFeed } = await import("./scout-log-card");
const { POOL_SCAN_SAMPLE_CAPTURED_AT, SAMPLE_POOL_SCAN_ROWS } = await import("@/lib/coingecko/pool-scan-sample");
const { ScoutTeaserStrip, SCOUT_TEASER_SCAN_PROMPT, SCOUT_TEASER_LOG_PROMPT } = await import("@/components/cards/ScoutTeaserStrip");
type PoolScanRow = import("./pool-scan-card").PoolScanRow;
type ReadFeed = Parameters<typeof loadScoutTeaser>[1];

const CAPTURE = Date.parse(POOL_SCAN_SAMPLE_CAPTURED_AT);
const T0 = Date.parse("2026-12-05T17:00:00Z");

function row(n: number, overrides: Partial<PoolScanRow> = {}): PoolScanRow {
  const id = String.fromCharCode(64 + n).repeat(36);
  return {
    pair: `T${n} / SOL`, dexName: "PumpSwap", poolAddress: `Pool${id}`.slice(0, 44), tokenSymbol: `T${n}`, tokenMint: `Mint${id}`.slice(0, 44),
    poolCreatedAt: "2026-12-05T09:00:00Z", liquidityUsd: 100_000, volume24hUsd: 200_000, mintAuthority: "revoked", freezeAuthority: "revoked",
    top10HoldersPct: 40, holdersCount: 900, riskTag: "no_flags", flags: [], swapSymbol: null, ...overrides,
  };
}
const live = (rows: PoolScanRow[], at: number) => ({ mode: "new" as const, dataFreshness: "live" as const, asOf: new Date(at).toISOString(), rows });

describe("scout teaser from the recorded sample", () => {
  it("states the capture time in UTC, counts real sample rows, and never claims to be live", () => {
    const t = scoutTeaserFromSample(CAPTURE + 60_000)!;
    expect(t.source).toBe("saved_sample");
    expect(t.scanAt).toBe(POOL_SCAN_SAMPLE_CAPTURED_AT);
    expect(t.scanLabel).toBe("18:30 UTC");
    expect(t.pools).toBe(Math.min(6, SAMPLE_POOL_SCAN_ROWS.length));
    expect(t.flagged).toBe(SAMPLE_POOL_SCAN_ROWS.slice(0, 6).filter((r) => r.flags.length > 0).length);
    expect(t.flagged).toBe(3);
    expect(t.latest).toBe('pool name "ACR / SOL" · liq $575.0K · 0 of 6 flags');
    expect(t.findings).toBeNull();
    // Another UTC day: the date is shown.
    expect(scoutTeaserFromSample(CAPTURE + 86_400_000)!.scanLabel).toBe("2026-12-05 18:30 UTC");
  });
});

describe("scout teaser from the stored log", () => {
  it("uses the last live scan, the pools in it, and the newest finding", () => {
    let feed = advanceScoutFeed(createScoutFeed("new"), live([row(1), row(2)], T0), T0).feed;
    feed = advanceScoutFeed(feed, live([row(1, { flags: ["Liquidity under $10K"], riskTag: "caution", liquidityUsd: 9_000 }), row(3)], T0 + 600_000), T0 + 600_000).feed;
    const t = scoutTeaserFromFeed(feed, T0 + 660_000)!;
    expect(t.source).toBe("stored_log");
    expect(t.scanAt).toBe(new Date(T0 + 600_000).toISOString());
    expect(t.scanLabel).toBe("17:10 UTC");
    expect(t.ageNote).toBeNull();
    expect(t.pools).toBe(2);
    expect(t.flagged).toBe(1);
    expect(t.findings).toBe(feed.events.length);
    expect(t.scansCompared).toBe(2);
    expect(t.latest).toMatch(/^(New pool|Flags changed|Liquidity \/ volume move) · pool name "T\d \/ SOL" · 17:10 UTC$/);
    // Over 30 minutes old: says how old.
    expect(scoutTeaserFromFeed(feed, T0 + 600_000 + 2 * 3_600_000)!.ageNote).toBe("2h ago");
  });

  it("falls back to the sample when the store has no live scan, and shows nothing without data", () => {
    expect(scoutTeaserFromFeed(createScoutFeed("new"), T0)).toBeNull();
    expect(buildScoutTeaser(createScoutFeed("new"), T0)?.source).toBe("saved_sample");
    expect(buildScoutTeaser(null, T0)?.source).toBe("saved_sample");
  });
});

describe("loading the teaser for the page", () => {
  const stored = advanceScoutFeed(createScoutFeed("new"), live([row(1)], T0), T0).feed;

  it("reads the store once (no CoinGecko) and prefers the stored log", async () => {
    let reads = 0;
    const read = (async (mode: string) => {
      reads += 1;
      expect(mode).toBe("new");
      return { backend: "postgres", feed: stored, version: 3 };
    }) as unknown as ReadFeed;
    expect((await loadScoutTeaser(T0 + 60_000, read))?.source).toBe("stored_log");
    expect(reads).toBe(1);
  });

  it("falls back to the recorded sample when the read fails or is slower than the timeout", async () => {
    const failing = (async () => {
      throw new Error("db down");
    }) as unknown as ReadFeed;
    expect((await loadScoutTeaser(T0, failing))?.source).toBe("saved_sample");
    const slow = (() => new Promise((resolve) => setTimeout(() => resolve({ backend: "postgres", feed: stored, version: 1 }), 200))) as unknown as ReadFeed;
    const started = Date.now();
    expect((await loadScoutTeaser(T0, slow, 20))?.source).toBe("saved_sample");
    expect(Date.now() - started).toBeLessThan(150);
    expect(SCOUT_TEASER_READ_TIMEOUT_MS).toBeLessThanOrEqual(500);
  });
});

describe("ScoutTeaserStrip", () => {
  it("renders freshness, UTC time, attribution, the disclaimer and the two actions", () => {
    const sample = renderToStaticMarkup(createElement(ScoutTeaserStrip, { teaser: scoutTeaserFromSample(CAPTURE)!, onRun: () => {} }));
    expect(sample).toContain("Latest from the scout");
    expect(sample).toContain("Saved sample");
    expect(sample).toContain("captured 18:30 UTC");
    expect(sample).toContain(`dateTime="${POOL_SCAN_SAMPLE_CAPTURED_AT}"`);
    expect(sample).toContain('href="https://www.coingecko.com"');
    expect(sample).toContain("Data by CoinGecko API");
    expect(sample).toContain("App-computed — not a CoinGecko field.");
    expect(sample).toContain("Run /scan pools");
    expect(sample).toContain("Open /scout log");
    expect(sample).not.toContain("Stored scout log");
    expect(sample).not.toMatch(/\blive\b/i);

    const feed = advanceScoutFeed(createScoutFeed("new"), live([row(1)], T0), T0).feed;
    const storedHtml = renderToStaticMarkup(createElement(ScoutTeaserStrip, { teaser: scoutTeaserFromFeed(feed, T0)!, onRun: () => {} }));
    expect(storedHtml).toContain("Stored scout log");
    expect(storedHtml).toContain("last scan 17:00 UTC");
    expect(storedHtml).not.toContain("Saved sample");
  });

  it("its actions run /scan pools and /scout", () => {
    expect(SCOUT_TEASER_SCAN_PROMPT).toBe("/scan new solana pools");
    expect(SCOUT_TEASER_LOG_PROMPT).toBe("/scout");
  });
});

describe("scout teaser with an unconfirmed pool", () => {
  it("counts it among the scan's pools like the /scan card, but never as a finding until a second scan confirms it", () => {
    const t1 = T0 + 600_000;
    const t2 = T0 + 1_200_000;
    let feed = advanceScoutFeed(createScoutFeed("new"), live([row(1), row(2)], T0), T0).feed;
    // T3 is first seen with its own GT Score below 75: unconfirmed, no event.
    const low = row(3, { gtScore: 58.17, flags: ["Top 10 holders own 97.7%"], riskTag: "caution" });
    feed = advanceScoutFeed(feed, live([row(1), row(2), low], t1), t1).feed;
    const pending = scoutTeaserFromFeed(feed, t1 + 60_000)!;
    expect(pending.pools).toBe(3);
    expect(pending.flagged).toBe(1);
    expect(pending.findings).toBe(0);
    expect(pending.latest).toBeNull();
    // Listed again: now a confirmed new pool, the strip's newest finding.
    feed = advanceScoutFeed(feed, live([row(1), row(2), low], t2), t2).feed;
    const confirmed = scoutTeaserFromFeed(feed, t2 + 60_000)!;
    expect(confirmed.findings).toBe(1);
    expect(confirmed.latest).toContain("New pool");
    expect(confirmed.latest).toContain("T3 / SOL");
  });

  it("drops a pool that was unconfirmed and missing from the next scan from the count, with no finding", () => {
    const t1 = T0 + 600_000;
    const t2 = T0 + 1_200_000;
    let feed = advanceScoutFeed(createScoutFeed("new"), live([row(1), row(2)], T0), T0).feed;
    feed = advanceScoutFeed(feed, live([row(1), row(2), row(3, { gtScore: null })], t1), t1).feed;
    feed = advanceScoutFeed(feed, live([row(1), row(2)], t2), t2).feed;
    const t = scoutTeaserFromFeed(feed, t2 + 60_000)!;
    expect(t.pools).toBe(2);
    expect(t.findings).toBe(0);
    expect(t.latest).toBeNull();
  });
});
