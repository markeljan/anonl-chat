import AnOnLApp from "@/components/AnOnLApp";
import { ROOM_DEFINITIONS, type RoomSlug } from "@/contracts";
import type { UiMode } from "@/design/modes";

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<{ mode?: string; room?: string; ref?: string }>;
}) {
  const params = await searchParams;
  const initialMode: UiMode = params.mode === "board" ? "board" : "aol";
  const initialRoom: RoomSlug = ROOM_DEFINITIONS.some((r) => r.slug === params.room)
    ? (params.room as RoomSlug)
    : "solana-trenches";
  const initialReferralCode = params.ref?.trim() || null;

  return (
    <AnOnLApp
      initialMode={initialMode}
      initialRoom={initialRoom}
      initialReferralCode={initialReferralCode}
    />
  );
}
