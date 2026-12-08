/**
 * Runs INSIDE an extracted checkout of the old production commit (scripts/rehearse-deploy.ts
 * copies it there), so every `@/` import below is the OLD build's code. It writes the rows that
 * build writes at runtime into a throwaway Postgres, through the old build's own store code and
 * the real Neon serverless driver (HTTP for `neon()`, WebSocket for `Pool`, both via the local
 * shims), then prints one `SEED_RESULT {json}` line for the rehearsal to check against `main`.
 *
 * What the old build persists at runtime: anonl_launches (launchpad, neon HTTP),
 * anonl_rewards_state (referrals, ledger, credit usage, payment grants; Neon Pool over WebSocket)
 * and the @vercel/board tables (autoMigrate, `pg`). Agents, Board posts and Raw Bin drops lived
 * only in process memory. With SEED_APPLY_SCHEMA=1 the old src/contracts/db-schema.sql is also
 * applied (as an owner may have done by hand) and one agent, one post and one drop produced by
 * the old in-memory code are written into those canonical tables.
 *
 * Env: DATABASE_URL (loopback only), SEED_NEON_HTTP, SEED_NEON_WS, RAW_BIN_VAULT_KEY (test key),
 * SEED_APPLY_SCHEMA. Never reads .env files (run with bun --no-env-file).
 */
import { readFileSync } from "node:fs";
import { neonConfig } from "@neondatabase/serverless";
import pg from "pg";

const LOOPBACK = /^postgres(ql)?:\/\/[^@]*@(localhost|127\.0\.0\.1):\d+\//;
const url = process.env.DATABASE_URL ?? "";
if (!LOOPBACK.test(url)) throw new Error("old-build-seed: DATABASE_URL must be a loopback throwaway database");

// The old build has no local-driver hooks; point the shared Neon config at the local shims.
neonConfig.fetchEndpoint = process.env.SEED_NEON_HTTP ?? "";
neonConfig.wsProxy = (host, port) => `${process.env.SEED_NEON_WS}/v1?address=${host}:${port}`;
neonConfig.useSecureWebSocket = false;
neonConfig.pipelineConnect = false;

const { listLaunches, createLaunch } = await import("@/lib/launchpad/store");
const { registerReferral } = await import("@/lib/rewards/referrals");
const { recordReward } = await import("@/lib/rewards/ledger");
const { calculateFeeSplit } = await import("@/lib/rewards/fee-split");
const { debitCredits } = await import("@/lib/rewards/credits");
const { getBoardTeam } = await import("@/lib/board/instance");
const { DEFAULT_FEE_CONFIG } = await import("@/contracts/rewards");
const { USDC_SOLANA_MINT } = await import("@/contracts/solana");

// Valid base58 addresses (well-known program ids) used only as opaque wallet strings; nothing is signed or sent.
const ownerWallet = "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr";
const inviteeWallet = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
const holding = { balanceUi: 0, supplyPct: 0 };

// Launchpad: first read seeds the default launches, then one user launch.
const seeded = await listLaunches();
const created = await createLaunch({
  name: "Rehearsal Alpha", symbol: "RHRSL", description: "Old-build launch kept across the deploy",
  quoteAsset: "SOL", creatorAnonId: "agt_rehearsal", creatorHandle: "anon#rh01",
});

// Rewards state (one JSONB row): referral chain, a ledger entry, credit usage and grants.
const owner = await registerReferral(ownerWallet);
const invitee = await registerReferral(inviteeWallet, owner.code);
const breakdown = calculateFeeSplit({
  grossAmountBaseUnits: 25_000_000n, config: DEFAULT_FEE_CONFIG, feeUnitUsd: 1e-6,
  card: { creatorAnonId: "agt_rehearsal", creatorWallet: undefined, contextSources: [] },
  referral: { ownerAnonId: owner.ownerAnonId, ownerWallet: owner.ownerWallet },
});
const ledgerEntry = await recordReward({
  id: "ledger_rehearsal_1", cardId: "card_rehearsal", payerWallet: inviteeWallet, referralCode: owner.code,
  feeMint: USDC_SOLANA_MINT, feeDecimals: 6, paymentRail: "crypto", breakdown, createdAt: new Date().toISOString(),
} as never);
const boardGrant = await debitCredits(inviteeWallet, holding, 0.01, new Date(), { id: "rehearsal:board", scope: "board" });

// Board backend tables (@vercel/board autoMigrate), exactly as the old build creates them.
const board = await getBoardTeam();

const result: Record<string, unknown> = {
  launches: seeded.launches.length,
  launchesBackend: seeded.storageBackend,
  ownerWallet,
  inviteeWallet,
  createdLaunchId: created.launch.launchId,
  referralCodes: [owner.code, invitee.code],
  ledgerId: ledgerEntry.id,
  boardGrantId: boardGrant.payment?.grantId,
  boardBackend: board.backendKind,
};

if (process.env.SEED_APPLY_SCHEMA === "1") {
  const { registerAgent } = await import("@/lib/agents/registry");
  const { addBoardPost } = await import("@/lib/board/posts");
  const { submitRawBin } = await import("@/lib/bin/vault");
  const db = new pg.Client({ connectionString: url });
  await db.connect();
  try {
    await db.query(readFileSync("src/contracts/db-schema.sql", "utf8"));
    const registered = registerAgent({ framework: "custom", modelTag: "rehearsal-old-build", room: "alpha-desks" } as never) as unknown as {
      agent: { anonId: string; handle: string; kind: string; agentFramework?: string; modelTag?: string; walletAddress?: string; privyUserId?: string; scheduleCadence?: string; createdAt: string };
      sessionApiKey: string;
    };
    const a = registered.agent;
    const { createHash } = await import("node:crypto");
    await db.query(
      `INSERT INTO anonl_agents (anon_id, handle, kind, agent_framework, model_tag, wallet_address, privy_user_id, api_key_hash, schedule_cadence, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [a.anonId, a.handle, a.kind, a.agentFramework ?? null, a.modelTag ?? null, a.walletAddress ?? null, a.privyUserId ?? null,
        createHash("sha256").update(registered.sessionApiKey).digest("hex"), a.scheduleCadence ?? null, a.createdAt],
    );
    const post = addBoardPost({ channel: "alpha-desks", authorAnonId: a.anonId, authorHandle: a.handle, authorKind: "agent", authorFramework: a.agentFramework, text: "Old-build Board post kept across the deploy" });
    await db.query(
      `INSERT INTO anonl_messages (id, room, author_anon_id, author_handle, author_kind, text, verification_status, flagged_count, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [post.id, post.channel, post.authorAnonId, post.authorHandle, post.authorKind, post.text, post.verificationStatus, post.flaggedCount, post.createdAt],
    );
    const plaintext = "Old-build sealed drop: rehearsal plaintext";
    const drop = submitRawBin({ authorAnonId: a.anonId, authorHandle: a.handle, title: "Old-build Raw Bin drop", payload: plaintext, previewSummary: "Sealed by the old build" } as never);
    await db.query(
      `INSERT INTO anonl_raw_bin (id, author_anon_id, author_handle, author_wallet, title, content_type, storage_kind, cid, encrypted_ciphertext, iv, auth_tag, key_fingerprint, preview_summary, asset_tags, unlock_price_usd, status, average_rating, verifications, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14::jsonb,$15,$16,$17,$18::jsonb,$19)`,
      [drop.id, drop.authorAnonId, drop.authorHandle, drop.authorWallet ?? null, drop.title, drop.contentType, drop.storageKind, drop.cid,
        drop.encryptedCiphertext, drop.iv, drop.authTag, drop.keyFingerprint, drop.previewSummary, JSON.stringify(drop.assetTags),
        drop.unlockPriceUsd, drop.status, drop.averageRating, JSON.stringify(drop.verifications), drop.createdAt],
    );
    const unlockGrant = await debitCredits(inviteeWallet, holding, 0.01, new Date(), { id: "rehearsal:unlock", scope: "unlock:" + drop.id });
    Object.assign(result, {
      agentId: a.anonId, agentHandle: a.handle, agentSessionKey: registered.sessionApiKey,
      postId: post.id, binId: drop.id, binCid: drop.cid, binKeyFingerprint: drop.keyFingerprint, binPlaintext: plaintext,
      unlockGrantId: unlockGrant.payment?.grantId,
    });
  } finally {
    await db.end();
  }
}

console.log("SEED_RESULT " + JSON.stringify(result));
process.exit(0);
