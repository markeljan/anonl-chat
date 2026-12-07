import { RwaBreakdownCardPropsSchema, type RwaBreakdownCardProps } from "@/contracts/cards";
import type { RwaAnalyticsSnapshot } from "@/contracts/coingecko";
import { rwaSnapshotCard } from "./rwa-card";

/** Same asset the #rwa-stocks seeded card shows. */
export const SEEDED_RWA_API_PATH = "/api/rwa/circle-internet-group";

/**
 * How long the browser waits for GET /api/rwa/circle-internet-group on a room switch.
 * Longer than a cold `getRwaAnalyticsDetail` (~1.3 s here) so a live snapshot still
 * arrives; short enough that a hung CoinGecko ends. First paint of other rooms is
 * unaffected. Plain setTimeout, not AbortSignal.timeout, so Safari before 17.4 still
 * ends the wait. The in-flight route can still fill the short-TTL cache.
 */
export const SEEDED_RWA_CLIENT_TIMEOUT_MS = 4_000;

/** Keep today's sample unless the route body is a live or partly-saved snapshot. */
export function acceptSeededRwaApiBody(body: unknown): RwaBreakdownCardProps | null {
  if (!body || typeof body !== "object") return null;
  const freshness = "dataFreshness" in body ? body.dataFreshness : undefined;
  if (freshness !== "live" && freshness !== "partly_saved") return null;
  try {
    return RwaBreakdownCardPropsSchema.parse(rwaSnapshotCard(body as RwaAnalyticsSnapshot));
  } catch {
    return null;
  }
}

/**
 * One GET of the seeded CRCL snapshot. Resolves to accepted card props, or null on an
 * error status, a saved_sample body, a network failure, the caller's abort, or no
 * answer within `timeoutMs`. Never rejects.
 */
export async function requestSeededRwaCard(
  signal: AbortSignal,
  fetchImpl: typeof fetch = fetch,
  timeoutMs: number = SEEDED_RWA_CLIENT_TIMEOUT_MS,
): Promise<RwaBreakdownCardProps | null> {
  if (signal.aborted) return null;
  const controller = new AbortController();
  const stop = () => controller.abort();
  const timer = setTimeout(stop, timeoutMs);
  signal.addEventListener("abort", stop, { once: true });
  try {
    const res = await fetchImpl(SEEDED_RWA_API_PATH, { signal: controller.signal, cache: "no-store" });
    return res.ok ? acceptSeededRwaApiBody(await res.json()) : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", stop);
  }
}
