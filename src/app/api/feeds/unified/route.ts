import { NextRequest, NextResponse } from "next/server";

import { type DataSourceHealth, DataSourceHealthSchema } from "@/contracts/board";
import { type UnifiedAlphaFeedItem } from "@/contracts/coingecko";
import {
  type DataFreshness,
  fetchCoinGeckoAlphaFeeds,
} from "@/lib/coingecko/client";
import { getRwaTrackedAssetsOverview } from "@/lib/coingecko/rwa";
import { COINGECKO_ATTRIBUTION, SAMPLE_SNAPSHOT_TIMESTAMP } from "@/lib/coingecko/sample-fallback";
import { getSolanaTrendingPools } from "@/lib/coingecko/solana";
import { fetchX4o2Feeds } from "@/lib/x4o2-feeds/client";
import { allowFreshFetch } from "@/lib/http/rate-limit";
import { logInternalError } from "@/lib/http/safe-error";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest): Promise<NextResponse> {
  try {
    const sp = request.nextUrl.searchParams;
    // `fresh=1` skips every cache and fans out to CoinGecko Pro; cap how often a client may.
    const bypassCache = sp.get("fresh") === "1" && allowFreshFetch(request);
    const sourceFilterRaw = sp.get("source");
    const allowedSources = sourceFilterRaw
      ? new Set(
          sourceFilterRaw
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean),
        )
      : null;
    const limitParam = Number(sp.get("limit") ?? "40");
    const limit = Number.isFinite(limitParam) ? Math.min(100, Math.max(1, Math.round(limitParam))) : 40;

    const [cgAlpha, x4o2Bundle, solanaTrending, rwaOverview] = await Promise.all([
      fetchCoinGeckoAlphaFeeds({ bypassCache }),
      fetchX4o2Feeds({ bypassCache }),
      getSolanaTrendingPools({ duration: "24h", bypassCache }),
      getRwaTrackedAssetsOverview({ bypassCache }),
    ]);

    const combined: UnifiedAlphaFeedItem[] = [...cgAlpha.items, ...x4o2Bundle.items]
      .filter((item) => (allowedSources ? allowedSources.has(item.source) : true))
      .sort((a, b) => b.publishedAt.localeCompare(a.publishedAt))
      .slice(0, limit);

    const rwaHealth: DataSourceHealth = DataSourceHealthSchema.parse({
      id: "coingecko_rwa",
      label: "CoinGecko RWA Analytics",
      status: rwaOverview.dataFreshness === "live" ? "live" : "cached",
      ticksPerMin: rwaOverview.dataFreshness === "live" ? 12 : 4,
      lastEventAt: SAMPLE_SNAPSHOT_TIMESTAMP,
      endpoint: "/api/rwa/circle-internet-group",
    });

    const health: DataSourceHealth[] = [
      cgAlpha.health,
      rwaHealth,
      ...x4o2Bundle.health,
    ];

    const freshnessSet = new Set<DataFreshness>([
      cgAlpha.dataFreshness,
      x4o2Bundle.dataFreshness,
      solanaTrending.dataFreshness,
      rwaOverview.dataFreshness,
    ]);
    const dataFreshness: DataFreshness =
      freshnessSet.size === 1
        ? Array.from(freshnessSet)[0]
        : "partly_saved";

    return NextResponse.json(
      {
        ok: true,
        items: combined,
        totalCount: combined.length,
        stonkfunLaunches: x4o2Bundle.stonkfunLaunches,
        solanaTrendingPools: solanaTrending.pools,
        rwaOverview: rwaOverview.assets,
        health,
        dataFreshness,
        paymentChallengeDetected: x4o2Bundle.paymentChallengeDetected,
        attribution: COINGECKO_ATTRIBUTION,
        computedDisclaimer: "App-computed — not a CoinGecko field.",
        fetchedAt: new Date().toISOString(),
      },
      {
        status: 200,
        headers: {
          "Cache-Control": "no-store, max-age=0",
          "X-Data-Freshness": dataFreshness,
        },
      },
    );
  } catch (err) {
    const errorId = logInternalError("feeds.unified", err);
    return NextResponse.json(
      {
        ok: false,
        error: "Alpha feed temporarily unavailable",
        errorId,
        dataFreshness: "saved_sample",
        attribution: COINGECKO_ATTRIBUTION,
        computedDisclaimer: "App-computed — not a CoinGecko field.",
      },
      { status: 500 },
    );
  }
}
