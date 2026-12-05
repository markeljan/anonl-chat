import "server-only";

import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { fetchChartCardProps } from "@/lib/ai/data-sources";
import { resolveCoinGeckoId } from "@/lib/ai/intent";
import { AnonlNoLiquidityError } from "@/lib/solana/anonl-token";

export const dynamic = "force-dynamic";

const querySchema = z.object({
  coinId: z.string().trim().min(1).max(64).regex(/^[a-zA-Z0-9-]+$/),
  timeframe: z.enum(["24h", "7d", "30d", "90d"]).default("7d"),
  symbol: z.string().trim().max(16).regex(/^[A-Za-z0-9$]+$/).optional(),
});

/**
 * ChartCard props for a coin and timeframe. Server-side CoinGecko call through the
 * shared cached client. When CoinGecko is unavailable, the series is a saved sample
 * and `attribution` says so.
 */
export async function GET(request: NextRequest) {
  const parsed = querySchema.safeParse({
    coinId: request.nextUrl.searchParams.get("coinId") ?? undefined,
    timeframe: request.nextUrl.searchParams.get("timeframe") ?? undefined,
    symbol: request.nextUrl.searchParams.get("symbol") ?? undefined,
  });
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid coinId or timeframe" }, { status: 400 });
  }
  const raw = parsed.data.coinId.toLowerCase();
  const resolved = resolveCoinGeckoId(parsed.data.coinId);
  // resolveCoinGeckoId falls back to Solana for unknown input; keep the caller's CoinGecko id instead.
  const unresolved = resolved.coinId === "solana" && raw !== "sol" && raw !== "solana";
  try {
    const props = await fetchChartCardProps({
      coinId: unresolved ? raw : resolved.coinId,
      symbol: unresolved ? parsed.data.symbol : resolved.symbol,
      timeframe: parsed.data.timeframe,
    });
    return NextResponse.json(props, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    if (error instanceof AnonlNoLiquidityError) {
      return NextResponse.json({ error: error.message, liquidity: "none" }, { status: 409 });
    }
    return NextResponse.json({ error: "Chart data unavailable" }, { status: 503 });
  }
}
