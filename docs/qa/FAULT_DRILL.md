# Fault drill

Production `next start` against `scripts/qa/fault-upstream.mjs` (dummy CoinGecko key, `bun --no-env-file`).
Product name: **AnOnL.fun**. Figures from the stand-in are **fault-injected**, not live market data.

## Existing coverage (unit tests, before this drill)

| Surface | Already tested |
| --- | --- |
| `/scan` both modes + `anonl_scan_pools` | 429, 5xx, missing key → `saved_sample`; failure cache; GT score; empty-ish mocks |
| Token dossier `/token` + `anonl_token_dossier` | 429 global breaker, optional 5xx as missing, `saved_sample` WIF capture, malformed pools |
| `/scout` + `anonl_scout_log` | `not_live` when the scan is a sample; 60s shared cache |
| Scout tick `/api/scout/tick` | keyless `saved_sample`; cron auth. **Hang budget added in this PR.** |
| `/rwa` + `/api/cg-live/...` | `runWithFallback` 429/5xx; cg-live 503/429 budget; tape keyless note |
| `/chart` | empty/failed live series → labelled sample; 503 on throw |
| Swap card / Jupiter quote | `live: false` when hosts fail; 2.5s seed budget |
| `/api/feeds/unified` | fallback + attribution; catch-all was 500 on unexpected throw |
| `/api/alpha/feed` | 2.5s `getJson` timeout; catch → saved items |
| First-screen scout strip | no CoinGecko call (stored log or labelled sample) |
| MCP `tools/call` | error-echo, rate limit, sample freshness on keyless |
| Deterministic chat | no gateway → sample cards with labels |

## Matrix (surface × fault)

HTTP status / milliseconds / freshness. `ok` = no rule broken. Stand-in modes: 429+Retry-After, 500, 20s hang, connection reset, truncated JSON, 200 empty `data`, 401/403 not on plan.

| surface | ok | 429 | 500 | hang | reset | malformed | empty | 401 | 403 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| quote/seed | ok 200/21ms live | ok 200/21ms not_live | ok 200/20ms not_live | ok 200/2529ms not_live | ok 200/22ms not_live | ok 200/23ms not_live | ok 200/23ms not_live | ok 200/20ms not_live | ok 200/21ms not_live |
| scout/tick | ok 200/9ms live | ok 200/8ms saved_sample | ok 200/8ms saved_sample | ok 200/15033ms saved_sample | ok 200/9ms saved_sample | ok 200/9ms saved_sample | ok 200/8ms live | ok 200/8ms saved_sample | ok 200/8ms saved_sample |
| chart | ok 200/2ms labelled | ok 200/3ms saved_sample | ok 200/3ms saved_sample | ok 200/10029ms saved_sample | ok 200/3ms saved_sample | ok 200/3ms saved_sample | ok 200/4ms saved_sample | ok 200/3ms saved_sample | ok 200/3ms saved_sample |
| rwa | ok 200/7ms live | ok 200/11ms saved_sample | ok 200/10ms saved_sample | ok 200/12045ms saved_sample | ok 200/10ms saved_sample | ok 200/11ms saved_sample | ok 200/8ms partly_saved | ok 200/10ms saved_sample | ok 200/10ms saved_sample |
| rwa-overview | ok 200/2ms live | ok 200/1ms saved_sample | ok 200/2ms saved_sample | ok 200/12014ms saved_sample | ok 200/1ms saved_sample | ok 200/2ms saved_sample | ok 200/1ms saved_sample | ok 200/2ms saved_sample | ok 200/2ms saved_sample |
| feeds/unified | ok 200/119ms partly_saved | ok 200/115ms saved_sample | ok 200/112ms saved_sample | ok 200/12018ms saved_sample | ok 200/140ms saved_sample | ok 200/111ms saved_sample | ok 200/147ms partly_saved | ok 200/152ms saved_sample | ok 200/132ms saved_sample |
| alpha/feed | ok 200/52ms partly_saved | ok 200/56ms saved_sample | ok 200/58ms saved_sample | ok 200/2513ms saved_sample | ok 200/60ms saved_sample | ok 200/63ms saved_sample | ok 200/51ms saved_sample | ok 200/65ms saved_sample | ok 200/62ms saved_sample |
| cg-live/rwa-trades | ok 200/5ms live | ok 200/8ms saved_sample | ok 200/7ms saved_sample | ok 200/12025ms saved_sample | ok 200/8ms saved_sample | ok 200/8ms saved_sample | ok 200/5ms partly_saved | ok 200/21ms saved_sample | ok 200/14ms saved_sample |
| mcp:anonl_scan_pools:new | ok 200/7ms live | ok 200/7ms saved_sample | ok 200/7ms saved_sample | ok 200/12024ms saved_sample | ok 200/8ms saved_sample | ok 200/8ms saved_sample | ok 200/7ms live | ok 200/7ms saved_sample | ok 200/8ms saved_sample |
| mcp:anonl_scan_pools:trending | ok 200/2ms live | ok 200/2ms saved_sample | ok 200/2ms saved_sample | ok 200/12011ms saved_sample | ok 200/1ms saved_sample | ok 200/2ms saved_sample | ok 200/1ms live | ok 200/2ms saved_sample | ok 200/3ms saved_sample |
| mcp:anonl_token_dossier | ok 200/8ms live | ok 200/7ms saved_sample | ok 200/7ms saved_sample | ok 200/12023ms saved_sample | ok 200/7ms saved_sample | ok 200/7ms saved_sample | ok 200/3ms labelled | ok 200/7ms saved_sample | ok 200/7ms saved_sample |
| mcp:anonl_scout_log | ok 200/1ms live | ok 200/1ms saved_sample | ok 200/2ms saved_sample | ok 200/12013ms saved_sample | ok 200/2ms saved_sample | ok 200/2ms saved_sample | ok 200/1ms live | ok 200/2ms saved_sample | ok 200/1ms saved_sample |
| chat:/scan | ok 200/12ms live | ok 200/12ms saved_sample | ok 200/12ms saved_sample | ok 200/45ms saved_sample | ok 200/14ms saved_sample | ok 200/13ms saved_sample | ok 200/13ms live | ok 200/12ms saved_sample | ok 200/12ms saved_sample |
| chat:/scan trending | ok 200/3ms live | ok 200/3ms saved_sample | ok 200/2ms saved_sample | ok 200/12011ms saved_sample | ok 200/3ms saved_sample | ok 200/3ms saved_sample | ok 200/2ms live | ok 200/3ms saved_sample | ok 200/3ms saved_sample |
| chat:/token | ok 200/2ms live | ok 200/2ms saved_sample | ok 200/2ms saved_sample | ok 200/12ms saved_sample | ok 200/2ms saved_sample | ok 200/2ms saved_sample | ok 200/2ms labelled | ok 200/2ms saved_sample | ok 200/2ms saved_sample |
| chat:/scout | ok 200/2ms live | ok 200/2ms saved_sample | ok 200/2ms saved_sample | ok 200/7ms saved_sample | ok 200/2ms saved_sample | ok 200/2ms saved_sample | ok 200/3ms live | ok 200/2ms saved_sample | ok 200/2ms saved_sample |
| chat:/rwa | ok 200/4ms labelled | ok 200/6ms saved_sample | ok 200/5ms saved_sample | ok 200/9017ms saved_sample | ok 200/7ms saved_sample | ok 200/6ms saved_sample | ok 200/5ms saved_sample | ok 200/5ms saved_sample | ok 200/5ms saved_sample |
| chat:/chart | ok 200/2ms labelled | ok 200/2ms saved_sample | ok 200/2ms saved_sample | ok 200/10014ms saved_sample | ok 200/2ms saved_sample | ok 200/3ms saved_sample | ok 200/2ms saved_sample | ok 200/2ms saved_sample | ok 200/2ms saved_sample |
| chat:help | ok 200/2ms 200 | ok 200/2ms 200 | ok 200/1ms 200 | ok 200/10ms 200 | ok 200/2ms 200 | ok 200/2ms 200 | ok 200/1ms 200 | ok 200/2ms 200 | ok 200/2ms 200 |
| browser:first-screen | ok 200/280ms saved_sample | ok 200/275ms saved_sample | — | ok 200/274ms saved_sample | — | — | ok 200/270ms saved_sample | — | — |
| browser:scan | ok 200/0ms unavailable | ok 200/0ms saved_sample | — | ok 200/0ms saved_sample | — | — | ok 200/0ms unavailable | — | — |
| browser:token | ok 200/0ms saved_sample | ok 200/0ms saved_sample | — | ok 200/0ms saved_sample | — | — | ok 200/0ms unavailable | — | — |
| browser:scout | ok 200/0ms n/a | ok 200/0ms saved_sample | — | ok 200/0ms saved_sample | — | — | ok 200/0ms n/a | — | — |
| browser:rwa | ok 200/0ms live | ok 200/0ms saved_sample | — | ok 200/0ms saved_sample | — | — | ok 200/0ms saved_sample | — | — |
| browser:chart | ok 200/0ms n/a | ok 200/0ms saved_sample | — | ok 200/0ms saved_sample | — | — | ok 200/0ms saved_sample | — | — |

## Rule violations

None.

## Fixes in this PR (before → after)

- CoinGecko Pro host was hard-coded; `COINGECKO_PRO_BASE_URL` now overrides it for a local stand-in (`import "server-only"`).
- Jupiter hang could fail over to public hosts; `JUPITER_V1_ONLY=1` pins the stand-in. `JUPITER_V2_URL` replaces the v2 build host.
- `SOLANA_RPC_ONLY=1` skips public mainnet RPC.
- `cgFetchJson` now remembers 401/403 the same way as 429/5xx (retry-storm).
- Scout tick sequential SDK hangs are capped at 15s and return labelled `saved_sample` / `not_live`.
- Live CoinGecko news/trending payloads that are not lists no longer throw.
- Empty live RWA markets fall back to the labelled sample instead of live zeros.
- CoinGecko SDK `maxRetries` is 0 so a 429 Retry-After or hung socket fails once (before: wait Retry-After 12s and retry, doubling hangs past 18s).
- Empty RWA `getID` (`{data:[]}` / missing id+name) throws in the live loader and serves a labelled sample instead of Zod 500.
- When the RWA primary is a saved sample, skip live token-markets, quote logos, and the Solana tape so sample-then-fan-out cannot stack 12s timeouts.

## Not exercised

- Real CoinGecko / Jupiter / public RPC (stand-in only).
- On-chain sends, x402 settlement, Board writes, deploys, social posts.
- x4o2 FOMO/Pump/StonkFun hosts (still public; alpha/unified may be `partly_saved` when those answer).
- Browser cells only on ok/429/hang/empty. Chrome skipped when `FAULT_SKIP_BROWSER=1`.
- Hang is 20s at the stand-in; the app aborts at 10–12s (CoinGecko) or 2.5s (seed quote).
- Screenshots under `docs/qa/fault-injected/` (if `FAULT_SCREENSHOT_DIR` is set) are **fault-injected**, not live market data. They only capture 429/hang cards that already show a saved-sample label.
- Empty `{data:[]}` megafilter is an honest live 0-row scan (no invented figures). Empty RWA `getID` is a labelled sample; charts that also return `{data:[]}` make the card `partly_saved`.
- Browser cells are not run for 500 / reset / malformed / 401 / 403.

## Fault-injected screenshots

Caption: **fault-injected stand-in, not live CoinGecko/Jupiter data.** Each shot is a 429 or hang card after the saved-sample label is visible.

- `docs/qa/fault-injected/fault-429-scan.png` — `/scan` under 429
- `docs/qa/fault-injected/fault-429-token.png` — `/token` under 429
- `docs/qa/fault-injected/fault-429-scout.png` — `/scout` under 429
- `docs/qa/fault-injected/fault-429-rwa.png` — `/rwa` under 429
- `docs/qa/fault-injected/fault-429-chart.png` — `/chart` under 429
- `docs/qa/fault-injected/fault-hang-scan.png` — `/scan` under a 20s upstream hang
- `docs/qa/fault-injected/fault-hang-token.png` — `/token` under hang
- `docs/qa/fault-injected/fault-hang-scout.png` — `/scout` under hang
- `docs/qa/fault-injected/fault-hang-rwa.png` — `/rwa` under hang
- `docs/qa/fault-injected/fault-hang-chart.png` — `/chart` under hang

## Run notes

- Fault stand-in on loopback (dummy CoinGecko key, `bun --no-env-file`). Production `next start` on a non-3000 port.
- Stats are reset per cell so a retry-storm is attributed to that request, not the whole mode.
- Empty megafilter `{data:[]}` scans report `live` with 0 rows (no invented figures).
