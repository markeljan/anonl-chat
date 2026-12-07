import "server-only";

import type { RoomSlug } from "@/contracts";
import { RwaBreakdownCardPropsSchema, type RwaBreakdownCardProps } from "@/contracts/cards";
import type { RwaAnalyticsSnapshot } from "@/contracts/coingecko";
import { hasCoinGeckoApiKey } from "@/lib/coingecko/client";
import { DEFAULT_RWA_ASSET_ID, getRwaAnalyticsDetail } from "@/lib/coingecko/rwa";
import { rwaSnapshotCard, SAMPLE_RWA_CARDS } from "./rwa-card";

/** Today's saved CRCL sample: used keyless, on timeout, error, rate limit, or a full saved_sample fallback. */
export const SEEDED_RWA_SAMPLE = SAMPLE_RWA_CARDS["circle-internet-group"];

/**
 * Hard cap so the first paint is never held for a slow CoinGecko round-trip.
 * Same race pattern as `loadScoutTeaser` (400 ms); this budget is larger because
 * `getRwaAnalyticsDetail` fans out several Pro calls.
 */
export const SEEDED_RWA_READ_TIMEOUT_MS = 1_500;

/**
 * CoinGecko Pro calls inside `getRwaAnalyticsDetail("circle-internet-group")`:
 *
 * Cold (empty short-TTL cache, CRCL has tokens, tickers, and a Solana mint): 9
 *   5 parallel: `/rwas/{id}` (45s), daily chart (120s), hourly chart (60s),
 *   tickers (30s), issuers list (300s);
 *   then `/coins/markets` for issuer caps (45s);
 *   then `/coins/markets` for quote-coin logos (300s);
 *   then Solana pools (25s) + trades (5s).
 * Warm (every key still in `ShortTtlCache`): 0. Shortest TTL in that fan-out is
 * Solana trades at 5 s; a load after that expires and before the others do sends 1.
 *
 * The in-flight detail continues after this timeout so the cache still fills.
 * The client tape's `/api/cg-live` polls are separate and share the trades key.
 * `loadSeededRwaCardForRoom` only runs this fan-out when the first screen is `#rwa-stocks`.
 */
export const SEEDED_RWA_COLD_COINGECKO_REQUESTS = 9;
export const SEEDED_RWA_WARM_COINGECKO_REQUESTS = 0;

type SeededRwaDetailLoader = (assetId: string) => Promise<RwaAnalyticsSnapshot>;

function acceptSeededRwaSnapshot(detail: RwaAnalyticsSnapshot | null): RwaBreakdownCardProps {
  if (!detail || detail.dataFreshness === "saved_sample") return SEEDED_RWA_SAMPLE;
  try {
    return RwaBreakdownCardPropsSchema.parse(rwaSnapshotCard(detail));
  } catch {
    return SEEDED_RWA_SAMPLE;
  }
}

/**
 * Props for the #rwa-stocks seeded Circle (CRCL) card.
 *
 * A keyed server loads the live (or partly saved) snapshot through
 * `getRwaAnalyticsDetail`, which is the same path `/rwa CRCL` uses, so repeated
 * page loads and a typed `/rwa CRCL` share the short-TTL cache. Timeout, error,
 * rate-limit (full `saved_sample`), or no key keep today's sample and its label.
 */
export async function loadSeededRwaCard(
  hasKey: () => boolean = hasCoinGeckoApiKey,
  loadDetail: SeededRwaDetailLoader = getRwaAnalyticsDetail,
  timeoutMs = SEEDED_RWA_READ_TIMEOUT_MS,
): Promise<RwaBreakdownCardProps> {
  if (!hasKey()) return SEEDED_RWA_SAMPLE;

  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), timeoutMs);
  });
  try {
    const detail = await Promise.race([loadDetail(DEFAULT_RWA_ASSET_ID).catch(() => null), timeout]);
    return acceptSeededRwaSnapshot(detail);
  } catch {
    return SEEDED_RWA_SAMPLE;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * First-screen load. Rooms other than `#rwa-stocks` keep today's sample with no wait
 * and no CoinGecko call. `#rwa-stocks` uses `loadSeededRwaCard` (1.5 s cap).
 */
export async function loadSeededRwaCardForRoom(
  room: RoomSlug,
  hasKey: () => boolean = hasCoinGeckoApiKey,
  loadDetail: SeededRwaDetailLoader = getRwaAnalyticsDetail,
  timeoutMs = SEEDED_RWA_READ_TIMEOUT_MS,
): Promise<RwaBreakdownCardProps> {
  if (room !== "rwa-stocks") return SEEDED_RWA_SAMPLE;
  return loadSeededRwaCard(hasKey, loadDetail, timeoutMs);
}
