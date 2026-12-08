# Security re-audit since PR #18

AnOnL.fun. Re-audit of routes, MCP tools, and server functions added or changed after PR #18 (`5e5927b`, authenticate Board/Raw Bin writes, lock down verify, rate-limit abuse paths). Base of this work: `origin/main` at `286e881`.

Method: read every post-#18 route and the named surfaces; write a test that failed on `main` for each contained fix; dummy-marker and keyless production builds; grep `.next/static` and reachable JSON for the markers. No on-chain transactions, deploys, or social posts.

## Findings

| Severity | Where | Fixed or open | Notes |
| --- | --- | --- | --- |
| Low | `src/lib/agents/auth.ts` `isModerator` / `BIN_MODERATOR_KEY` | **Fixed** | Length short-circuit before `timingSafeEqual` leaked key length. Now SHA-256 both sides then constant-time compare, same pattern as `CRON_SECRET`. Tests in `src/lib/agents/auth.test.ts`. |
| Low | `src/lib/bin/vault.ts` `RAW_BIN_VAULT_KEY` | **Fixed** | File read a server secret without `import "server-only"`. Added the import; `vault.test.ts` mocks `server-only`. |
| Low | `src/app/api/rewards/route.ts` `FEE_ADMIN_KEY` | **Fixed** | Route read a server secret without `import "server-only"`. Added the import. Length-oracle compare on this key was fixed later (row below). |
| Low | `scripts/keyless-server.ts` `CRON_SECRET` | **Fixed** | Keyless/smoke/QA env blanked other secrets but not `CRON_SECRET`, so a parent shell could arm `GET /api/scout/tick`. Now blanked. Test in `scripts/keyless-server.test.ts`. |
| Low | `src/app/api/rewards/route.ts` `FEE_ADMIN_KEY` compare | **Fixed** (run 16) | Was `byteLength` then `timingSafeEqual`, which leaked the key length. Now `isAuthorizedFeeAdminKey` in `src/lib/rewards/fee-admin.ts` hashes both sides with SHA-256 and compares the 32-byte digests, same as the moderator key; an unset or empty key admits nobody. Tests: `src/lib/rewards/fee-admin.test.ts`. |
| Info | `GET /api/quote/seed` | **Open (product)** | Unauthenticated Jupiter; no `checkMarketRequest`. `feeBps` allowlist is `[180, 200]` and quotes cache 30s with a shared in-flight promise, so one isolate makes at most two Jupiter calls per 30s. |
| Info | Per-isolate rate limits and cg-live budget | **Open (product)** | `src/lib/http/rate-limit.ts` and `cg-live-guard.ts` state is per isolate. Bounds one instance; a global quota needs a shared store. |
| Info | `GET /api/chart` coinId | **Open (product)** | Any `/^[a-zA-Z0-9-]{1,64}$/` id is fetched. Cost is one CoinGecko chart per miss, admitted by the 60/min market limiter. |
| Info | MCP `Access-Control-Allow-Origin: *` | **Open (product)** | Public MCP for external agents. Tool calls are still 30/min per client. |
| Info | MCP tool text names `CRON_SECRET` / `DATABASE_URL` | **Open (product)** | Names, not values. Operators need to know the tick and store exist. |
| Info | `savedSamplesOnly={!hasCoinGeckoApiKey()}` | **Open (product)** | Boolean only, so the shell can tag saved samples. The key never crosses. |
| Info | `RATE_LIMITS` direct bucket ×10 | **Open (product)** | Off Vercel every caller shares `"direct"`. The factor keeps local QA from exhausting the ceiling; production uses `x-vercel-forwarded-for`. |

Hygiene regression: files that read `process.env.CRON_SECRET`, `BIN_MODERATOR_KEY`, `FEE_ADMIN_KEY`, or `RAW_BIN_VAULT_KEY` must start with `import "server-only"` (`src/lib/secret-hygiene.test.ts`). That list is separate from AGENTS.md §4 so a `next build` rewrite of AGENTS.md cannot drop it.

## Surfaces checked

Who can call, cost per call, what limits it, validation. Limits marked *isolate* are per process, not a fleet quota.

| Surface | Who | Cost | Limits | Validation |
| --- | --- | --- | --- | --- |
| `GET /api/quote/seed` | Anyone | 0 CoinGecko; Jupiter quote | Two `SEED_SWAP_FEE_BPS` values; 30s cache; shared in-flight. No per-IP limiter | `isSeedFeeBps`; else 400 `unsupported_fee`. `{ live: false }` on miss |
| `GET /api/scout/tick` | Bearer `CRON_SECRET` (Vercel Cron every 10m) | Two pool scans (shared 60s cache) + scout-feed write | Secret required; unset/short/wrong → 401 | SHA-256 both sides, `timingSafeEqual`; min length 16. Body is counts only |
| Scout feed store | Tick + `/scout` + `anonl_scout_log` | DB read/CAS write when `DATABASE_URL` is set | CAS on `version`; Zod `StoredFeedSchema` | neon tagged SQL; `mode` is `'new' \| 'trending'` |
| MCP `anonl_scan_pools` | Anyone (CORS `*`) | CoinGecko megafilter + token info (60s card cache) | `mcpToolCall` 30/min *isolate* | `mode` new\|trending only |
| MCP `anonl_token_dossier` | Anyone | Several CoinGecko onchain calls on a cache miss | 30/min MCP + 60 new mints/min global + 15/caller *isolate* | `isValidSolanaMint` `/^[1-9A-HJ-NP-Za-km-z]{32,44}$/` |
| MCP `anonl_scout_log` | Anyone | Read (and maybe advance) scout feed | 30/min MCP; scan cache 60s | `mode` new\|trending |
| `GET /api/cg-live/[...path]` | Anyone | 0 on cache hit / keyless; 1 CoinGecko on miss | Market 60/min/IP; 5s answer cache; 90 upstream/min *isolate* | Path is a tracked `rwa/{id}/trades` or Solana mint trades regex; no query keys; `..` and unknown paths 404. Upstream error text stays server-side |
| `GET /api/chart` | Anyone | 1 CoinGecko chart on miss | Market 60/min/IP; shared client cache | `coinId` alnum-hyphen ≤64; timeframe 24h/7d/30d/90d; extra keys 400 |
| `GET /api/coingecko/[...path]` | Anyone | 1 CoinGecko on miss (15s TTL) | Market 60/min/IP | Allowlist: `solana/trending`, `simple/price`, `simple/token_price/solana`. `vs_currencies=usd` only; coinId/mint regex |
| `/scan` `/scout` `/rwa` `/board` | Anyone | Redirect only | None (static) | Hardcoded relative `/?mode=board` or `/?q=` of an allowlisted chip. Homepage `q` is `allowedInitialPrompt` |
| `GET/POST /api/bin/[id]/anchor` | Anyone GET; POST plan needs owner/wallet proof | 1 read-only mainnet RPC | 30/min, `scaleDirectBucket: false` | `isAddress` / `isSignature`; unsigned plan; generic `rpc_unavailable`; no caller RPC URL |
| `POST /api/bin/[id]/verify` | Agent session or moderator header | DB write | `binVerify` 30/10min | Auth from credential, not body; no self-review; injection blocks pass; generic `verify_failed` |
| Mint / URL / free text into CoinGecko, Jupiter, RPC, DB | Chat, MCP, market routes, rewards wallet | As above | Market / MCP / dossier / chat 20/min | Mints base58 32–44; CoinGecko path `sanitizeCoinGeckoPath` (rejects `..`, URLs, `\\`); Jupiter mints via `address()`; SQL tagged; `logInternalError` logs id+kind only |

`cgFetchJson` always prefixes `https://pro-api.coingecko.com/api/v3/` after sanitizing the path. Caller input cannot choose the host.

## Secret-leak check

Built twice: keyless (the four names empty) and with dummy marker values for `COINGECKO_API_KEY`, `CRON_SECRET`, `BIN_MODERATOR_KEY`, and `DATABASE_URL`. Production `next start` on `127.0.0.1:3057` for the dummy build.

| Check | Result |
| --- | --- |
| Dummy markers in `.next/static` | None |
| Keyless `.next/static` | None |
| Dummy markers in HTML/JSON from `/`, `/api/mcp`, `/api/quote/seed`, `/api/scout/tick` (no header and matching Bearer), `/api/chart`, `/api/cg-live/*` (allowlisted and `..`), `/api/coingecko/*`, `/api/rewards`, `/api/bin/list`, `/api/feeds/unified`, `/api/rwa/circle-internet-group`, `/api/launchpad`, `/api/alpha/feed`, MCP `tools/list` / `anonl_scan_pools` / `anonl_token_dossier`, moderator verify of a missing drop, `/llms.txt`, `/skill.md` | None |
| Dummy markers in the `next start` log | None |
| `/scan` `/scout` `/rwa` `/board` | 307 to a relative `/?…` |
| `/api/cg-live/simple/price` and `…/tokens/../simple/price/trades` | 404 |
| `/api/coingecko/ping` | 404 |
| `/api/chart?coinId=../../etc` | 400 |
| Dummy `DATABASE_URL` on `GET /api/rewards` | 503, no connection string in the body |

`import "server-only"` is present on every non-test file that reads `process.env.COINGECKO_API_KEY`, `CRON_SECRET`, `BIN_MODERATOR_KEY`, `FEE_ADMIN_KEY`, `RAW_BIN_VAULT_KEY`, or `DATABASE_URL` after this change (`vault.ts` and `rewards/route.ts` were the gaps).

## Tests added

- `src/lib/agents/auth.test.ts` — hash-then-compare; unset/short/wrong-length refused.
- `src/lib/secret-hygiene.test.ts` — runtime secrets require `import "server-only"`.
- `scripts/keyless-server.test.ts` — keyless env blanks `CRON_SECRET`.
- `src/lib/coingecko/public-route.test.ts` — cg-live rejects `..` path segments.
- `src/lib/deep-links.test.ts` — deep-link hrefs stay relative (`/?…`, no `//`, no scheme).

Each of the first three failed on `main` before the matching code change. No existing assertion was removed or weakened.
