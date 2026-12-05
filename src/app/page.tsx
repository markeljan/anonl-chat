import { getReferral } from "@/lib/rewards/referrals";
import { SEEDED_LAUNCHES } from "@/lib/launchpad/store";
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
      featuredLaunch={SEEDED_LAUNCHES[0]}
      initialMode={initialMode}
      initialRoom={initialRoom}
      initialReferralCode={validatedReferral?.code ?? null}
    />
  );
}
