import "server-only";

import { NextResponse, type NextRequest } from "next/server";
import { isAuthorizedCronRequest, runScoutTick } from "@/lib/ai/scout-tick";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };

/**
 * Vercel Cron target (see vercel.json): advances the Scout log for both modes once and returns
 * counts only. Requires `Authorization: Bearer ${CRON_SECRET}`; 401 when the secret is unset,
 * shorter than 16 characters, or does not match. Never posts to the Board.
 */
export async function GET(request: NextRequest) {
  if (!isAuthorizedCronRequest(request.headers.get("authorization"), process.env.CRON_SECRET)) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401, headers: NO_STORE });
  }
  try {
    return NextResponse.json(await runScoutTick(), { headers: NO_STORE });
  } catch {
    return NextResponse.json({ ok: false, error: "tick_failed" }, { status: 500, headers: NO_STORE });
  }
}
