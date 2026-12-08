# Security Audit 2 — Post-PR #18 Delta Audit

- **Base commit audited:** `0d6bbfb` (`origin/main`, covering changes added after the initial PR #18 audit and the PR #68 re-audit in [SECURITY_AUDIT_2.md](../submission/SECURITY_AUDIT_2.md)).
- **Scope:** Secret exposure and full git history scan, proxy abuse and fault-drill loopback overrides, write/cron authentication, SQL/HTML/terminal/prompt injection, Solana Actions fee and header enforcement, and High/Critical dependency reachability.
- **Urgent secret-exposure check:** **None found.** Full git history scan across all commits and objects found zero committed real secrets, and `.next/static` contains zero server secret names or key values.
- **Out-of-bounds paths (read-only audit only, not edited):** `src/contracts/**`, `src/app/api/scout/**`, `src/lib/ai/scout*`, `src/lib/scout*`, deck, and film files.

---

## Findings Table

| ID | Severity | Area | File & Line | Verification / Repro | Status |
|---|---|---|---|---|---|
| SA2-01 | High | Proxy / SSRF | `src/app/api/chat/route.ts:350-374`, `src/lib/ai/data-sources.ts:303`, `src/lib/ai/data-sources.ts:576`, `src/lib/ai/data-sources.ts:653`, `src/lib/ai/data-sources.ts:694`, `src/lib/ai/data-sources.ts:725` | Previously `POST /api/chat` derived `origin` from `request.url` and performed outbound `fetch()` self-hops to `/api/rwa/[assetId]`, `/api/alpha/feed`, `/api/confidential`, `/api/bin/list`, and `/api/launchpad`. Replaced all 5 self-hops with direct in-process calls, pinned non-loopback and Vercel Blink URLs to `NEXT_PUBLIC_APP_URL` via `resolveChatOrigin(request)` (while keeping loopback origins for local/CI loopback servers), and set `redirect: "error"` on `fetchJsonWithTimeout`. Verified by unit tests in `src/lib/http/security-audit-2.test.ts` (zero requests hit a spoofed origin) and local keyless curl #11 below. | **Fixed** |
| SA2-02 | High | Proxy / Quota | `src/app/api/alpha/feed/route.ts:4-16`, `src/lib/alpha/news-feed.ts:245`, `src/lib/alpha/news-feed.ts:439-455` | Previously `GET /api/alpha/feed` (and MCP `anonl_read_board`) had no rate limit and no shared cache, triggering 3 CoinGecko Pro calls + 3 x4o2 calls per request, and had no 405 handlers or redirect protection. Added `checkMarketRequest` (60 req/min/IP), 405 handlers for non-GET verbs, a 45 s shared in-flight cache via `getCoinGeckoCache().getOrLoad`, `redirect: "error"`, `https:`-only item links, and upstream text sanitization. Verified by `src/lib/http/security-audit-2.test.ts` and curl #4 below. | **Fixed** |
| SA2-03 | High | Prompt Injection | `src/lib/ai/agent.ts:62-80`, `src/app/api/chat/route.ts:373-374` | Previously arbitrary `activeWallet` and `referralCode` strings from `POST /api/chat` JSON were interpolated directly into the `ToolLoopAgent` system prompt. Added strict allowlists (`sanitizeChatWallet` requiring Solana base58 32–44 chars; `sanitizeChatReferralCode` requiring `/^[A-Za-z0-9_-]{3,32}$/`) plus an explicit untrusted-data boundary rule in `buildAnOnLInstructions`. Verified by `src/lib/http/security-audit-2.test.ts`. | **Fixed** |
| SA2-04 | Medium | Proxy / Loopback | `src/lib/http/loopback-url.ts:5-29`, `src/lib/coingecko/client.ts:80-90`, `src/lib/coingecko/client.ts:311`, `src/lib/solana/jupiter.ts:90`, `src/lib/solana/jupiter.ts:130-132`, `src/lib/solana/jupiter.ts:203`, `src/lib/solana/jupiter.ts:256`, `src/lib/x402/payment-engine.ts:106` | Previously: (a) `isLoopbackHttpUrl` accepted WHATWG-canonicalized decimal/hex/octal/short IPv4 (`2130706433`, `0x7f000001`, `127.1`), userinfo, query, and fragment; (b) CoinGecko SDK, `cgFetchJson`, `jupiterFetch`, and `payment-engine.ts` defaulted to `redirect: "follow"`, risking redirect escape and cross-origin forwarding of `x-cg-pro-api-key` / `x-api-key`; (c) `buildJupiterSwap` sent `JUPITER_API_KEY` even to a loopback `JUPITER_V2_URL`; (d) Jupiter v2 simulation bypassed `mainnetRpc()` / `SOLANA_RPC_ONLY=1`. Enforced literal loopback authority check, `redirect: "error"` across all authenticated upstream fetches, strict `origin === "https://api.jup.ag"` gating for `x-api-key`, and `mainnetRpc()` for simulation. Verified by `src/lib/http/loopback-url.test.ts` and `src/lib/http/security-audit-2.test.ts`. | **Fixed** |
| SA2-05 | Medium | Secret / Log Hygiene | `src/lib/ai/agent.ts:119-124` | Previously `createAnOnLAgent.onError` logged the first line of raw upstream `error.message` via `console.warn`, which could expose upstream API keys or URLs in server logs. Replaced with `logInternalError("ai.gateway", error)` (generic error id + class name only). Verified by `src/lib/http/security-audit-2.test.ts`. | **Fixed** |
| SA2-06 | Medium | Proxy / Quota | `src/lib/coingecko/public-route.ts:10-29`, `src/app/api/coingecko/[...path]/route.ts:23-53` | Previously `/api/coingecko/solana/trending` accepted arbitrary `page` integers (enabling cache-key busting) and `/api/coingecko/[...path]` had no global per-isolate upstream miss cap. Capped `page` to `1..10` (`MAX_TRENDING_PAGE`) and added a global per-isolate upstream miss budget (`COINGECKO_PROXY_UPSTREAM_PER_MINUTE = 120`, 0 spent on cache hits or keyless mode, 429 + `Retry-After` on exhaustion). Verified by `src/lib/http/security-audit-2.test.ts` and curl #1 below. | **Fixed** |
| SA2-07 | Medium | Write Auth / Hygiene | `src/lib/http/rate-limit.ts`, `src/app/api/launchpad/route.ts:109-112`, `src/lib/launchpad/store.ts:185-225`, `src/app/api/referrals/route.ts:23-26` | Previously `POST /api/launchpad` and `POST /api/referrals` had no rate limit and no JSON body byte cap, and launchpad fields accepted raw ANSI/bidi control sequences. Added `RATE_LIMITS.launchpadCreate` (10/10 min) and `RATE_LIMITS.referrals` (20/10 min), bounded `readJsonObject` (64 KiB / 2 KiB), and `cleanLine`/`cleanText` stripping on launchpad text fields. Verified by `src/lib/http/security-audit-2.test.ts` and curl #9 below. | **Fixed** |
| SA2-08 | Medium | Prompt & Terminal Injection | `src/lib/coingecko/pool-scan.ts:217-219`, `src/lib/ai/pool-scan-card.ts:73`, `src/lib/ai/pool-scan-props.ts:66`, `src/lib/agents/mcp.ts:439-440`, `src/lib/board/terminal-commands.ts:235-236`, `src/lib/board/terminal-commands.ts:258`, `src/lib/board/terminal-commands.ts:303` | Previously deployer-chosen CoinGecko pool names, symbols, and DEX names in `/scan` and MCP `anonl_scan_pools` were not passed through `sanitizeUpstreamText` or labelled as untrusted data (`untrustedText`), MCP `anonl_read_board` lacked an `untrustedText` label, and terminal feed/list commands echoed unstripped upstream control characters. Added `sanitizeUpstreamText` in `shapeScanRow`, `untrustedText` metadata and tool-description warnings on scan cards and MCP `anonl_scan_pools`/`anonl_read_board`, and `cleanLine` in `terminal-commands.ts`. Verified by `src/lib/http/security-audit-2.test.ts` and curl #10 below. | **Fixed** |
| SA2-09 | Low | Auth | `src/lib/rewards/fee-admin.ts:5-14` | Previously `PATCH /api/rewards` accepted any non-empty `FEE_ADMIN_KEY` (even 1 character). Added `MIN_FEE_ADMIN_KEY_LENGTH = 16` to match `CRON_SECRET` and `BIN_MODERATOR_KEY` fail-closed hardening. Verified by `src/lib/rewards/fee-admin.test.ts`. | **Fixed** |
| SA2-10 | Low | Cache Poisoning | `src/app/llms.txt/route.ts:12`, `src/app/skill.md/route.ts:12` | Previously `/llms.txt` and `/skill.md` always returned `Cache-Control: public, max-age=300` even when `NEXT_PUBLIC_APP_URL` was unset and the rendered origin came from `Host`. Changed to return `Cache-Control: private, no-store` and `Vary: Host` whenever `NEXT_PUBLIC_APP_URL` is unset (retaining `public, max-age=300` when pinned). Verified by `src/lib/http/security-audit-2.test.ts` and curl #6 below. | **Fixed** |
| SA2-11 | Low | Secret Hygiene | `.env.example`, `src/lib/secret-hygiene.test.ts` | `RAW_BIN_VAULT_KEY` was omitted from `.env.example`, and `src/lib/secret-hygiene.test.ts` checked `import "server-only"` only on a subset of secret env vars. Documented blank `RAW_BIN_VAULT_KEY=` in `.env.example` and expanded `src/lib/secret-hygiene.test.ts` to enforce `import "server-only"` on every server secret (`COINGECKO_API_KEY`, `COINGECKO_PRO_API_KEY`, `DATABASE_URL`, `CDP_API_KEY_*`, `PRIVY_APP_SECRET`, `KEEPER_SOLANA_PRIVATE_KEY`, `CRON_SECRET`, `RAW_BIN_VAULT_KEY`, `BIN_MODERATOR_KEY`, `FEE_ADMIN_KEY`, `AI_GATEWAY_API_KEY`, `VERCEL_OIDC_TOKEN`, `JUPITER_API_KEY`, `X402_API_KEY`). | **Fixed** |
| SA2-12 | Info / Product | Auth (Known since PR #18) | `src/app/api/bin/[id]/verify/route.ts:36-70`, `src/app/api/agents/register/route.ts` | Any newly registered agent (`POST /api/agents/register`, 10/10 min/IP) can submit a peer verdict on another agent's Raw Bin drop without a stake or reputation gate. Self-review (`403`), duplicate verdicts (`409`), and passing drops flagged medium/high by the prompt-injection scanner (`422`) remain enforced. | **Open (product decision)** |
| SA2-13 | Info / Product | Auth | `src/app/api/launchpad/route.ts:109`, `src/components/launchpad/LaunchpadDrawer.tsx` | `POST /api/launchpad` permits unauthenticated preview launch creation to support the public launchpad drawer. Hardened with rate limit, body cap, and control-char sanitization (SA2-07). | **Open (product decision)** |
| SA2-14 | Info / Ops | Crypto Config | `src/lib/bin/vault.ts:27` | When `RAW_BIN_VAULT_KEY` is unset, Raw Bin AES-256-GCM encryption falls back to a deterministic dev key (`anonl-raw-bin-dev-key`) so local/test processes can decrypt across restarts. Production deployments must set a random 32-byte `RAW_BIN_VAULT_KEY` (documented in `.env.example`). | **Open (ops / dev-mode decision)** |
| SA2-15 | Info / Ops | Concurrency & Quotas | `src/app/api/rewards/route.ts:22`, `src/app/api/referrals/route.ts:8`, `src/lib/http/rate-limit.ts` | `GET /api/rewards` and `GET /api/referrals` run `updateRewards()`, taking a Postgres `FOR UPDATE` row lock on `anonl_rewards_state` even on read-only requests; rate limits and upstream budgets are per-isolate rather than backed by shared Redis/Postgres storage. | **Open (architectural note)** |

---

## Local Keyless Verification (`http://127.0.0.1:3770`)

Build and start a keyless local production server on port 3770:

```bash
COINGECKO_API_KEY= COINGECKO_PRO_API_KEY= DATABASE_URL= CRON_SECRET= BIN_MODERATOR_KEY= FEE_ADMIN_KEY= RAW_BIN_VAULT_KEY= AI_GATEWAY_API_KEY= VERCEL_OIDC_TOKEN= NEXT_PUBLIC_APP_URL= bun --no-env-file run build
COINGECKO_API_KEY= COINGECKO_PRO_API_KEY= DATABASE_URL= CRON_SECRET= BIN_MODERATOR_KEY= FEE_ADMIN_KEY= RAW_BIN_VAULT_KEY= AI_GATEWAY_API_KEY= VERCEL_OIDC_TOKEN= NEXT_PUBLIC_APP_URL= PORT=3770 bun --no-env-file run start
```

Reviewer verification commands (all confirmed against the local build above):

1. **Trending page bound (`400`)** — `SA2-06`:
   ```bash
   curl -i "http://127.0.0.1:3770/api/coingecko/solana/trending?duration=24h&page=999999"
   # Observed: HTTP 400 {"ok":false,"error":"Invalid market data query"}
   ```
2. **Unallowlisted CoinGecko proxy path (`404`)**:
   ```bash
   curl -i "http://127.0.0.1:3770/api/coingecko/ping"
   # Observed: HTTP 404 {"ok":false,"error":"Unknown market data route"}
   ```
3. **Unallowlisted `cg-live` path (`404`)**:
   ```bash
   curl -i "http://127.0.0.1:3770/api/cg-live/simple/price?ids=solana&vs_currencies=usd"
   # Observed: HTTP 404 {"ok":false,"error":"Unknown market data route"}
   ```
4. **Alpha feed method restriction (`405`) and cached GET (`200`)** — `SA2-02`:
   ```bash
   curl -i -X POST "http://127.0.0.1:3770/api/alpha/feed"
   # Observed: HTTP 405
   curl -sS "http://127.0.0.1:3770/api/alpha/feed" | head -c 200
   # Observed: HTTP 200 JSON payload
   ```
5. **Scout cron fails closed when `CRON_SECRET` is unset (`401`)**:
   ```bash
   curl -i "http://127.0.0.1:3770/api/scout/tick"
   # Observed: HTTP 401 {"ok":false,"error":"unauthorized"}
   ```
6. **Discovery docs refuse public caching when origin is derived from `Host`** — `SA2-10`:
   ```bash
   curl -sSI "http://127.0.0.1:3770/llms.txt" | grep -iE '^(HTTP/|cache-control:|vary:)'
   curl -sSI "http://127.0.0.1:3770/skill.md" | grep -iE '^(HTTP/|cache-control:|vary:)'
   # Observed: cache-control: private, no-store and Vary: ..., Host, ...
   ```
7. **Solana Actions headers and ignored crafted fee/treasury query params**:
   ```bash
   curl -i "http://127.0.0.1:3770/api/actions/swap?feeBps=9999&platformFeeBps=9999&feeAccount=FakeAccount1111111111111111111111111111111&treasuryWallet=FakeTreasury111111111111111111111111111111"
   # Observed: HTTP 200, Access-Control-Allow-Origin: *, X-Action-Version: 2.2.1,
   # X-Blockchain-Ids: solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp, "Platform fee 2.00%."
   ```
8. **Actions rules manifest (`/actions.json`)**:
   ```bash
   curl -i "http://127.0.0.1:3770/actions.json"
   # Observed: HTTP 200, Access-Control-Allow-Origin: *, maps /blink/* and /swap
   ```
9. **Launchpad control-character stripping** — `SA2-07`:
   ```bash
   curl -sS -X POST -H 'content-type: application/json' \
     -d '{"name":"\u001b[31mSafe\u202eToken","symbol":"SAFET","description":"\u001b]52;c;abc\u0007 Clean thesis","quoteAsset":"SOL"}' \
     "http://127.0.0.1:3770/api/launchpad"
   # Observed: HTTP 201 with ESC (\u001b), BEL (\u0007), and RLO (\u202e) stripped
   ```
10. **MCP `anonl_scan_pools` untrusted-text boundary** — `SA2-08`:
    ```bash
    curl -sS -X POST -H 'content-type: application/json' \
      -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"anonl_scan_pools","arguments":{}}}' \
      "http://127.0.0.1:3770/api/mcp"
    # Observed: HTTP 200 with structuredContent.untrustedText.fields listing
    # ["rows[].pair","rows[].tokenSymbol","rows[].dexName"]
    ```
11. **Deterministic chat without outbound HTTP self-hops** — `SA2-01`:
    ```bash
    curl -sS -X POST -H 'content-type: application/json' \
      -d '{"messages":[{"role":"user","content":"/rwa crcl"}]}' \
      "http://127.0.0.1:3770/api/chat" | head -c 240
    # Observed: HTTP 200 SSE stream served in-process
    ```
12. **Raw Bin verify unauthenticated rejection (`401`)**:
    ```bash
    curl -i -X POST -H 'content-type: application/json' \
      -d '{"verdict":"pass","rating":5,"comment":"ok"}' \
      "http://127.0.0.1:3770/api/bin/nonexistent/verify"
    # Observed: HTTP 401 {"error":"reviewer_session_required",...}
    ```

---

## Dependencies (`bun audit` — High & Critical Only)

Ran `bun audit` on `bun.lock`: **0 Critical, 3 High** (plus 4 Moderate omitted per scope). None of the 3 High advisories are reachable on production runtime paths:

| Package | Advisory | Severity | Dependency Path | Reachable? |
|---|---|---|---|---|
| `bigint-buffer@1.1.5` | `GHSA-3gc7-fjrx-p6mg` (buffer overflow in `toBigIntLE()`) | High | `@solana/spl-token` → `@solana/buffer-layout-utils` → `bigint-buffer` | **No.** Zero imports of `@solana/spl-token` exist anywhere in `src/` or `scripts/` (app uses `@solana-program/token` and `@solana-program/token-2022`). |
| `ws@8.21.0` | `GHSA-37g9-w4hg-h9qr` (memory DoS via unbounded pong responses, `<8.23.0`) | High | `@coinbase/cdp-sdk`, `@privy-io/react-auth`, `@x402/evm`, `@x402/extensions` → `viem` → `isows` → `ws` | **No.** App runs no `ws.WebSocketServer` and does not open EVM WebSocket connections to untrusted hosts. Solana WS packages (`@solana/rpc-subscriptions-channel-websocket`, `rpc-websockets`) already resolve patched `ws@8.23.1`. |
| `zod@3.22.4`, `zod@4.1.11` | `GHSA-mrhx-c7xc-m3w5` (memory exhaustion on oversized constrained collections, `<4.6.6`) | High | Nested transitive copies (`@reown/appkit-wallet`, `@vercel/cli-config`) | **No on server request paths.** Direct app code, API routes, contracts, and MCP handlers all resolve patched `zod@4.6.7`. |

---

## Checked and Found Sound

1. **Git history & client bundle secret hygiene:**
   - Scanned the complete git history (`git log --all -p` and all reachable blobs) for CoinGecko `CG-` keys, `postgres://` credentials, PEM private keys, 64-byte Solana secret arrays / base58 private keys, `sk-`/`ghp_`/`AIza`/`AKIA`/`vck_`/JWT tokens, Neon hostnames, RPC query keys, and CDP credentials. Zero real secrets exist in history (only `.env.example` placeholders, public mainnet transaction signatures in `docs/SOLANA.md`, `README.md`, and `src/lib/coingecko/token-dossier-sample.ts`, a public Sui object ID in `src/lib/coingecko/sample-fallback.ts`, and dummy test literals).
   - Every non-test file in `src/` reading any secret env var begins with `import "server-only";`, enforced by `src/lib/secret-hygiene.test.ts`.
   - Grepping `.next/static` after a keyless production build produced zero hits for `COINGECKO_API_KEY`, `COINGECKO_PRO_API_KEY`, `DATABASE_URL`, `KEEPER_SOLANA_PRIVATE_KEY`, `PRIVY_APP_SECRET`, `CDP_API_KEY`, `CRON_SECRET`, `RAW_BIN_VAULT_KEY`, `BIN_MODERATOR_KEY`, `FEE_ADMIN_KEY`, `JUPITER_API_KEY`, `X402_API_KEY`, `VERCEL_OIDC_TOKEN`, or `CG-` key patterns (only 3 occurrences of the literal help-text string `AI_GATEWAY_API_KEY` inside `@ai-sdk/gateway`).
2. **Scout cron & Postgres scout store (audited read-only per lane boundary):**
   - `src/app/api/scout/tick/route.ts` and `src/lib/ai/scout-tick.ts` validate `Authorization: Bearer <CRON_SECRET>` using SHA-256 + `crypto.timingSafeEqual`, require at least 16 characters, and fail closed (`401`, `Cache-Control: no-store`) when `CRON_SECRET` is unset or short.
   - `src/lib/ai/scout-feed-store.ts` uses parameterized queries (`$1`, `$2`, ...) with `pg` and validates rows through Zod (`StoredFeedSchema`).
   - `src/lib/agents/scout-text.ts` (`quotedPoolName`) withholds instruction-like pool names before inserting them into scout copy.
   - `src/lib/ai/scout-tick.ts:89-93` passes `countingFetch` into `getCoinGeckoClient`, which automatically inherits `redirect: "error"` from `wrapFetchWithOneBlipRetry` in `src/lib/coingecko/client.ts`.
3. **Allowlisted proxies & MCP budgets:**
   - `/api/cg-live/[...path]` allows only Solana pool trades (`onchain/networks/solana/pools/<mint>/trades`) with strict base58 pool validation, 60 req/min/IP rate limit, and global per-isolate miss budget.
   - `/api/coingecko/[...path]` restricts upstream paths to an explicit allowlist (no arbitrary CoinGecko path or host traversal) and now enforces `page <= 10` plus a 120/min global miss budget.
   - `/api/mcp` enforces 40 req/min/IP rate limit, 64 KiB JSON body cap, per-caller upstream budgets (`scan`, `dossier`, `trades`, `quote`), and exposes 8 tools without leaking server secrets or internal stack traces.
4. **Parameterized SQL across all Postgres stores:**
   - Audited all Postgres stores (`src/lib/agents/store.ts`, `src/lib/bin/store.ts`, `src/lib/board/post-store.ts`, `src/lib/board/message-db.ts`, `src/lib/launchpad/store.ts`, `src/lib/rewards/store.ts`, `src/lib/solana/blinks.ts`, `src/lib/ai/scout-feed-store.ts`, and `src/lib/db/neon.ts`). All queries use parameterized `neon` tagged template literals or `pg` `$n` placeholders; zero SQL string interpolation.
5. **HTML / XSS / SVG / OG image rendering:**
   - Zero occurrences of `dangerouslySetInnerHTML`, `innerHTML`, or `eval` across `src/`.
   - Dynamic `href` sinks (`src/components/cards/TradeRecapCard.tsx`, `src/components/cards/TokenDossierCard.tsx`, `src/components/cards/ScoutLogCard.tsx`) validate URLs against strict `https:`/`/` allowlists or Solana base58 regexes.
   - OG share card (`src/lib/og/share-card.tsx`) renders static branding copy via `next/og` (`ImageResponse`) with zero user-controlled query parameters; `src/app/api/actions/icon/route.ts` serves a static SVG.
6. **Raw Bin vault, commitments, unlock, and memo anchor:**
   - AES-256-GCM encryption (`src/lib/bin/vault.ts`) with authenticated tags and HMAC-SHA256 v2 commitments (`binAnchorScheme`) keep un-unlocked ciphertext and full prompt-injection findings out of `publicView()`.
   - `/api/bin/[id]/unlock` gates decryption behind verified payment / x402 / `$ANONL` credit settlement; `/api/bin/[id]/anchor` requires Ed25519 wallet ownership (`authorizeWallet`).
7. **Solana Actions & fee bounds:**
   - `public/actions.json`, `next.config.ts`, `src/app/api/actions/swap/route.ts`, `src/app/api/actions/blink/[cardId]/route.ts`, and `src/app/api/actions/receipt/[hash]/route.ts` consistently emit `ACTIONS_CORS_HEADERS`, `X-Action-Version: 2.2.1`, and `X-Blockchain-Ids: solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp`.
   - Fee basis points are read strictly from server-side `FeeConfig` (capped at `<= 500` bps in `src/lib/rewards/fee-split.ts`), and the Jupiter `feeAccount` ATA is derived exclusively from `process.env.PROTOCOL_FEE_TREASURY_WALLET` + validated `inputMint`. Query parameters like `feeBps`, `platformFeeBps`, `feeAccount`, and `treasuryWallet` are ignored.

---

## Not Checked

- **Live production (`https://anonl.fun`):** Intentionally not probed; all HTTP verifications were executed against a local keyless production build on `http://127.0.0.1:3770` and automated unit tests.
- **Live Postgres concurrency & load testing:** The 9 Postgres integration tests in `src/lib/ai/scout-feed-store.pg.test.ts` were skipped (no live `DATABASE_URL` in this audit environment); lock contention on `anonl_rewards_state` (`SA2-15`) was identified by static analysis only.
- **On-chain mainnet execution & third-party settlement:** No mainnet Solana transactions, live Jupiter v2 swaps, Privy wallet sessions, or live Coinbase CDP x402 settlements were executed.
- **Interactive browser security testing:** No automated browser/CSP penetration testing against rendered third-party wallet modals (`@privy-io/react-auth`).
