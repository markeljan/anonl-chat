import "server-only";
import { fetchChartCardProps } from "@/lib/ai/data-sources";
import { NextRequest, NextResponse } from "next/server";

import {
  cgFetchJson,
  redactErrorMessage,
  sanitizeCoinGeckoPath,
} from "@/lib/coingecko/client";
import { getRwaTrackedAssetsOverview } from "@/lib/coingecko/rwa";
import { COINGECKO_ATTRIBUTION } from "@/lib/coingecko/sample-fallback";
import {
  getSolanaMegafilterPools,
  getSolanaNewPools,
  getSolanaTokenInfo,
  getSolanaTokenPools,
  getSolanaTokenTrades,
  getSolanaTrendingPools,
  getSolanaWalletBalances,
  getSolanaWalletPnl,
  getSolanaWalletTrades,
} from "@/lib/coingecko/solana";

export const dynamic = "force-dynamic";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> },
): Promise<NextResponse> {
  try {
    const { path: segments } = await context.params;
    const rawPath = (segments ?? []).join("/");
    const cleanPath = sanitizeCoinGeckoPath(rawPath);
    const sp = request.nextUrl.searchParams;

    if (cleanPath === "chart") {
      const coinId = sp.get("coinId") || "solana";
      const timeframe = sp.get("timeframe") || "7d";
      if (!/^[a-z0-9-]{1,100}$/.test(coinId) || !["24h", "7d", "30d", "90d"].includes(timeframe)) {
        return NextResponse.json({ error: "Invalid coin ID or chart timeframe" }, { status: 400 });
      }
      return NextResponse.json(await fetchChartCardProps({ coinId, timeframe: timeframe as "24h" | "7d" | "30d" | "90d" }));
    }

    // Convenience lane endpoints under /api/coingecko/solana/* & /api/coingecko/rwas/overview
    if (cleanPath === "solana/trending") {
      const durationParam = sp.get("duration");
      const duration =
        durationParam === "5m" || durationParam === "1h" || durationParam === "6h" || durationParam === "24h"
          ? durationParam
          : "24h";
      const page = Number(sp.get("page") ?? "1") || 1;
      const result = await getSolanaTrendingPools({ duration, page });
      return NextResponse.json({ ok: true, ...result });
    }

    if (cleanPath === "solana/new-pools") {
      const page = Number(sp.get("page") ?? "1") || 1;
      const result = await getSolanaNewPools({ page });
      return NextResponse.json({ ok: true, ...result });
    }

    if (cleanPath === "solana/megafilter") {
      const page = Number(sp.get("page") ?? "1") || 1;
      const minReserveUsd = sp.get("reserve_in_usd_min")
        ? Number(sp.get("reserve_in_usd_min"))
        : undefined;
      const minH24VolumeUsd = sp.get("h24_volume_usd_min")
        ? Number(sp.get("h24_volume_usd_min"))
        : undefined;
      const result = await getSolanaMegafilterPools({
        checks: sp.get("checks") ?? undefined,
        page,
        minReserveUsd: Number.isFinite(minReserveUsd) ? minReserveUsd : undefined,
        minH24VolumeUsd: Number.isFinite(minH24VolumeUsd) ? minH24VolumeUsd : undefined,
      });
      return NextResponse.json({ ok: true, ...result });
    }

    const solTokenMatch = cleanPath.match(/^solana\/token\/([^/]+)$/);
    if (solTokenMatch) {
      const address = solTokenMatch[1];
      const [info, pools, trades] = await Promise.all([
        getSolanaTokenInfo(address),
        getSolanaTokenPools(address),
        getSolanaTokenTrades(address, { perPage: 20 }),
      ]);
      return NextResponse.json({
        ok: true,
        address,
        info,
        pools: pools.pools,
        trades: trades.trades,
        dataFreshness: info.dataFreshness,
        attribution: COINGECKO_ATTRIBUTION,
      });
    }

    const solWalletMatch = cleanPath.match(/^solana\/wallet\/([^/]+)$/);
    if (solWalletMatch) {
      const address = solWalletMatch[1];
      const [balances, pnl, trades] = await Promise.all([
        getSolanaWalletBalances(address),
        getSolanaWalletPnl(address),
        getSolanaWalletTrades(address, { perPage: 20 }),
      ]);
      return NextResponse.json({
        ok: true,
        address,
        balances,
        pnl,
        trades: trades.trades,
        dataFreshness: balances.dataFreshness,
        attribution: COINGECKO_ATTRIBUTION,
      });
    }

    if (cleanPath === "rwas/overview") {
      const overview = await getRwaTrackedAssetsOverview();
      return NextResponse.json({ ok: true, ...overview });
    }

    // Standard CoinGecko Pro API proxy pass-through
    const query: Record<string, string> = {};
    sp.forEach((value, key) => {
      query[key] = value;
    });

    const bypassCache = sp.get("fresh") === "1";
    const result = await cgFetchJson<unknown>(cleanPath, query, {
      ttlMs: 15_000,
      bypassCache,
    });

    if (result.data === null) {
      return NextResponse.json(
        {
          ok: false,
          path: cleanPath,
          error: result.error ?? "No data or saved fallback available for this path",
          dataFreshness: result.dataFreshness,
          attribution: COINGECKO_ATTRIBUTION,
        },
        { status: result.status >= 400 ? result.status : 404 },
      );
    }

    if (sp.get("raw") === "1") {
      return NextResponse.json(result.data, {
        status: 200,
        headers: {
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
        attribution: COINGECKO_ATTRIBUTION,
      },
      {
        status: 200,
        headers: {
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
      { status: 400 },
    );
  }
}
