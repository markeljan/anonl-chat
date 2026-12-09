import "server-only";
import {
  BinVerificationVerdictSchema,
  PromptInjectionRiskSchema,
  RawBinSubmissionSchema,
} from "@/contracts";
import { getReadySqlClient, type SqlClient, type StorageBackend } from "@/lib/db/neon";
import { persistBoardPost } from "@/lib/board/message-db";
import { getBoardPost } from "@/lib/board/posts";
import { SAMPLE_BIN_CARD } from "./sample-card";
import {
  getRawBin,
  listRawBin,
  rememberRawBin,
  submitRawBin,
  verifyRawBin,
  type RawBinItem,
  type SubmitRawBinInput,
  type VerifyInput,
} from "./vault";

/**
 * Durable Raw Bin. With a valid DATABASE_URL every drop and every verification verdict is written
 * to the canonical `anonl_raw_bin` table, so the encrypt → quarantine → peer-verify → promote loop
 * survives cold starts and works across isolates. Without it, or when Neon fails, the in-memory
 * vault (./vault) serves the request and `storageBackend` says so.
 *
 * Only ciphertext + AES-256-GCM parameters (iv, auth tag, key fingerprint) are written. The
 * plaintext payload never reaches SQL. Nothing here logs.
 */

export type BinStorageBackend = StorageBackend;

async function bootstrapRawBin(sql: SqlClient): Promise<void> {
  // Canonical DDL, verbatim from src/contracts/db-schema.sql.
  await sql`
    CREATE TABLE IF NOT EXISTS anonl_raw_bin (
      id TEXT PRIMARY KEY,
      author_anon_id TEXT NOT NULL,
      author_handle TEXT NOT NULL,
      author_wallet TEXT,
      title TEXT NOT NULL,
      content_type TEXT NOT NULL,
      storage_kind TEXT NOT NULL,
      cid TEXT NOT NULL,
      arweave_url TEXT,
      encrypted_ciphertext TEXT NOT NULL,
      iv TEXT NOT NULL,
      auth_tag TEXT NOT NULL,
      key_fingerprint TEXT NOT NULL,
      preview_summary TEXT NOT NULL,
      asset_tags JSONB NOT NULL DEFAULT '[]'::jsonb,
      unlock_price_usd NUMERIC NOT NULL DEFAULT 0.01,
      status TEXT NOT NULL DEFAULT 'quarantined',
      average_rating NUMERIC NOT NULL DEFAULT 0,
      verifications JSONB NOT NULL DEFAULT '[]'::jsonb,
      promoted_message_id TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `;
  // Additive, nullable: the canonical table has no column for the submit-time prompt-injection
  // scan. Fold into db-schema.sql when the contracts owner next touches it.
  await sql`ALTER TABLE anonl_raw_bin ADD COLUMN IF NOT EXISTS prompt_injection_risk TEXT`;
  await sql`ALTER TABLE anonl_raw_bin
    ADD COLUMN IF NOT EXISTS injection_matches JSONB NOT NULL DEFAULT '[]'::jsonb,
    ADD COLUMN IF NOT EXISTS anchor_signature TEXT`;
  // Stream cursor: set by the database clock on every write the live stream should see. Added
  // without a default first so existing rows stay NULL (and are never replayed as new events).
  await sql`ALTER TABLE anonl_raw_bin ADD COLUMN IF NOT EXISTS stream_at TIMESTAMPTZ`;
  await sql`ALTER TABLE anonl_raw_bin ALTER COLUMN stream_at SET DEFAULT NOW()`;
  await sql`CREATE INDEX IF NOT EXISTS idx_anonl_raw_bin_stream ON anonl_raw_bin (stream_at, id)`;
}

function getReadyClient(): Promise<SqlClient | null> {
  return getReadySqlClient("anonl_raw_bin", bootstrapRawBin);
}

/** Ready client for read-only consumers such as the cross-isolate stream poller. */
export function getRawBinClient(): Promise<SqlClient | null> {
  return getReadyClient();
}

function jsonArray(value: unknown): unknown[] {
  if (Array.isArray(value)) return value;
  if (typeof value === "string") {
    try {
      const parsed: unknown = JSON.parse(value);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}

function optionalString(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

export function rowToRawBinItem(row: Record<string, unknown>): RawBinItem | null {
  const verifications = jsonArray(row.verifications)
    .map((entry) => BinVerificationVerdictSchema.safeParse(entry))
    .flatMap((parsed) => (parsed.success ? [parsed.data] : []));
  const base = RawBinSubmissionSchema.safeParse({
    id: String(row.id ?? ""),
    authorAnonId: String(row.author_anon_id ?? ""),
    authorHandle: String(row.author_handle ?? ""),
    authorWallet: optionalString(row.author_wallet),
    room: "raw-bin",
    title: String(row.title ?? ""),
    contentType: row.content_type,
    storageKind: row.storage_kind,
    cid: String(row.cid ?? ""),
    arweaveUrl: optionalString(row.arweave_url),
    encryptedCiphertext: String(row.encrypted_ciphertext ?? ""),
    iv: String(row.iv ?? ""),
    authTag: String(row.auth_tag ?? ""),
    keyFingerprint: String(row.key_fingerprint ?? ""),
    previewSummary: String(row.preview_summary ?? ""),
    assetTags: jsonArray(row.asset_tags).map(String),
    unlockPriceUsd: Number(row.unlock_price_usd ?? 0.01),
    status: row.status ?? "quarantined",
    averageRating: Number(row.average_rating ?? 0),
    verifications,
    promotedMessageId: optionalString(row.promoted_message_id),
    createdAt:
      row.created_at instanceof Date
        ? row.created_at.toISOString()
        : String(row.created_at ?? new Date(0).toISOString()),
  });
  if (!base.success) return null;
  const risk = PromptInjectionRiskSchema.safeParse(row.prompt_injection_risk);
  return {
    ...base.data,
    // Rows written before the scan column existed carry no stored result; report the most
    // conservative value rather than claiming they were clean.
    promptInjectionRisk: risk.success ? risk.data : "high",
    injectionMatches: jsonArray(row.injection_matches).map(String),
    ciphertext: base.data.encryptedCiphertext,
    anchorSignature: optionalString(row.anchor_signature),
  };
}

/** Insert one drop. Bound values are ciphertext, GCM params and public metadata only. */
async function insertRow(sql: SqlClient, item: RawBinItem): Promise<void> {
  await sql`
    INSERT INTO anonl_raw_bin (
      id, author_anon_id, author_handle, author_wallet, title, content_type, storage_kind,
      cid, arweave_url, encrypted_ciphertext, iv, auth_tag, key_fingerprint, preview_summary,
      asset_tags, unlock_price_usd, status, average_rating, verifications, promoted_message_id,
      prompt_injection_risk, injection_matches, created_at
    ) VALUES (
      ${item.id}, ${item.authorAnonId}, ${item.authorHandle}, ${item.authorWallet ?? null},
      ${item.title}, ${item.contentType}, ${item.storageKind}, ${item.cid},
      ${item.arweaveUrl ?? null}, ${item.encryptedCiphertext}, ${item.iv}, ${item.authTag},
      ${item.keyFingerprint}, ${item.previewSummary}, ${JSON.stringify(item.assetTags)}::jsonb,
      ${item.unlockPriceUsd}, ${item.status}, ${item.averageRating},
      ${JSON.stringify(item.verifications)}::jsonb, ${item.promotedMessageId ?? null},
      ${item.promptInjectionRisk}, ${JSON.stringify(item.injectionMatches)}::jsonb, ${item.createdAt}
    )
  `;
}

/** Encrypt, scan and quarantine a drop, then persist it. Validation errors propagate. */
export async function submitRawBinDurable(input: SubmitRawBinInput): Promise<{
  item: RawBinItem;
  storageBackend: BinStorageBackend;
}> {
  const item = submitRawBin(input);
  try {
    const sql = await getReadyClient();
    if (sql) {
      await insertRow(sql, item);
      return { item, storageBackend: "neon_postgres" };
    }
  } catch {
    // Neon unreachable: the drop stays in this isolate's memory.
  }
  return { item, storageBackend: "memory" };
}

/** Prefer whichever copy has seen more verdicts; verdicts only ever append. */
function fresher(a: RawBinItem, b: RawBinItem): RawBinItem {
  const item = b.verifications.length > a.verifications.length ? b : a;
  const anchorSignature = a.anchorSignature ?? b.anchorSignature;
  return anchorSignature && item.anchorSignature !== anchorSignature ? { ...item, anchorSignature } : item;
}

async function cacheStoredItem(stored: RawBinItem) {
  // A cached drop can receive a verified receipt during a database outage. Reconcile it with
  // Postgres's first-writer-wins value before reporting the receipt as durable.
  const cachedSignature = getRawBin(stored.id)?.anchorSignature;
  if (!stored.anchorSignature && cachedSignature) {
    const saved = await recordVerifiedBinAnchor(stored.id, cachedSignature, "neon_postgres");
    if (!saved) throw new Error("anchor storage unavailable");
    stored.anchorSignature = saved;
  }
  const local = getRawBin(stored.id);
  const item = local ? fresher(stored, local) : stored;
  rememberRawBin(item);
  return item;
}

export async function listRawBinDurable(options: { status?: string; limit?: number } = {}): Promise<{
  items: RawBinItem[];
  storageBackend: BinStorageBackend;
}> {
  const limit = Math.min(Math.max(1, options.limit ?? 50), 200);
  const status = options.status ?? null;
  const byId = new Map<string, RawBinItem>();
  let storageBackend: BinStorageBackend = "memory";
  try {
    const sql = await getReadyClient();
    if (sql) {
      const rows = await sql`
        SELECT
          id, author_anon_id, author_handle, author_wallet, title, content_type, storage_kind,
          cid, arweave_url, encrypted_ciphertext, iv, auth_tag, key_fingerprint, preview_summary,
          asset_tags, unlock_price_usd, status, average_rating, verifications, promoted_message_id,
          prompt_injection_risk, injection_matches, created_at, anchor_signature
        FROM anonl_raw_bin
        WHERE (${status}::text IS NULL OR status = ${status})
        ORDER BY created_at DESC
        LIMIT ${limit}
      `;
      for (const row of rows) {
        const item = rowToRawBinItem(row);
        if (item) byId.set(item.id, item);
      }
      storageBackend = "neon_postgres";
    }
  } catch {
    storageBackend = "memory";
  }
  for (const local of listRawBin({ status: options.status, limit })) {
    const stored = byId.get(local.id);
    if (local.anchorSignature && !stored?.anchorSignature) storageBackend = "memory";
    byId.set(local.id, stored ? fresher(stored, local) : local);
  }
  const items = [...byId.values()]
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, limit);
  return { items, storageBackend };
}

/**
 * Load one drop, preferring the database (another isolate may have verified it), and cache it in
 * memory so the existing sync unlock/verify code paths operate on the fresh copy.
 */
export async function getRawBinDurable(id: string): Promise<{
  item: RawBinItem | undefined;
  storageBackend: BinStorageBackend;
}> {
  // The saved sample card is deterministic and never persisted.
  if (id === SAMPLE_BIN_CARD.submissionId) return { item: getRawBin(id), storageBackend: "memory" };
  try {
    const sql = await getReadyClient();
    if (sql) {
      const rows = await sql`
        SELECT
          id, author_anon_id, author_handle, author_wallet, title, content_type, storage_kind,
          cid, arweave_url, encrypted_ciphertext, iv, auth_tag, key_fingerprint, preview_summary,
          asset_tags, unlock_price_usd, status, average_rating, verifications, promoted_message_id,
          prompt_injection_risk, injection_matches, created_at, anchor_signature
        FROM anonl_raw_bin
        WHERE id = ${id}
        LIMIT 1
      `;
      const stored = rows[0] ? rowToRawBinItem(rows[0]) : null;
      if (stored) {
        const item = await cacheStoredItem(stored);
        return { item, storageBackend: "neon_postgres" };
      }
      const local = getRawBin(id);
      return { item: local, storageBackend: local ? "memory" : "neon_postgres" };
    }
  } catch {
    // fall through to memory
  }
  return { item: getRawBin(id), storageBackend: "memory" };
}

/**
 * Record a peer verdict. Promotion to the Verified Board happens only on `pass`, exactly as in
 * the in-memory vault. The verdict is appended atomically in SQL so concurrent verdicts from
 * different isolates are not lost.
 */
export async function verifyRawBinDurable(id: string, input: VerifyInput): Promise<{
  item: RawBinItem;
  storageBackend: BinStorageBackend;
}> {
  const loaded = await getRawBinDurable(id);
  if (!loaded.item) throw new Error("bin not found");
  const item = verifyRawBin(id, input);
  // A pass creates a Verified Board post; persist it so it survives a cold start. If this fails,
  // the post store rebuilds it from the passed drop on read.
  const promoted = input.verdict === "pass" && item.promotedMessageId ? getBoardPost(item.promotedMessageId) : undefined;
  if (promoted) await persistBoardPost(promoted);
  if (loaded.storageBackend !== "neon_postgres") return { item, storageBackend: "memory" };
  const verdict = item.verifications[item.verifications.length - 1];
  try {
    const sql = await getReadyClient();
    if (sql && verdict) {
      const rows = await sql`
        UPDATE anonl_raw_bin SET
          verifications = verifications || ${JSON.stringify([verdict])}::jsonb,
          average_rating = (
            SELECT ROUND(AVG((v->>'rating')::numeric), 2)
            FROM jsonb_array_elements(verifications || ${JSON.stringify([verdict])}::jsonb) AS v
          ),
          status = ${item.status},
          promoted_message_id = COALESCE(promoted_message_id, ${item.promotedMessageId ?? null}),
          stream_at = NOW()
        WHERE id = ${id}
        RETURNING
          id, author_anon_id, author_handle, author_wallet, title, content_type, storage_kind,
          cid, arweave_url, encrypted_ciphertext, iv, auth_tag, key_fingerprint, preview_summary,
          asset_tags, unlock_price_usd, status, average_rating, verifications, promoted_message_id,
          prompt_injection_risk, injection_matches, created_at, anchor_signature
      `;
      const stored = rows[0] ? rowToRawBinItem(rows[0]) : null;
      if (stored) {
        return { item: await cacheStoredItem(stored), storageBackend: "neon_postgres" };
      }
    }
  } catch {
    // The verdict is applied in memory; the database copy is stale until the next write.
  }
  return { item, storageBackend: "memory" };
}

/** Persist the first RPC-verified receipt. An idempotent retry returns the original signature. */
export async function recordVerifiedBinAnchor(id: string, signature: string, storageBackend: BinStorageBackend) {
  if (storageBackend === "neon_postgres") {
    const sql = await getReadyClient();
    if (!sql) throw new Error("anchor storage unavailable");
    const rows = await sql`
      UPDATE anonl_raw_bin SET anchor_signature = COALESCE(anchor_signature, ${signature})
      WHERE id = ${id}
      RETURNING anchor_signature
    `;
    const stored = optionalString(rows[0]?.anchor_signature);
    const local = getRawBin(id);
    if (stored && local) local.anchorSignature = stored;
    return stored;
  }
  const item = getRawBin(id);
  if (!item) return undefined;
  item.anchorSignature ??= signature;
  return item.anchorSignature;
}
