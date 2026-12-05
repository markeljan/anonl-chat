import { NextRequest, NextResponse } from "next/server";

import {
  cgFetchJson,
  redactErrorMessage,
  sanitizeCoinGeckoPath,
} from "@/lib/coingecko/client";
import { getRwaAnalyticsSnapshot } from "@/lib/coingecko/rwa";
import { COINGECKO_ATTRIBUTION } from "@/lib/coingecko/sample-fallback";
import { getSolanaTokenTrades } from "@/lib/coingecko/solana";

export const dynamic = "force-dynamic";

/**
 * Dedicated live polling proxy for 5s trades (Solana DEX & RWA Solana tokens).
 * Client callers should auto-pause polling on hidden tabs or >3m user idle.
 */
export async function GET(
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> },
): Promise<NextResponse> {
  try {
    const { path: segments } = await context.params;
    const rawPath = (segments ?? []).join("/");
    const cleanPath = sanitizeCoinGeckoPath(rawPath);
    const sp = request.nextUrl.searchParams;
    const bypassCache = sp.get("fresh") === "1";

    // Optional RWA live-trade shortcut: /api/cg-live/rwa/[assetId]/trades
    const rwaTradesMatch = cleanPath.match(/^rwa\/([^/]+)\/trades$/);
    if (rwaTradesMatch) {
      const assetId = rwaTradesMatch[1];
      const snapshot = await getRwaAnalyticsSnapshot(assetId);
      const topSolMint = snapshot.solTokens[0]?.solanaMint;
      if (!topSolMint) {
        return NextResponse.json(
          {
            ok: true,
            assetId,
            solanaMint: null,
            trades: [],
            note: "No Solana-minted issuer token available for this RWA",
            dataFreshness: snapshot.dataFreshness,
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
        perPage: 25,
        bypassCache,
      });
      return NextResponse.json(
        {
          ok: true,
          assetId,
          solanaMint: topSolMint,
          ...tradesRes,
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

    // Standard live CoinGecko pass-through with 3s burst-protection TTL
    const query: Record<string, string> = {};
    sp.forEach((value, key) => {
      query[key] = value;
    });

    const result = await cgFetchJson<unknown>(cleanPath, query, {
      ttlMs: 3_000,
      bypassCache,
    });

    if (result.data === null) {
      return NextResponse.json(
        {
          ok: false,
          path: cleanPath,
          error: result.error ?? "No live or fallback payload found",
          dataFreshness: result.dataFreshness,
          attribution: COINGECKO_ATTRIBUTION,
        },
        {
          status: result.status >= 400 ? result.status : 404,
          headers: { "Cache-Control": "no-store, max-age=0" },
        },
      );
    }

    if (sp.get("raw") === "1") {
      return NextResponse.json(result.data, {
        status: 200,
        headers: {
          "Cache-Control": "no-store, max-age=0",
          "X-Data-Freshness": result.dataFreshness,
        },
      });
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
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: redactErrorMessage(err),
        dataFreshness: "saved_sample",
        attribution: COINGECKO_ATTRIBUTION,
      },
      {
        status: 400,
        headers: { "Cache-Control": "no-store, max-age=0" },
      },
    );
  }
}
