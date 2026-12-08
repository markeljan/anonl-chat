import "server-only";

import { createHash, timingSafeEqual } from "node:crypto";
import { getCoinGeckoClient } from "@/lib/coingecko/client";
import type { PoolScanMode } from "./pool-scan-card";
import { followUpScoutPools, type ScoutFollowUpResult } from "./scout-follow-up";
import { fetchScoutLog } from "./scout-log-props";

/** A CRON_SECRET shorter than this is treated as unset: every tick request gets 401. */
export const MIN_CRON_SECRET_LENGTH = 16;

/**
 * Wall-clock budget for one tick. Follow-up plus both scan modes are sequential CoinGecko calls;
 * without a cap a hung upstream would wait the SDK timeout three times (~36s) before answering.
 */
export const SCOUT_TICK_BUDGET_MS = 15_000;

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
  /** Omitted when the tick budget fires before a store is observed. */
  storageBackend?: string;
}

export interface ScoutTickResult {
  ok: true;
  followUp: ScoutFollowUpResult;
  modes: ScoutTickModeResult[];
  coingeckoCalls: number;
  budgetExceeded?: true;
}

/**
 * One tick: first re-check the pools the "new" feed logged as new (ONE batched CoinGecko call,
 * see scout-follow-up.ts), then advance both scan modes once (each goes through the shared 60s
 * cache, so a tick right after a reader reuses that result). Returns counts only: no pool names,
 * no event text, and nothing is posted to the Board or anywhere else.
 *
 * `coingeckoCalls` counts every HTTP request this tick sent to CoinGecko (cache hits send none).
 */
function tickBudgetResult(calls: number): ScoutTickResult {
  const followUp: ScoutFollowUpResult = {
    mode: "new",
    status: "not_live",
    followed: 0,
    coingeckoCalls: 0,
    tracked: 0,
    liquidityGone: 0,
  };
  const idle = (mode: PoolScanMode): ScoutTickModeResult => ({
    mode,
    status: "not_live",
    added: 0,
    events: 0,
    scansCompared: 0,
    dataFreshness: "saved_sample",
  });
  return {
    ok: true,
    followUp,
    modes: [idle("new"), idle("trending")],
    coingeckoCalls: calls,
    budgetExceeded: true,
  };
}

export async function runScoutTick(
  fetchLog: typeof fetchScoutLog = fetchScoutLog,
  followUp: typeof followUpScoutPools = followUpScoutPools,
  budgetMs = SCOUT_TICK_BUDGET_MS,
): Promise<ScoutTickResult> {
  let calls = 0;
  const countingFetch = ((...args: Parameters<typeof fetch>) => {
    calls += 1;
    return fetch(...args);
  }) as typeof fetch;
  const client = getCoinGeckoClient({ fetchImpl: countingFetch });

  const work = (async () => {
    // claim: a reader's follow-up (see scout-log-props.ts) and this tick never both send the call.
    const followUpResult = await followUp({ mode: "new", client, claim: true });
    const modes: ScoutTickModeResult[] = [];
    for (const mode of ["new", "trending"] as const) {
      // The follow-up above already ran: the scan step must not start the read path's own.
      const { props, storageBackend, added } = await fetchLog({ mode, client, followUp: false });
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
    return { ok: true as const, followUp: followUpResult, modes, coingeckoCalls: calls };
  })();

  const result = await Promise.race([
    work,
    new Promise<null>((resolve) => {
      setTimeout(() => resolve(null), budgetMs).unref?.();
    }),
  ]);
  if (result) return result;
  work.catch(() => {
    /* the HTTP answer already returned; ignore a late upstream error */
  });
  return tickBudgetResult(calls);
}
