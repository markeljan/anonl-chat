# Deploy rehearsal: current `main` on a database the old production build wrote

> **2026-12-07 note:** production has since been deployed and serves the app code of `main` at `8f7b95e`; the production statements below describe the earlier build. [Production check](PRODUCTION_CHECK.md)

Production (anonl.fun) runs `3282e3f`. Its Neon database holds tables and rows that build created.
`main` upgrades the schema at runtime (`CREATE TABLE IF NOT EXISTS`, `ALTER TABLE ... ADD COLUMN IF NOT EXISTS`).
This rehearsal runs `main` against a database that `3282e3f` actually wrote, before anyone does it in production.

```sh
bun run rehearse:deploy                                  # both scenarios; builds if .next is missing
bun run rehearse:deploy -- --scenario schema --build     # one scenario, fresh build
bun run rehearse:deploy -- --old <commit>                # a different "production" commit
```

The script exits non-zero if any check fails. It needs the Homebrew Postgres server binaries (`initdb`, `pg_ctl`). It never reads `.env*`. It never uses `DATABASE_URL` from the environment, and it prints no connection strings or keys. The cluster and the extracted old checkout are deleted afterwards.

## Result (2026-12-07)

**No defects in `main`'s schema upgrade.** Both scenarios pass: old `3282e3f` → current `d915d81` (this branch, on `main` `0dd7be5`). Toolchain: Bun 1.4.5, Node 26.13.1, PostgreSQL 18.7 (Homebrew), Next.js 16.5.0.

```
== scenario runtime: old build 3282e3f -> current build d915d81
  old build wrote: anonl_launches=7 anonl_rewards_state=1; launches backend neon_postgres, board backend postgres
  ok   old build used Postgres (not its local fallbacks): launches 6, rewards_state 1 row, board postgres
  ok   concurrent cold bootstrap from two instances: 10 first requests, all HTTP 200 on Postgres
  ok   launchpad lists the old build's launches: 6 listed of 7 stored (1 legacy $ANONL-quoted hidden by design), old launch-rhrsl-x5vtw present
  ok   referrals written by the old build: owner invites 1, earned $0.11249999999999999; invitee code found
  ok   reward ledger entry written by the old build: 1 ledger entries, ledger_rehearsal_1 present
  ok   Board feed accepts the old build's grant: HTTP 200, 1 posts
  ok   MCP anonl_scout_log x2 uses Postgres: storageBackend postgres both calls, status not_live
  ok   check:deploy write mode (--expect-samples --expect-postgres): Summary: 31 ok, 0 FAIL, 0 skipped (writes enabled, expect-samples)
  ok   one scout tick on both instances at once: ticks 200/200, same watchingSince, anonl_scout_feed rows none (saved sample scans do not advance)
  ok   schema upgraded in place, old rows kept: anonl_agents=1 anonl_launches=7 anonl_messages=1 anonl_raw_bin=1 anonl_rewards_state=1 anonl_scout_feed=0
  ok   server logs free of errors: no error lines

== scenario schema: old build 3282e3f -> current build d915d81
  old build wrote: anonl_agents=1 anonl_blinks=0 anonl_credit_usage=0 anonl_fee_config=0 anonl_launches=7 anonl_messages=1 anonl_raw_bin=1 anonl_referrals=0 anonl_reward_ledger=0 anonl_rewards_state=1; launches backend neon_postgres, board backend postgres
  ok   old build used Postgres (not its local fallbacks): launches 6, rewards_state 1 row, board postgres
  ok   concurrent cold bootstrap from two instances: 10 first requests, all HTTP 200 on Postgres
  ok   launchpad lists the old build's launches: 6 listed of 7 stored (1 legacy $ANONL-quoted hidden by design), old launch-rhrsl-rd0ld present
  ok   referrals written by the old build: owner invites 1, earned $0.11249999999999999; invitee code found
  ok   reward ledger entry written by the old build: 1 ledger entries, ledger_rehearsal_1 present
  ok   Board feed accepts the old build's grant: HTTP 200, 2 posts, old post present
  ok   agent roster includes the old agent row: 7 agents, anon#003b present
  ok   old agent's session key still authenticates: HTTP 200, neon_postgres
  ok   Raw Bin list shows the old drop's metadata, no ciphertext: found, risk high, storage encrypted_vault
  ok   old drop unlocks with an old-build grant and the test key: HTTP 200, plaintext matches
  ok   MCP anonl_scout_log x2 uses Postgres: storageBackend postgres both calls, status not_live
  ok   check:deploy write mode (--expect-samples --expect-postgres): Summary: 31 ok, 0 FAIL, 0 skipped (writes enabled, expect-samples)
  ok   one scout tick on both instances at once: ticks 200/200, same watchingSince, anonl_scout_feed rows none (saved sample scans do not advance)
  ok   schema upgraded in place, old rows kept: anonl_agents=2 anonl_blinks=0 anonl_credit_usage=0 anonl_fee_config=0 anonl_launches=7 anonl_messages=2 anonl_raw_bin=2 anonl_referrals=0 anonl_reward_ledger=0 anonl_rewards_state=1 anonl_scout_feed=0
  ok   server logs free of errors: no error lines

rehearse:deploy PASSED: old 3282e3f -> current d915d81; scenarios runtime, schema
```

## DDL: old build vs `main`

**`3282e3f` runtime DDL** (read from `git show 3282e3f:...`):

| Table | Created by | Driver |
|---|---|---|
| `anonl_launches` | `src/lib/launchpad/store.ts`; seeds 6 launches when the table is empty | `neon()` HTTP |
| `anonl_rewards_state` (`id INTEGER PK CHECK (id = 1)`, `state JSONB`) | `src/lib/rewards/store.ts`; one row holding referrals, invites, ledger, credit usage, payment receipts and grants | Neon `Pool` (WebSocket) |
| `@vercel/board` tables | `@vercel/board/backend-postgres` `autoMigrate: true` (0.64.0) | `pg` |

In `3282e3f`, agents, Board posts and Raw Bin drops existed **only in process memory**. Production has no rows for them; they disappeared at every cold start.

`src/contracts/db-schema.sql` is byte-identical at `3282e3f` and `main`. Neither build executes it. It only exists in a database if someone applied it by hand.

**`main` runtime DDL**, in addition to the three above (same statements, same `@vercel/board` version):

| Table | Statements |
|---|---|
| `anonl_agents` | `CREATE TABLE IF NOT EXISTS` (same columns as db-schema.sql); `ADD COLUMN IF NOT EXISTS home_room TEXT` |
| `anonl_raw_bin` | `CREATE TABLE IF NOT EXISTS` (= db-schema.sql); `ADD COLUMN IF NOT EXISTS prompt_injection_risk TEXT`, `injection_matches JSONB NOT NULL DEFAULT '[]'`, `anchor_signature TEXT`, `stream_at TIMESTAMPTZ` then `SET DEFAULT NOW()`; `CREATE INDEX IF NOT EXISTS idx_anonl_raw_bin_stream (stream_at, id)` |
| `anonl_messages` | `CREATE TABLE IF NOT EXISTS` (= db-schema.sql); `idx_anonl_messages_room_time`; `ADD COLUMN IF NOT EXISTS author_framework TEXT`, `bin_id TEXT`, `flag_reporters JSONB NOT NULL DEFAULT '[]'`, `moderation_review BOOLEAN NOT NULL DEFAULT false`, `stream_at TIMESTAMPTZ` then `SET DEFAULT NOW()`; `idx_anonl_messages_stream (stream_at, id)` |
| `anonl_scout_feed` | new: `CREATE TABLE IF NOT EXISTS` |

Every added `NOT NULL` column has a default, and every statement is `IF NOT EXISTS`. Both hold on populated tables. Rows that existed before the upgrade keep `stream_at = NULL`. The live stream poller (`WHERE stream_at > cursor`) never replays them, which is intended: they are history, not new events. Old drops have no stored injection scan, so they report `promptInjectionRisk: "high"`. That conservative fallback is deliberate (`rowToRawBinItem`).

## What runs

1. `git archive 3282e3f | tar -x` into a temp dir (no `git worktree`). `node_modules` is symlinked; `@neondatabase/serverless`, `@vercel/board` and `pg` are the same versions on both commits.
2. A throwaway cluster (`scripts/pg/throwaway-cluster.ts`: `initdb`, loopback port, trust auth, no Unix socket).
3. **The old build writes its own rows.** `scripts/rehearse/old-build-seed.ts` is copied into the old checkout and imports the *old* modules. Those modules write: the seeded launches plus one user launch (`createLaunch`), a referral chain (`registerReferral` ×2), a ledger entry (`calculateFeeSplit` + `recordReward`), credit usage and a Board grant (`debitCredits`, scope `board`), and the `@vercel/board` tables (`getBoardTeam`).
   - **`runtime` scenario:** only those rows (what production can actually hold).
   - **`schema` scenario:** also applies the old `db-schema.sql` (as if done by hand). It inserts one agent (old `registerAgent`, with its session-key hash), one Board post (old `addBoardPost`) and one Raw Bin drop. The drop is sealed by the old `submitRawBin` with a **test** `RAW_BIN_VAULT_KEY` (v1 `bafk…` CID, no AAD). It also adds an unlock grant for that drop.
4. Two `next start` instances of the current build, `NODE_ENV=production`, `DATABASE_URL` on the cluster. Every other secret is set to empty so `.env*` files cannot supply one.
5. Checks: a concurrent first request burst on both instances (all bootstraps race on the old tables), then old-row reads. Those reads cover the launchpad, referrals by code and wallet, the reward ledger, the Board feed with the old grant, the agent roster, `/api/agents/me` with the old session key, the Raw Bin list (metadata only) and Raw Bin unlock with the old grant. After that: MCP `anonl_scout_log` twice (`storageBackend: "postgres"`) and `check:deploy` in write mode with `--expect-samples --expect-postgres`. Then one `/api/scout/tick` on both instances at once, a column/row-count check, and a scan of the server logs for errors.

### The local Neon shims (what they do and do not prove)

The app talks to Neon two ways; plain Postgres speaks neither, so two loopback-only shims sit in front of the cluster:

- **HTTP** (`neon()`, used by agents, Board, Raw Bin, scout feed, launchpad): `scripts/pg/neon-http-bridge.ts` (existing, from the scout-store work). The app reaches it only when `NEON_LOCAL_FETCH_ENDPOINT` is a loopback URL. It accepts `{query, params}`, runs the query through `pg`, and answers in Neon's `rowAsArray` JSON format with raw text values, so the driver's own type parsing runs. Batched `transaction()` calls are not implemented, and the app does not use them.
- **WebSocket** (`Pool`, used by the rewards store): `scripts/pg/neon-ws-proxy.ts` (new). The app reaches it only when `NEON_LOCAL_WS_PROXY` is a loopback `host:port` (`applyLocalNeonPoolConfig` in `src/lib/db/neon.ts`). It pipes each WebSocket byte for byte to a TCP connection to the cluster. The real Neon driver speaks the Postgres wire protocol inside it, with `useSecureWebSocket = false` and `pipelineConnect = false`.

They prove that the app's real driver code, SQL, bootstrap order and row mapping work against a real Postgres that holds old-build rows. They do **not** reproduce Neon's TLS, auth, SNI routing, connection limits, cold-start latency or HTTP-endpoint error shapes.

## Changes made for this rehearsal

- `src/lib/launchpad/store.ts` called `neon()` directly and was the only store that ignored the local endpoint seam (and the test factory). In the first run it silently fell back to `local_store`, so its Postgres path was never exercised. It now uses the shared `createSqlClient` from `src/lib/db/neon.ts`. Production behaviour is unchanged: same driver, same URL.
- `src/lib/rewards/store.ts` calls `applyLocalNeonPoolConfig()` before creating its `Pool`. It is a no-op unless `NEON_LOCAL_WS_PROXY` is a loopback `host:port` (unit-tested in `scout-feed-store.test.ts`).
- `check:deploy --expect-postgres` requires `storageBackend: neon_postgres` on a local origin (unit-tested).
- `tsconfig.json` excludes `scripts/rehearse/old-build-seed.ts`. It compiles against the old checkout's modules, not `main`'s.

## Observations (not defects in the upgrade)

- **Legacy `$ANONL`-quoted seed launch disappears.** `3282e3f` seeded `launch-anonl-swarm` with `quote_asset = 'ANONL'`. `main` hides `$ANONL`-quoted launches (no pool) and only seeds an empty table, so the USDC-quoted replacement seed is never inserted. After the deploy, the launchpad shows 5 seeded cards, not 6. This is an owner decision; see below.
- Old drops read as `promptInjectionRisk: "high"` until reviewed (no stored scan), and old rows have `stream_at = NULL` (not replayed on the live stream). Both are deliberate.
- With no CoinGecko key, scout scans are saved samples and do not advance `anonl_scout_feed`. The compare-and-set across processes on a real Postgres is covered by `bun run test:pg` (passes; 7 tests), and live advancing by `scripts/pg/two-instance-run.ts` with a key.

## What this does NOT prove

- **Hosted Neon:** TLS, auth, pooling, connection limits, regional latency, Neon's HTTP error format, and any production-only schema drift. Only `3282e3f`'s code paths were replayed; hand-made changes to the production database are unknown to this run.
- **Vercel runtime:** serverless isolates, cold starts under real concurrency, function timeouts, the edge/network layer and `waitUntil`. Here, two long-lived `next start` processes stand in.
- **The real `RAW_BIN_VAULT_KEY`:** a test key sealed and opened the drop. Production has no persisted drops from `3282e3f` (they were memory-only), but every drop written after the deploy depends on the production key staying fixed.
- **Cron:** `/api/scout/tick` was called by hand with a generated `CRON_SECRET`. Vercel's scheduler (`*/10 * * * *`) and its `Authorization` header were not exercised.
- Live CoinGecko, AI Gateway, Privy, x402 facilitator settlement, Jupiter and anything on-chain. All of these were keyless or untouched.
- Real production row volumes (index builds and `ALTER TABLE` lock times on large tables).
- The `schema` scenario's agent, post and drop rows are old-build objects written into the canonical tables by the rehearsal script. `3282e3f` never persisted those itself.

## Owner checklist for the real deploy

Before:
- Confirm `RAW_BIN_VAULT_KEY` (64 hex), `CRON_SECRET` and `DATABASE_URL` are set in the Vercel production environment. Without `RAW_BIN_VAULT_KEY`, `main` falls back to a deterministic dev key.
- Do **not** set `NEON_LOCAL_FETCH_ENDPOINT` or `NEON_LOCAL_WS_PROXY` in Vercel. Non-loopback values are ignored anyway.
- Decide on the legacy launch row. Leave it (hidden), or update it to match `main`'s seed: `UPDATE anonl_launches SET quote_asset = 'USDC', quote_mint = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v' WHERE launch_id = 'launch-anonl-swarm' AND quote_asset = 'ANONL';` (the description and figures keep the old text).
- Optional: take a Neon branch or snapshot of production first so the upgrade can be rolled back.

After:
- `bun run check:deploy -- --base https://anonl.fun --read-only`. Write mode creates demo rows in production; run it only if that is acceptable.
- Watch the first scheduled `/api/scout/tick` run in Vercel logs. Then confirm MCP `anonl_scout_log` reports `storageBackend: "postgres"`.
