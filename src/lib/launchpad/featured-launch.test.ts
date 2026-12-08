import { describe, expect, mock, test } from "bun:test";

mock.module("server-only", () => ({}));

const { FEATURED_LAUNCH_CARD } = await import("./featured-launch");
const { SEEDED_LAUNCHES } = await import("./store");
const { GET: swapActionGet } = await import("@/app/api/actions/swap/route");

describe("FEATURED_LAUNCH_CARD", () => {
  test("matches canonical seeded CRCLGAP launch and resolves its Blink URL with HTTP 200", async () => {
    const canonical = SEEDED_LAUNCHES[0];
    expect(canonical.launchId).toBe("launch-crcl-gap");
    expect(FEATURED_LAUNCH_CARD).toEqual({
      launchId: canonical.launchId,
      name: canonical.name,
      symbol: canonical.symbol,
      quoteAsset: canonical.quoteAsset,
      mintAddress: canonical.mintAddress,
      bondingCurveProgressPct: canonical.bondingCurveProgressPct,
      virtualMarketCapUsd: canonical.virtualMarketCapUsd,
      creatorHandle: canonical.creatorHandle,
      blinkUrl: canonical.blinkUrl,
    });

    const res = await swapActionGet(new Request(`https://anonl.fun${FEATURED_LAUNCH_CARD.blinkUrl}`));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.type).toBe("action");
    expect(body.disabled).toBe(true);
    expect(body.title).toBe("CRCL → CRCLGAP");
  });
});
