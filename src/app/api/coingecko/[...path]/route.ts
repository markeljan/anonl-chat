import "server-only";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getCoinGeckoCache } from "@/lib/coingecko/cache";
import { cgFetchJson, hasCoinGeckoApiKey } from "@/lib/coingecko/client";
import {
  checkMarketRequest, invalidMarketQuery, marketMethodNotAllowed, onlyQueryKeys,
  spendCoinGeckoProxyUpstreamBudget, unknownMarketRoute,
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
const trendDuration = z.enum(["5m", "1h", "6h", "24h"]);
/** CoinGecko trending pools paginate up to 10 pages; capping prevents arbitrary cache-busting pages. */
const MAX_TRENDING_PAGE = 10;

function busyResponse(retryAfterSeconds: number) {
  return NextResponse.json(
    { ok: false, error: "Market data is busy; retry shortly", retryAfterSeconds, attribution: COINGECKO_ATTRIBUTION },
    { status: 429, headers: { "Cache-Control": "no-store, max-age=0", "Retry-After": String(retryAfterSeconds) } },
  );
}

/** Charge global per-isolate upstream budget only for cache misses on a keyed server. */
function guardUpstreamMiss(cacheKey: string): NextResponse | undefined {
  if (!hasCoinGeckoApiKey()) return undefined;
  const cache = getCoinGeckoCache();
  if (cache.get(cacheKey) !== undefined || cache.get(`cgfail:${cacheKey}`) !== undefined || cache.get(`fail:${cacheKey}`) !== undefined) {
    return undefined;
  }
  const retryAfter = spendCoinGeckoProxyUpstreamBudget();
  return retryAfter !== undefined ? busyResponse(retryAfter) : undefined;
}

export async function GET(request: NextRequest, context: { params: Promise<{ path: string[] }> }) {
  const guard = checkMarketRequest(request, request.nextUrl.search);
  if (guard) return guard;
  const { path } = await context.params;
  const route = path.join("/");
  const query = request.nextUrl.searchParams;
  try {
    if (route === "solana/trending") {
      const duration = trendDuration.safeParse(query.get("duration") ?? "24h");
      const page = Number(query.get("page") ?? "1");
      if (!duration.success || !Number.isSafeInteger(page) || page < 1 || page > MAX_TRENDING_PAGE || !onlyQueryKeys(query, ["duration", "page"])) {
        return invalidMarketQuery();
      }
      const busy = guardUpstreamMiss(`cg:sol:trending:${duration.data}:${page}`);
      if (busy) return busy;
      return NextResponse.json({ ok: true, ...await getSolanaTrendingPools({ duration: duration.data, page }) });
    }

    if (route !== "simple/price" && route !== "simple/token_price/solana") return unknownMarketRoute();
    const isCoin = route === "simple/price";
    const key = isCoin ? "ids" : "contract_addresses";
    const value = query.get(key) ?? "";
    if (!(isCoin ? coinId : mint).test(value) || query.get("vs_currencies") !== "usd" ||
        !onlyQueryKeys(query, [key, "vs_currencies"])) return invalidMarketQuery();

    const qs = new URLSearchParams({ [key]: value, vs_currencies: "usd" }).toString();
    const busy = guardUpstreamMiss(`cg:${route}?${qs}`);
    if (busy) return busy;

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
