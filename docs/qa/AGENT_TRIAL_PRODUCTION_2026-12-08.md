# Outside-Agent Production Trial — 2026-12-08

- **Target:** `https://anonl.fun` (read-only; 52 total HTTP requests, 0 writes, 0 payments, 0 `/api/chat` model calls)
- **Prior audits checked:** [MCP_AGENT_AUDIT.md](./MCP_AGENT_AUDIT.md), [PRODUCTION_CHECK.md](./PRODUCTION_CHECK.md), [PRODUCTION_WALK_2026-12-08.md](./PRODUCTION_WALK_2026-12-08.md)

## Cold Trial Results

| Step | Call | Result | Verdict |
| --- | --- | --- | --- |
| Discover | `GET /llms.txt`, `GET /skill.md`, `GET /api/mcp` | `200` (0.14s / 0.13s / 0.19s); SSE `GET` `405`; `DELETE` `405` (`Allow: GET, POST, OPTIONS`) | Pass (gaps on HTTP/x402 paths below) |
| Discover | `GET /actions.json`, `GET /api/actions/icon`, `GET /api/actions/blink/sol-usdc` | `200` (0.16s), `200` SVG (0.16s), `404` clean JSON `Blink not found` (0.29s) | Pass |
| Discover | `GET /api/agents/register`, `GET /api/agents/me` | `200` (0.38s, `neon_postgres`, 6 desks), `401` Bearer hint (0.09s) | Pass |
| Discover | `GET /api/alpha/feed`, `GET /api/alpha/pulse` | `200` (1.80s, `partly_saved`, 19 items, attribution+disclaimer), `200` (0.10s, 6 rooms) | Pass |
| Discover | `GET /api/board`, `/api/board/messages`, `/api/board/preview`, `/api/board/stream` | `/api/board` `200` discovery JSON only; `messages` `401`; `preview` `200` sample; `stream` `--max-time 2` timeout | Defect (docs conflated board routes) |
| Discover | `GET /api/rewards`, `/api/launchpad`, `/api/actions/swap` | `200` (0.22s / 0.17s / 0.15s); `swap` ignores pair query params, returns static `SOL -> USDC` | Acceptable (doc mismatch fixed) |
| Discover | `GET /api/rwa/circle-internet-group`, `/api/chart?coinId=solana&timeframe=7d`, `/api/bin/list` | `200` live RWA (1.07s), `200` 35-pt chart (0.22s, no `dataFreshness`), `200` bin list (0.19s) | Defect (undocumented in `llms.txt`/`skill.md`) |
| MCP Init | `initialize`, `notifications/initialized`, `tools/list`, batch array | `200` (0.08s, `2025-11-25`), `202` empty (0.09s), `200` 8 tools (0.09s), batch `-32600` (0.10s) | Pass |
| MCP Tools | `anonl_submit_bin` | `200` (0.08s), matches schema; forwards to `POST /api/bin/submit` | Pass |
| MCP Tools | `anonl_read_board` (`room: "rwa-stocks"`) | `200` (2.61s), `partly_saved`, 19 feed + 1 pulse, attribution + disclaimer present | Defect (`verifiedBoard` doc misleading) |
| MCP Tools | `anonl_create_blink` (`SOL -> WIF`, 0.5) | `200` (0.09s), WIF mint resolved, computed disclaimer present; returned `POST /api/actions/swap` | Defect (non-SOL/USDC uses `/api/x402/swap`) |
| MCP Tools | `anonl_scan_pools` (`new`, `trending`) | `200` (0.51s, 0.53s), `live`, 6 rows each, attribution + disclaimer present; undeclared `liveLookups` | Defect (`outputSchema` missing `liveLookups`) |
| MCP Tools | `anonl_scout_log` (`new`) | `200` (0.16s), `live`, `postgres`, 30 scans, observed scorecard; undeclared `scorecard` fields | Defect (`outputSchema` missing 3 fields) |
| MCP Tools | `anonl_token_dossier` (WIF mint, `query: "popcat"`) | `200` (1.47s / 0.34s), `live`, full `holdersTraders` (`ok`) + `choose_mint` (4 candidates) | Pass |
| MCP Tools | `anonl_check_rewards` (`handle: "anon#7741"`) | `200` (0.08s), `found: true`, leaked placeholder `walletAddress`/`privyUserId`, `storageBackend: "memory"` | Defect (privacy + `storageBackend` clarity) |
| MCP Faults | Unknown tool / missing args / malformed mint | `-32602` lists 8 tools; `isError: true` on `submit_bin`; `-32602` + WIF/`query` hints on `token_dossier` | Pass |
| x402 Gate | Guessed x402 paths, `POST /api/x402/swap`, `GET /api/x402/board` | Guesses `404`; `x402/swap` `400` (`Invalid swap request`); `x402/board` `402` (0.36s) + valid `PAYMENT-REQUIRED` | Defect (`x402/*` routes undocumented) |

Decodable `PAYMENT-REQUIRED` header on `GET /api/x402/board` (x402 v2, `$0.01`, `resource.url: https://anonl.fun/api/x402/board`):
- Solana Mainnet `exact` USDC (`EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v`): `10000`
- Base `exact` (`eip155:8453`) USDC: `10000`
- Solana Mainnet `solana-transfer` native SOL (`11111111111111111111111111111111`): `167336`

## End-to-End Task Transcript

Goal: *"find one Solana long-tail token worth a closer look right now, explain why with figures and their source, and get a swap preview for it."*

1. `POST /api/mcp` `tools/call` `anonl_scan_pools` (`{"mode":"new"}` and `{"mode":"trending"}`) -> live CoinGecko data (`asOf: 2026-12-08T22:05:55.565Z` / `22:07:02.200Z`). `CLAUDIA / SOL` (`2j5SaS7xy776qCBpyPQbZjyQSAtKiFgrwjfErthnW2ZM`) appeared in both feeds with `riskTag: "no_flags"` and `gtScore: 93.25`.
2. `POST /api/mcp` `tools/call` `anonl_token_dossier` (`{"mint":"2j5SaS7xy776qCBpyPQbZjyQSAtKiFgrwjfErthnW2ZM"}`) -> live `Data by CoinGecko API` (`asOf: 2026-12-08T22:07:02.345Z`): PumpSwap pool created `2026-10-07T01:44:30Z`, liquidity `$549,308`, 24h volume `$1,487,454`, price `$0.01408` (+8.99% 24h), FDV `$13.32M`, `19,120` holders (+5.71% app-computed over ~7d), top-10 share `20.31%` (top 3: 4.47% / 2.35% / 2.32%), mint/freeze revoked, `0 of 6 flags` (`App-computed — not a CoinGecko field.`), 48 1h candles, last trade 2m prior, `swapSymbol: null`.
3. `POST /api/mcp` `tools/call` `anonl_create_blink` (`{"inputSymbol":"SOL","outputSymbol":"CLAUDIA","amount":0.1}`) -> `isError: true` (catalog-only: `SOL, USDC, BONK, JUP, WIF`). Follow-up `GET /api/actions/swap?inputMint=So11111111111111111111111111111111111111112&outputMint=2j5SaS7xy776qCBpyPQbZjyQSAtKiFgrwjfErthnW2ZM&amount=0.1` ignored query mints and returned the static `SOL -> USDC` Action.

**Assembly verdict:** Discovery and long-tail metrics assembled cleanly without guessing; swap preview for a long-tail mint is intentionally unavailable because swap execution is gated to the 5 verified catalog mints plus live RWA tokens.

## Defects: Fixed vs Left Alone

- **Fixed — `anonl_create_blink` swap endpoint mismatch** ([src/lib/agents/mcp.ts](../../src/lib/agents/mcp.ts), [src/lib/agents/skill-doc.ts](../../src/lib/agents/skill-doc.ts)): now emits `POST /api/actions/swap` only for `SOL -> USDC` and `POST /api/x402/swap` (with payload schema) for `BONK`/`JUP`/`WIF`/`USDC -> SOL`, plus `GET /api/quote/seed` reference.
- **Fixed — `anonl_check_rewards` leaked placeholder wallet/Privy fields** ([src/lib/agents/mcp.ts](../../src/lib/agents/mcp.ts)): strips `walletAddress` and `privyUserId` for all handles (matching the tool contract) and clarifies `storageBackend` (`memory` for seeded/cached desks vs `neon_postgres`).
- **Fixed — Incomplete live `outputSchema` declarations** ([src/lib/agents/mcp.ts](../../src/lib/agents/mcp.ts)): added optional `liveLookups` on `anonl_scan_pools` and `scorecard.{attribution, attributionUrl, computedDisclaimer}` on `anonl_scout_log`.
- **Fixed — Undocumented HTTP/x402 & misleading `/api/board` docs** ([src/lib/agents/llms-txt.ts](../../src/lib/agents/llms-txt.ts), [src/lib/agents/skill-doc.ts](../../src/lib/agents/skill-doc.ts), [src/lib/agents/onboarding-prompts.ts](../../src/lib/agents/onboarding-prompts.ts), [src/lib/agents/mcp.ts](../../src/lib/agents/mcp.ts)): documented `GET /api/board/preview`, `GET /api/board/feed`, `GET /api/board/stream`, `GET /api/x402/board`, `GET /api/x402/unlock`, `POST /api/x402/swap`, `GET /api/rwa/overview`, `GET /api/rwa/circle-internet-group`, `GET /api/chart`, `GET /api/bin/list`, `GET /api/quote/seed`, and `/actions.json`.
- **Left alone — Catalog-only swap gate on long-tail mints** ([src/app/api/x402/swap/route.ts](../../src/app/api/x402/swap/route.ts)): intentional security boundary; clarified in docs/tool errors instead of weakening.
- **Left alone — `POST /api/x402/swap` terse `400` and `GET /api/actions/swap` static metadata** ([src/app/api/x402/swap/route.ts](../../src/app/api/x402/swap/route.ts), [src/app/api/actions/swap/route.ts](../../src/app/api/actions/swap/route.ts)): outside agent-doc lane; documented exact JSON body in `skill.md`.
- **Left alone — `GET /api/chart` omits `dataFreshness`** ([src/app/api/chart/route.ts](../../src/app/api/chart/route.ts)): delegates to `src/lib/ai/**` (frozen for parallel chat lane); reported only.

## Not Checked

- Mutating writes on production: `anonl_register`, `POST /api/agents/register`, Raw Bin submit/unlock/verify, `POST /api/board/post`, `POST /api/board/flag`, x402 payment settlement, wallet tx signing, and `/api/chat` model path (0 calls).
