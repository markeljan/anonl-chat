import { NextResponse } from "next/server";
import { loadUnifiedAlphaFeed } from "@/lib/alpha/news-feed";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(): Promise<NextResponse> {
  const feed = await loadUnifiedAlphaFeed();
  return NextResponse.json(feed, {
    headers: { "cache-control": "no-store" },
  });
}
