import { NextRequest, NextResponse } from "next/server";

import { RWA_TRACKED_ASSETS } from "@/contracts/coingecko";
import {
  DEFAULT_RWA_ASSET_ID,
  getRwaAnalyticsDetail,
  getRwaIssuersList,
  getRwaTrackedAssetsOverview,
} from "@/lib/coingecko/rwa";
import { COINGECKO_ATTRIBUTION } from "@/lib/coingecko/sample-fallback";
import { allowFreshFetch } from "@/lib/http/rate-limit";
import { logInternalError } from "@/lib/http/safe-error";

export const dynamic = "force-dynamic";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ assetId: string }> },
): Promise<NextResponse> {
  try {
    const { assetId: rawAssetId } = await context.params;
    const assetId = (rawAssetId || DEFAULT_RWA_ASSET_ID).trim();
    // `fresh=1` skips every cache and fans out to CoinGecko Pro; cap how often a client may.
    const bypassCache = request.nextUrl.searchParams.get("fresh") === "1" && allowFreshFetch(request);

    if (assetId === "overview" || assetId === "list") {
      const [overview, issuersRes] = await Promise.all([
        getRwaTrackedAssetsOverview({ bypassCache }),
        getRwaIssuersList({ bypassCache }),
      ]);
      return NextResponse.json(
        {
          ok: true,
          trackedAssets: RWA_TRACKED_ASSETS,
          ...overview,
          issuers: issuersRes.issuers,
          computedDisclaimer: "App-computed — not a CoinGecko field.",
        },
        {
          status: 200,
          headers: {
            "Cache-Control": "s-maxage=30, stale-while-revalidate=60",
            "X-Data-Freshness": overview.dataFreshness,
          },
        },
      );
    }

    if (!RWA_TRACKED_ASSETS.some((asset) => asset.id === assetId)) {
      return NextResponse.json({ ok: false, error: "Unknown tracked RWA asset" }, { status: 404 });
    }
    const detail = await getRwaAnalyticsDetail(assetId, { bypassCache });
    return NextResponse.json(detail, {
      status: 200,
      headers: {
        "Cache-Control": "s-maxage=30, stale-while-revalidate=60",
        "X-Data-Freshness": detail.dataFreshness,
      },
    });
  } catch (err) {
    // redactErrorMessage only strips the API key; upstream bodies and URLs would still leak.
    const errorId = logInternalError("rwa.asset", err);
    return NextResponse.json(
      {
        ok: false,
        error: "RWA analytics temporarily unavailable",
        errorId,
        dataFreshness: "saved_sample",
        attribution: COINGECKO_ATTRIBUTION,
      },
      { status: 500 },
    );
  }
}
