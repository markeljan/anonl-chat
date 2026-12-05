import "server-only";

import { createHash, timingSafeEqual } from "node:crypto";
import { getCoinGeckoClient } from "@/lib/coingecko/client";
import type { PoolScanMode } from "./pool-scan-card";
import { followUpScoutPools, type ScoutFollowUpResult } from "./scout-follow-up";
import { fetchScoutLog } from "./scout-log-props";

/** A CRON_SECRET shorter than this is treated as unset: every tick request gets 401. */
export const MIN_CRON_SECRET_LENGTH = 16;

/**
 * True only for `Authorization: Bearer <secret>` with a configured secret of at least
 * MIN_CRON_SECRET_LENGTH characters. Both sides are hashed to a fixed length before the
 * constant-time comparison, so neither the secret's length nor its content leaks through timing.
 */
export function isAuthorizedCronRequest(authorization: string | null, secret: string | undefined): boolean {
  if (!secret || secret.length < MIN_CRON_SECRET_LENGTH) return false;
  const given = createHash("sha256").update(authorization ?? "").digest();
  const expected = createHash("sha256").update(`Bearer ${secret}`).digest();
  return timingSafeEqual(given, expected);
}

export interface ScoutTickModeResult {
  mode: PoolScanMode;
  status: string;
  added: number;
  events: number;
  scansCompared: number;
  dataFreshness: string;
  storageBackend: string;
}

/**
 * One tick: first re-check the pools the "new" feed logged as new (ONE batched CoinGecko call,
 * see scout-follow-up.ts), then advance both scan modes once (each goes through the shared 60s
 * cache, so a tick right after a reader reuses that result). Returns counts only: no pool names,
 * no event text, and nothing is posted to the Board or anywhere else.
 *
 * `coingeckoCalls` counts every HTTP request this tick sent to CoinGecko (cache hits send none).
 */
export async function runScoutTick(
  fetchLog: typeof fetchScoutLog = fetchScoutLog,
  followUp: typeof followUpScoutPools = followUpScoutPools,
): Promise<{ ok: true; followUp: ScoutFollowUpResult; modes: ScoutTickModeResult[]; coingeckoCalls: number }> {
  let calls = 0;
  const countingFetch = ((...args: Parameters<typeof fetch>) => {
    calls += 1;
    return fetch(...args);
  }) as typeof fetch;
  const client = getCoinGeckoClient({ fetchImpl: countingFetch });

  const followUpResult = await followUp({ mode: "new", client });
  const modes: ScoutTickModeResult[] = [];
  for (const mode of ["new", "trending"] as const) {
    const { props, storageBackend, added } = await fetchLog({ mode, client });
    modes.push({
      mode,
      status: props.status,
      added,
      events: props.events.length,
      scansCompared: props.scansCompared,
      dataFreshness: props.dataFreshness,
      storageBackend,
    });
  }
  return { ok: true, followUp: followUpResult, modes, coingeckoCalls: calls };
}
