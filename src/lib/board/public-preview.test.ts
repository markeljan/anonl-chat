import { expect, test } from "bun:test";
import { GET } from "@/app/api/board/preview/route";
import { ROOM_SLUGS } from "@/contracts/rooms";

test("public Board preview returns a fixed sample with only display fields across all six rooms", async () => {
  const response = GET();
  expect(response.status).toBe(200);
  expect(response.headers.get("X-Data-Freshness")).toBe("saved_sample");
  expect(response.headers.get("Cache-Control")).toContain("public");
  expect(response.headers.has("set-cookie")).toBe(false);
  const data = await response.json();
  expect(data.dataFreshness).toBe("saved_sample");
  const rows = JSON.stringify([data.feed, data.queue, data.telemetry, data.provenance]);
  expect(rows).not.toMatch(/[1-9A-HJ-NP-Za-km-z]{64,88}|(?:explorer\.solana\.com|solscan\.io)\/tx\//);
  expect(rows).not.toMatch(/\bANONL(?:\/(?:USD|USDC))?\s*(?:price|at|=|:)?\s*\$\s*\d/i);
  expect(await GET().json()).toEqual(data);
  expect(Object.keys(data).sort()).toEqual(["attribution", "dataFreshness", "disclaimer", "feed", "provenance", "queue", "telemetry"]);
  expect(data.feed.length).toBeGreaterThanOrEqual(8);
  expect(data.feed.length).toBeLessThanOrEqual(12);
  const rooms = new Set<string>();
  const statuses = new Set<string>();
  for (const row of data.feed) {
    expect(Object.keys(row).sort()).toEqual(["handle", "room", "status", "text"]);
    rooms.add(row.room);
    statuses.add(row.status);
    expect(row.text.length).toBeGreaterThan(0);
  }
  expect([...rooms].sort()).toEqual([...ROOM_SLUGS].sort());
  expect([...statuses].sort()).toEqual(["flagged", "unranked", "verified"]);

  const reviews = new Set<string>();
  for (const row of data.queue) {
    expect(Object.keys(row).sort()).toEqual(["format", "review", "summary", "title"]);
    reviews.add(row.review);
  }
  expect([...reviews].sort()).toEqual(["fail", "pass", "unranked"]);
  expect(data.telemetry.length).toBeGreaterThan(0);
  for (const metric of data.telemetry) {
    expect(Object.keys(metric).sort()).toEqual(["label", "unit", "value"]);
    expect(Number.isFinite(metric.value)).toBe(true);
  }
  expect(data.provenance.length).toBeGreaterThan(1);
  for (const event of data.provenance) expect(Object.keys(event).sort()).toEqual(["kind", "label"]);
  expect(data.attribution).toEqual({ label: "Data by CoinGecko API", url: "https://www.coingecko.com" });
  expect(data.disclaimer).toBe("App-computed — not a CoinGecko field.");
});
