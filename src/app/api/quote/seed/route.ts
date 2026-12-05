import "server-only";

import { NextResponse, type NextRequest } from "next/server";
import { isSeedFeeBps } from "@/lib/ai/seed-swap";
import { fetchSeedSwapQuote } from "@/lib/ai/seed-swap-quote";

export const dynamic = "force-dynamic";

/**
 * Live Jupiter quote for the seeded 0.5 SOL → USDC card in #solana-trenches (cached 30 s per fee
 * tier). Jupiter only: no CoinGecko call, so keyless servers behave the same. `{ live: false }`
 * when no quote is available; the card then keeps its saved-sample labels.
 */
export async function GET(request: NextRequest) {
  const feeBps = Number(request.nextUrl.searchParams.get("feeBps") ?? "200");
  if (!isSeedFeeBps(feeBps)) {
    return NextResponse.json({ live: false, error: "unsupported_fee" }, { status: 400, headers: { "Cache-Control": "no-store" } });
  }
  return NextResponse.json(await fetchSeedSwapQuote(feeBps), { headers: { "Cache-Control": "no-store" } });
}
