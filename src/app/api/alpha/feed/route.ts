import "server-only";
import { NextRequest, NextResponse } from "next/server";
import { loadUnifiedAlphaFeed } from "@/lib/alpha/news-feed";
import { checkMarketRequest, marketMethodNotAllowed } from "@/lib/coingecko/public-route";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export {
  marketMethodNotAllowed as POST, marketMethodNotAllowed as PUT, marketMethodNotAllowed as PATCH,
  marketMethodNotAllowed as DELETE, marketMethodNotAllowed as OPTIONS, marketMethodNotAllowed as HEAD,
};

export async function GET(request?: NextRequest): Promise<NextResponse> {
  if (request) {
    const guard = checkMarketRequest(request, request.nextUrl?.search ?? new URL(request.url).search);
    if (guard) return guard;
  }
  const feed = await loadUnifiedAlphaFeed();
  return NextResponse.json(feed, {
    headers: { "cache-control": "no-store" },
  });
}
