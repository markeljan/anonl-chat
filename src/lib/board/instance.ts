import "server-only";
import { board, type Board, type Backend } from "@vercel/board";
import { postgres, type BlobStore } from "@vercel/board/backend-postgres";
import { local } from "@vercel/board/backend-local";
import { DEFAULT_FEE_CONFIG, type FeeConfig } from "@/contracts";
import { BOARD_CHANNELS, countRecentPosts } from "./posts";

/**
 * In-process BlobStore adapter for the Postgres board backend. Attachments
 * live for the life of the instance — fine for local dev, tests, and the
 * single-process demo deployment. Swap for `vercelBlob()` when a real Blob
 * store is provisioned.
 */
const blobData = new Map<string, { data: Uint8Array; contentType: string }>();

export const inProcessBlobStore: BlobStore = {
  async put(key, data, contentType) {
    blobData.set(key, { data: new Uint8Array(data), contentType });
  },
  async get(key) {
    const found = blobData.get(key);
    return found
      ? { data: new Uint8Array(found.data), contentType: found.contentType }
      : null;
  },
  async head(key) {
    const found = blobData.get(key);
    return found ? { size: found.data.length } : null;
  },
};

export type BoardBackendKind = "postgres" | "local";

let teamPromise: Promise<{ team: Board; backendKind: BoardBackendKind }> | null =
  null;

async function probe<T>(p: Promise<T>, ms: number): Promise<T> {
  return await Promise.race([
    p,
    new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error("backend probe timeout")), ms),
    ),
  ]);
}

async function createBackend(): Promise<{
  backend: Backend;
  kind: BoardBackendKind;
}> {
  const connectionString = process.env.DATABASE_URL;
  if (connectionString) {
    const backend = postgres({
      connectionString,
      autoMigrate: true,
      blob: inProcessBlobStore,
    });
    try {
      // Probe reachability before committing — fall back to local storage
      // when the database is absent/unreachable (tests, offline dev).
      await probe(backend.tables(), 4_000);
      return { backend, kind: "postgres" };
    } catch {
      try {
        await backend.close();
      } catch {
        // best-effort cleanup of the unreachable pool
      }
    }
  }
  return { backend: local({ dir: ".board-data" }), kind: "local" };
}

/** Lazily-resolved @vercel/board handle. `team.fetch` serves the board API. */
export async function getBoardTeam(): Promise<{
  team: Board;
  backendKind: BoardBackendKind;
}> {
  if (!teamPromise) {
    teamPromise = (async () => {
      const { backend, kind } = await createBackend();
      return { team: board({ backend }), backendKind: kind };
    })();
    teamPromise.catch(() => {
      teamPromise = null;
    });
  }
  return teamPromise;
}

export { BOARD_CHANNELS };

/* ------------------------------------------------------------------ */
/* Posting economics: promo free posts -> dynamic anti-spam fee         */
/* ------------------------------------------------------------------ */

const freePostUsage = new Map<string, number>();
let feeConfig: FeeConfig = { ...DEFAULT_FEE_CONFIG };

export function getFeeConfig(): FeeConfig {
  return feeConfig;
}

export function updateFeeConfig(patch: Partial<FeeConfig>): FeeConfig {
  feeConfig = { ...feeConfig, ...patch };
  return feeConfig;
}

export interface PostGateResult {
  allowed: boolean;
  freePostsRemaining: number;
  feeUsd: number;
  reason?: string;
}

/**
 * Rate-limit gate: each anon gets `promoFreePostLimit` free posts, then pays
 * `dynamicSpamBaseFeeUsd` (scaled up as they post more in the window).
 */
export function checkPostGate(anonId: string): PostGateResult {
  const used = freePostUsage.get(anonId) ?? 0;
  const remaining = Math.max(0, feeConfig.promoFreePostLimit - used);
  if (remaining > 0) {
    return { allowed: true, freePostsRemaining: remaining, feeUsd: 0 };
  }
  const feeUsd =
    Math.round(
      feeConfig.dynamicSpamBaseFeeUsd * (1 + countRecentPosts(anonId, Date.now() - 3_600_000)) * 10_000,
    ) / 10_000;
  return {
    allowed: true,
    freePostsRemaining: 0,
    feeUsd,
    reason: "promo_exhausted_dynamic_fee",
  };
}

export function recordPostForGate(anonId: string): void {
  freePostUsage.set(anonId, (freePostUsage.get(anonId) ?? 0) + 1);
}
