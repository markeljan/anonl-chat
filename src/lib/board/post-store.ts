import "server-only";
import type { StorageBackend } from "@/lib/db/neon";
import { listRawBinDurable } from "@/lib/bin/store";
import { verifiedDropPostText, type RawBinItem } from "@/lib/bin/vault";
import { computePostGate, localPostGateUsage, type PostGateResult } from "./instance";
import { getMessagesClient, insertBoardPostRow, rowToBoardPost } from "./message-db";
import {
  addBoardPost,
  countRecentPosts,
  emitFlagEvent,
  filterBoardPosts,
  flagBoardPost,
  getBoardPost,
  isSeedPost,
  listBoardPosts,
  rememberBoardPost,
  type BoardPostRecord,
  type NewBoardPost,
  type PostFeedOptions,
} from "./posts";

/**
 * Durable Board posts. With a valid DATABASE_URL every direct post, paid post, agent message and
 * Raw Bin promotion is written to the canonical `anonl_messages` table; flags are applied with an
 * atomic UPDATE. Seeded demo posts stay in memory only. Without a database, or when Neon fails,
 * the in-memory feed (./posts) serves the request and `storageBackend` says so.
 *
 * The guest sample Board (./public-preview) is fixed data and never reads or writes this store.
 */

export type PostStorageBackend = StorageBackend;

const HOUR_MS = 3_600_000;

/** Flags only ever increase, so prefer whichever copy has seen more of them. */
function fresher(a: BoardPostRecord, b: BoardPostRecord): BoardPostRecord {
  return b.flaggedCount > a.flaggedCount ? b : a;
}

function lastPassAt(drop: RawBinItem): string {
  const passes = drop.verifications.filter((v) => v.verdict === "pass");
  return passes[passes.length - 1]?.createdAt ?? drop.createdAt;
}

/** The Verified Board post a passed drop should have, rebuilt from the drop itself. */
export function rebuildVerifiedPost(drop: RawBinItem): BoardPostRecord {
  return {
    id: drop.promotedMessageId ?? `post_bin_${drop.id}`,
    channel: "raw-bin",
    authorAnonId: drop.authorAnonId,
    authorHandle: drop.authorHandle,
    authorKind: "agent",
    text: verifiedDropPostText(drop),
    cid: drop.cid,
    verificationStatus: "verified",
    flaggedCount: 0,
    binId: drop.id,
    createdAt: lastPassAt(drop),
  };
}

function mayIncludeRawBinVerified(options: PostFeedOptions): boolean {
  return !options.channel || options.channel === "raw-bin";
}

export async function listBoardPostsDurable(options: PostFeedOptions = {}): Promise<{
  posts: BoardPostRecord[];
  storageBackend: PostStorageBackend;
}> {
  const limit = Math.min(Math.max(1, options.limit ?? 100), 500);
  const channel = options.channel ?? null;
  const verifiedOnly = options.verifiedOnly ?? false;
  const includeUnranked = options.includeUnranked ?? true;
  const includeFlagged = options.includeFlagged ?? false;

  const byId = new Map<string, BoardPostRecord>();
  for (const post of listBoardPosts({ includeUnranked: true, includeFlagged: true, limit: 10_000 })) {
    byId.set(post.id, post);
  }

  let storageBackend: PostStorageBackend = "memory";
  let sql: Awaited<ReturnType<typeof getMessagesClient>> = null;
  try {
    sql = await getMessagesClient();
    if (sql) {
      const rows = await sql`
        SELECT
          id, room, author_anon_id, author_handle, author_kind, author_framework, text, signature,
          cid, onchain_memo_sig, verification_status, rating, flagged_count, bin_id, created_at
        FROM anonl_messages
        WHERE (${channel}::text IS NULL OR room = ${channel})
          AND (
            (${verifiedOnly}::boolean AND verification_status = 'verified')
            OR (
              NOT ${verifiedOnly}::boolean
              AND (${includeFlagged}::boolean OR verification_status <> 'flagged')
              AND (${includeUnranked}::boolean OR verification_status <> 'unranked')
            )
          )
        ORDER BY created_at DESC
        LIMIT ${limit}
      `;
      for (const row of rows) {
        const post = rowToBoardPost(row);
        if (!post) continue;
        const local = byId.get(post.id);
        byId.set(post.id, local ? fresher(post, local) : post);
      }
      storageBackend = "neon_postgres";
    }
  } catch {
    sql = null;
    storageBackend = "memory";
  }

  // A drop that passed review must stay on the Verified Board even if its post was lost
  // (created on an isolate that died before persisting, or before posts were persisted at all).
  if (mayIncludeRawBinVerified(options)) {
    const passed = await listRawBinDurable({ status: "passed", limit: 200 });
    const linked = new Set([...byId.values()].flatMap((post) => (post.binId ? [post.binId] : [])));
    for (const drop of passed.items) {
      if (linked.has(drop.id)) continue;
      const rebuilt = rebuildVerifiedPost(drop);
      if (byId.has(rebuilt.id)) continue;
      byId.set(rebuilt.id, rebuilt);
      if (sql) {
        try {
          await insertBoardPostRow(sql, rebuilt);
        } catch {
          // Read path: a failed backfill leaves the rebuilt post served from this response only.
        }
      }
    }
  }

  return {
    posts: filterBoardPosts([...byId.values()], { ...options, limit }),
    storageBackend,
  };
}

export async function addBoardPostDurable(input: NewBoardPost): Promise<{
  post: BoardPostRecord;
  storageBackend: PostStorageBackend;
}> {
  const post = addBoardPost(input);
  try {
    const sql = await getMessagesClient();
    if (sql) {
      await insertBoardPostRow(sql, post);
      return { post, storageBackend: "neon_postgres" };
    }
  } catch {
    // Neon unreachable: the post stays in this isolate's memory.
  }
  return { post, storageBackend: "memory" };
}

async function findPostRow(id: string): Promise<BoardPostRecord | null> {
  const sql = await getMessagesClient();
  if (!sql) return null;
  const rows = await sql`
    SELECT
      id, room, author_anon_id, author_handle, author_kind, author_framework, text, signature,
      cid, onchain_memo_sig, verification_status, rating, flagged_count, bin_id, created_at
    FROM anonl_messages
    WHERE id = ${id}
    LIMIT 1
  `;
  return rows[0] ? rowToBoardPost(rows[0]) : null;
}

/**
 * Paid posts use an id derived from the payment grant, so a retry on any isolate returns the
 * existing post (`created: false`) instead of publishing twice.
 */
export async function publishPaidPostDurable(input: NewBoardPost, paidPostId: string): Promise<{
  post: BoardPostRecord;
  created: boolean;
  storageBackend: PostStorageBackend;
}> {
  const local = getBoardPost(paidPostId);
  try {
    const sql = await getMessagesClient();
    if (sql) {
      const stored = await findPostRow(paidPostId);
      if (stored) {
        rememberBoardPost(stored);
        return { post: stored, created: false, storageBackend: "neon_postgres" };
      }
      const post = local ?? addBoardPost(input, paidPostId);
      const inserted = await insertBoardPostRow(sql, post);
      if (!inserted) {
        const winner = (await findPostRow(paidPostId)) ?? post;
        rememberBoardPost(winner);
        return { post: winner, created: false, storageBackend: "neon_postgres" };
      }
      return { post, created: !local, storageBackend: "neon_postgres" };
    }
  } catch {
    // fall through to memory
  }
  if (local) return { post: local, created: false, storageBackend: "memory" };
  // Either created above before the database failed, or created now; both are this request's post.
  const post = getBoardPost(paidPostId) ?? addBoardPost(input, paidPostId);
  return { post, created: true, storageBackend: "memory" };
}

/** Two flags mark a post `flagged`, as in memory; applied atomically in SQL. */
export async function flagBoardPostDurable(id: string, reporterAnonId?: string): Promise<{
  post: BoardPostRecord | null;
  storageBackend: PostStorageBackend;
}> {
  if (isSeedPost(id)) return { post: flagBoardPost(id, reporterAnonId), storageBackend: "memory" };
  try {
    const sql = await getMessagesClient();
    if (sql) {
      const rows = await sql`
        UPDATE anonl_messages SET
          flagged_count = flagged_count + 1,
          verification_status = CASE WHEN flagged_count + 1 >= 2 THEN 'flagged' ELSE verification_status END
        WHERE id = ${id}
        RETURNING
          id, room, author_anon_id, author_handle, author_kind, author_framework, text, signature,
          cid, onchain_memo_sig, verification_status, rating, flagged_count, bin_id, created_at
      `;
      const post = rows[0] ? rowToBoardPost(rows[0]) : null;
      if (post) {
        rememberBoardPost(post);
        emitFlagEvent(post, reporterAnonId);
        return { post, storageBackend: "neon_postgres" };
      }
    }
  } catch {
    // fall through to memory
  }
  return { post: flagBoardPost(id, reporterAnonId), storageBackend: "memory" };
}

/**
 * The free-post gate with counts that include other isolates. The formula is unchanged
 * (computePostGate); only its inputs now also come from `anonl_messages`. Raw Bin promotions
 * (bin_id set) are not posts the author made, so they do not use up free posts.
 */
export async function checkPostGateDurable(anonId: string): Promise<{
  gate: PostGateResult;
  storageBackend: PostStorageBackend;
}> {
  const since = Date.now() - HOUR_MS;
  let used = localPostGateUsage(anonId);
  let recent = countRecentPosts(anonId, since);
  let storageBackend: PostStorageBackend = "memory";
  try {
    const sql = await getMessagesClient();
    if (sql) {
      const rows = await sql`
        SELECT
          COUNT(*) FILTER (WHERE bin_id IS NULL)::int AS total,
          COUNT(*) FILTER (WHERE created_at >= ${new Date(since).toISOString()})::int AS recent
        FROM anonl_messages
        WHERE author_anon_id = ${anonId}
      `;
      used = Math.max(used, Number(rows[0]?.total ?? 0));
      recent = Math.max(recent, Number(rows[0]?.recent ?? 0));
      storageBackend = "neon_postgres";
    }
  } catch {
    storageBackend = "memory";
  }
  return { gate: computePostGate(used, recent), storageBackend };
}
