import "server-only";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { fetchChartCardProps } from "@/lib/ai/data-sources";
import { cgFetchJson } from "@/lib/coingecko/client";
import {
  checkMarketRequest, invalidMarketQuery, marketMethodNotAllowed, onlyQueryKeys, unknownMarketRoute,
} from "@/lib/coingecko/public-route";
import { COINGECKO_ATTRIBUTION } from "@/lib/coingecko/sample-fallback";
import { getSolanaTrendingPools } from "@/lib/coingecko/solana";

export const dynamic = "force-dynamic";
export {
  marketMethodNotAllowed as POST, marketMethodNotAllowed as PUT, marketMethodNotAllowed as PATCH,
  marketMethodNotAllowed as DELETE, marketMethodNotAllowed as OPTIONS, marketMethodNotAllowed as HEAD,
};

const coinId = /^[a-z0-9-]{1,100}$/;
const mint = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const chartTimeframe = z.enum(["24h", "7d", "30d", "90d"]);
const trendDuration = z.enum(["5m", "1h", "6h", "24h"]);

export async function GET(request: NextRequest, context: { params: Promise<{ path: string[] }> }) {
  const guard = checkMarketRequest(request, request.nextUrl.search);
  if (guard) return guard;
  const { path } = await context.params;
  const route = path.join("/");
  const query = request.nextUrl.searchParams;
  try {
    if (route === "chart") {
      const id = query.get("coinId") ?? "solana";
      const timeframe = chartTimeframe.safeParse(query.get("timeframe") ?? "7d");
      if (!coinId.test(id) || !timeframe.success || !onlyQueryKeys(query, ["coinId", "timeframe"])) {
        return invalidMarketQuery();
      }
      return NextResponse.json(await fetchChartCardProps({ coinId: id, timeframe: timeframe.data }));
    }

    if (route === "solana/trending") {
      const duration = trendDuration.safeParse(query.get("duration") ?? "24h");
      const page = Number(query.get("page") ?? "1");
      if (!duration.success || !Number.isSafeInteger(page) || page < 1 || !onlyQueryKeys(query, ["duration", "page"])) {
        return invalidMarketQuery();
      }
      return NextResponse.json({ ok: true, ...await getSolanaTrendingPools({ duration: duration.data, page }) });
    }

    if (route !== "simple/price" && route !== "simple/token_price/solana") return unknownMarketRoute();
    const isCoin = route === "simple/price";
    const key = isCoin ? "ids" : "contract_addresses";
    const value = query.get(key) ?? "";
    if (!(isCoin ? coinId : mint).test(value) || query.get("vs_currencies") !== "usd" ||
        !onlyQueryKeys(query, [key, "vs_currencies"])) return invalidMarketQuery();

    const result = await cgFetchJson(route, { [key]: value, vs_currencies: "usd" }, { ttlMs: 15_000 });
    if (result.data === null) {
      return NextResponse.json({ ok: false, error: "Price data unavailable", attribution: COINGECKO_ATTRIBUTION }, {
        status: result.status >= 400 ? result.status : 404,
      });
    }
    return NextResponse.json({
      ok: true, path: route, data: result.data, dataFreshness: result.dataFreshness,
      cacheHit: result.cacheHit, rateLimited: result.rateLimited, attribution: COINGECKO_ATTRIBUTION,
    }, { headers: { "X-Data-Freshness": result.dataFreshness } });
  } catch {
    return NextResponse.json({ ok: false, error: "Market data temporarily unavailable" }, { status: 503 });
  }
}
