import "server-only";
import type { BoardStreamEvent } from "@/contracts";
import { getRawBinClient, rowToRawBinItem } from "@/lib/bin/store";
import { binDropEvent, binVerifiedEvent } from "@/lib/bin/vault";
import { getValidDatabaseUrl } from "@/lib/db/neon";
import {
  publishBoardEvent,
  recentBoardEvents,
  subscribeBoardEvents,
  type BoardEventInput,
} from "./event-bus";
import { getMessagesClient, rowToBoardPost } from "./message-db";
import { postEvent } from "./posts";

/**
 * Cross-isolate Board stream. Each serverless isolate has its own in-process event bus, so a
 * viewer only saw events raised on the isolate serving its SSE connection. While at least one
 * viewer is connected and DATABASE_URL is set, ONE poller per isolate reads rows newer than its
 * cursor from `anonl_messages` and `anonl_raw_bin` (indexed on `stream_at, id`, a database-clock
 * column set on every streamed write) and republishes them on the local bus as the same event
 * shapes, with the same ids, that the originating isolate emitted. Events already delivered
 * locally are skipped by id. Source-health and rotation ticks stay per-isolate.
 *
 * A database error never touches the local bus: the poller backs off and retries. Nothing here
 * logs.
 */

export const POLL_INTERVAL_MS = 3_000;
/** Re-read this far behind the cursor so rows whose transaction committed late are not skipped. */
export const LOOKBACK_MS = 10_000;
export const MAX_BACKOFF_MS = 60_000;
const BATCH_LIMIT = 200;
const SEEN_CAPACITY = 5_000;

export interface StreamScheduler {
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
  now(): number;
}

const realScheduler: StreamScheduler = {
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
  now: () => Date.now(),
};

let scheduler: StreamScheduler = realScheduler;
let viewers = 0;
let active = false;
let timer: unknown;
let failures = 0;
let lastDelay = 0;
let cursor = { messages: 0, bins: 0 };
let unsubscribe: (() => void) | null = null;
const seen = new Set<string>();

function remember(id: string): void {
  if (seen.has(id)) return;
  seen.add(id);
  if (seen.size > SEEN_CAPACITY) {
    const oldest = seen.values().next().value;
    if (oldest !== undefined) seen.delete(oldest);
  }
}

function toMs(value: unknown): number {
  if (value instanceof Date) return value.getTime();
  const ms = Date.parse(String(value ?? ""));
  return Number.isFinite(ms) ? ms : 0;
}

/**
 * Read stream rows written after `since` (ms, database clock) and map them to Board events.
 * Shared by the poller and by per-connection reconnect catch-up. Throws on database errors.
 */
export async function fetchStreamEvents(since: { messages: number; bins: number }): Promise<{
  events: BoardEventInput[];
  maxStreamAt: { messages: number; bins: number };
}> {
  const events: BoardEventInput[] = [];
  const maxStreamAt = { ...since };

  const messagesSql = await getMessagesClient();
  if (messagesSql) {
    const rows = await messagesSql`
      SELECT
        id, room, author_anon_id, author_handle, author_kind, author_framework, text, signature,
        cid, onchain_memo_sig, verification_status, rating, flagged_count, bin_id, created_at,
        stream_at
      FROM anonl_messages
      WHERE stream_at > ${new Date(since.messages).toISOString()}
      ORDER BY stream_at, id
      LIMIT ${BATCH_LIMIT}
    `;
    for (const row of rows) {
      maxStreamAt.messages = Math.max(maxStreamAt.messages, toMs(row.stream_at));
      const post = rowToBoardPost(row);
      if (post) events.push(postEvent(post));
    }
  }

  const binsSql = await getRawBinClient();
  if (binsSql) {
    const sinceIso = new Date(since.bins).toISOString();
    const rows = await binsSql`
      SELECT
        id, author_anon_id, author_handle, author_wallet, title, content_type, storage_kind,
        cid, arweave_url, encrypted_ciphertext, iv, auth_tag, key_fingerprint, preview_summary,
        asset_tags, unlock_price_usd, status, average_rating, verifications, promoted_message_id,
        prompt_injection_risk, injection_matches, created_at, stream_at
      FROM anonl_raw_bin
      WHERE stream_at > ${sinceIso}
      ORDER BY stream_at, id
      LIMIT ${BATCH_LIMIT}
    `;
    for (const row of rows) {
      maxStreamAt.bins = Math.max(maxStreamAt.bins, toMs(row.stream_at));
      const item = rowToRawBinItem(row);
      if (!item) continue;
      // A row resurfaces when a verdict is appended; only report the drop itself if it is new.
      if (item.createdAt >= sinceIso) events.push(binDropEvent(item));
      for (const verdict of item.verifications) {
        if (verdict.createdAt >= sinceIso) events.push(binVerifiedEvent(item, verdict));
      }
    }
  }

  events.sort((a, b) => String(a.timestamp).localeCompare(String(b.timestamp)));
  return { events, maxStreamAt };
}

/** One poll: republish unseen rows on the local bus and advance the cursor. Throws on DB error. */
export async function pollStreamOnce(): Promise<BoardStreamEvent[]> {
  const since = { messages: cursor.messages - LOOKBACK_MS, bins: cursor.bins - LOOKBACK_MS };
  const { events, maxStreamAt } = await fetchStreamEvents(since);
  cursor = {
    messages: Math.max(cursor.messages, maxStreamAt.messages),
    bins: Math.max(cursor.bins, maxStreamAt.bins),
  };
  const published: BoardStreamEvent[] = [];
  for (const event of events) {
    if (!event.id || seen.has(event.id)) continue;
    remember(event.id);
    published.push(publishBoardEvent(event));
  }
  return published;
}

function schedule(ms: number): void {
  lastDelay = ms;
  timer = scheduler.setTimeout(() => void tick(), ms);
}

async function tick(): Promise<void> {
  if (!active) return;
  try {
    await pollStreamOnce();
    failures = 0;
  } catch {
    failures += 1;
  }
  if (!active) return;
  schedule(failures === 0 ? POLL_INTERVAL_MS : Math.min(POLL_INTERVAL_MS * 2 ** failures, MAX_BACKOFF_MS));
}

function start(): void {
  if (active || !getValidDatabaseUrl()) return;
  active = true;
  failures = 0;
  const now = scheduler.now();
  cursor = { messages: now, bins: now };
  for (const event of recentBoardEvents(500)) remember(event.id);
  unsubscribe = subscribeBoardEvents((event) => remember(event.id));
  schedule(POLL_INTERVAL_MS);
}

function stop(): void {
  active = false;
  if (timer !== undefined) scheduler.clearTimeout(timer);
  timer = undefined;
  unsubscribe?.();
  unsubscribe = null;
  seen.clear();
}

/**
 * Register a stream viewer. The first viewer starts the isolate's poller (only when a database is
 * configured); the returned release is idempotent and the last release stops it.
 */
export function acquireStreamPoller(): () => void {
  viewers += 1;
  if (viewers === 1) start();
  let released = false;
  return () => {
    if (released) return;
    released = true;
    viewers = Math.max(0, viewers - 1);
    if (viewers === 0) stop();
  };
}

export function streamPollerStateForTests() {
  return { viewers, active, failures, lastDelay, cursor: { ...cursor }, scheduled: timer !== undefined };
}

/** Test seam: inject a fake scheduler (null restores real timers). Stops any running poller. */
export function setStreamSchedulerForTests(next: StreamScheduler | null): void {
  stop();
  viewers = 0;
  scheduler = next ?? realScheduler;
}
