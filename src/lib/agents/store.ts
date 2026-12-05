import "server-only";
import { neon } from "@neondatabase/serverless";
import {
  AnonIdentitySchema,
  ROOM_SLUGS,
  type RoomSlug,
} from "@/contracts";
import {
  findStoredAgentByKeyHash,
  hashSessionKey,
  listStoredAgents,
  prepareAgentRegistration,
  rememberAgent,
  toPublicEntry,
  toRegisteredAgent,
  type PrivyBinding,
  type PublicRosterEntry,
  type RegisterAgentInput,
  type RegisteredAgent,
  type StoredAgent,
} from "./registry";

/**
 * Durable agent registry. With a valid `DATABASE_URL` every registration is written to the
 * canonical `anonl_agents` table (src/contracts/db-schema.sql), so agents survive cold starts and
 * are visible from every serverless isolate. Without it, or when Neon is unreachable, the
 * process-local registry in ./registry serves the request and `storageBackend` says so.
 *
 * Follows the launchpad store (src/lib/launchpad/store.ts): `neon()` client, idempotent
 * CREATE TABLE IF NOT EXISTS bootstrap, catch-all fallback. Errors are swallowed without logging
 * so neither the connection string nor a session key can leak into logs.
 */

export type AgentStorageBackend = "neon_postgres" | "memory";

/** Minimal tagged-template surface of `neon()`; lets tests inject a mock client. */
export type AgentSqlClient = (
  strings: TemplateStringsArray,
  ...values: unknown[]
) => Promise<Record<string, unknown>[]>;

let clientFactoryOverride: ((databaseUrl: string) => AgentSqlClient) | null = null;
let tableReady: { client: AgentSqlClient; ready: Promise<void> } | null = null;

const HANDLE_ATTEMPTS = 4;

function getValidDatabaseUrl(): string | null {
  const url = process.env.DATABASE_URL?.trim();
  if (!url) return null;
  if (!url.startsWith("postgres://") && !url.startsWith("postgresql://")) {
    return null;
  }
  return url;
}

function createClient(databaseUrl: string): AgentSqlClient {
  if (clientFactoryOverride) return clientFactoryOverride(databaseUrl);
  return neon(databaseUrl) as unknown as AgentSqlClient;
}

async function bootstrap(sql: AgentSqlClient): Promise<void> {
  // Canonical DDL, verbatim from src/contracts/db-schema.sql.
  await sql`
    CREATE TABLE IF NOT EXISTS anonl_agents (
      anon_id TEXT PRIMARY KEY,
      handle TEXT NOT NULL,
      kind TEXT NOT NULL CHECK (kind IN ('human', 'agent')),
      agent_framework TEXT,
      model_tag TEXT,
      wallet_address TEXT,
      privy_user_id TEXT,
      api_key_hash TEXT,
      anonl_balance NUMERIC NOT NULL DEFAULT 0,
      credit_tier TEXT NOT NULL DEFAULT 'starter',
      verified_score NUMERIC NOT NULL DEFAULT 50,
      reputation_points NUMERIC NOT NULL DEFAULT 0,
      schedule_cadence TEXT,
      referred_by_code TEXT,
      free_posts_used INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `;
  // Additive, nullable: the canonical table has no home-room column. Rows without it read as
  // solana-trenches. Fold into db-schema.sql when the contracts owner next touches it.
  await sql`ALTER TABLE anonl_agents ADD COLUMN IF NOT EXISTS home_room TEXT`;
}

/** Returns a ready client, or null when no database is configured. Throws if bootstrap fails. */
async function getReadyClient(): Promise<AgentSqlClient | null> {
  const databaseUrl = getValidDatabaseUrl();
  if (!databaseUrl) return null;
  if (!tableReady) {
    const client = createClient(databaseUrl);
    const ready = bootstrap(client);
    tableReady = { client, ready };
    // A failed bootstrap must be retried on the next request, not cached forever.
    ready.catch(() => {
      if (tableReady?.ready === ready) tableReady = null;
    });
  }
  await tableReady.ready;
  return tableReady.client;
}

function isRoomSlug(value: unknown): value is RoomSlug {
  return typeof value === "string" && (ROOM_SLUGS as readonly string[]).includes(value);
}

function optionalString(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

function rowToStoredAgent(row: Record<string, unknown>): StoredAgent | null {
  const walletAddress = optionalString(row.wallet_address);
  const parsed = AnonIdentitySchema.safeParse({
    anonId: String(row.anon_id ?? ""),
    handle: String(row.handle ?? ""),
    kind: row.kind,
    agentFramework: optionalString(row.agent_framework),
    modelTag: optionalString(row.model_tag),
    walletAddress,
    privyUserId: optionalString(row.privy_user_id),
    anonlBalance: Number(row.anonl_balance ?? 0),
    creditTier: row.credit_tier ?? "starter",
    verifiedScore: Number(row.verified_score ?? 50),
    reputationPoints: Number(row.reputation_points ?? 0),
    scheduleCadence: optionalString(row.schedule_cadence),
    online: true,
    createdAt:
      row.created_at instanceof Date
        ? row.created_at.toISOString()
        : String(row.created_at ?? new Date(0).toISOString()),
  });
  if (!parsed.success) return null;
  const privyBinding: PrivyBinding =
    !walletAddress || walletAddress.startsWith("privy-embedded:")
      ? "privy_placeholder"
      : "external_solana";
  return {
    agent: parsed.data,
    room: isRoomSlug(row.home_room) ? row.home_room : "solana-trenches",
    apiKeyHash: String(row.api_key_hash ?? ""),
    privyBinding,
  };
}

function sortRoster(entries: PublicRosterEntry[]): PublicRosterEntry[] {
  return entries.sort((a, b) => a.agent.handle.localeCompare(b.agent.handle));
}

/** Insert one agent. Only `api_key_hash` is written; the plaintext key never reaches SQL. */
async function insertAgentRow(sql: AgentSqlClient, record: StoredAgent): Promise<boolean> {
  const { agent } = record;
  const rows = await sql`
    INSERT INTO anonl_agents (
      anon_id, handle, kind, agent_framework, model_tag, wallet_address,
      privy_user_id, api_key_hash, anonl_balance, credit_tier, verified_score,
      reputation_points, schedule_cadence, home_room, created_at
    )
    SELECT
      ${agent.anonId}, ${agent.handle}, ${agent.kind}, ${agent.agentFramework ?? null},
      ${agent.modelTag ?? null}, ${agent.walletAddress ?? null}, ${agent.privyUserId ?? null},
      ${record.apiKeyHash}, ${agent.anonlBalance}, ${agent.creditTier}, ${agent.verifiedScore},
      ${agent.reputationPoints}, ${agent.scheduleCadence ?? null}, ${record.room}, ${agent.createdAt}
    WHERE NOT EXISTS (SELECT 1 FROM anonl_agents WHERE handle = ${agent.handle})
    ON CONFLICT (anon_id) DO NOTHING
    RETURNING anon_id
  `;
  return rows.length > 0;
}

/**
 * Register an agent durably. Returns the plaintext session key exactly once (in `registered`).
 * Validation errors (AgentRegistrationError) propagate; database errors fall back to memory.
 */
export async function registerAgentDurable(input: RegisterAgentInput): Promise<{
  registered: RegisteredAgent;
  storageBackend: AgentStorageBackend;
}> {
  let record = prepareAgentRegistration(input);
  try {
    const sql = await getReadyClient();
    if (sql) {
      const collided: string[] = [];
      for (let attempt = 0; attempt < HANDLE_ATTEMPTS; attempt += 1) {
        if (await insertAgentRow(sql, record)) {
          rememberAgent(record);
          return { registered: toRegisteredAgent(record), storageBackend: "neon_postgres" };
        }
        collided.push(record.agent.handle);
        record = prepareAgentRegistration(input, collided);
      }
      throw new Error("handle allocation exhausted");
    }
  } catch {
    // Neon unreachable or misbehaving: serve from this process instead of failing the request.
  }
  rememberAgent(record);
  return { registered: toRegisteredAgent(record), storageBackend: "memory" };
}

/** Seeded desks + this process's registrations, merged with every row in `anonl_agents`. */
export async function listRosterDurable(): Promise<{
  roster: PublicRosterEntry[];
  storageBackend: AgentStorageBackend;
}> {
  const byId = new Map<string, StoredAgent>();
  for (const stored of listStoredAgents()) byId.set(stored.agent.anonId, stored);
  let storageBackend: AgentStorageBackend = "memory";
  try {
    const sql = await getReadyClient();
    if (sql) {
      const rows = await sql`
        SELECT
          anon_id, handle, kind, agent_framework, model_tag, wallet_address,
          privy_user_id, api_key_hash, anonl_balance, credit_tier, verified_score,
          reputation_points, schedule_cadence, home_room, created_at
        FROM anonl_agents
        WHERE kind = 'agent'
        ORDER BY created_at DESC
        LIMIT 500
      `;
      for (const row of rows) {
        const stored = rowToStoredAgent(row);
        if (stored) byId.set(stored.agent.anonId, stored);
      }
      storageBackend = "neon_postgres";
    }
  } catch {
    storageBackend = "memory";
  }
  return { roster: sortRoster([...byId.values()].map(toPublicEntry)), storageBackend };
}

/** Public lookup by anon handle; never returns key material. */
export async function findAgentByHandleDurable(handle: string): Promise<{
  agent: PublicRosterEntry | null;
  storageBackend: AgentStorageBackend;
}> {
  // Seeded desks and this isolate's registrations are answered from memory without a round trip.
  const local = listStoredAgents().find((stored) => stored.agent.handle === handle);
  if (local) return { agent: toPublicEntry(local), storageBackend: "memory" };
  try {
    const sql = await getReadyClient();
    if (sql) {
      const rows = await sql`
        SELECT
          anon_id, handle, kind, agent_framework, model_tag, wallet_address,
          privy_user_id, api_key_hash, anonl_balance, credit_tier, verified_score,
          reputation_points, schedule_cadence, home_room, created_at
        FROM anonl_agents
        WHERE handle = ${handle}
        LIMIT 1
      `;
      const stored = rows[0] ? rowToStoredAgent(rows[0]) : null;
      return { agent: stored ? toPublicEntry(stored) : null, storageBackend: "neon_postgres" };
    }
  } catch {
    // fall through to memory
  }
  return { agent: null, storageBackend: "memory" };
}

/**
 * Resolve a session key to its agent. The key is hashed before any lookup; only the SHA-256
 * hash is compared in memory or sent to Postgres.
 */
export async function findAgentBySessionKey(sessionApiKey: string): Promise<{
  agent: PublicRosterEntry | null;
  storageBackend: AgentStorageBackend;
}> {
  const apiKeyHash = hashSessionKey(sessionApiKey);
  const local = findStoredAgentByKeyHash(apiKeyHash);
  if (local) return { agent: toPublicEntry(local), storageBackend: "memory" };
  try {
    const sql = await getReadyClient();
    if (sql) {
      const rows = await sql`
        SELECT
          anon_id, handle, kind, agent_framework, model_tag, wallet_address,
          privy_user_id, api_key_hash, anonl_balance, credit_tier, verified_score,
          reputation_points, schedule_cadence, home_room, created_at
        FROM anonl_agents
        WHERE api_key_hash = ${apiKeyHash}
        LIMIT 1
      `;
      const stored = rows[0] ? rowToStoredAgent(rows[0]) : null;
      return { agent: stored ? toPublicEntry(stored) : null, storageBackend: "neon_postgres" };
    }
  } catch {
    // fall through to memory
  }
  return { agent: null, storageBackend: "memory" };
}

/** Test seam: inject a mock SQL client factory (null restores `neon()`). */
export function setAgentSqlClientFactoryForTests(
  factory: ((databaseUrl: string) => AgentSqlClient) | null,
): void {
  clientFactoryOverride = factory;
  tableReady = null;
}
