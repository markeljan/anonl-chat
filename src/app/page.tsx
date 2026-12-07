import { getReferral } from "@/lib/rewards/referrals";
import { hasCoinGeckoApiKey } from "@/lib/coingecko/client";
import AnOnLApp from "@/components/AnOnLApp";
import { loadScoutTeaser } from "@/lib/ai/scout-teaser-load";
import { loadSeededRwaCardForRoom } from "@/lib/ai/seeded-rwa-load";
import { ROOM_DEFINITIONS, type RoomSlug } from "@/contracts";
import type { UiMode } from "@/design/modes";
import { allowedInitialPrompt, firstSearchParam } from "@/lib/deep-links";

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const initialMode: UiMode = firstSearchParam(params.mode) === "board" ? "board" : "aol";
  const room = firstSearchParam(params.room);
  const initialRoom: RoomSlug = ROOM_DEFINITIONS.some((r) => r.slug === room)
    ? (room as RoomSlug)
    : "solana-trenches";
  const referral = firstSearchParam(params.ref);
  const [validatedReferral, scoutTeaser, seededRwaCard] = await Promise.all([
    getReferral(referral?.trim()).catch(() => undefined),
    // Stored Scout log or the recorded sample: no CoinGecko call on page load.
    loadScoutTeaser(),
    // Keyed CRCL snapshot only when this first screen is #rwa-stocks; 1.5s cap, sample otherwise.
    loadSeededRwaCardForRoom(initialRoom),
  ]);

  return (
    <AnOnLApp
      initialMode={initialMode}
      initialRoom={initialRoom}
      initialPrompt={allowedInitialPrompt(params.q)}
      initialReferralCode={validatedReferral?.code ?? null}
      // Only this boolean reaches the client: room topics get a "Saved samples" tag on a keyless server.
      savedSamplesOnly={!hasCoinGeckoApiKey()}
      scoutTeaser={scoutTeaser}
      seededRwaCard={seededRwaCard}
    />
  );
}
