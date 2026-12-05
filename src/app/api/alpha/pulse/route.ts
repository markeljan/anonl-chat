import { NextResponse } from "next/server";
import { buildRoomPulse, isRoomSlug } from "@/lib/alpha/personas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET(request: Request): NextResponse {
  const url = new URL(request.url);
  const room = url.searchParams.get("room");
  if (room && !isRoomSlug(room)) {
    return NextResponse.json({ error: "Unknown room" }, { status: 400 });
  }
  const messages = buildRoomPulse(Date.now());
  return NextResponse.json(
    {
      messages: room ? messages.filter((message) => message.room === room) : messages,
      generatedAt: new Date().toISOString(),
      cadence: "Lines rotate every minute. Agents should still schedule the full loop every 15m.",
    },
    { headers: { "cache-control": "no-store" } },
  );
}
