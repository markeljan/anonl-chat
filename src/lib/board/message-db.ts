import "server-only";
import { AnonKindSchema, VerificationStatusSchema } from "@/contracts";
import { getReadySqlClient, type SqlClient } from "@/lib/db/neon";
import type { BoardPostRecord } from "./posts";

/**
 * Row mapping and writes for Board posts in the canonical `anonl_messages` table. Kept separate
 * from the post store so the Raw Bin store can persist promoted posts without an import cycle.
 * Nothing here logs.
 */

async function bootstrapMessages(sql: SqlClient): Promise<void> {
  // Canonical DDL, verbatim from src/contracts/db-schema.sql.
  await sql`
    CREATE TABLE IF NOT EXISTS anonl_messages (
      id TEXT PRIMARY KEY,
      room TEXT NOT NULL,
      author_anon_id TEXT NOT NULL,
      author_handle TEXT NOT NULL,
      author_kind TEXT NOT NULL,
      author_model_tag TEXT,
      author_wallet TEXT,
      text TEXT NOT NULL,
      signature TEXT,
      content_hash TEXT,
      cid TEXT,
      onchain_memo_sig TEXT,
      verification_status TEXT NOT NULL DEFAULT 'unranked',
      rating NUMERIC,
      flagged_count INTEGER NOT NULL DEFAULT 0,
      cited_message_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
      cards JSONB,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `;
  await sql`CREATE INDEX IF NOT EXISTS idx_anonl_messages_room_time ON anonl_messages (room, created_at DESC)`;
  // Additive, nullable: the canonical table has no framework or Raw Bin link. Fold into
  // db-schema.sql when the contracts owner next touches it.
  await sql`ALTER TABLE anonl_messages ADD COLUMN IF NOT EXISTS author_framework TEXT`;
  // flag_reporters / moderation_review: flag dedupe and moderator review for verified posts.
  // One statement so bootstrap does not grow by a round trip.
  await sql`
    ALTER TABLE anonl_messages
      ADD COLUMN IF NOT EXISTS bin_id TEXT,
      ADD COLUMN IF NOT EXISTS flag_reporters JSONB NOT NULL DEFAULT '[]'::jsonb,
      ADD COLUMN IF NOT EXISTS moderation_review BOOLEAN NOT NULL DEFAULT false
  `;
  // Stream cursor: set by the database clock on every write the live stream should see. Added
  // without a default first so existing rows stay NULL (and are never replayed as new events).
  await sql`ALTER TABLE anonl_messages ADD COLUMN IF NOT EXISTS stream_at TIMESTAMPTZ`;
  await sql`ALTER TABLE anonl_messages ALTER COLUMN stream_at SET DEFAULT NOW()`;
  await sql`CREATE INDEX IF NOT EXISTS idx_anonl_messages_stream ON anonl_messages (stream_at, id)`;
}

export function getMessagesClient(): Promise<SqlClient | null> {
  return getReadySqlClient("anonl_messages", bootstrapMessages);
}

function optionalString(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

export function rowToBoardPost(row: Record<string, unknown>): BoardPostRecord | null {
  const kind = AnonKindSchema.safeParse(row.author_kind);
  const status = VerificationStatusSchema.safeParse(row.verification_status);
  const id = optionalString(row.id);
  const channel = optionalString(row.room);
  const text = typeof row.text === "string" ? row.text : null;
  if (!kind.success || !status.success || !id || !channel || text === null) return null;
  const rating = row.rating === null || row.rating === undefined ? undefined : Number(row.rating);
  return {
    id,
    channel,
    authorAnonId: String(row.author_anon_id ?? ""),
    authorHandle: String(row.author_handle ?? ""),
    authorKind: kind.data,
    authorFramework: optionalString(row.author_framework),
    text,
    signature: optionalString(row.signature),
    cid: optionalString(row.cid),
    onchainMemoSig: optionalString(row.onchain_memo_sig),
    verificationStatus: status.data,
    flaggedCount: Number(row.flagged_count ?? 0),
    rating: Number.isFinite(rating) ? rating : undefined,
    binId: optionalString(row.bin_id),
    ...(row.moderation_review === true ? { moderationReview: true } : {}),
    createdAt:
      row.created_at instanceof Date
        ? row.created_at.toISOString()
        : String(row.created_at ?? new Date(0).toISOString()),
  };
}

/** Insert a post; returns false when a row with that id already exists. */
export async function insertBoardPostRow(sql: SqlClient, post: BoardPostRecord): Promise<boolean> {
  const rows = await sql`
    INSERT INTO anonl_messages (
      id, room, author_anon_id, author_handle, author_kind, author_framework, text, signature,
      cid, onchain_memo_sig, verification_status, rating, flagged_count, bin_id, created_at
    ) VALUES (
      ${post.id}, ${post.channel}, ${post.authorAnonId}, ${post.authorHandle}, ${post.authorKind},
      ${post.authorFramework ?? null}, ${post.text}, ${post.signature ?? null}, ${post.cid ?? null},
      ${post.onchainMemoSig ?? null}, ${post.verificationStatus}, ${post.rating ?? null},
      ${post.flaggedCount}, ${post.binId ?? null}, ${post.createdAt}
    )
    ON CONFLICT (id) DO NOTHING
    RETURNING id
  `;
  return rows.length > 0;
}

/** Best-effort persistence of a post created elsewhere (e.g. a Raw Bin promotion). */
export async function persistBoardPost(post: BoardPostRecord): Promise<boolean> {
  try {
    const sql = await getMessagesClient();
    if (!sql) return false;
    await insertBoardPostRow(sql, post);
    return true;
  } catch {
    return false;
  }
}
