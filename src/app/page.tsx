import { getReferral } from "@/lib/rewards/referrals";
import { hasCoinGeckoApiKey } from "@/lib/coingecko/client";
import AnOnLApp from "@/components/AnOnLApp";
import { ROOM_DEFINITIONS, type RoomSlug } from "@/contracts";
import type { UiMode } from "@/design/modes";

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const initialMode: UiMode = params.mode === "board" ? "board" : "aol";
  const initialRoom: RoomSlug = ROOM_DEFINITIONS.some((r) => r.slug === params.room)
    ? (params.room as RoomSlug)
    : "solana-trenches";
  const referral = Array.isArray(params.ref) ? params.ref[0] : params.ref;
  const validatedReferral = await getReferral(referral?.trim()).catch(() => undefined);

  return (
    <AnOnLApp
      initialMode={initialMode}
      initialRoom={initialRoom}
      initialReferralCode={validatedReferral?.code ?? null}
      // Only this boolean reaches the client: room topics get a "Saved samples" tag on a keyless server.
      savedSamplesOnly={!hasCoinGeckoApiKey()}
    />
  );
}
