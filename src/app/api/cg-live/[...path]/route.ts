import "server-only";
import { NextRequest, NextResponse } from "next/server";
import { RWA_TRACKED_ASSETS } from "@/contracts/coingecko";
import { cgFetchJson } from "@/lib/coingecko/client";
import {
  checkMarketRequest, invalidMarketQuery, marketMethodNotAllowed, onlyQueryKeys, unknownMarketRoute,
} from "@/lib/coingecko/public-route";
import {
  getRwaAnalyticsSnapshot,
  liveRwaTapeMint,
  readMarketCapFreshness,
  readTokenListFreshness,
  RWA_SOLANA_TRADES_PER_PAGE,
  tokenListIsLive,
} from "@/lib/coingecko/rwa";
import { COINGECKO_ATTRIBUTION } from "@/lib/coingecko/sample-fallback";
import { getSolanaTokenTrades } from "@/lib/coingecko/solana";

export const dynamic = "force-dynamic";
export {
  marketMethodNotAllowed as POST, marketMethodNotAllowed as PUT, marketMethodNotAllowed as PATCH,
  marketMethodNotAllowed as DELETE, marketMethodNotAllowed as OPTIONS, marketMethodNotAllowed as HEAD,
};

/**
 * Dedicated live polling proxy for 5s trades (Solana DEX & RWA Solana tokens).
 * Client callers should auto-pause polling on hidden tabs or >3m user idle.
 */
export async function GET(
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> },
): Promise<NextResponse> {
  const guard = checkMarketRequest(request, request.nextUrl.search);
  if (guard) return guard;
  try {
    const { path } = await context.params;
    const cleanPath = path.join("/");
    const tracked = RWA_TRACKED_ASSETS.find(asset => cleanPath === `rwa/${asset.id}/trades`);
    const tokenTrades = /^onchain\/networks\/solana\/tokens\/[1-9A-HJ-NP-Za-km-z]{32,44}\/trades$/.test(cleanPath);
    if (!tracked && !tokenTrades) return unknownMarketRoute();
    if (!onlyQueryKeys(request.nextUrl.searchParams, [])) return invalidMarketQuery();

    if (tracked) {
      const assetId = tracked.id;
      const snapshot = await getRwaAnalyticsSnapshot(assetId);
      const topSolMint = liveRwaTapeMint(snapshot);
      const tokenListFreshness = readTokenListFreshness(snapshot) ?? snapshot.dataFreshness;
      const rankedBySavedMarketCaps = readMarketCapFreshness(snapshot) !== "live";
      if (!topSolMint) {
        const liveList = tokenListIsLive(snapshot);
        return NextResponse.json(
          {
            ok: true,
            assetId,
            solanaMint: null,
            trades: [],
            note: liveList
              ? "No Solana-minted issuer token available for this RWA"
              : "No live CoinGecko Solana token list for this RWA",
            dataFreshness: snapshot.dataFreshness,
            tokenListFreshness,
            rankedBySavedMarketCaps,
            attribution: COINGECKO_ATTRIBUTION,
          },
          {
            status: 200,
            headers: {
              "Cache-Control": "no-store, max-age=0",
              "X-Data-Freshness": snapshot.dataFreshness,
            },
          },
        );
      }

      const tradesRes = await getSolanaTokenTrades(topSolMint, {
        perPage: RWA_SOLANA_TRADES_PER_PAGE,
      });
      return NextResponse.json(
        {
          ok: true,
          assetId,
          solanaMint: topSolMint,
          ...tradesRes,
          tokenListFreshness,
          rankedBySavedMarketCaps,
        },
        {
          status: 200,
          headers: {
            "Cache-Control": "no-store, max-age=0",
            "X-Data-Freshness": tradesRes.dataFreshness,
          },
        },
      );
    }

    const result = await cgFetchJson(cleanPath, {}, { ttlMs: 3_000 });

    if (result.data === null) {
      return NextResponse.json(
        {
          ok: false,
          path: cleanPath,
          // result.error is upstream CoinGecko text (status line, body, URL); keep it server-side.
          error: result.rateLimited ? "Upstream rate limited; retry shortly" : "No live or fallback payload found",
          dataFreshness: result.dataFreshness,
          attribution: COINGECKO_ATTRIBUTION,
        },
        {
          status: result.status >= 400 ? result.status : 404,
          headers: { "Cache-Control": "no-store, max-age=0" },
        },
      );
    }

    return NextResponse.json(
      {
        ok: true,
        path: cleanPath,
        data: result.data,
        dataFreshness: result.dataFreshness,
        cacheHit: result.cacheHit,
        rateLimited: result.rateLimited,
        polledAt: new Date().toISOString(),
        attribution: COINGECKO_ATTRIBUTION,
      },
      {
        status: 200,
        headers: {
          "Cache-Control": "no-store, max-age=0",
          "X-Data-Freshness": result.dataFreshness,
        },
      },
    );
  } catch {
    return NextResponse.json(
      {
        ok: false,
        error: "Live trade data temporarily unavailable",
        dataFreshness: "saved_sample",
        attribution: COINGECKO_ATTRIBUTION,
      },
      {
        status: 503,
        headers: { "Cache-Control": "no-store, max-age=0" },
      },
    );
  }
}
