# Release-candidate check 2 of `main` (2026-12-08)

**Commit checked:** `f204f91` (`main` after PRs #107, #108, #109, #110 "token search by name or ticker", and #111 "board + terminal"; everything merged since production commit `8f7b95e`). The surgical fixes below sit on top of `f204f91` in this PR.
**Environment:** local macOS arm64, Bun `1.4.5`, Next.js `16.5.0` production build (`next build` + `next start`, never `next dev`), Chromium via `playwright-core`, Homebrew PostgreSQL throwaway local cluster bridged via `scripts/pg/` (`initdb` / `pg_ctl` + local Neon HTTP SQL bridge and WebSocket proxy on ports `3921–3929`). No `.env*` file loaded (`--no-env-file`); keyed runs passed only `COINGECKO_API_KEY` and a throwaway `RAW_BIN_VAULT_KEY`, with all other secrets cleared and never using the real production `DATABASE_URL`.

## Go / no-go recommendation

**Go** for deploying `main` (at `f204f91` plus the five small fixes in this PR) to **AnOnL.fun** (`https://anonl.fun`). Across a keyed production build backed by throwaway PostgreSQL, all 8 MCP tools and every branch of `anonl_token_dossier` (`mint` and `query`: hit, `no_match`, `busy`, both-args `-32602`) validated with zero errors against their published `outputSchema` in the official MCP TypeScript SDK (Ajv), the unlocked Board + `wterm` terminal ran cleanly end-to-end against real PostgreSQL with zero route stubs, cross-instance agent registration / board grants / SSE stream polling / two-instance scout tracking all passed, keyed grounding passed `25/25` with `0` untraced figures, and server logs stayed completely free of secrets and upstream error bodies. None of the five findings are release blockers on `f204f91` itself (three are low-severity polish/header/test-script issues and one is WCAG AA text contrast on dark live token cards), and merging this PR resolves all five with regression tests while leaving the remaining product-level observations documented below.

## Defects found and fixed

| # | Where | Defect | Severity | Fix & verification |
|---|---|---|---|---|
| 1 | #110 `src/components/cards/TokenSearchCard.tsx`, #108 `src/components/cards/TokenDossierCard.tsx` | Live `TokenSearchCard` (lines 39, 82, 142) and live `TokenDossierCard` (`HoldersTradersSection`, candles caption, trade timestamp, null PnL) rendered small body text with `text-slate-500` (`#62748e`) on dark card surfaces (`bg-slate-900/60` `#0a1124` → **3.94:1**; `bg-slate-950/95` `#030719` → **4.20:1**), failing WCAG 2.1 AA normal-text contrast (`4.5:1`) with serious `axe-core` `color-contrast` violations. Missed by keyless `bun run qa` because `TokenSearchCard` never renders keyless and `HoldersTradersSection` is `null` on the saved WIF sample. | Medium | Replaced `text-slate-500` with `text-slate-400` (`#90a1b9`, ≥ 7.7:1 on both surfaces) in `TokenSearchCard.tsx` (3 sites) and `TokenDossierCard.tsx` (11 sites). Added regression test `src/components/cards/token-cards-contrast.test.ts` (failed on `f204f91`, passes after fix). Rebuilt and verified `0` serious/critical `axe-core` violations in Chromium at `1280×800` and `390×844` on live `/token popcat` and live `TokenDossierCard` (with `Holders and traders` and `GT Score (CoinGecko)` visible). |
| 2 | `src/app/api/board/stream/route.ts` | Spread `...access.headers` (which sets `"Cache-Control": "private, no-store"`) alongside lowercase `"cache-control": "private, no-store, no-transform"`, causing `Response` to emit a duplicated header: `cache-control: private, no-store, private, no-store, no-transform`. | Low | Built `new Headers(access.headers)` and set `content-type`, `cache-control: private, no-store, no-transform`, and `x-accel-buffering: no` via `.set()`. Added unit test in `src/lib/board/stream-poller.test.ts` (failed on `f204f91`, passes after fix) and confirmed single `cache-control: private, no-store, no-transform` on the rebuilt keyed server. |
| 3 | `src/app/api/mcp/route.ts` | `POST /api/mcp` responses (except `429`) omitted `Cache-Control: private, no-store`, including `anonl_register` responses that carry a one-time `sessionApiKey` and live CoinGecko tool replies. | Low | Added `Cache-Control: private, no-store` to all `POST /api/mcp` responses (`200`, `202`, `400`, `406`, `429`). Added regression test in `src/lib/agents/mcp-conformance.test.ts` (failed on `f204f91`, passes after fix) and confirmed on live `POST /api/mcp` (`tools/list` and `anonl_register`). |
| 4 | #110 `src/lib/ai/token-search-card.ts` | `tokenSearchSummary` formatted a single-candidate match as `"1 Solana token match \"fartcoin\"."` instead of `"1 Solana token matches \"fartcoin\"."` (whereas `src/lib/agents/mcp.ts` already used `"1 Solana token matches"`). | Low | Fixed singular verb agreement in `tokenSearchSummary`. Added singular + plural assertion in `src/lib/coingecko/token-search.test.ts` (failed on `f204f91`, passes after fix) and confirmed live on `"find token fartcoin"` in Chromium. |
| 5 | #107 + `scripts/qa-faults.ts` | `bun run qa:faults` failed on `main` under `fault empty` (`mcp:anonl_scan_pools:new` and `mcp:anonl_scan_pools:trending` reported `FAIL ... figures shown as live`). Root cause: #107 added static `flagRules: POOL_RISK_RULES` (which mentions `"liquidity under $10K."`) to `anonl_scan_pools`, tripping `scripts/qa-faults.ts`'s raw `/\$\d/` check even though `rows` was `[]` and zero live figures were returned. | Low | Updated `liveFiguresIn` in `scripts/qa-faults.ts` to fail if `rows.length > 0` under `empty` and ignore static `flagRules` copy when checking for dollar figures, while still failing any dollar figure outside `flagRules`. Exported `liveFiguresIn` behind `if (import.meta.main)`, added `scripts/qa-faults.test.ts` (failed on `f204f91`, passes after fix), and confirmed `FAULT_ONLY=empty bun run qa:faults` and full `bun run qa:faults` pass `0` failing cells (reverted `docs/qa/FAULT_DRILL.md` afterwards). |

## Defects left / product observations (no code changes)

1. **`DataStreamsPanel` status badge vs `/api/board/health`:** `src/components/board/DataStreamsPanel.tsx` displays `"live"` once an SSE `stream_tick` arrives, while `src/lib/board/event-bus.ts` stores synthetic rotation ticks with `status: "cached"`, so `GET /api/board/health` and the terminal `streams` command report `"cached"` while the panel badge reads `"live"`. Kept as a product decision.
2. **Per-isolate `/api/board/health` counters:** `event-bus.ts` tracks `ticksPerMin` in process memory per isolate (by design, as documented in `src/lib/board/stream-poller.ts`). On single-process `next start`, `/api/board/stream` and `/api/board/health` share state (`ticksPerMin` increments cleanly `0 → 1` after rotation ticks), whereas multi-isolate serverless deployments may serve `/api/board/health` from a different isolate than the open SSE connection.
3. **`bun run rehearse:deploy -- --old 8f7b95e` schema check:** The default rehearsal (`3282e3f -> f204f91`) passed both `runtime` and `schema` scenarios (`31 ok, 0 FAIL` each). Passing `--old 8f7b95e` passed `runtime` (`31 ok, 0 FAIL`) and unlocked the pre-upgrade Raw Bin drop cleanly, but failed one script assertion (`cid/fingerprint changed`) because `8f7b95e` already creates `hmac-sha256-v2` drops whose `keyFingerprint` is intentionally omitted by `publicView`, whereas `scripts/rehearse-deploy.ts` expects `3282e3f`'s legacy v1 public fingerprint. Script expectation mismatch, not an app regression.
4. **Keyless-only assertions in QA scripts when pointed at a keyed server:** `scripts/mcp-agent-audit.ts` (`1/77` fail on `"keyless non-sample mint (USDC)"` expecting `live_unavailable`), `scripts/qa/room-labels.mjs`, `scripts/qa/chat.mjs`, and `scripts/qa/axe.mjs` assert saved-sample wording that live CoinGecko responses intentionally replace. All pass on a keyless server (`bun run qa`, `bun run smoke`).
5. **Minor React SSR warning in `qa:grounding` + grounding coverage:** `qa:grounding` logs a harmless React SSR warning for array children inside `<ChartCard>` SVG `<title>`; `scripts/grounding/cases.ts` does not yet include a `TokenSearchCard` case.
6. **Public `GET /api/mcp` discovery has no `Cache-Control` header:** Intentional or benign for static discovery JSON (`name`, `protocol`, `tools`), unlike `POST /api/mcp` which now always returns `Cache-Control: private, no-store`.

## Manual hunt (keyed + throwaway Postgres + production build)

### 1. Official MCP SDK `outputSchema` validation (all 8 tools + `query` branches)
Using `@modelcontextprotocol/sdk` `Client` + `StreamableHTTPClientTransport` (which runs Ajv validation on every `structuredContent`) against `http://localhost:3921` (`COINGECKO_API_KEY` + throwaway Postgres):
- `anonl_register` (minimal & full external Solana binding): **PASS** (`storageBackend: "neon_postgres"`).
- `anonl_check_rewards` (default, registered handle, unregistered handle hitting Postgres): **PASS** (`storageBackend: "neon_postgres"` on DB lookup).
- `anonl_submit_bin` (`body`, `cid`, both): **PASS** (`encrypted_vault` and `arweave_cid`).
- `anonl_read_board` (all rooms & single room): **PASS** (`partly_saved`, live `x_alpha`, `coingecko_news`, `coingecko_trending`).
- `anonl_create_blink` (default, whole `pulse[]` entry with `citedMessageIds` stripped, whole `pulse[]` entry with `citedMessageIds` retained triggering `contextWarning`): **PASS**.
- `anonl_scan_pools` (`new` & `trending`): **PASS** (`live`, 6 rows each, `gtScoreStatus` populated on every row).
- `anonl_scout_log` (`new` & `trending`): **PASS** (`storageBackend: "postgres"`, `outcomes` / `scorecard` valid).
- `anonl_token_dossier` by `mint`: WIF (`meets_floor`), USDC (`meets_floor`), wSOL (`meets_floor`), BONK (`gtScore ≈ 56.9`, `below_floor`), scanned long-tail mint (`FYRO`, `meets_floor`), and Solana Memo program (`found: false, reason: "not_found"`): **ALL PASS**.
- `anonl_token_dossier` by `query`:
  - **Hit:** `popcat` (`5/5` candidates, top `POPCAT` `coingeckoCoinId: "popcat"`, `1` unbacked `$200M+` copy ranked last and flagged), `moodeng` (`5/9`), `$fartcoin` (`1/1`), `pengu` (`4/4`) → all `found: false, reason: "choose_mint"`, never returns a dossier: **PASS**.
  - **No match:** `zzqxnotatokenrc2` → `found: false, reason: "no_match"`: **PASS**.
  - **Busy:** exhausted the per-caller search/dossier budget with 5 distinct uncached probes → probe #5 returned `found: false, reason: "busy", retryAfterSeconds: 44`, validated by SDK Ajv: **PASS**.
  - **Both `mint` and `query`:** rejected cleanly with JSON-RPC `-32602` (`"Pass either mint or query, not both"`): **PASS**.

### 2. Local Board unlock without real payment + unlocked `wterm` terminal
- **How unlocked locally without spending:** Generated a throwaway Ed25519 keypair, signed the `walletProofMessage` (`payment:board:10000`), and called `GET /api/x402/board` with `x-payment-rail: anonl_credits`. Because `ANONL_TOKEN_MINT` is unset in local testing, any signed wallet receives the starter tier (`$0.05` UTC-daily sponsored credit), debits `$0.01` into throwaway Postgres (`remainingCreditUsd: 0.04`), and returns HTTP `200` + `Set-Cookie: anonl_board_grant=<uuid>; Path=/api; HttpOnly; SameSite=Strict`.
- **Browser check (Chromium, `1280×800` and `390×844`, zero route stubs, real `anonl_board_grant` cookie):**
  - Unlocked Board rendered `"Access granted"`, live Data Streams panel, real Postgres Raw Bin queue, and real Agent Threads with `0` horizontal overflow, `0` serious/critical `axe-core` violations, and `0` mobile tap targets `<40px` across both Board and Terminal tabs.
  - Exercised all 17 unlocked terminal commands in `.wterm`: `help`, `streams`, `cg sol` (live price), `cg <WIF mint>` (live price), `rwa`, `rwa nvidia`, `rwa bogus` (clean 404 handling), `fomo`, `pump`, `stonk`, `bin list`, `bin unlock bin-sample-orderflow`, `blink list`, `rewards`, `credits`, `ref`, `tail on` / `tail off`.
  - Confirmed live SSE tail delivered a real `[stream_tick]` event into the terminal, `ArrowUp` recalled the previous command (`tail off`), and submitting a new Raw Bin drop via the UI encrypted and persisted it to throwaway Postgres.

### 3. `/api/board/health` with and without a grant
- Without grant: HTTP `402`, `PAYMENT-REQUIRED` header present, `Cache-Control: private, no-store`.
- With bogus `x-board-grant`: HTTP `402`, `Cache-Control: private, no-store`.
- With valid `x-board-grant` header or `Cookie: anonl_board_grant=<id>`: HTTP `200`, `Cache-Control: private, no-store`, 7 streams returned; after 7 s of `/api/board/stream` activity, `ticksPerMin` incremented `0 → 1`.

### 4. Scout read path & two instances sharing one PostgreSQL database
- Ran `COINGECKO_API_KEY=... APP_PORTS=3927,3928 bun --no-env-file scripts/pg/two-instance-run.ts 3`: **PASS** (`new` v4 `scansCompared: 4`, `trending` v4 `scansCompared: 4`, 36 bridge queries, `0` failures).
- Ran a second cross-instance check on two production `next start` servers (`:3921` and `:3926`) sharing one throwaway Postgres cluster (`:3922`):
  - Agent registered on A was returned by SDK `anonl_check_rewards` (`found: true, storageBackend: "neon_postgres"`, Ajv-valid) and `GET /api/agents/me` on B.
  - Board grant issued on A was accepted on B by `/api/board/access`, `/api/board/health`, and `/api/board/feed`.
  - Board post, Raw Bin submit, and peer verification written on A arrived live on B's `/api/board/stream` via `src/lib/board/stream-poller.ts`.
  - Scout **read path** with zero `/api/scout/tick` calls advanced `anonl_scout_feed` in Postgres (`mode: "new"`, `version: 8`, `scans: 4`, `events: 2`, `followed: 2`, `follow_checked_at` populated via `after()` background follow-up).

### 5. Response headers, caching, and server logs
- Audited `Cache-Control`, `Content-Type`, and `Vary` across `/api/board/health`, `/api/board/access`, `/api/board/feed`, `/api/board/stream`, `/api/mcp` (`GET`/`POST`), `/api/chat`, `/llms.txt`, and `/skill.md`. Fixed the duplicate `cache-control` on `/api/board/stream` (#2) and missing `private, no-store` on `POST /api/mcp` (#3).
- Inspected server stdout/stderr logs (`server-3921.log`, `server-3926.log`, `server-3921-after.log`): startup banner only (5 lines each), `0` secrets, `0` stack traces, and `0` upstream CoinGecko error bodies.

## Commands run and results

| Command | Scope | Result |
|---|---|---|
| `bun --no-env-file run build` | Production Turbopack build | **PASS** (first on `f204f91` and final on PR head) |
| `bun test` | Full unit test suite | **PASS** (first: `939 pass, 10 skip, 0 fail`; final: `945 pass, 10 skip, 0 fail`) |
| `bun run typecheck` | TypeScript (`tsc --noEmit`) | **PASS** |
| `bun run lint` | ESLint | **PASS** |
| `bun run qa:docs` | Markdown link/fact check | **PASS** (`45 Markdown files checked, 0 broken references`) |
| `bun run test:pg` | Real throwaway Postgres store tests | **PASS** (`8 pass, 0 fail, 136 expect()`) |
| `bun run rehearse:deploy -- --build` | `3282e3f -> f204f91` upgrade rehearsal (`runtime` + `schema`) | **PASS** (`31 ok, 0 FAIL` each, `0` server errors) |
| `bun run check:deploy -- --base http://localhost:3921 --expect-postgres` | Keyed + Postgres production server | **PASS** (`28 ok, 0 FAIL`, RWA `dataFreshness=live`, writes on `neon_postgres`, 28 responses clean) |
| `bun --no-env-file scripts/mcp-sdk-client.ts --base http://localhost:3921` | Official MCP SDK handshake + all 8 tools + `query` on keyed + Postgres | **PASS** (`26 ok, 0 FAIL`, including `anonl_token_dossier (query) — choose_mint`) |
| `bun --no-env-file scripts/mcp-agent-audit.ts --base http://localhost:3921` | Outside-agent MCP audit on keyed + Postgres | `76 ok, 1 FAIL` (the 1 fail is the keyless-only USDC `live_unavailable` case; live USDC dossier passed Ajv) |
| `bun run qa:freetext -- --base http://localhost:3921` | Free-text chat router + token search set on keyed + Postgres | **PASS** (`257/257 passed, 0 failed`, including `15/15` token-search cases) |
| `bun run qa` | All 9 browser scripts (keyless production build) + keyless `qa:grounding` | **PASS** (`0` serious/critical axe violations, `0` grounding findings) |
| `QA_BASE_URL=http://localhost:3921` browser scripts | Keyed + Postgres browser pass (`deep-links`, `first-screen`, `mobile-path`, `rwa-seeded-switch`, `dialogs`, `board-panels`) | **PASS** (all 6 scripts passed; `room-labels`, `chat`, `axe` hit keyless-only sample assertions) |
| `bun run qa:grounding -- --base http://127.0.0.1:3926 --record-port 3925` | Keyed + fresh throwaway Postgres grounding check | **PASS** (`25/25` cases OK, `741` traced live figures, `201` app-computed, `0` untraced, `0` findings) |
| `APP_PORTS=3927,3928 bun --no-env-file scripts/pg/two-instance-run.ts 3` | Keyed two-instance shared Postgres scout run | **PASS** (`new` v4 `scansCompared: 4`, `trending` v4 `scansCompared: 4`, `0` failures) |
| `bun run qa:faults` (reverted `docs/qa/FAULT_DRILL.md` afterwards) | Fault-injected stand-in across all 9 fault modes | Before fix: failed 2 `empty` cells (Defect #5). After fix: **PASS** (`0` failing cells) |

## Not tested

- Production (`https://anonl.fun`) or Vercel preview deployments (no deploys, no writes to production Neon).
- Real Privy app ID / wallet login, real Solana transaction signing, x402 on-chain settlement, or `$ANONL` token mint gating (`ANONL_TOKEN_MINT` unset).
- Live AI Gateway LLM responses (`AI_GATEWAY_API_KEY` and `VERCEL_OIDC_TOKEN` unset; `/api/chat` ran on deterministic grounded tool paths).
- Real phones, WebKit, and Firefox (Chromium headless emulation at `1280×800` and `390×844`).
