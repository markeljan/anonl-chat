import "server-only";
import { NextRequest, NextResponse } from "next/server";
import { RWA_TRACKED_ASSETS } from "@/contracts/coingecko";
import { CgLiveBudgetError, loadCgLiveResponse, type CgLiveCachedResponse } from "@/lib/coingecko/cg-live-guard";
import { cgFetchJson, hasCoinGeckoApiKey } from "@/lib/coingecko/client";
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
import { RWA_TAPE_KEYLESS_NOTE, RWA_TAPE_NO_SOLANA_MINT_NOTE } from "@/lib/coingecko/rwa-tape-notes";
import { COINGECKO_ATTRIBUTION } from "@/lib/coingecko/sample-fallback";
import { getSolanaTokenTrades } from "@/lib/coingecko/solana";

export const dynamic = "force-dynamic";

/** The cached shape of one answer; the route turns it into a NextResponse per request. */
function reply(body: unknown, init: { status: number; headers: Record<string, string> }): CgLiveCachedResponse {
  return { status: init.status, body, headers: init.headers };
}
export {
  marketMethodNotAllowed as POST, marketMethodNotAllowed as PUT, marketMethodNotAllowed as PATCH,
  marketMethodNotAllowed as DELETE, marketMethodNotAllowed as OPTIONS, marketMethodNotAllowed as HEAD,
};

/**
 * Dedicated live polling proxy for 5s trades (Solana DEX & RWA Solana tokens).
 * Client callers should auto-pause polling on hidden tabs or >3m user idle.
 * Guards, in order: the shared per-IP limit, then a 5s answer cache per path (so N viewers of one
 * tape cost one upstream round per poll), then a global per-minute budget for cache misses that
 * answers 429 + Retry-After when spent. A keyless server serves saved samples and spends nothing.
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

    const { response, cacheHit } = await loadCgLiveResponse(
      cleanPath,
      async () => {
        if (tracked) {
          const assetId = tracked.id;
          const snapshot = await getRwaAnalyticsSnapshot(assetId);
          const topSolMint = liveRwaTapeMint(snapshot);
          const tokenListFreshness = readTokenListFreshness(snapshot) ?? snapshot.dataFreshness;
          const rankedBySavedMarketCaps = readMarketCapFreshness(snapshot) !== "live";
          if (!topSolMint) {
            const liveList = tokenListIsLive(snapshot);
            return reply(
              {
                ok: true,
                assetId,
                solanaMint: null,
                trades: [],
                note: liveList ? RWA_TAPE_NO_SOLANA_MINT_NOTE : RWA_TAPE_KEYLESS_NOTE,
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
          return reply(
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
          return reply(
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

        return reply(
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
      },
      { spendsUpstream: hasCoinGeckoApiKey() },
    );
    return NextResponse.json(response.body, {
      status: response.status,
      headers: { ...response.headers, "X-Cg-Live-Cache": cacheHit ? "hit" : "miss" },
    });
  } catch (err) {
    if (err instanceof CgLiveBudgetError) {
      return NextResponse.json(
        {
          ok: false,
          error: "Live trade data is busy; retry shortly",
          retryAfterSeconds: err.retryAfterSeconds,
          attribution: COINGECKO_ATTRIBUTION,
        },
        {
          status: 429,
          headers: { "Cache-Control": "no-store, max-age=0", "Retry-After": String(err.retryAfterSeconds) },
        },
      );
    }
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
